/**
 * Dispatcher de l'outbox (Partie V, 5.7) : réclame des événements, les transmet à Temporal, marque le résultat.
 *
 * - Temporal indisponible : l'événement reste en attente avec un délai de reprise (jamais perdu, jamais traité à tort).
 * - Temporal indisponible volontairement (`TEMPORAL_DISABLED=true` ou flag `outbox.dispatch` off) : l'événement est
 *   marqué `legacy` (aucun effet) et le chemin historique reste seul acteur.
 * - Événement invalide ou référence absente (demande supprimée, équipe inconnue) : marqué traité avec une erreur
 *   permanente — un événement mal formé ne bloque pas les suivants, mais il reste visible dans la console.
 *
 * Le dispatcher tourne dans le processus worker (`npm run worker`), dans `npm run demarrer` et dans la route cron
 * `/api/cron/outbox`. Plusieurs dispatchers peuvent tourner en parallèle : `FOR UPDATE SKIP LOCKED` + bail.
 */
import 'server-only';

import { and, eq, sql } from 'drizzle-orm';
import type { PgDatabase } from 'drizzle-orm/pg-core';
import { db } from '@/lib/db/drizzle';
import { blockedDates, leads, type OutboxEvent } from '@/lib/db/schema';
import { flagEnabled } from '@/lib/flags';
import { enqueueOutboxEvent, claimOutboxEvents, markOutboxFailed, markOutboxProcessed, reclaimExpiredLeases } from './service';
import { isOutboxEventType, parseOutboxPayload, type OutboxEventType } from './events';

type Db = PgDatabase<any, any>;

/** Temporal n'a pas pu recevoir l'événement : on réessaie plus tard (pas d'effet métier perdu). */
export class OutboxRetryableError extends Error {}
/** Erreur définitive : inutile de réessayer, l'événement est clos avec la raison visible. */
export class OutboxPermanentError extends Error {}

export type OutboxOutcome = 'temporal' | 'legacy' | 'none';
export type HandleResult = { outcome: OutboxOutcome; workflowId?: string | null };

/** Pont vers Temporal : interface étroite pour que le dispatcher soit testable sans serveur. */
export interface TemporalBridge {
  startLead(teamId: number, leadId: number): Promise<string | null>;
  signalLead(teamId: number, leadId: number, signal: 'coupleARepondu' | 'envoye' | 'nouveauBrouillon' | 'cloturer' | 'miseAJour', args?: unknown[]): Promise<string | null>;
  validateDraft(teamId: number, leadId: number, channel: 'mariages' | 'email'): Promise<string | null>;
  startMailbox(teamId: number, destinationId: number): Promise<string | null>;
  /** Démarrage idempotent du workflow de mission ; optionnel pour les doubles de test historiques. */
  startMission?(teamId: number, missionId: number): Promise<string | null>;
}

let cachedBridge: TemporalBridge | null = null;
/** Pont réel (imports paresseux : le module reste importable sans le SDK Temporal). */
export function defaultTemporalBridge(): TemporalBridge {
  if (cachedBridge) return cachedBridge;
  cachedBridge = {
    async startLead(teamId, leadId) {
      const { startLeadWorkflowHandle } = await import('@/lib/workflows/lead');
      return startLeadWorkflowHandle(teamId, leadId);
    },
    async signalLead(teamId, leadId, signal, args = []) {
      const { signalLeadHandle } = await import('@/lib/workflows/lead');
      return signalLeadHandle(teamId, leadId, signal, args);
    },
    async validateDraft(teamId, leadId, channel) {
      const { signalLeadHandle } = await import('@/lib/workflows/lead');
      return signalLeadHandle(teamId, leadId, 'valider', [channel]);
    },
    async startMailbox(teamId, destinationId) {
      const { temporalClient } = await import('@/lib/workflows/client');
      const client = await temporalClient();
      if (!client) return null;
      const { TASK_QUEUE, mailboxWorkflowId } = await import('@/temporal/shared');
      const handle = await client.workflow.start('mailboxWorkflow', {
        taskQueue: TASK_QUEUE,
        workflowId: mailboxWorkflowId(destinationId),
        args: [teamId, destinationId],
        workflowIdConflictPolicy: 'USE_EXISTING',
      });
      return handle.workflowId;
    },
    async startMission(teamId, missionId) {
      const { temporalClient } = await import('@/lib/workflows/client');
      const client = await temporalClient();
      if (!client) return null;
      const { TASK_QUEUE, missionWorkflowId } = await import('@/temporal/shared');
      const handle = await client.workflow.start('missionWorkflow', {
        taskQueue: TASK_QUEUE,
        workflowId: missionWorkflowId(teamId, missionId),
        args: [teamId, missionId],
        workflowIdConflictPolicy: 'USE_EXISTING',
      });
      return handle.workflowId;
    },
  };
  return cachedBridge;
}

