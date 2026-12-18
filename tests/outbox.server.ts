import assert from 'node:assert/strict';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { eq } from 'drizzle-orm';
import * as schema from '@/lib/db/schema';
import {
  OUTBOX_MAX_ATTEMPTS,
  backoffMs,
  claimOutboxEvents,
  enqueueOutboxEvent,
  listOutboxEvents,
  markOutboxFailed,
  outboxStats,
  purgeOutbox,
  reclaimExpiredLeases,
  retryOutboxEvent,
} from '@/lib/outbox/service';
import { OutboxPermanentError, dispatchOutbox, handleOutboxEvent, type TemporalBridge } from '@/lib/outbox/dispatcher';
import { OUTBOX_EVENT_SCHEMAS, defaultDedupeKey, parseOutboxPayload, payloadHasPersonalFields } from '@/lib/outbox/events';
import { clearFlagCache, flagEnabled, flagPair, resolveFlagValue, setFlag } from '@/lib/flags';

// Outbox transactionnel : l'événement est écrit avec les données métier, réclamé sans collision, transmis à Temporal
// au plus une fois « logiquement », et jamais perdu par une panne (gate G5/G6). Base réelle (PGlite).
async function base() {
  const client = new PGlite();
  const database = drizzle(client, { schema });
  await migrate(database, { migrationsFolder: './lib/db/migrations' });
  (globalThis as typeof globalThis & { __db?: unknown }).__db = database;
  const [teamA, teamB] = await database.insert(schema.teams).values([{ name: 'Studio A' }, { name: 'Studio B' }]).returning();
  const [leadA] = await database.insert(schema.leads).values({ teamId: teamA!.id, coupleName: 'Camille & Léo', source: 'manuel', weddingDate: '2027-06-12' }).returning();
  const [leadB] = await database.insert(schema.leads).values({ teamId: teamB!.id, coupleName: 'Inès & Sacha', source: 'manuel', weddingDate: '2027-06-12' }).returning();
  return { client, database, teamA: teamA!, teamB: teamB!, leadA: leadA!, leadB: leadB! };
}

function bridge(overrides: Partial<TemporalBridge> = {}) {
  const calls: string[] = [];
  const ok: TemporalBridge = {
    startLead: async (t, l) => { calls.push(`start:${t}:${l}`); return `demande-${l}`; },
    signalLead: async (t, l, s) => { calls.push(`signal:${t}:${l}:${s}`); return `demande-${l}`; },
    validateDraft: async (t, l, c) => { calls.push(`valider:${t}:${l}:${c}`); return `demande-${l}`; },
    startMailbox: async (t, d) => { calls.push(`boite:${t}:${d}`); return `boite-gmail-${d}`; },
    startMission: async (t, m) => { calls.push(`mission:${t}:${m}`); return `aumatly-mission-${t}-${m}`; },
  };
  return { calls, bridge: { ...ok, ...overrides } };
}

