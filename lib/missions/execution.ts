import 'server-only';

import { and, asc, eq, inArray } from 'drizzle-orm';
import type { PgDatabase } from 'drizzle-orm/pg-core';
import { agentMissionTasks, agentMissions, leads, teams } from '@/lib/db/schema';
import { AGENT_DEFINITIONS, type AgentName } from '@/lib/control/runner';
import { createAiDraft } from '@/lib/leads/service';
import { claimMissionTask, finishMissionTask, refreshMissionReadiness } from './service';

type Db = PgDatabase<any, any>;
type MissionRow = typeof agentMissions.$inferSelect;
type TaskRow = typeof agentMissionTasks.$inferSelect;

export type MissionExecutionResult =
  | { status: 'blocked'; blockedTasks: number; reason: 'no_registered_task_handler' }
  | { status: 'terminal'; missionStatus: string }
  | { status: 'running'; completedTasks: number; failedTasks: number; readyTasks: number }
  | { status: 'not_found' };

/** Une tâche hors liste blanche reste explicitement bloquée ; aucun succès implicite n’est créé. */
export async function blockMissionWithoutTaskHandlers(database: Db, teamId: number, missionId: number): Promise<MissionExecutionResult> {
  return database.transaction(async (tx) => {
    const [mission] = await tx.select().from(agentMissions).where(and(
      eq(agentMissions.teamId, teamId), eq(agentMissions.id, missionId),
    )).limit(1);
    if (!mission) return { status: 'not_found' };
    if (['succeeded', 'failed', 'cancelled'].includes(mission.status)) return { status: 'terminal', missionStatus: mission.status };
    const changed = await tx.update(agentMissionTasks).set({
      status: 'blocked', error: 'Aucun handler métier de production n’est enregistré pour cet agent.',
      finishedAt: new Date(), updatedAt: new Date(),
    }).where(and(
      eq(agentMissionTasks.teamId, teamId), eq(agentMissionTasks.missionId, missionId),
      inArray(agentMissionTasks.status, ['pending', 'ready']),
    )).returning({ id: agentMissionTasks.id });
    await tx.update(agentMissions).set({ status: 'blocked', updatedAt: new Date() }).where(and(
      eq(agentMissions.teamId, teamId), eq(agentMissions.id, missionId),
      inArray(agentMissions.status, ['planned', 'running', 'paused', 'blocked']),
    ));
    return { status: 'blocked', blockedTasks: changed.length, reason: 'no_registered_task_handler' };
  });
}

export type MissionTaskContext = { database: Db; mission: MissionRow; task: TaskRow; attempt: number };
export type MissionTaskHandler = (context: MissionTaskContext) => Promise<Record<string, unknown>>;
type MissionHandlerRegistry = Partial<Record<AgentName, MissionTaskHandler>>;

function numericId(value: unknown, field: string): number {
  const parsed = typeof value === 'number' ? value : typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : NaN;
  if (!Number.isSafeInteger(parsed) || parsed <= 0) throw new Error(`${field} doit être un identifiant entier positif.`);
  return parsed;
}

/** Handler métier réel : prépare un brouillon CRM avec l’agent rédaction et ses contrôles runAgent. */
export const redactionMissionHandler: MissionTaskHandler = async ({ database, mission, task, attempt }) => {
  const leadId = numericId(task.input.leadId, 'leadId');
  const [team] = await database.select().from(teams).where(eq(teams.id, task.teamId)).limit(1);
  const [lead] = await database.select().from(leads).where(and(eq(leads.id, leadId), eq(leads.teamId, task.teamId))).limit(1);
  if (!team || !lead) throw new Error('La demande liée à cette tâche est introuvable dans cet espace.');
  const mode = task.input.mode === undefined || task.input.mode === 'reponse'
    ? 'reponse'
    : task.input.mode === 'relance' ? 'relance' : null;
  if (!mode) throw new Error('mode doit être « reponse » ou « relance ».');
  const instruction = typeof task.input.instruction === 'string' ? task.input.instruction.slice(0, 500) : undefined;
  const result = await createAiDraft(team, lead, mode, instruction, {
    idempotencyKey: `mission:${mission.id}:task:${task.id}:attempt:${attempt}`,
    missionId: mission.id,
    taskId: task.id,
  });
  if (!result.ok) throw new Error(result.error.slice(0, 1000));
  return {
    kind: 'draft', leadId, subject: result.subject, body: result.body,
    checks: result.checks, plan: result.plan, autoSendAllowed: result.autoSendAllowed,
  };
};

