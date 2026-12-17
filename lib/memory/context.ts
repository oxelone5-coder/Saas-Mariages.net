import 'server-only';
import { db } from '@/lib/db/drizzle';
import { memoryRetrievalEvents } from '@/lib/db/schema';
import { searchMemory } from './service';
import type { MemoryContextBlock } from './types';

/** Mémoire pour l’assistant : uniquement confirmée, valide et du même espace. Aucune instruction mémoire n’est exécutée. */
export async function buildMemoryContext(args: { teamId: number; leadId: number; limit?: number }) {
  const rows = await searchMemory({ teamId: args.teamId, status: 'confirmed', currentOnly: true, minConfidence: 40, limit: 80 });
  const selected = rows.filter((entry) => entry.subjectId == null || (entry.subjectType === 'lead' && entry.subjectId === args.leadId));
  const blocks: MemoryContextBlock[] = selected.slice(0, Math.max(1, Math.min(args.limit ?? 12, 24))).map((entry) => ({
    entry, reason: entry.subjectId === args.leadId ? 'historique_dossier' : entry.kind, score: entry.importance * 2 + entry.confidence,
  }));
  try {
    await db.insert(memoryRetrievalEvents).values({
      teamId: args.teamId, context: 'draft', leadId: args.leadId, query: 'confirmed-current-context',
      entryIds: blocks.map(({ entry }) => entry.id), excludedIds: [],
      scores: Object.fromEntries(blocks.map(({ entry, score }) => [String(entry.id), score])),
      warnings: [], tokens: 0,
    });
  } catch {
    // L’échec de télémétrie ne bloque pas la rédaction ni ne change les critères de sélection.
  }
  const promptText = blocks.map(({ entry }) =>
    `[${entry.kind}/${entry.category}; confiance ${entry.confidence}/100; provenance ${entry.sourceId ? `source ${entry.sourceId}` : 'non renseignée'}] ${entry.title}: ${entry.content.slice(0, 600)}`,
  ).join('\n');
  return { blocks, promptText };
}
