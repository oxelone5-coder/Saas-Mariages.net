import 'server-only';

import { flagEnabled } from '@/lib/flags';
import { temporalClient } from './client';
import { TASK_QUEUE } from '@/temporal/shared';

/** Identifiant du planificateur quotidien (entretien : rapports, relances sans workflow, purge). */
export const DAILY_SCHEDULE_ID = 'maintenance-quotidienne';
/** 06:30 UTC = 07:30 (hiver) / 08:30 (été) à Paris : avant le début de journée des prestataires. */
export const DAILY_SCHEDULE = { hour: 6, minute: 30 } as const;

export type ScheduleState = 'created' | 'exists' | 'disabled' | 'unreachable';

/**
 * Crée (une seule fois) le planificateur Temporal de l'entretien quotidien. Flag `temporal.schedules` off ou Temporal
 * injoignable : rien n'est créé (la route cron /api/cron/relances fait l'entretien). Ne lève jamais.
 */
export async function ensureDailySchedule(): Promise<ScheduleState> {
  if (!(await flagEnabled('temporal.schedules'))) return 'disabled';
  const client = await temporalClient().catch(() => null);
  if (!client) return 'unreachable';
  try {
    const { ScheduleOverlapPolicy } = await import('@temporalio/client');
    await client.schedule.create({
      scheduleId: DAILY_SCHEDULE_ID,
      spec: { calendars: [{ hour: DAILY_SCHEDULE.hour, minute: DAILY_SCHEDULE.minute }] },
      action: {
        type: 'startWorkflow',
        workflowType: 'maintenanceWorkflow',
        taskQueue: TASK_QUEUE,
        workflowExecutionTimeout: '30 minutes',
        args: [],
      },
      policies: { overlap: ScheduleOverlapPolicy.SKIP, catchupWindow: '1 day' },
    });
    return 'created';
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    // Déjà créé (relance du worker) : état normal, pas une erreur.
    if (/already exists|AlreadyExists|ScheduleAlreadyRunning/i.test(message) || (error as { cause?: { name?: string } })?.cause?.name === 'ScheduleAlreadyRunning') return 'exists';
    console.error('Planificateur Temporal : création impossible', message);
    return 'unreachable';
  }
}

/** Déclenche l'entretien tout de suite (console d'exploitation, essais). */
export async function runDailyScheduleNow(): Promise<boolean> {
  const client = await temporalClient().catch(() => null);
  if (!client) return false;
  try {
    const handle = client.schedule.getHandle(DAILY_SCHEDULE_ID);
    await handle.trigger();
    return true;
  } catch {
    return false;
  }
}
