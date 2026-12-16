/**
 * Outbox transactionnel (Partie V, 5.7 ; gate G5/G6).
 *
 * Principe : la transaction métier écrit ses données ET l'événement dans la même transaction. Un dispatcher réclame
 * les événements avec `FOR UPDATE SKIP LOCKED`, les transmet à Temporal, puis les marque traités. Une panne entre
 * l'écriture et la transmission ne perd donc jamais l'événement ; un événement transmis deux fois est sans effet
 * (démarrage idempotent par identifiant de workflow, signal idempotent par contrat).
 *
 * Ordre : les événements d'un même agrégat (teamId, aggregateType, aggregateId) sont traités dans l'ordre d'insertion.
 * Un événement d'un agrégat n'est réclamé que si aucun événement antérieur de cet agrégat n'attend.
 */
import 'server-only';

import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import type { PgDatabase } from 'drizzle-orm/pg-core';
import { db } from '@/lib/db/drizzle';
import { outboxEvents, type OutboxEvent, type OutboxStatus } from '@/lib/db/schema';
import { scrubPersonalData } from '@/lib/error-log';
import {
  aggregateOf,
  defaultDedupeKey,
  parseOutboxPayload,
  type OutboxEventType,
  type OutboxPayloads,
} from './events';

type Db = PgDatabase<any, any>;

/** Durée d'un bail de traitement : un dispatcher mort laisse reprendre son événement après ce délai. */
export const OUTBOX_LEASE_MS = 2 * 60 * 1000;
/** Nombre d'essais avant la lettre morte (visible dans la console d'exploitation, rejouable). */
export const OUTBOX_MAX_ATTEMPTS = 12;
/** Rétention des événements traités (purge par la maintenance). */
export const OUTBOX_RETENTION_DAYS = 30;

/** Délai de reprise selon le nombre d'essais déjà faits (exponentiel borné à 1 h). */
export function backoffMs(attempts: number): number {
  const steps = [5_000, 30_000, 120_000, 600_000, 1_800_000, 3_600_000];
  return steps[Math.min(Math.max(attempts - 1, 0), steps.length - 1)]!;
}

/** Normalise le résultat d'un `execute` Drizzle (postgres-js : tableau ; PGlite : { rows }). */
function rowsOf<T>(result: unknown): T[] {
  if (Array.isArray(result)) return result as T[];
  const maybe = result as { rows?: T[] } | null;
  return Array.isArray(maybe?.rows) ? maybe!.rows : [];
}

/** Ligne brute (SQL `returning e.*`) → événement typé : le dispatcher lit les champs camelCase de Drizzle. */
type RawOutboxRow = {
  id: number; team_id: number; aggregate_type: string; aggregate_id: number; event_type: string; payload: Record<string, unknown>;
  dedupe_key: string; status: OutboxStatus; attempts: number; max_attempts: number; next_attempt_at: string | Date;
  locked_by: string | null; locked_until: string | Date | null; last_error: string | null; workflow_id: string | null;
  outcome: 'temporal' | 'legacy' | 'none' | null; processed_at: string | Date | null; created_at: string | Date;
};
const asDate = (value: string | Date | null): Date | null => (value === null ? null : new Date(value));
export function rowToOutboxEvent(row: RawOutboxRow): OutboxEvent {
  return {
    id: row.id, teamId: row.team_id, aggregateType: row.aggregate_type, aggregateId: row.aggregate_id, eventType: row.event_type,
    payload: row.payload ?? {}, dedupeKey: row.dedupe_key, status: row.status, attempts: row.attempts, maxAttempts: row.max_attempts,
    nextAttemptAt: new Date(row.next_attempt_at), lockedBy: row.locked_by, lockedUntil: asDate(row.locked_until), lastError: row.last_error,
    workflowId: row.workflow_id, outcome: row.outcome, processedAt: asDate(row.processed_at), createdAt: new Date(row.created_at),
  };
}

export type EnqueueInput<T extends OutboxEventType> = {
  teamId: number;
  eventType: T;
  payload: OutboxPayloads[T];
  /** Clé stable : par défaut `<type>:<agrégat>:<id>`. Deux écritures du même événement logique = une seule ligne. */
  dedupeKey?: string;
  now?: Date;
};

/**
 * Écrit un événement dans l'outbox. À appeler DANS la transaction métier (`tx`) pour que données et événement
 * soient validés ensemble. Renvoie la ligne créée, ou `null` si la même clé existait déjà (idempotence).
 */
