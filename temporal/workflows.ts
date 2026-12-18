/**
 * Workflows Temporal d'Aumatly. Code déterministe uniquement : aucun appel réseau, aucune base, aucune IA ici.
 * Tout effet passe par une activité (temporal/activities.ts), rejouée et réessayée par Temporal.
 */
import { condition, continueAsNew, defineQuery, defineSignal, proxyActivities, setHandler } from '@temporalio/workflow';
import type * as activities from './activities';
import type { MailboxSyncResult } from './shared';

const { syncMailboxActivity } = proxyActivities<typeof activities>({
  startToCloseTimeout: '5 minutes',
  retry: { initialInterval: '30 seconds', backoffCoefficient: 2, maximumInterval: '10 minutes', maximumAttempts: 5 },
});

export const syncNowSignal = defineSignal('synchroniserMaintenant');
export const lastSyncQuery = defineQuery<MailboxSyncResult | null>('derniereSynchro');

/**
 * Boîte Gmail d'un prestataire : trie les nouveaux e-mails toutes les 2 minutes, tant que Google l'autorise.
 * S'arrête si l'accès est retiré (le pro reconnecte → un nouveau workflow démarre).
 */
export async function mailboxWorkflow(teamId: number, destinationId: number, intervalMinutes = 2): Promise<MailboxSyncResult | null> {
  let wake = false;
  let last: MailboxSyncResult | null = null;
  setHandler(syncNowSignal, () => { wake = true; });
  setHandler(lastSyncQuery, () => last);
  for (let round = 0; round < 200; round++) {
    wake = false;
    try {
      last = await syncMailboxActivity(teamId, destinationId);
    } catch {
      // Gmail ou la base indisponibles après plusieurs essais : on réessaie au tour suivant, sans arrêter le tri.
      last = { status: 'erreur', read: 0, leads: 0, initialScanPending: false };
    }
    if (last.status === 'a_reconnecter' || last.status === 'non_connecte') return last;
    if (last.initialScanPending) continue;
    await condition(() => wake, `${intervalMinutes} minutes`);
  }
  // Historique borné : on repart sur un workflow neuf, même identifiant.
  return continueAsNew<typeof mailboxWorkflow>(teamId, destinationId, intervalMinutes);
}

const maintenanceActivities = proxyActivities<typeof activities>({
  startToCloseTimeout: '10 minutes',
  retry: { initialInterval: '1 minute', maximumInterval: '30 minutes', maximumAttempts: 5 },
});

export type MaintenanceResult = Awaited<ReturnType<typeof activities.dailyMaintenanceActivity>>;

/** Entretien quotidien planifié (rapports, relances sans workflow, purge d'outbox). Idempotent pour un même jour. */
export async function maintenanceWorkflow(): Promise<MaintenanceResult> {
  return maintenanceActivities.dailyMaintenanceActivity();
}

const missionActivities = proxyActivities<typeof activities>({
  startToCloseTimeout: '2 minutes',
  retry: { initialInterval: '5 seconds', backoffCoefficient: 2, maximumInterval: '1 minute', maximumAttempts: 5 },
});

export type MissionWorkflowResult = Awaited<ReturnType<typeof activities.runMissionActivity>>;

/** Exécute les lots disponibles et laisse Temporal réveiller les tâches à reprise différée. */
export async function missionWorkflow(teamId: number, missionId: number): Promise<MissionWorkflowResult> {
  for (let round = 0; round < 100; round++) {
    const result = await missionActivities.runMissionActivity(teamId, missionId);
    if (result.status !== 'running') return result;
    // La readiness est durable en base ; le timer évite une boucle active et relit les dépendances/reprises.
    await condition(() => false, '30 seconds');
  }
  return continueAsNew<typeof missionWorkflow>(teamId, missionId);
}

export { leadLifecycleWorkflow } from './lead-workflow';
