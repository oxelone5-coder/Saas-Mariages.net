import 'server-only';
import { and, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { memoryEntries, type MemoryEntry } from '@/lib/db/schema';
import type { MemoryWriteInput } from './types';
import { detectConceptConflict } from './conflicts';
export async function writeMemory(input: MemoryWriteInput): Promise<{ entry: MemoryEntry; conflictId?: number }> {
  let supersedesId = input.supersedesId ?? null; let revision = 1;
  if (supersedesId) {
    const prev = (await db.select().from(memoryEntries).where(and(eq(memoryEntries.id, supersedesId), eq(memoryEntries.teamId, input.teamId))).limit(1))[0];
    if (prev) revision = (prev.revision ?? 1) + 1; else supersedesId = null;
  }
  const status = input.status ?? (input.validatedByUserId ? 'confirmed' : 'proposed');
  const [entry] = await db.insert(memoryEntries).values({
    teamId: input.teamId, kind: input.kind, status, conceptKey: input.conceptKey ?? null,
    title: input.title.slice(0, 240), content: input.content, structured: input.structured ?? {},
    subjectType: input.subjectType ?? null, subjectId: input.subjectId ?? null,
    sourceType: input.sourceType ?? 'system', sourceId: input.sourceId ?? null, sourceExcerpt: input.sourceExcerpt ?? null,
    extractionMethod: input.extractionMethod ?? 'manual', confidence: Math.max(0, Math.min(100, input.confidence ?? 50)),
    validatedByUserId: input.validatedByUserId ?? null, validatedAt: input.validatedByUserId ? new Date() : null,
    observedAt: input.observedAt ?? new Date(), validFrom: input.validFrom ?? new Date(), validTo: input.validTo ?? null,
    supersedesId, revision, tags: input.tags ?? [],
  }).returning();
  if (supersedesId) await db.update(memoryEntries).set({ status: 'deprecated', supersededById: entry.id, validTo: new Date(), updatedAt: new Date() }).where(and(eq(memoryEntries.id, supersedesId), eq(memoryEntries.teamId, input.teamId)));
  const conflictId = input.conceptKey && status !== 'rejected' ? await detectConceptConflict(input.teamId, entry) : undefined;
  return { entry, conflictId };
}
export async function confirmMemory(teamId: number, id: number, userId: number) {
  const [row] = await db.update(memoryEntries).set({ status: 'confirmed', validatedByUserId: userId, validatedAt: new Date(), updatedAt: new Date() }).where(and(eq(memoryEntries.id, id), eq(memoryEntries.teamId, teamId))).returning();
  return row ?? null;
}
export async function rejectMemory(teamId: number, id: number, userId: number) {
  const [row] = await db.update(memoryEntries).set({ status: 'rejected', validatedByUserId: userId, validatedAt: new Date(), updatedAt: new Date() }).where(and(eq(memoryEntries.id, id), eq(memoryEntries.teamId, teamId))).returning();
  return row ?? null;
}
