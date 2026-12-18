import 'server-only';

import { and, eq } from 'drizzle-orm';
import type { PgDatabase } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import { agentHandoffs, agentMissionTasks, agentMissions, type HandoffStatus } from '@/lib/db/schema';
import { enqueueOutboxEvent } from '@/lib/outbox/service';

type Db = PgDatabase<any, any>;
export class HandoffError extends Error {}

const HandoffInputSchema = z.object({
  missionId: z.number().int().positive(), taskId: z.number().int().positive(),
  fromAgent: z.string().trim().min(1).max(50), toAgent: z.string().trim().min(1).max(50),
  purpose: z.string().trim().min(1).max(500), payload: z.record(z.string(), z.unknown()).default({}),
  idempotencyKey: z.string().trim().min(1).max(240),
});

export async function proposeHandoff(database: Db, teamId: number, raw: unknown) {
  const parsed = HandoffInputSchema.safeParse(raw);
  if (!parsed.success) throw new HandoffError(parsed.error.issues[0]?.message ?? 'Handoff invalide.');
  const input = parsed.data;
  return database.transaction(async (tx) => {
    const [existing] = await tx.select().from(agentHandoffs).where(and(eq(agentHandoffs.teamId, teamId), eq(agentHandoffs.idempotencyKey, input.idempotencyKey))).limit(1);
    if (existing) return existing;
    const [mission] = await tx.select({ id: agentMissions.id }).from(agentMissions).where(and(eq(agentMissions.id, input.missionId), eq(agentMissions.teamId, teamId))).limit(1);
    const [task] = await tx.select({ id: agentMissionTasks.id }).from(agentMissionTasks).where(and(eq(agentMissionTasks.id, input.taskId), eq(agentMissionTasks.missionId, input.missionId), eq(agentMissionTasks.teamId, teamId))).limit(1);
    if (!mission || !task) throw new HandoffError('Mission ou tâche hors périmètre.');
    const [handoff] = await tx.insert(agentHandoffs).values({ ...input, teamId }).returning();
    if (!handoff) throw new HandoffError('Le handoff n’a pas pu être créé.');
    await enqueueOutboxEvent(tx, { teamId, eventType: 'mission.handoff_proposed', payload: { missionId: input.missionId, handoffId: handoff.id }, dedupeKey: `mission.handoff:${handoff.id}:proposed` });
    return handoff;
  });
}

export async function changeHandoffStatus(database: Db, teamId: number, handoffId: number, status: Exclude<HandoffStatus, 'proposed'>) {
  return database.transaction(async (tx) => {
    const [handoff] = await tx.select().from(agentHandoffs).where(and(eq(agentHandoffs.id, handoffId), eq(agentHandoffs.teamId, teamId))).limit(1);
    if (!handoff) throw new HandoffError('Handoff introuvable dans cet espace.');
    const allowed: Record<string, string[]> = { proposed: ['accepted', 'rejected'], accepted: ['completed'], rejected: [], completed: [] };
    if (!allowed[handoff.status]?.includes(status)) throw new HandoffError(`Transition de handoff interdite : ${handoff.status} → ${status}.`);
    const [updated] = await tx.update(agentHandoffs).set({ status, updatedAt: new Date() }).where(and(eq(agentHandoffs.id, handoffId), eq(agentHandoffs.teamId, teamId), eq(agentHandoffs.status, handoff.status))).returning();
    if (!updated) throw new HandoffError('Le handoff a été modifié concurrentiellement.');
    await enqueueOutboxEvent(tx, { teamId, eventType: 'mission.handoff_changed', payload: { missionId: handoff.missionId, handoffId, status }, dedupeKey: `mission.handoff:${handoffId}:${status}` });
    return updated;
  });
}