test('outbox : contrats, déduplication, ordre par agrégat, bail et lettres mortes (G5)', async (t) => {
  const { client, database, teamA, teamB, leadA, leadB } = await base();
  t.after(async () => { await client.close(); });

  await t.test('contrats : identifiants seulement, clés de déduplication stables', () => {
    assert.throws(() => parseOutboxPayload('lead.created', { leadId: 0 }), /invalide/);
    assert.throws(() => parseOutboxPayload('lead.status_changed', { leadId: 1, from: 'x'.repeat(30), to: 'perdu' }), /invalide/);
    assert.deepEqual(parseOutboxPayload('blocked_date.changed', { day: '2027-06-12', action: 'blocked' }), { day: '2027-06-12', action: 'blocked' });
    assert.throws(() => parseOutboxPayload('blocked_date.changed', { day: '12/06/2027', action: 'blocked' }), /invalide/);
    assert.equal(Object.keys(OUTBOX_EVENT_SCHEMAS).length >= 9, true);
    assert.equal(defaultDedupeKey('lead.created', { type: 'lead', id: 7 }), 'lead.created:lead:7');
    assert.equal(payloadHasPersonalFields({ leadId: 1 }), false);
    assert.equal(payloadHasPersonalFields({ leadId: 1, email: 'a@b.fr' }), true, 'aucune donnée personnelle dans un événement');
  });

  await t.test('la même clé écrite deux fois n’existe qu’une fois ; une autre clé crée une seconde ligne', async () => {
    const first = await enqueueOutboxEvent(database, { teamId: teamA.id, eventType: 'lead.created', payload: { leadId: leadA.id } });
    assert.ok(first);
    const again = await enqueueOutboxEvent(database, { teamId: teamA.id, eventType: 'lead.created', payload: { leadId: leadA.id } });
    assert.equal(again, null, 'dédupliqué');
    // La même clé dans un autre espace est un événement distinct.
    assert.ok(await enqueueOutboxEvent(database, { teamId: teamB.id, eventType: 'lead.created', payload: { leadId: leadB.id } }));
    await assert.rejects(enqueueOutboxEvent(database, { teamId: teamA.id, eventType: 'lead.replied', payload: { leadId: -3 } }), /invalide/);
  });

  await t.test('ordre par agrégat : une réponse n’est jamais devancée par le démarrage de la même demande', async () => {
    await enqueueOutboxEvent(database, { teamId: teamA.id, eventType: 'lead.replied', payload: { leadId: leadA.id } });
    const first = await claimOutboxEvents(database, { limit: 10, workerId: 'w1', now: new Date(Date.now() + 1000) });
    const types = first.map((e) => `${e.eventType}:${e.payload.leadId ?? e.payload.destinationId}`);
    assert.deepEqual(types.sort(), [`lead.created:${leadA.id}`, `lead.created:${leadB.id}`].sort(), 'la réponse attend le démarrage');
    assert.equal((await claimOutboxEvents(database, { limit: 10, workerId: 'w2' })).length, 0, 'rien d’autre n’est réclamable');
    // Un bail expiré est repris ; l’événement suivant du même agrégat reste bloqué jusqu’au bout.
    await database.execute(`update outbox_events set locked_until = now() - interval '1 minute'`);
    assert.equal(await reclaimExpiredLeases(database), 2);
    const second = await claimOutboxEvents(database, { limit: 10, workerId: 'w3' });
    assert.deepEqual(second.map((e) => e.eventType).sort(), ['lead.created', 'lead.created']);
    assert.ok(second.every((e) => e.attempts === 2), 'chaque reprise compte un essai');
  });

  await t.test('un événement futur n’est pas réclamé avant son heure de reprise', async () => {
    const far = new Date(Date.now() + 86_400_000);
    await database.execute(`update outbox_events set status = 'processed'`);
    await enqueueOutboxEvent(database, { teamId: teamA.id, eventType: 'lead.replied', payload: { leadId: leadA.id }, dedupeKey: 'futur', now: far });
    assert.equal((await claimOutboxEvents(database, { limit: 10, now: new Date() })).length, 0);
    assert.equal((await claimOutboxEvents(database, { limit: 10, now: far })).length, 1);
  });

  await t.test('échec : recul exponentiel borné, lettre morte après le maximum, rejeu contrôlé', async () => {
    assert.equal(backoffMs(1), 5_000);
    assert.equal(backoffMs(4), 600_000);
    assert.equal(backoffMs(99), 3_600_000);
    const event = await enqueueOutboxEvent(database, { teamId: teamA.id, eventType: 'mailbox.sync_requested', payload: { destinationId: 3 }, dedupeKey: 'echec' });
    assert.ok(event);
    const [claimed] = await claimOutboxEvents(database, { limit: 1, now: new Date() });
    assert.equal(claimed!.id, event.id);
    const first = await markOutboxFailed(database, event.id, 'Temporal indisponible : connexion refusée');
    assert.equal(first!.status, 'pending');
    assert.ok(first!.nextAttemptAt!.getTime() > Date.now() + 1000);
    await database.update(schema.outboxEvents).set({ attempts: OUTBOX_MAX_ATTEMPTS }).where(eq(schema.outboxEvents.id, event.id));
    const dead = await markOutboxFailed(database, event.id, 'Temporal indisponible encore');
    assert.equal(dead!.status, 'dead');
    assert.equal(dead!.nextAttemptAt, null);
    assert.equal((await claimOutboxEvents(database, { limit: 5 })).length, 0, 'une lettre morte n’est pas reprise seule');
    assert.equal(await retryOutboxEvent(database, event.id, teamB.id), false, 'rejeu impossible depuis un autre espace');
    assert.equal(await retryOutboxEvent(database, event.id, teamA.id), true);
    const [replayed] = await claimOutboxEvents(database, { limit: 1 });
    assert.equal(replayed!.attempts, 1, 'le rejeu repart à zéro');
    await database.update(schema.outboxEvents).set({ status: 'processed', processedAt: new Date(Date.now() - 40 * 86_400_000) }).where(eq(schema.outboxEvents.id, event.id));
    assert.equal(await purgeOutbox(database), 1, 'seuls les événements traités et anciens sont purgés');
    const stats = await outboxStats(database, teamA.id);
    assert.equal(stats.processing + stats.pending >= 1, true, 'le rejeu réclamé compte comme en cours');
  });
});

