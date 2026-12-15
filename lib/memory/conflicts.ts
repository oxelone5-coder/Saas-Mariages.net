import 'server-only';
import { and, eq, inArray, ne } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { memoryConflicts, memoryEntries, memoryRelations, type MemoryEntry } from '@/lib/db/schema';
export async function detectConceptConflict(teamId: number, entry: MemoryEntry): Promise<number | undefined> {
  if (!entry.conceptKey) return undefined;
  const others = await db.select().from(memoryEntries).where(and(eq(memoryEntries.teamId, teamId), eq(memoryEntries.conceptKey, entry.conceptKey), ne(memoryEntries.id, entry.id), inArray(memoryEntries.status, ['confirmed', 'active', 'proposed', 'conflicted'])));
  for (const other of others) {
    if (other.supersededById) continue;
    if (other.content.trim().toLowerCase() === entry.content.trim().toLowerCase()) continue;
    const [conflict] = await db.insert(memoryConflicts).values({ teamId, entryAId: other.id, entryBId: entry.id, conceptKey: entry.conceptKey, description: `Contradiction sur « ${entry.conceptKey} »`, status: 'open' }).returning();
    await db.update(memoryEntries).set({ status: 'conflicted', updatedAt: new Date() }).where(and(eq(memoryEntries.teamId, teamId), inArray(memoryEntries.id, [other.id, entry.id])));
    await db.insert(memoryRelations).values({ teamId, fromId: entry.id, toId: other.id, relationType: 'contradicts', weight: 90, note: 'auto' }).onConflictDoNothing();
    return conflict.id;
  }
  return undefined;
}
export async function resolveConflict(teamId: number, conflictId: number, winnerId: number, userId: number, resolution: string) {
  const conflict = (await db.select().from(memoryConflicts).where(and(eq(memoryConflicts.id, conflictId), eq(memoryConflicts.teamId, teamId))).limit(1))[0];
  if (!conflict || conflict.status !== 'open') return false;
  const loserId = conflict.entryAId === winnerId ? conflict.entryBId : conflict.entryAId;
  await db.update(memoryEntries).set({ status: 'confirmed', updatedAt: new Date(), validatedByUserId: userId, validatedAt: new Date() }).where(and(eq(memoryEntries.id, winnerId), eq(memoryEntries.teamId, teamId)));
  await db.update(memoryEntries).set({ status: 'deprecated', validTo: new Date(), supersededById: winnerId, updatedAt: new Date() }).where(and(eq(memoryEntries.id, loserId), eq(memoryEntries.teamId, teamId)));
  await db.update(memoryConflicts).set({ status: 'resolved', resolution, resolvedByUserId: userId, resolvedAt: new Date() }).where(eq(memoryConflicts.id, conflictId));
  return true;
}
