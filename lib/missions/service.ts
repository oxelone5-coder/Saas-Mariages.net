import 'server-only';

import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import type { PgDatabase } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import {
  agentMissionAttempts,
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

const ClaimSchema = z.object({
  teamId: z.number().int().positive(),
  taskId: z.number().int().positive(),
  idempotencyKey: z.string().trim().min(8).max(240),
  now: z.date().optional(),
});
const FinishSchema = z.object({
  teamId: z.number().int().positive(),
  taskId: z.number().int().positive(),
  idempotencyKey: z.string().trim().min(8).max(240),
  outcome: z.enum(['succeeded', 'failed']),
  output: z.record(z.string(), z.unknown()).optional(),
  error: z.string().max(4000).optional(),
  now: z.date().optional(),
  maxAttempts: z.number().int().min(1).max(10).default(3),
});

export type MissionInput = z.infer<typeof MissionInputSchema>;
const terminalMissionStatuses: MissionStatus[] = ['succeeded', 'failed', 'cancelled'];
const retryDelayMs = (attempt: number) => Math.min(5_000 * 2 ** Math.max(0, attempt - 1), 5 * 60_000);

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
    if (terminalMissionStatuses.includes(current.status)) throw new MissionError(`Mission terminale : ${current.status}.`);
    const terminal = terminalMissionStatuses.includes(status);
    const now = new Date();
    const [updated] = await tx.update(agentMissions).set({
      status, updatedAt: now, startedAt: status === 'running' && !current.startedAt ? now : current.startedAt,
      finishedAt: terminal ? now : current.finishedAt,
    }).where(and(eq(agentMissions.teamId, teamId), eq(agentMissions.id, missionId), eq(agentMissions.status, current.status))).returning();
    if (!updated) throw new MissionError('La mission a été modifiée concurrentiellement.');
    await enqueueOutboxEvent(tx, { teamId, eventType: 'mission.status_changed', payload: { missionId, from: current.status, to: status }, dedupeKey: `mission.status:${missionId}:${status}:${now.getTime()}` });
    return updated;
  });
}

/** Acquiert une tâche ready par compare-and-set et crée sa tentative durable dans la même transaction. */
export async function claimMissionTask(database: Db, raw: unknown) {
  const parsed = ClaimSchema.safeParse(raw);
  if (!parsed.success) throw new MissionError(parsed.error.issues[0]?.message ?? 'Demande de prise en charge invalide.');
  const { teamId, taskId, idempotencyKey } = parsed.data;
  const now = parsed.data.now ?? new Date();
  return database.transaction(async (tx) => {
    const [prior] = await tx.select().from(agentMissionAttempts).where(and(
      eq(agentMissionAttempts.teamId, teamId), eq(agentMissionAttempts.idempotencyKey, idempotencyKey),
    )).limit(1);
    if (prior) return { status: prior.status, attempt: prior.attempt, duplicate: true as const };

    const [task] = await tx.select().from(agentMissionTasks).where(and(
      eq(agentMissionTasks.id, taskId), eq(agentMissionTasks.teamId, teamId),
    )).limit(1);
    if (!task) throw new MissionError('Tâche introuvable dans cet espace.');
    const [mission] = await tx.select().from(agentMissions).where(and(
      eq(agentMissions.id, task.missionId), eq(agentMissions.teamId, teamId),
    )).limit(1);
    if (!mission || terminalMissionStatuses.includes(mission.status) || mission.status === 'blocked' || mission.status === 'paused') {
      return { status: 'unavailable' as const, attempt: task.attempts, duplicate: false as const };
    }
    if (task.status !== 'ready' || (task.availableAt && task.availableAt > now)) {
      return { status: 'unavailable' as const, attempt: task.attempts, duplicate: false as const };
    }

    const blockers = await tx.select({ status: agentMissionTasks.status }).from(agentMissionTaskDependencies)
      .innerJoin(agentMissionTasks, eq(agentMissionTasks.id, agentMissionTaskDependencies.dependsOnTaskId))
      .where(and(eq(agentMissionTaskDependencies.teamId, teamId), eq(agentMissionTaskDependencies.missionId, mission.id), eq(agentMissionTaskDependencies.taskId, taskId)));
    if (blockers.some((blocker) => blocker.status !== 'succeeded')) {
      return { status: 'unavailable' as const, attempt: task.attempts, duplicate: false as const };
    }

    const [claimed] = await tx.update(agentMissionTasks).set({
      status: 'running', attempts: sql`${agentMissionTasks.attempts} + 1`, startedAt: now,
      finishedAt: null, availableAt: null, error: null, updatedAt: now,
    }).where(and(eq(agentMissionTasks.id, taskId), eq(agentMissionTasks.teamId, teamId), eq(agentMissionTasks.status, 'ready'))).returning();
    if (!claimed) return { status: 'unavailable' as const, attempt: task.attempts, duplicate: false as const };

    const attempt = claimed.attempts;
    await tx.insert(agentMissionAttempts).values({
      missionId: mission.id, taskId, teamId, attempt, status: 'running', idempotencyKey, startedAt: now,
    });
    if (mission.status === 'planned') {
      const [running] = await tx.update(agentMissions).set({ status: 'running', startedAt: mission.startedAt ?? now, updatedAt: now })
        .where(and(eq(agentMissions.id, mission.id), eq(agentMissions.teamId, teamId), eq(agentMissions.status, 'planned'))).returning();
      if (running) await enqueueOutboxEvent(tx, { teamId, eventType: 'mission.status_changed', payload: { missionId: mission.id, from: 'planned', to: 'running' }, dedupeKey: `mission.status:${mission.id}:running` });
    }
    return { status: 'running' as const, attempt, duplicate: false as const };
  });
}

