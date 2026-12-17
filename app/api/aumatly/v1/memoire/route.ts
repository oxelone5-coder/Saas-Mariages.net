import { z } from 'zod';
import { MEMORY_CATEGORIES, MEMORY_KINDS, MEMORY_SOURCE_KINDS } from '@/lib/db/schema';
import { contexteEquipe, erreur, json, nonConnecte, origineAutorisee } from '@/lib/portail/acces';
import { flagEnabled } from '@/lib/flags';
import { searchMemory, writeMemory } from '@/lib/memory/service';

export const dynamic = 'force-dynamic';

const sourceSchema = z.object({
  kind: z.enum(MEMORY_SOURCE_KINDS), refType: z.string().min(1).max(24), refId: z.string().min(1).max(120),
  leadId: z.number().int().positive().optional(), occurredAt: z.coerce.date().optional(), summary: z.string().max(2000).optional(),
  contentHash: z.string().max(64).optional(),
}).strict();
const createSchema = z.object({
  kind: z.enum(MEMORY_KINDS), category: z.enum(MEMORY_CATEGORIES).optional(), title: z.string().trim().min(1).max(240),
  content: z.string().trim().min(1).max(20_000), conceptKey: z.string().max(160).nullable().optional(),
  structured: z.record(z.string(), z.unknown()).optional(), subjectType: z.string().max(24).nullable().optional(),
  subjectId: z.number().int().positive().nullable().optional(), source: sourceSchema.optional(),
  sourceExcerpt: z.string().max(4000).optional(), trust: z.enum(['observed', 'derived', 'untrusted']).optional(),
  extractionMethod: z.string().max(24).optional(), confidence: z.number().int().min(0).max(100).optional(),
  importance: z.number().int().min(0).max(100).optional(), validFrom: z.coerce.date().nullable().optional(),
  validTo: z.coerce.date().nullable().optional(), supersedesId: z.number().int().positive().nullable().optional(),
  tags: z.array(z.string().max(80)).max(30).optional(), changeReason: z.string().max(1000).optional(),
}).strict();

/** Lecture des connaissances confirmées uniquement. Les statuts proposés/conflits ne sont jamais des réponses métier. */
export async function GET(request: Request) {
  const contexte = await contexteEquipe();
  if (!contexte) return nonConnecte();
  if (!(await flagEnabled('memory.enabled', contexte.team.id))) return erreur('La mémoire est désactivée pour cet espace.', 404);
  const params = new URL(request.url).searchParams;
  const parsed = z.object({ q: z.string().max(200).optional(), kind: z.enum(MEMORY_KINDS).optional(), conceptKey: z.string().max(160).optional(), limit: z.coerce.number().int().min(1).max(100).default(40) }).safeParse({
    q: params.get('q') ?? undefined, kind: params.get('kind') ?? undefined, conceptKey: params.get('conceptKey') ?? undefined, limit: params.get('limit') ?? undefined,
  });
  if (!parsed.success) return erreur('Filtres de recherche invalides.', 400);
  const entries = await searchMemory({ teamId: contexte.team.id, ...parsed.data });
  return json({ entries });
}

/** Saisie utilisateur en statut proposé : une proposition IA ou utilisateur ne devient pas une vérité sans validation. */
export async function POST(request: Request) {
  if (!origineAutorisee(request)) return erreur('Origine refusée.', 403);
  const contexte = await contexteEquipe();
  if (!contexte) return nonConnecte();
  if (!(await flagEnabled('memory.enabled', contexte.team.id))) return erreur('La mémoire est désactivée pour cet espace.', 404);
  const parsed = createSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return erreur(parsed.error.issues[0]?.message ?? 'Données mémoire invalides.', 400);
  try {
    const result = await writeMemory({
      ...parsed.data, teamId: contexte.team.id,
      source: parsed.data.source ? { ...parsed.data.source, createdByUserId: contexte.user.id } : { kind: 'user_correction', refType: 'user', refId: String(contexte.user.id), createdByUserId: contexte.user.id },
      trust: parsed.data.trust ?? 'derived',
    });
    return json({ entry: result.entry, conflictIds: result.conflictIds }, 201);
  } catch {
    return erreur('Impossible d’enregistrer cette mémoire. Vérifie la provenance et réessaie.', 400);
  }
}