export async function enqueueOutboxEvent<T extends OutboxEventType>(database: Db, input: EnqueueInput<T>): Promise<OutboxEvent | null> {
  const payload = parseOutboxPayload(input.eventType, input.payload) as Record<string, unknown>;
  const aggregate = aggregateOf(input.eventType, payload as OutboxPayloads[OutboxEventType]);
  const dedupeKey = input.dedupeKey ?? defaultDedupeKey(input.eventType, aggregate);
  const [row] = await database
    .insert(outboxEvents)
    .values({
      teamId: input.teamId,
      aggregateType: aggregate.type,
      aggregateId: aggregate.id,
      eventType: input.eventType,
      payload,
      dedupeKey: dedupeKey.slice(0, 160),
      status: 'pending',
      maxAttempts: OUTBOX_MAX_ATTEMPTS,
      nextAttemptAt: input.now ?? new Date(),
    })
    .onConflictDoNothing({ target: [outboxEvents.teamId, outboxEvents.dedupeKey] })
    .returning();
  return row ?? null;
}

/** Reprend les baux expirés (dispatcher arrêté pendant un traitement) : l'événement redevient réclamable. */
export async function reclaimExpiredLeases(database: Db = db, now = new Date()): Promise<number> {
  const result = await database
    .update(outboxEvents)
    .set({ status: 'pending', lockedBy: null, lockedUntil: null })
    .where(and(eq(outboxEvents.status, 'processing'), sql`${outboxEvents.lockedUntil} < ${now}`))
    .returning({ id: outboxEvents.id });
  return result.length;
}

/**
 * Réclame jusqu'à `limit` événements prêts, dans l'ordre d'insertion, sans bloquer ceux d'autres dispatchers
 * (`FOR UPDATE SKIP LOCKED`) ni devancer un événement antérieur du même agrégat encore en attente.
 */
export async function claimOutboxEvents(
  database: Db = db,
  options: { limit?: number; workerId?: string; now?: Date; leaseMs?: number } = {}
): Promise<OutboxEvent[]> {
  const limit = Math.max(1, Math.min(options.limit ?? 20, 200));
  const workerId = options.workerId ?? `dispatcher-${process.pid}`;
  const now = options.now ?? new Date();
  const leaseUntil = new Date(now.getTime() + (options.leaseMs ?? OUTBOX_LEASE_MS));
  const result = await database.execute(sql`
    with due as (
      select o.id from outbox_events o
      where o.status = 'pending'
        and o.next_attempt_at <= ${now}
        and not exists (
          select 1 from outbox_events p
          where p.team_id = o.team_id
            and p.aggregate_type = o.aggregate_type
            and p.aggregate_id = o.aggregate_id
            and p.id < o.id
            and p.status in ('pending', 'processing')
        )
      order by o.id
      limit ${limit}
      for update of o skip locked
    )
    update outbox_events e
    set status = 'processing', attempts = e.attempts + 1, locked_by = ${workerId}, locked_until = ${leaseUntil}
    from due where e.id = due.id
    returning e.*;
  `);
  return rowsOf<RawOutboxRow>(result).map(rowToOutboxEvent);
}

/** Événement transmis : marqué traité avec la trace de ce qui a été fait. */
export async function markOutboxProcessed(
  database: Db = db,
  id: number,
  outcome: 'temporal' | 'legacy' | 'none',
  workflowId?: string | null,
  now = new Date()
): Promise<void> {
  await database
    .update(outboxEvents)
    .set({ status: 'processed', processedAt: now, lockedBy: null, lockedUntil: null, lastError: null, outcome, workflowId: workflowId ?? null })
    .where(eq(outboxEvents.id, id));
}

export type FailResult = { status: OutboxStatus; attempts: number; nextAttemptAt: Date | null };

/** Échec : nouvelle tentative planifiée avec recul exponentiel, ou lettre morte après le maximum d'essais. */
export async function markOutboxFailed(database: Db = db, id: number, error: string, now = new Date()): Promise<FailResult | null> {
  const [event] = await database.select().from(outboxEvents).where(eq(outboxEvents.id, id)).limit(1);
  if (!event) return null;
  const attempts = event.attempts;
  const dead = attempts >= event.maxAttempts;
  const nextAttemptAt = dead ? null : new Date(now.getTime() + backoffMs(attempts));
  const status: OutboxStatus = dead ? 'dead' : 'pending';
  await database
    .update(outboxEvents)
    .set({ status, lockedBy: null, lockedUntil: null, lastError: scrubPersonalData(error).slice(0, 2000), nextAttemptAt: nextAttemptAt ?? now })
    .where(eq(outboxEvents.id, id));
  return { status, attempts, nextAttemptAt };
}