async function makeEligibleTasksReady(tx: Db, teamId: number, missionId: number, now: Date) {
  const pending = await tx.select().from(agentMissionTasks).where(and(
    eq(agentMissionTasks.teamId, teamId), eq(agentMissionTasks.missionId, missionId), eq(agentMissionTasks.status, 'pending'),
  ));
  const newlyReady: number[] = [];
  for (const task of pending) {
    const dependencies = await tx.select({ status: agentMissionTasks.status }).from(agentMissionTaskDependencies)
      .innerJoin(agentMissionTasks, eq(agentMissionTasks.id, agentMissionTaskDependencies.dependsOnTaskId))
      .where(and(eq(agentMissionTaskDependencies.teamId, teamId), eq(agentMissionTaskDependencies.missionId, missionId), eq(agentMissionTaskDependencies.taskId, task.id)));
    if (!dependencies.length || dependencies.some((dependency) => dependency.status !== 'succeeded')) continue;
    const [updated] = await tx.update(agentMissionTasks).set({ status: 'ready', availableAt: now, updatedAt: now })
      .where(and(eq(agentMissionTasks.id, task.id), eq(agentMissionTasks.teamId, teamId), eq(agentMissionTasks.status, 'pending'))).returning({ id: agentMissionTasks.id, attempts: agentMissionTasks.attempts });
    if (updated) {
      newlyReady.push(updated.id);
      await enqueueOutboxEvent(tx, { teamId, eventType: 'mission.task_ready', payload: { missionId, taskId: updated.id }, dedupeKey: `mission.task_ready:${missionId}:${updated.id}:after:${task.attempts}` });
    }
  }
  return newlyReady;
}

