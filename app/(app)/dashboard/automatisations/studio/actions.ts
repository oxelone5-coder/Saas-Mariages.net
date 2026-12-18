'use server';

import { revalidatePath } from 'next/cache';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/lib/db/drizzle';
import { automationFlows } from '@/lib/db/schema';
import { requireTeam } from '@/lib/team';
import { parseAutomationGraph } from '@/lib/automations/graph';

export type StudioResult = { ok: true; message: string } | { ok: false; error: string };

export async function saveAutomationFlow(formData: FormData): Promise<StudioResult> {
  const { team, user, role } = await requireTeam();
  if (role !== 'owner') return { ok: false, error: 'Seul le propriétaire de l’espace peut modifier un flux.' };
  const id = Number(formData.get('id'));
  const name = String(formData.get('name') ?? '').trim();
  let graph;
  try { graph = parseAutomationGraph(JSON.parse(String(formData.get('graph') ?? ''))); } catch (error) { return { ok: false, error: error instanceof z.ZodError ? error.issues[0]?.message ?? 'Graphe invalide.' : 'Le graphe doit être un JSON valide.' }; }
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