/** Rejoue un événement en lettre morte (console d'exploitation). Toujours filtré par équipe quand fourni. */
export async function retryOutboxEvent(database: Db = db, id: number, teamId?: number, now = new Date()): Promise<boolean> {
  const where = teamId === undefined ? eq(outboxEvents.id, id) : and(eq(outboxEvents.id, id), eq(outboxEvents.teamId, teamId));
  const result = await database
    .update(outboxEvents)
    .set({ status: 'pending', attempts: 0, nextAttemptAt: now, lastError: null, lockedBy: null, lockedUntil: null })
    .where(where)
    .returning({ id: outboxEvents.id });
  return result.length > 0;
}

/** Liste pour la console d'exploitation (filtre équipe obligatoire hors administration globale). */
export async function listOutboxEvents(
  database: Db = db,
  options: { teamId?: number; status?: OutboxStatus[]; limit?: number } = {}
): Promise<OutboxEvent[]> {
  const filters = [] as ReturnType<typeof eq>[];
  if (options.teamId !== undefined) filters.push(eq(outboxEvents.teamId, options.teamId));
  if (options.status?.length) filters.push(inArray(outboxEvents.status, options.status));
  const where = filters.length ? and(...filters) : undefined;
  return database.select().from(outboxEvents).where(where).orderBy(desc(outboxEvents.id)).limit(Math.min(options.limit ?? 100, 500));
}

export type OutboxStats = { pending: number; processing: number; processed: number; failed: number; dead: number; oldestPendingAt: Date | null; lastProcessedAt: Date | null };

export async function outboxStats(database: Db = db, teamId?: number): Promise<OutboxStats> {
  const where = teamId === undefined ? sql`true` : sql`team_id = ${teamId}`;
  const result = await database.execute(sql`
    select status, count(*)::int as n, min(created_at) filter (where status = 'pending') as oldest_pending,
           max(processed_at) as last_processed
    from outbox_events where ${where} group by status
  `);
  const stats: OutboxStats = { pending: 0, processing: 0, processed: 0, failed: 0, dead: 0, oldestPendingAt: null, lastProcessedAt: null };
  for (const row of rowsOf<{ status: OutboxStatus; n: number; oldest_pending: string | Date | null; last_processed: string | Date | null }>(result)) {
    stats[row.status] = Number(row.n);
    if (row.oldest_pending) stats.oldestPendingAt = new Date(row.oldest_pending);
    if (row.last_processed) stats.lastProcessedAt = new Date(row.last_processed);
  }
  return stats;
}

/** Purge de rétention : seuls les événements traités et anciens sont supprimés. Jamais un événement en attente ou mort. */
export async function purgeOutbox(database: Db = db, olderThanDays = OUTBOX_RETENTION_DAYS, now = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - olderThanDays * 86_400_000);
  const result = await database
    .delete(outboxEvents)
    .where(and(eq(outboxEvents.status, 'processed'), sql`${outboxEvents.processedAt} < ${cutoff}`))
    .returning({ id: outboxEvents.id });
  return result.length;
}

/** Événements morts ou bloqués : détection des événements « coincés » (jamais un événement oublié). */
export async function stuckOutboxEvents(database: Db = db, olderThanMs = 60 * 60 * 1000, now = new Date()): Promise<OutboxEvent[]> {
  const cutoff = new Date(now.getTime() - olderThanMs);
  return database
    .select()
    .from(outboxEvents)
    .where(and(inArray(outboxEvents.status, ['pending', 'processing']), sql`${outboxEvents.createdAt} < ${cutoff}`, sql`${outboxEvents.attempts} >= 3`))
    .orderBy(asc(outboxEvents.id))
    .limit(50);
}

/** Petit utilitaire d'écriture dans une transaction : `await tx.insert(...)` depuis le service métier. */
export async function inTransaction<T>(database: Db = db, run: (tx: Db) => Promise<T>): Promise<T> {
  return database.transaction(async (tx) => run(tx as unknown as Db)) as Promise<T>;
}

