import 'server-only';

import { and, asc, eq, inArray } from 'drizzle-orm';
import type { PgDatabase } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import {
  agentMissionTaskDependencies,
  agentMissionTasks,
  agentMissions,
  type MissionStatus,
} from '@/lib/db/schema';
import { enqueueOutboxEvent } from '@/lib/outbox/service';

type Db = PgDatabase<any, any>;

export class MissionError extends Error {}

const MissionTaskInputSchema = z.object({
  key: z.string().regex(/^[a-z][a-z0-9_-]{0,99}$/),
  title: z.string().trim().min(1).max(200),
  agentName: z.string().trim().min(1).max(50),
  priority: z.number().int().min(1).max(5).default(3),
  input: z.record(z.string(), z.unknown()).default({}),
  dependsOn: z.array(z.string()).max(50).default([]),
});

const MissionInputSchema = z.object({
  title: z.string().trim().min(1).max(200),
  objective: z.string().trim().min(1).max(10000),
  priority: z.number().int().min(1).max(5).default(3),
  idempotencyKey: z.string().trim().min(1).max(200),
  input: z.record(z.string(), z.unknown()).default({}),
  tasks: z.array(MissionTaskInputSchema).min(1).max(100),
  createdById: z.number().int().positive().nullable().optional(),
});

export type MissionInput = z.infer<typeof MissionInputSchema>;

export function validateMissionPlan(tasks: MissionInput['tasks']) {
  const keys = new Set<string>();
  for (const task of tasks) {
    if (keys.has(task.key)) throw new MissionError(`Clé de tâche dupliquée : ${task.key}.`);
    keys.add(task.key);
  }
  const graph = new Map(tasks.map((task) => [task.key, task.dependsOn]));
  for (const task of tasks) {
    for (const dependency of task.dependsOn) {
      if (!keys.has(dependency)) throw new MissionError(`Dépendance inconnue : ${dependency}.`);
    }
  }
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const visit = (key: string) => {
    if (visiting.has(key)) throw new MissionError('Le plan de mission contient une boucle.');
    if (visited.has(key)) return;
    visiting.add(key);
    for (const dependency of graph.get(key) ?? []) visit(dependency);
    visiting.delete(key);
    visited.add(key);
  };
  for (const task of tasks) visit(task.key);
}

export async function createMission(database: Db, teamId: number, raw: unknown) {
  const parsed = MissionInputSchema.safeParse(raw);
  if (!parsed.success) throw new MissionError(parsed.error.issues[0]?.message ?? 'Mission invalide.');
  const input = parsed.data;
  validateMissionPlan(input.tasks);

  return database.transaction(async (tx) => {
    const [existing] = await tx.select().from(agentMissions).where(and(
      eq(agentMissions.teamId, teamId), eq(agentMissions.idempotencyKey, input.idempotencyKey),
    )).limit(1);
    if (existing) return existing;

    const [mission] = await tx.insert(agentMissions).values({
      teamId, title: input.title, objective: input.objective, priority: input.priority,
      idempotencyKey: input.idempotencyKey, input: input.input, createdById: input.createdById ?? null,
    }).returning();
    if (!mission) throw new MissionError('La mission n’a pas pu être créée.');

    const taskRows = await tx.insert(agentMissionTasks).values(input.tasks.map((task) => ({
      missionId: mission.id, teamId, key: task.key, title: task.title, agentName: task.agentName,
      priority: task.priority, input: task.input,
      status: task.dependsOn.length ? 'pending' as const : 'ready' as const,
      availableAt: task.dependsOn.length ? null : new Date(),
    }))).returning();
    const byKey = new Map(taskRows.map((task) => [task.key, task]));
    const edges = input.tasks.flatMap((task) => task.dependsOn.map((dependency) => ({
      missionId: mission.id, teamId, taskId: byKey.get(task.key)!.id, dependsOnTaskId: byKey.get(dependency)!.id,
    })));
    if (edges.length) await tx.insert(agentMissionTaskDependencies).values(edges);
    await enqueueOutboxEvent(tx, { teamId, eventType: 'mission.created', payload: { missionId: mission.id } });
    for (const task of taskRows.filter((row) => row.status === 'ready')) {
      await enqueueOutboxEvent(tx, { teamId, eventType: 'mission.task_ready', payload: { missionId: mission.id, taskId: task.id }, dedupeKey: `mission.task_ready:${mission.id}:${task.id}` });
    }
    return mission;
  });
}

