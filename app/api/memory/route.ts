import { z } from 'zod/v4';
import { db } from '@/lib/db/drizzle';
import { contexteEquipe, erreur, json, nonConnecte, origineAutorisee } from '@/lib/portail/acces';
import { correctMemory, searchMemory, writeMemory } from '@/lib/memory/service';

const sourceSchema = z.object({
  kind: z.enum(['lead', 'lead_message', 'business_profile', 'quote', 'contract', 'report', 'task', 'drive_file', 'email', 'note', 'agent_run', 'analytics', 'user_correction', 'system']),
  refType: z.string().min(1).max(24),
  refId: z.string().min(1).max(120),
  leadId: z.number().int().positive().nullable().optional(),
  summary: z.string().max(2000).nullable().optional(),
});

const writeSchema = z.object({
  kind: z.enum(['episodic', 'semantic', 'procedural', 'analytic']),
  category: z.enum(['fait', 'preference', 'habitude', 'evenement', 'decision', 'relation', 'regle', 'deduction', 'temporaire']).optional(),
  conceptKey: z.string().max(160).nullable().optional(),
  title: z.string().min(1).max(240),
  content: z.string().min(1).max(20000),
  structured: z.record(z.string(), z.unknown()).optional(),
  subjectType: z.string().max(24).nullable().optional(),
  subjectId: z.number().int().positive().nullable().optional(),
  source: sourceSchema,
  sourceExcerpt: z.string().max(2000).nullable().optional(),
  trust: z.enum(['confirmed', 'derived', 'untrusted']).optional(),
  extractionMethod: z.string().max(24).optional(),
  confidence: z.number().int().min(0).max(100).optional(),
  importance: z.number().int().min(0).max(100).optional(),
});

export async function GET(request: Request) {
  const contexte = await contexteEquipe();
  if (!contexte) return nonConnecte();
  const url = new URL(request.url);
  const leadId = url.searchParams.get('leadId');
  const parsedLeadId = leadId ? Number(leadId) : undefined;
  if (parsedLeadId !== undefined && (!Number.isSafeInteger(parsedLeadId) || parsedLeadId <= 0)) return erreur('leadId invalide.', 400);
  const entries = await searchMemory({
    teamId: contexte.team.id,
    query: url.searchParams.get('q') ?? undefined,
    kind: (url.searchParams.get('kind') as 'episodic' | 'semantic' | 'procedural' | 'analytic' | undefined),
    leadId: parsedLeadId,
    limit: Number(url.searchParams.get('limit') ?? 20),
  }, db);
  return json({ entries });
}

export async function POST(request: Request) {
  const contexte = await contexteEquipe();
  if (!contexte) return nonConnecte();
  if (!origineAutorisee(request)) return erreur('Origine non autorisée.', 403);
  const parsed = writeSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return erreur('Données mémoire invalides.', 400);
  const entry = await writeMemory({ ...parsed.data, teamId: contexte.team.id, source: { ...parsed.data.source, teamId: contexte.team.id, createdByUserId: contexte.user.id } }, db);
  return json({ entry }, 201);
}

export async function PATCH(request: Request) {
  const contexte = await contexteEquipe();
  if (!contexte) return nonConnecte();
  if (!origineAutorisee(request)) return erreur('Origine non autorisée.', 403);
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  const entryId = Number(body?.entryId);
  if (!Number.isSafeInteger(entryId) || entryId <= 0 || typeof body?.reason !== 'string' || !body.reason.trim()) return erreur('entryId et reason sont obligatoires.', 400);
  const result = await correctMemory({ teamId: contexte.team.id, entryId, userId: contexte.user.id, reason: body.reason, title: typeof body.title === 'string' ? body.title : undefined, content: typeof body.content === 'string' ? body.content : undefined }, db);
  if (!result) return erreur('Connaissance introuvable.', 404);
  return json({ entry: result });
}
