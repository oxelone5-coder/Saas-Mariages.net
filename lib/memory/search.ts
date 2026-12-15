import 'server-only';
import { and, desc, eq, inArray, isNull, gte } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { memoryEntries, type MemoryStatus } from '@/lib/db/schema';
import type { MemorySearchQuery, MemoryContextBlock } from './types';
function asArray<T>(v: T | T[] | undefined): T[] | undefined { return v === undefined ? undefined : Array.isArray(v) ? v : [v]; }
export async function searchMemory(query: MemorySearchQuery) {
  const kinds = asArray(query.kind);
  const statuses = asArray(query.status) ?? (['confirmed', 'active'] as MemoryStatus[]);
  const filters = [eq(memoryEntries.teamId, query.teamId), inArray(memoryEntries.status, statuses)];
  if (kinds?.length) filters.push(inArray(memoryEntries.kind, kinds));
  if (query.conceptKey) filters.push(eq(memoryEntries.conceptKey, query.conceptKey));
  if (query.subjectType) filters.push(eq(memoryEntries.subjectType, query.subjectType));
  if (query.subjectId != null) filters.push(eq(memoryEntries.subjectId, query.subjectId));
  if (query.minConfidence != null) filters.push(gte(memoryEntries.confidence, query.minConfidence));
  if (query.currentOnly !== false) filters.push(isNull(memoryEntries.supersededById));
  let rows = await db.select().from(memoryEntries).where(and(...filters)).orderBy(desc(memoryEntries.confidence), desc(memoryEntries.updatedAt)).limit(Math.min(query.limit ?? 40, 200));
  if (query.q) { const n = query.q.toLowerCase(); rows = rows.filter((r) => r.title.toLowerCase().includes(n) || r.content.toLowerCase().includes(n) || (r.conceptKey?.toLowerCase().includes(n) ?? false)); }
  return rows;
}
export async function buildMemoryContext(args: { teamId: number; leadId?: number; limit?: number }) {
  const blocks: MemoryContextBlock[] = [];
  const warnings: string[] = [];
  for (const entry of await searchMemory({ teamId: args.teamId, kind: 'semantic', currentOnly: true, minConfidence: 40, limit: 12 })) blocks.push({ entry, reason: 'profil_metier', score: entry.confidence + 10 });
  for (const entry of await searchMemory({ teamId: args.teamId, kind: 'procedural', currentOnly: true, limit: 8 })) blocks.push({ entry, reason: 'procedure', score: entry.confidence });
  if (args.leadId != null) {
    for (const entry of await searchMemory({ teamId: args.teamId, kind: 'episodic', subjectType: 'lead', subjectId: args.leadId, status: ['confirmed', 'active', 'proposed'], limit: 12 })) blocks.push({ entry, reason: 'historique_dossier', score: entry.confidence + 5 });
  }
  for (const entry of await searchMemory({ teamId: args.teamId, kind: 'analytic', currentOnly: true, limit: 6 })) blocks.push({ entry, reason: 'signal_analytique', score: entry.confidence - 5 });
  const conflicted = await db.select().from(memoryEntries).where(and(eq(memoryEntries.teamId, args.teamId), eq(memoryEntries.status, 'conflicted'))).limit(10);
  if (conflicted.length) warnings.push(`${conflicted.length} connaissance(s) en conflit`);
  blocks.sort((a, b) => b.score - a.score);
  return { blocks: blocks.slice(0, args.limit ?? 24), warnings };
}