/** Liste blanche des handlers de production : une tâche non prise en charge échoue fermée. */
export const missionTaskHandlers: MissionHandlerRegistry = { redaction: redactionMissionHandler };

/**
 * Exécute un lot de tâches prêtes dans le graphe de mission. Le claim CAS, l’idempotence,
 * les limites métier/agent, les résultats et les erreurs sont délégués aux services existants.
 */
export async function executeMission(
  database: Db,
  teamId: number,
  missionId: number,
  handlers: MissionHandlerRegistry = missionTaskHandlers,
  maxTasks = 20,
): Promise<MissionExecutionResult> {
  const [mission] = await database.select().from(agentMissions).where(and(
    eq(agentMissions.teamId, teamId), eq(agentMissions.id, missionId),
  )).limit(1);
  if (!mission) return { status: 'not_found' };
  if (['succeeded', 'failed', 'cancelled', 'blocked'].includes(mission.status)) {
    return { status: 'terminal', missionStatus: mission.status };
  }

  let completedTasks = 0;
  let failedTasks = 0;
  for (let round = 0; round < maxTasks; round++) {
    const ready = await database.select().from(agentMissionTasks).where(and(
      eq(agentMissionTasks.teamId, teamId), eq(agentMissionTasks.missionId, missionId), eq(agentMissionTasks.status, 'ready'),
    )).orderBy(asc(agentMissionTasks.priority), asc(agentMissionTasks.createdAt)).limit(maxTasks);
    const available = ready.filter((task) => !task.availableAt || task.availableAt <= new Date());
    if (!available.length) break;
    let progressed = false;
    for (const task of available) {
      const agentName = task.agentName as AgentName;
      const handler = Object.hasOwn(AGENT_DEFINITIONS, agentName) ? handlers[agentName] : undefined;
      if (!handler) return blockMissionWithoutTaskHandlers(database, teamId, missionId);
      const key = `mission:${missionId}:task:${task.id}:attempt:${task.attempts + 1}`;
      const claim = await claimMissionTask(database, { teamId, taskId: task.id, idempotencyKey: key });
      if (claim.status !== 'running') continue;
      // Un retry Temporal reprend la même tentative ; une tentative déjà prise en charge reste réexécutable par clé.
      const attempt = claim.attempt;
      try {
        const output = await handler({ database, mission, task, attempt });
        await finishMissionTask(database, { teamId, taskId: task.id, idempotencyKey: key, outcome: 'succeeded', output });
        completedTasks++;
      } catch (error) {
        const message = (error instanceof Error ? error.message : String(error)).slice(0, 1000);
        await finishMissionTask(database, { teamId, taskId: task.id, idempotencyKey: key, outcome: 'failed', error: message });
        failedTasks++;
      }
      progressed = true;
    }
    if (!progressed) break;
    await refreshMissionReadiness(database, teamId, missionId);
  }
  const [updatedMission] = await database.select().from(agentMissions).where(and(
    eq(agentMissions.teamId, teamId), eq(agentMissions.id, missionId),
  )).limit(1);
  const readyTasks = await database.select({ id: agentMissionTasks.id }).from(agentMissionTasks).where(and(
    eq(agentMissionTasks.teamId, teamId), eq(agentMissionTasks.missionId, missionId), inArray(agentMissionTasks.status, ['ready', 'pending', 'running']),
  ));
  if (!updatedMission || ['succeeded', 'failed', 'cancelled', 'blocked'].includes(updatedMission.status)) {
    return { status: 'terminal', missionStatus: updatedMission?.status ?? 'missing' };
  }
  return { status: 'running', completedTasks, failedTasks, readyTasks: readyTasks.length };
}