/** Termine une tentative exactement une fois; une erreur est reprogrammée avec recul borné jusqu’au plafond fourni. */
export async function finishMissionTask(database: Db, raw: unknown) {
  const parsed = FinishSchema.safeParse(raw);
  if (!parsed.success) throw new MissionError(parsed.error.issues[0]?.message ?? 'Résultat de tâche invalide.');
  const input = parsed.data;
  const now = input.now ?? new Date();
  return database.transaction(async (tx) => {
    const [attempt] = await tx.select().from(agentMissionAttempts).where(and(
      eq(agentMissionAttempts.teamId, input.teamId), eq(agentMissionAttempts.taskId, input.taskId), eq(agentMissionAttempts.idempotencyKey, input.idempotencyKey),
    )).limit(1);
    if (!attempt) throw new MissionError('Tentative introuvable dans cet espace.');
    if (attempt.status !== 'running') return { status: attempt.status, duplicate: true as const, readyTaskIds: [] as number[] };
    const [task] = await tx.select().from(agentMissionTasks).where(and(
      eq(agentMissionTasks.id, input.taskId), eq(agentMissionTasks.teamId, input.teamId), eq(agentMissionTasks.missionId, attempt.missionId),
    )).limit(1);
    if (!task || task.status !== 'running' || task.attempts !== attempt.attempt) throw new MissionError('La tâche n’est plus détenue par cette tentative.');

    const retry = input.outcome === 'failed' && task.attempts < input.maxAttempts;
    const taskStatus = input.outcome === 'succeeded' ? 'succeeded' as const : retry ? 'ready' as const : 'failed' as const;
    const availableAt = retry ? new Date(now.getTime() + retryDelayMs(task.attempts)) : null;
    const [updated] = await tx.update(agentMissionTasks).set({
      status: taskStatus, output: input.outcome === 'succeeded' ? input.output ?? null : null,
      error: input.outcome === 'failed' ? (input.error ?? 'Échec de la tâche.').slice(0, 4000) : null,
      availableAt, finishedAt: taskStatus === 'ready' ? null : now, updatedAt: now,
    }).where(and(eq(agentMissionTasks.id, task.id), eq(agentMissionTasks.teamId, input.teamId), eq(agentMissionTasks.status, 'running'))).returning();
    if (!updated) throw new MissionError('La tâche a été modifiée concurrentiellement.');
    await tx.update(agentMissionAttempts).set({ status: input.outcome, error: input.outcome === 'failed' ? (input.error ?? 'Échec de la tâche.').slice(0, 4000) : null, finishedAt: now })
      .where(and(eq(agentMissionAttempts.id, attempt.id), eq(agentMissionAttempts.teamId, input.teamId), eq(agentMissionAttempts.status, 'running')));

    let readyTaskIds: number[] = [];
    if (taskStatus === 'succeeded') readyTaskIds = await makeEligibleTasksReady(tx, input.teamId, task.missionId, now);
    if (taskStatus === 'ready' && availableAt) {
      await enqueueOutboxEvent(tx, { teamId: input.teamId, eventType: 'mission.task_ready', payload: { missionId: task.missionId, taskId: task.id }, dedupeKey: `mission.task_ready:${task.missionId}:${task.id}:retry:${task.attempts}` });
    }

    const statuses = await tx.select({ status: agentMissionTasks.status }).from(agentMissionTasks).where(and(
      eq(agentMissionTasks.teamId, input.teamId), eq(agentMissionTasks.missionId, task.missionId),
    ));
    const nextMissionStatus: MissionStatus = statuses.every((row) => row.status === 'succeeded')
      ? 'succeeded'
      : taskStatus === 'failed' ? 'failed' : 'running';
    const [mission] = await tx.select().from(agentMissions).where(and(eq(agentMissions.id, task.missionId), eq(agentMissions.teamId, input.teamId))).limit(1);
    if (mission && mission.status !== nextMissionStatus && !terminalMissionStatuses.includes(mission.status)) {
      const [changed] = await tx.update(agentMissions).set({
        status: nextMissionStatus, updatedAt: now,
        finishedAt: terminalMissionStatuses.includes(nextMissionStatus) ? now : null,
      }).where(and(eq(agentMissions.id, mission.id), eq(agentMissions.teamId, input.teamId), eq(agentMissions.status, mission.status))).returning();
      if (changed) await enqueueOutboxEvent(tx, { teamId: input.teamId, eventType: 'mission.status_changed', payload: { missionId: mission.id, from: mission.status, to: nextMissionStatus }, dedupeKey: `mission.status:${mission.id}:${nextMissionStatus}:${now.getTime()}` });
    }
    return { status: taskStatus, duplicate: false as const, readyTaskIds };
  });
}

/** Transition de readiness atomique, team-scoped et publiée avec son événement dans l’Outbox. */
export async function refreshMissionReadiness(database: Db, teamId: number, missionId: number) {
  return database.transaction(async (tx) => makeEligibleTasksReady(tx, teamId, missionId, new Date()));
}

export async function cancelPendingMissionTasks(database: Db, teamId: number, missionId: number) {
  return database.update(agentMissionTasks).set({ status: 'cancelled', updatedAt: new Date() }).where(and(
    eq(agentMissionTasks.teamId, teamId), eq(agentMissionTasks.missionId, missionId),
    inArray(agentMissionTasks.status, ['pending', 'ready']),
  )).returning();
}
