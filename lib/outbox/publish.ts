import 'server-only';

import { randomUUID } from 'node:crypto';
import type { PgDatabase } from 'drizzle-orm/pg-core';
import { enqueueOutboxEvent } from './service';

type Db = PgDatabase<any, any>;

/**
 * Un jour vient d'être bloqué ou libéré : événement d'outbox (le dispatcher recalcule les conflits et signale chaque
 * demande concernée à son workflow). Clé unique par changement : deux changements du même jour ne se dédupliquent pas
 * entre eux. À appeler DANS la transaction qui écrit la date bloquée.
 */
export async function publishBlockedDateChange(database: Db, teamId: number, day: string, action: 'blocked' | 'released') {
  return enqueueOutboxEvent(database, {
    teamId, eventType: 'blocked_date.changed', payload: { day, action },
    dedupeKey: `blocked_date.changed:${day}:${action}:${randomUUID().slice(0, 8)}`,
  });
}

/** Contexte modifié (profil, préférences) : le workflow relit l'état au prochain tour. */
export async function publishLeadContextChange(database: Db, teamId: number, leadId: number, reason: 'blocked_date' | 'profile' | 'preferences' | 'manual') {
  return enqueueOutboxEvent(database, {
    teamId, eventType: 'lead.context_changed', payload: { leadId, reason },
    dedupeKey: `lead.context_changed:lead:${leadId}:${reason}:${randomUUID().slice(0, 8)}`,
  });
}