test('dispatcher : Temporal joignable, indisponible, désactivé, événement mal formé (G5/G8)', async (t) => {
  const { client, database, teamA, teamB, leadA, leadB } = await base();
  t.after(async () => { await client.close(); });
  const status = async (id: number) => (await database.select().from(schema.outboxEvents).where(eq(schema.outboxEvents.id, id)))[0]!;
  // Un échec bloque les événements suivants du même agrégat (ordre garanti) : chaque sous-test part d'une outbox vide.
  const reset = () => database.execute('delete from outbox_events');

  await t.test('Temporal joignable : chaque événement est transmis puis clos', async () => {
    await enqueueOutboxEvent(database, { teamId: teamA.id, eventType: 'lead.created', payload: { leadId: leadA.id } });
    await enqueueOutboxEvent(database, { teamId: teamA.id, eventType: 'lead.replied', payload: { leadId: leadA.id }, dedupeKey: 'r1' });
    await enqueueOutboxEvent(database, { teamId: teamB.id, eventType: 'lead.draft_validated', payload: { leadId: leadB.id, channel: 'mariages' } });
    const fake = bridge();
    // Premier passage : démarrage (A), validation (B). La réponse de A attend le démarrage dans l'ordre de l'agrégat.
    const first = await dispatchOutbox({ database, bridge: fake.bridge, temporalEnabled: true, workerId: 'test' });
    assert.deepEqual({ claimed: first.claimed, processed: first.processed, failed: first.failed }, { claimed: 2, processed: 2, failed: 0 });
    const report = await dispatchOutbox({ database, bridge: fake.bridge, temporalEnabled: true, workerId: 'test' });
    assert.deepEqual({ claimed: report.claimed, processed: report.processed, failed: report.failed }, { claimed: 1, processed: 1, failed: 0 });
    assert.deepEqual(fake.calls.sort(), [`signal:${teamA.id}:${leadA.id}:coupleARepondu`, `start:${teamA.id}:${leadA.id}`, `valider:${teamB.id}:${leadB.id}:mariages`].sort());
    const rows = await listOutboxEvents(database, { status: ['processed'] });
    assert.equal(rows.length, 3);
    assert.ok(rows.every((r) => r.outcome === 'temporal' && r.workflowId && r.lastError === null));
  });

  await t.test('mission créée : l’Outbox démarre le workflow de la même équipe et mission', async () => {
    await reset();
    const [mission] = await database.insert(schema.agentMissions).values({
      teamId: teamA.id, title: 'Mission test', objective: 'Vérifier le routage', idempotencyKey: 'mission-dispatch-test',
    }).returning();
    await enqueueOutboxEvent(database, { teamId: teamA.id, eventType: 'mission.created', payload: { missionId: mission!.id } });
    const fake = bridge();
    const report = await dispatchOutbox({ database, bridge: fake.bridge, temporalEnabled: true, workerId: 'mission-test' });
    assert.deepEqual({ claimed: report.claimed, processed: report.processed, failed: report.failed }, { claimed: 1, processed: 1, failed: 0 });
    assert.deepEqual(fake.calls, [`mission:${teamA.id}:${mission!.id}`]);
    const [row] = await listOutboxEvents(database, { status: ['processed'] });
    assert.equal(row?.workflowId, `aumatly-mission-${teamA.id}-${mission!.id}`);
  });

  await t.test('Temporal indisponible : rien n’est perdu, l’essai est replanifié avec la raison', async () => {
    await reset();
    const [row] = await database.insert(schema.outboxEvents).values({
      teamId: teamA.id, aggregateType: 'lead', aggregateId: leadA.id, eventType: 'lead.sent', payload: { leadId: leadA.id }, dedupeKey: 'sent-1',
    }).returning();
    const failing = bridge({ signalLead: async () => { throw new Error('ECONNREFUSED 127.0.0.1:7233'); } });
    const report = await dispatchOutbox({ database, bridge: failing.bridge, temporalEnabled: true });
    assert.deepEqual({ failed: report.failed, processed: report.processed }, { failed: 1, processed: 0 });
    const after = await status(row!.id);
    assert.equal(after.status, 'pending');
    assert.match(after.lastError ?? '', /ECONNREFUSED/);
    assert.ok(after.nextAttemptAt.getTime() > Date.now(), 'réessai planifié');
    // Aucun client renvoyé = Temporal non configuré : même comportement (réessai, pas de perte).
    const none = bridge({ startLead: async () => null });
    const [row2] = await database.insert(schema.outboxEvents).values({
      teamId: teamB.id, aggregateType: 'lead', aggregateId: leadB.id, eventType: 'lead.created', payload: { leadId: leadB.id }, dedupeKey: 'created-none',
    }).returning();
    const report2 = await dispatchOutbox({ database, bridge: none.bridge, temporalEnabled: true });
    assert.equal(report2.failed, 1);
    assert.equal((await status(row2!.id)).status, 'pending');
  });

  await t.test('désactivé volontairement : clos en « legacy » sans effet (l’ancien chemin reste seul acteur)', async () => {
    await reset();
    const [row] = await database.insert(schema.outboxEvents).values({
      teamId: teamA.id, aggregateType: 'lead', aggregateId: leadA.id, eventType: 'lead.created', payload: { leadId: leadA.id }, dedupeKey: 'legacy-1',
    }).returning();
    const fake = bridge();
    const report = await dispatchOutbox({ database, bridge: fake.bridge, temporalEnabled: false });
    assert.equal(report.skippedLegacy, 1);
    assert.equal(fake.calls.length, 0, 'aucun appel Temporal');
    const after = await status(row!.id);
    assert.equal(after.status, 'processed');
    assert.equal(after.outcome, 'legacy');
  });

  await t.test('événement mal formé ou demande d’un autre espace : clos avec une raison, ne bloque pas les suivants', async () => {
    await reset();
    const [bad] = await database.insert(schema.outboxEvents).values({
      teamId: teamA.id, aggregateType: 'lead', aggregateId: leadA.id, eventType: 'lead.mystere', payload: {}, dedupeKey: 'bad-type',
    }).returning();
    const [foreign] = await database.insert(schema.outboxEvents).values({
      teamId: teamA.id, aggregateType: 'lead', aggregateId: leadB.id, eventType: 'lead.created', payload: { leadId: leadB.id }, dedupeKey: 'foreign',
    }).returning();
    const fake = bridge();
    const report = await dispatchOutbox({ database, bridge: fake.bridge, temporalEnabled: true });
    assert.equal(report.failed, 0);
    assert.equal(fake.calls.length, 0, 'rien ne traverse les espaces');
    const afterBad = await status(bad!.id);
    assert.equal(afterBad.status, 'processed');
    assert.equal(afterBad.outcome, 'none');
    assert.match(afterBad.lastError ?? '', /Type d.événement inconnu/);
    const afterForeign = await status(foreign!.id);
    assert.equal(afterForeign.outcome, 'none');
    assert.match(afterForeign.lastError ?? '', /absente pour l.équipe/);
  });

  await t.test('date bloquée : conflit recalculé sur la seule équipe concernée et signal de contexte émis', async () => {
    await reset();
    await database.insert(schema.blockedDates).values({ teamId: teamA.id, day: '2027-06-12' });
    const [event] = await database.insert(schema.outboxEvents).values({
      teamId: teamA.id, aggregateType: 'blocked_date', aggregateId: 0, eventType: 'blocked_date.changed', payload: { day: '2027-06-12', action: 'blocked' }, dedupeKey: 'bloc-1',
    }).returning();
    const result = await handleOutboxEvent(event!, { database, bridge: bridge().bridge, temporalEnabled: true });
    assert.deepEqual(result, { outcome: 'temporal', workflowId: null });
    const leadRows = await database.select().from(schema.leads);
    const a = leadRows.find((l) => l.id === leadA.id)!;
    const b = leadRows.find((l) => l.id === leadB.id)!;
    assert.equal(a.dateConflict, true);
    assert.equal(b.dateConflict, false, 'la date du studio B n’est pas bloquée');
    const context = await listOutboxEvents(database, { teamId: teamA.id, status: ['pending'] });
    assert.ok(context.some((e) => e.eventType === 'lead.context_changed' && (e.payload as { leadId: number }).leadId === leadA.id));
    assert.ok(new OutboxPermanentError('x') instanceof Error);
  });
});