export async function listReadyMissionTasks(database: Db, teamId: number, limit = 20) {
  return database.select().from(agentMissionTasks).where(and(
    eq(agentMissionTasks.teamId, teamId), eq(agentMissionTasks.status, 'ready'),
  )).orderBy(asc(agentMissionTasks.priority), asc(agentMissionTasks.createdAt)).limit(limit);
}

export async function setMissionStatus(database: Db, teamId: number, missionId: number, status: MissionStatus) {
  return database.transaction(async (tx) => {
    const [current] = await tx.select().from(agentMissions).where(and(eq(agentMissions.teamId, teamId), eq(agentMissions.id, missionId))).limit(1);
    if (!current) throw new MissionError('Mission introuvable dans cet espace.');
    if (current.status === status) return current;
    const terminal = ['succeeded', 'failed', 'cancelled'].includes(status);
    const [updated] = await tx.update(agentMissions).set({
      status, updatedAt: new Date(), startedAt: status === 'running' && !current.startedAt ? new Date() : current.startedAt,
      finishedAt: terminal ? new Date() : current.finishedAt,
    }).where(and(eq(agentMissions.teamId, teamId), eq(agentMissions.id, missionId))).returning();
    if (!updated) throw new MissionError('La mission n’a pas pu être mise à jour.');
    await enqueueOutboxEvent(tx, { teamId, eventType: 'mission.status_changed', payload: { missionId, from: current.status, to: status }, dedupeKey: `mission.status:${missionId}:${updated.updatedAt.toISOString()}` });
    return updated;
  });
}

export async function refreshMissionReadiness(database: Db, teamId: number, missionId: number) {
  const tasks = await database.select().from(agentMissionTasks).where(and(eq(agentMissionTasks.teamId, teamId), eq(agentMissionTasks.missionId, missionId)));
  const edges = await database.select().from(agentMissionTaskDependencies).where(and(eq(agentMissionTaskDependencies.teamId, teamId), eq(agentMissionTaskDependencies.missionId, missionId)));
  const statusById = new Map(tasks.map((task) => [task.id, task.status]));
  const newlyReady: number[] = [];
  for (const task of tasks) {
    if (task.status !== 'pending') continue;
    const blockers = edges.filter((edge) => edge.taskId === task.id).map((edge) => statusById.get(edge.dependsOnTaskId));
    if (blockers.length > 0 && blockers.every((status) => status === 'succeeded')) {
      const [updated] = await database.update(agentMissionTasks).set({ status: 'ready', availableAt: new Date(), updatedAt: new Date() })
        .where(and(eq(agentMissionTasks.id, task.id), eq(agentMissionTasks.teamId, teamId), eq(agentMissionTasks.status, 'pending'))).returning();
      if (updated) {
        newlyReady.push(updated.id);
        await enqueueOutboxEvent(database, { teamId, eventType: 'mission.task_ready', payload: { missionId, taskId: updated.id }, dedupeKey: `mission.task_ready:${missionId}:${updated.id}` });
      }
    }
  }
  return newlyReady;
}

export async function cancelPendingMissionTasks(database: Db, teamId: number, missionId: number) {
  return database.update(agentMissionTasks).set({ status: 'cancelled', updatedAt: new Date() }).where(and(
    eq(agentMissionTasks.teamId, teamId), eq(agentMissionTasks.missionId, missionId),
    inArray(agentMissionTasks.status, ['pending', 'ready']),
  )).returning();
}
