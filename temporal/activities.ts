/**
 * Activités Temporal : les seuls endroits où les workflows touchent au monde (base, Gmail, IA, navigateur).
 * Temporal les réessaie selon la politique du workflow ; elles sont idempotentes (clés uniques en base).
 */
import { db } from '@/lib/db/drizzle';
import { liveSyncDeps } from '@/lib/mailbox/run';
import { syncMailbox } from '@/lib/mailbox/sync';
import { blockMissionWithoutTaskHandlers } from '@/lib/missions/execution';
import type { MailboxSyncResult } from './shared';

export async function syncMailboxActivity(teamId: number, destinationId: number): Promise<MailboxSyncResult> {
  const stats = await syncMailbox(db as never, teamId, destinationId, liveSyncDeps());
  // La raison (étape, contrainte refusée, connexion coupée…) figure dans le journal du worker et dans Temporal.
  if (stats.status === 'erreur') throw new Error(`Synchronisation Gmail en échec (${stats.error ?? 'raison inconnue'}) : nouvel essai programmé.`);
  return { status: stats.status, read: stats.read, leads: stats.leads, initialScanPending: stats.initialScanPending };
}

// ── Cycle de vie d'une demande ──────────────────────────────────────────────────────────────
export { leadSnapshot, notifyLead, prepareLeadDraft, remindPro, sendLeadDraft } from '@/lib/leads/workflow-ops';

// ── Entretien quotidien (rapports, relances sans workflow, purge d'outbox) ────────────────
export { runDailyMaintenance as dailyMaintenanceActivity } from '@/lib/leads/maintenance';

// ── Mission Engine : marque explicitement les missions sans handler métier ───────────────
export async function runMissionActivity(teamId: number, missionId: number) {
  return blockMissionWithoutTaskHandlers(db as never, teamId, missionId);
}