test('drapeaux : priorité env > espace > plateforme > défaut, paires exclusives (G8)', async (t) => {
  const { client, database, teamA, teamB } = await base();
  t.after(async () => { await client.close(); clearFlagCache(); });

  await t.test('résolution pure', () => {
    assert.equal(resolveFlagValue('memory.enabled', {}, {}), true, 'défaut');
    assert.equal(resolveFlagValue('memory.enabled', { global: false }, {}), false);
    assert.equal(resolveFlagValue('memory.enabled', { global: false, team: true }, {}), true, 'l’espace prime sur la plateforme');
    assert.equal(resolveFlagValue('memory.enabled', { global: true, team: true }, { FEATURE_MEMORY_ENABLED: 'off' }), false, 'la variable d’environnement prime');
    assert.deepEqual(flagPair(true, true), { ancien: true, nouveau: false, conflict: true });
    assert.deepEqual(flagPair(true, false), { ancien: true, nouveau: false, conflict: false });
    assert.deepEqual(flagPair(false, true), { ancien: false, nouveau: true, conflict: false });
  });

  await t.test('lignes en base : désactivation d’un flag pour un espace seulement, cache vidé à l’écriture', async () => {
    clearFlagCache();
    assert.equal(await flagEnabled('crm.workspace', teamA.id, database), true);
    await setFlag({ teamId: teamA.id, key: 'crm.workspace', enabled: false, note: 'essai' }, database);
    assert.equal(await flagEnabled('crm.workspace', teamA.id, database), false);
    assert.equal(await flagEnabled('crm.workspace', teamB.id, database), true, 'l’autre espace n’est pas affecté');
    await setFlag({ teamId: null, key: 'crm.workspace', enabled: false }, database);
    assert.equal(await flagEnabled('crm.workspace', teamB.id, database), false, 'la plateforme s’applique partout');
    await setFlag({ teamId: teamA.id, key: 'crm.workspace', enabled: true }, database);
    assert.equal(await flagEnabled('crm.workspace', teamA.id, database), true, 'l’espace peut réactiver');
    await setFlag({ teamId: null, key: 'crm.workspace', enabled: true }, database);
    clearFlagCache();
  });
});
