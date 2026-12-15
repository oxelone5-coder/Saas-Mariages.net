import 'server-only';
import { and, asc, eq, lte } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { outboxEvents, type OutboxEvent, type OutboxStatus } from '@/lib/db/schema';
export async function enqueueOutboxEvent(input: { teamId: number; aggregateType: string; aggregateId: number; eventType: string; payload?: Record<string, unknown> }) {
  const [row] = await db.insert(outboxEvents).values({ teamId: input.teamId, aggregateType: input.aggregateType, aggregateId: input.aggregateId, eventType: input.eventType, payload: input.payload ?? {}, status: 'pending', nextAttemptAt: new Date() }).returning();
  return row;
}
export async function claimOutboxEvents(limit = 20, now = new Date()): Promise<OutboxEvent[]> {
  const candidates = await db.select().from(outboxEvents).where(and(eq(outboxEvents.status, 'pending'), lte(outboxEvents.nextAttemptAt, now))).orderBy(asc(outboxEvents.nextAttemptAt), asc(outboxEvents.id)).limit(limit);
  const claimed: OutboxEvent[] = [];
  for (const event of candidates) {
    const updated = await db.update(outboxEvents).set({ status: 'processing', attempts: event.attempts + 1 }).where(and(eq(outboxEvents.id, event.id), eq(outboxEvents.status, 'pending'))).returning();
    if (updated.length) claimed.push(updated[0]);
  }
  return claimed;
}
export async function markOutboxProcessed(id: number) {
  await db.update(outboxEvents).set({ status: 'processed', processedAt: new Date(), lastError: null }).where(eq(outboxEvents.id, id));
}
export async function markOutboxFailed(id: number, error: string, attempts: number, maxAttempts = 8) {
  const terminal = attempts >= maxAttempts;
  await db.update(outboxEvents).set({ status: (terminal ? 'failed' : 'pending') as OutboxStatus, lastError: error.slice(0, 2000), nextAttemptAt: new Date(Date.now() + [5000, 30000, 120000, 600000, 1800000][Math.min(attempts, 4)]) }).where(eq(outboxEvents.id, id));
}