export function resetTemporalBridgeForTests(): void {
  cachedBridge = null;
}

async function assertLeadOfTeam(database: Db, teamId: number, leadId: number): Promise<void> {
  const [row] = await database
    .select({ id: leads.id, teamId: leads.teamId })
    .from(leads)
    .where(and(eq(leads.id, leadId), eq(leads.teamId, teamId)))
    .limit(1);
  if (!row) throw new OutboxPermanentError(`Demande ${leadId} absente pour l'équipe ${teamId}`);
}

/** Signal d'un événement de demande : si Temporal ne répond pas, on lève Retryable. */
async function requireSignal(bridge: TemporalBridge, call: () => Promise<string | null>): Promise<HandleResult> {
  let workflowId: string | null;
  try {
    workflowId = await call();
  } catch (error) {
    throw new OutboxRetryableError(`Temporal indisponible : ${error instanceof Error ? error.message : String(error)}`);
  }
  if (!workflowId) throw new OutboxRetryableError('Temporal indisponible : aucun client');
  return { outcome: 'temporal', workflowId };
}

/**
 * Traite UN événement. Exporté pour les tests unitaires (chaque type d'événement sans serveur).
 * `temporalEnabled=false` simule la désactivation volontaire (flag off ou TEMPORAL_DISABLED).
 */
export async function handleOutboxEvent(
  event: OutboxEvent,
  deps: { database: Db; bridge: TemporalBridge; temporalEnabled: boolean }
): Promise<HandleResult> {
  const { database, bridge, temporalEnabled } = deps;
  if (!isOutboxEventType(event.eventType)) {
    throw new OutboxPermanentError(`Type d'événement inconnu : ${event.eventType}`);
  }
  const type: OutboxEventType = event.eventType;
  const payload = parseOutboxPayload(type, event.payload);
  if (!temporalEnabled) return { outcome: 'legacy' };

  switch (type) {
    case 'lead.created': {
      const { leadId } = payload as { leadId: number };
      await assertLeadOfTeam(database, event.teamId, leadId);
      return requireSignal(bridge, () => bridge.startLead(event.teamId, leadId));
    }
    case 'lead.replied': {
      const { leadId } = payload as { leadId: number };
      await assertLeadOfTeam(database, event.teamId, leadId);
      return requireSignal(bridge, () => bridge.signalLead(event.teamId, leadId, 'coupleARepondu'));
    }
    case 'lead.sent': {
      const { leadId } = payload as { leadId: number };
      await assertLeadOfTeam(database, event.teamId, leadId);
      return requireSignal(bridge, () => bridge.signalLead(event.teamId, leadId, 'envoye'));
    }
    case 'lead.draft_created': {
      const { leadId } = payload as { leadId: number };
      await assertLeadOfTeam(database, event.teamId, leadId);
      return requireSignal(bridge, () => bridge.signalLead(event.teamId, leadId, 'nouveauBrouillon'));
    }
    case 'lead.draft_validated': {
      const { leadId, channel } = payload as { leadId: number; channel: 'mariages' | 'email' };
      await assertLeadOfTeam(database, event.teamId, leadId);
      return requireSignal(bridge, () => bridge.validateDraft(event.teamId, leadId, channel));
    }
    case 'lead.status_changed': {
      const { leadId, to } = payload as { leadId: number; to: string };
      await assertLeadOfTeam(database, event.teamId, leadId);
      if (to === 'gagne' || to === 'perdu') return requireSignal(bridge, () => bridge.signalLead(event.teamId, leadId, 'cloturer'));
      return requireSignal(bridge, () => bridge.signalLead(event.teamId, leadId, 'miseAJour'));
    }
    case 'lead.context_changed': {
      const { leadId } = payload as { leadId: number };
      await assertLeadOfTeam(database, event.teamId, leadId);
      return requireSignal(bridge, () => bridge.signalLead(event.teamId, leadId, 'miseAJour'));
    }
    case 'blocked_date.changed': {
      const { day } = payload as { day: string };
      const stillBlocked = (await database
        .select({ id: blockedDates.id })
        .from(blockedDates)
        .where(and(eq(blockedDates.teamId, event.teamId), eq(blockedDates.day, day)))
        .limit(1)).length > 0;
      const affected = await database
        .update(leads)
        .set({ dateConflict: stillBlocked, updatedAt: new Date() })
        .where(and(eq(leads.teamId, event.teamId), eq(leads.weddingDate, day)))
        .returning({ id: leads.id });
      for (const lead of affected) {
        await enqueueOutboxEvent(database, {
          teamId: event.teamId,
          eventType: 'lead.context_changed',
          payload: { leadId: lead.id, reason: 'blocked_date' },
          dedupeKey: `lead.context_changed:lead:${lead.id}:outbox:${event.id}`,
        });
      }
      return { outcome: 'temporal', workflowId: null };
    }
    case 'mailbox.sync_requested': {
      const { destinationId } = payload as { destinationId: number };
      return requireSignal(bridge, () => bridge.startMailbox(event.teamId, destinationId));
    }
    case 'mission.created':
    case 'mission.status_changed':
    case 'mission.task_ready':
    case 'mission.handoff_proposed':
    case 'mission.handoff_changed': {
      const { missionId } = payload as { missionId: number };
      if (!bridge.startMission) throw new OutboxRetryableError('Le pont Temporal ne sait pas démarrer les missions.');
      return requireSignal(bridge, () => bridge.startMission!(event.teamId, missionId));
    }
    default: {
      const never: never = type;
      throw new OutboxPermanentError(`Type non traité : ${String(never)}`);
    }
  }
}

