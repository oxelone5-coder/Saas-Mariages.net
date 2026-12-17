'use server';

import { revalidatePath } from 'next/cache';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/lib/db/drizzle';
import { automationFlows, type AutomationGraph } from '@/lib/db/schema';
import { requireTeam } from '@/lib/team';

const nodeSchema = z.object({ id: z.string().min(1).max(80), type: z.enum(['declencheur', 'condition', 'delai', 'action_email', 'action_ia', 'action_notifier', 'action_statut', 'action_memoire', 'validation', 'fin']), label: z.string().min(1).max(160), x: z.number().finite(), y: z.number().finite(), config: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])) });
const graphSchema = z.object({ version: z.literal(1), nodes: z.array(nodeSchema).min(1).max(100), edges: z.array(z.object({ id: z.string().min(1).max(80), from: z.string(), to: z.string(), label: z.string().nullable().optional(), branch: z.enum(['oui', 'non']).nullable().optional() })).max(200) }).superRefine((graph, ctx) => {
  const ids = new Set(graph.nodes.map((node) => node.id));
  if (ids.size !== graph.nodes.length) ctx.addIssue({ code: 'custom', message: 'Chaque nœud doit avoir un identifiant unique.' });
  if (graph.edges.some((edge) => !ids.has(edge.from) || !ids.has(edge.to))) ctx.addIssue({ code: 'custom', message: 'Une liaison pointe vers un nœud absent.' });
  if (!graph.nodes.some((node) => node.type === 'declencheur')) ctx.addIssue({ code: 'custom', message: 'Le graphe doit avoir un déclencheur.' });
  if (!graph.nodes.some((node) => node.type === 'fin')) ctx.addIssue({ code: 'custom', message: 'Le graphe doit avoir une fin.' });
});

export type StudioResult = { ok: true; message: string } | { ok: false; error: string };

export async function saveAutomationFlow(formData: FormData): Promise<StudioResult> {
  const { team, user, role } = await requireTeam();
  if (role !== 'owner') return { ok: false, error: 'Seul le propriétaire de l’espace peut modifier un flux.' };
  const id = Number(formData.get('id'));
  const name = String(formData.get('name') ?? '').trim();
  let graph: AutomationGraph;
  try { graph = graphSchema.parse(JSON.parse(String(formData.get('graph') ?? ''))); } catch (error) { return { ok: false, error: error instanceof z.ZodError ? error.issues[0]?.message ?? 'Graphe invalide.' : 'Le graphe doit être un JSON valide.' }; }
  if (!Number.isInteger(id) || name.length < 1 || name.length > 120) return { ok: false, error: 'Nom de flux invalide.' };
  const updated = await db.update(automationFlows).set({ name, graph, version: 1, updatedByUserId: user.id, updatedAt: new Date() }).where(and(eq(automationFlows.id, id), eq(automationFlows.teamId, team.id))).returning({ id: automationFlows.id });
  if (!updated.length) return { ok: false, error: 'Flux introuvable dans cet espace.' };
  revalidatePath('/dashboard/automatisations/studio');
  return { ok: true, message: 'Flux enregistré.' };
}

export async function setAutomationFlowStatus(formData: FormData): Promise<StudioResult> {
  const { team, user, role } = await requireTeam();
  if (role !== 'owner') return { ok: false, error: 'Seul le propriétaire de l’espace peut modifier un flux.' };
  const id = Number(formData.get('id'));
  const status = String(formData.get('status'));
  if (!Number.isInteger(id) || !['draft', 'active', 'paused'].includes(status)) return { ok: false, error: 'État de flux invalide.' };
  const updated = await db.update(automationFlows).set({ status: status as 'draft' | 'active' | 'paused', updatedByUserId: user.id, updatedAt: new Date() }).where(and(eq(automationFlows.id, id), eq(automationFlows.teamId, team.id))).returning({ id: automationFlows.id });
  if (!updated.length) return { ok: false, error: 'Flux introuvable dans cet espace.' };
  revalidatePath('/dashboard/automatisations/studio');
  return { ok: true, message: status === 'active' ? 'Flux activé.' : status === 'paused' ? 'Flux mis en pause.' : 'Flux remis en brouillon.' };
}
