import 'server-only';

import { and, eq, inArray } from 'drizzle-orm';
import type { PgDatabase } from 'drizzle-orm/pg-core';
import { agentMissionTasks, agentMissions } from '@/lib/db/schema';

type Db = PgDatabase<any, any>;

export type MissionExecutionResult =
  | { status: 'blocked'; blockedTasks: number; reason: 'no_registered_task_handler' }
  | { status: 'terminal'; missionStatus: string }
  | { status: 'not_found' };

/**
 * Fail-closed adapter for mission execution. No production task handlers are registered yet,
 * so ready/pending tasks are persisted as blocked rather than reported as successful.
 */
export async function blockMissionWithoutTaskHandlers(
  database: Db,
  teamId: number,
  missionId: number,
): Promise<MissionExecutionResult> {
  return database.transaction(async (tx) => {
    const [mission] = await tx.select().from(agentMissions)
      .where(and(eq(agentMissions.teamId, teamId), eq(agentMissions.id, missionId)))
      .limit(1);
    if (!mission) return { status: 'not_found' };
    if (['succeeded', 'failed', 'cancelled'].includes(mission.status)) {
      return { status: 'terminal', missionStatus: mission.status };
    }

    const changedTasks = await tx.update(agentMissionTasks).set({
      status: 'blocked',
      error: 'Aucun handler métier de production n’est enregistré pour cette tâche.',
      finishedAt: new Date(),
      updatedAt: new Date(),
    }).where(and(
      eq(agentMissionTasks.teamId, teamId),
      eq(agentMissionTasks.missionId, missionId),
      inArray(agentMissionTasks.status, ['pending', 'ready']),
    )).returning({ id: agentMissionTasks.id });

    await tx.update(agentMissions).set({
      status: 'blocked',
      updatedAt: new Date(),
    }).where(and(
      eq(agentMissions.teamId, teamId),
      eq(agentMissions.id, missionId),
      inArray(agentMissions.status, ['planned', 'running', 'paused', 'blocked']),
    ));

    return {
      status: 'blocked',
      blockedTasks: changedTasks.length,
      reason: 'no_registered_task_handler',
    };
  });
}