export type DispatchReport = { reclaimed: number; claimed: number; processed: number; failed: number; dead: number; skippedLegacy: number };

export type DispatchOptions = {
  database?: Db;
  bridge?: TemporalBridge;
  limit?: number;
  workerId?: string;
  now?: Date;
  /** Force la désactivation volontaire (tests). Par défaut : flag `outbox.dispatch` + TEMPORAL_DISABLED. */
  temporalEnabled?: boolean;
};

async function temporalVolontairementActif(env: Record<string, string | undefined>): Promise<boolean> {
  if (env.TEMPORAL_DISABLED === 'true') return false;
  return flagEnabled('outbox.dispatch');
}

/** Traite un lot. Ne lève jamais : chaque échec est enregistré sur l'événement. */
export async function dispatchOutbox(options: DispatchOptions = {}): Promise<DispatchReport> {
  const database = options.database ?? db;
  const now = options.now ?? new Date();
  const reclaimed = await reclaimExpiredLeases(database, now);
  const temporalEnabled = options.temporalEnabled ?? (await temporalVolontairementActif(process.env));
  const events = await claimOutboxEvents(database, { limit: options.limit, workerId: options.workerId, now });
  const bridge = options.bridge ?? defaultTemporalBridge();
  const report: DispatchReport = { reclaimed, claimed: events.length, processed: 0, failed: 0, dead: 0, skippedLegacy: 0 };
  for (const event of events) {
    try {
      const result = await handleOutboxEvent(event, { database, bridge, temporalEnabled });
      await markOutboxProcessed(database, event.id, result.outcome, result.workflowId ?? null, now);
      report.processed++;
      if (result.outcome === 'legacy') report.skippedLegacy++;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (error instanceof OutboxPermanentError) {
        await markOutboxProcessed(database, event.id, 'none', null, now);
        await database.execute(sql`update outbox_events set last_error = ${message.slice(0, 500)} where id = ${event.id}`);
        report.processed++;
        continue;
      }
      const result = await markOutboxFailed(database, event.id, message, now);
      report.failed++;
      if (result?.status === 'dead') report.dead++;
    }
  }
  return report;
}

/** Boucle du processus worker : dispatche toutes les `intervalMs` tant que `signal` n'est pas arrêté. */
export function startOutboxLoop(intervalMs = 2000, onReport?: (report: DispatchReport) => void): { stop: () => Promise<void> } {
  let stopped = false;
  let running = false;
  const timer = setInterval(async () => {
    if (stopped || running) return;
    running = true;
    try {
      const report = await dispatchOutbox({ workerId: `worker-${process.pid}` });
      if ((report.processed || report.failed) && onReport) onReport(report);
    } catch (error) {
      console.error('Outbox : dispatch impossible', error instanceof Error ? error.message : error);
    } finally {
      running = false;
    }
  }, intervalMs);
  timer.unref?.();
  return {
    stop: async () => {
      stopped = true;
      clearInterval(timer);
      // Laisse le lot en cours se terminer (les baux expirés sont repris au démarrage suivant).
      const end = Date.now() + 5000;
      while (running && Date.now() < end) await new Promise((r) => setTimeout(r, 50));
    },
  };
}
