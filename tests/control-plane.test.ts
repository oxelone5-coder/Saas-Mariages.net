/**
 * Plan de contrôle sur une vraie base (PGlite en mémoire, migrations réelles du dépôt) :
 * trace, plafonds, arrêt d'urgence, idempotence, escalade, isolation entre prestataires.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { and, eq } from 'drizzle-orm';
import * as schema from '../lib/db/schema';
import { drizzleControlStore } from '../lib/control/store';
import { draftWithControl } from '../lib/control/draft-agent';
import { costCents, currentPolicy, policyFor, runAgent } from '../lib/control/runner';
import type { DraftResult } from '../lib/ai/draft';

async function setup() {
  const db = drizzle(new PGlite(), { schema });
  await migrate(db, { migrationsFolder: './lib/db/migrations' });
  const [a] = await db.insert(schema.teams).values({ name: 'Studio A' }).returning();
  const [b] = await db.insert(schema.teams).values({ name: 'Studio B' }).returning();
  return { db, store: drizzleControlStore(db as never), teamA: a!.id, teamB: b!.id };
}

const profile = { pricing: 'Journée 1500 €', offers: null };
const okDraft = (body: string): DraftResult => ({
  ok: true,
  draft: { subject: 'Votre demande', body, checks: [], plan: ['Remercier'] },
  usage: { provider: 'anthropic', model: 'test', inputTokens: 1000, outputTokens: 500 },
});

test('une rédaction réussie laisse une trace complète', async () => {
  const { db, store, teamA } = await setup();
  const result = await draftWithControl(store, {
    teamId: teamA, lead: { id: 1, status: 'nouveau', weddingDate: '2027-06-12' }, profile, mode: 'reponse',
    dateBlocked: false, idempotencyKey: 'k1',
  }, async () => okDraft('Merci 😊, la journée est à 1500 €.'));
  assert.equal(result.ok, true);
  assert.equal(result.ok && result.draft.body, 'Merci, la journée est à 1500 €.');
  assert.equal(result.ok && result.draft.checks.length, 0);

  const [run] = await db.select().from(schema.agentRuns);
  assert.equal(run!.status, 'succeeded');
  assert.equal(run!.tokens, 1500);
  assert.equal(run!.trigger, 'draft.reponse');
  const steps = await db.select().from(schema.agentSteps).where(eq(schema.agentSteps.runId, run!.id));
  assert.deepEqual(steps.map((s) => s.type).sort(), ['decision', 'guardrail_check', 'guardrail_check', 'llm_call']);
  const violations = await db.select().from(schema.constitutionViolations);
  assert.equal(violations.length, 1);
  assert.equal(violations[0]!.actionTaken, 'corrected');
});

test('idempotence : la même clé ne rappelle jamais l’IA', async () => {
  const { store, teamA, teamB } = await setup();
  let calls = 0;
  const generate = async () => { calls++; return okDraft('Bonjour.'); };
  const args = { lead: { id: 7, status: 'nouveau', weddingDate: '2027-06-12' }, profile, mode: 'reponse' as const, dateBlocked: false, idempotencyKey: 'auto:reponse:lead:7' };
  assert.equal((await draftWithControl(store, { ...args, teamId: teamA }, generate)).ok, true);
  const second = await draftWithControl(store, { ...args, teamId: teamA }, generate);
  assert.equal(second.ok === false && second.code, 'duplicate');
  // Isolation : la clé d'un prestataire n'empêche pas celle d'un autre.
  assert.equal((await draftWithControl(store, { ...args, teamId: teamB }, generate)).ok, true);
  assert.equal(calls, 2);
});

test('relance sur demande perdue : bloquée avant tout appel IA, et journalisée', async () => {
  const { db, store, teamA } = await setup();
  let calls = 0;
  const result = await draftWithControl(store, {
    teamId: teamA, lead: { id: 3, status: 'perdu' }, profile, mode: 'relance', dateBlocked: false, idempotencyKey: 'r1',
  }, async () => { calls++; return okDraft('x'); });
  assert.equal(result.ok === false && result.code, 'refused_by_rule');
  assert.equal(calls, 0);
  const [violation] = await db.select().from(schema.constitutionViolations);
  assert.equal(violation!.ruleId, 'ARTICLE 5');
  assert.equal(violation!.actionTaken, 'blocked');
});

test('couple mécontent : escalade créée, envoi automatique impossible', async () => {
  const { db, store, teamA } = await setup();
  const result = await draftWithControl(store, {
    teamId: teamA, lead: { id: 9, status: 'repondu' }, profile, mode: 'reponse', dateBlocked: false,
    lastReceived: 'Nous sommes très déçus, nous demandons un remboursement.', idempotencyKey: 'e1',
  }, async () => okDraft('Bonjour, je comprends votre réaction.'));
  assert.equal(result.ok && result.escalated, true);
  assert.equal(result.ok && result.draft.checks.length > 0, true);
  const [escalation] = await db.select().from(schema.escalations);
  assert.equal(escalation!.reasonCode, 'client_mecontent');
  assert.equal(escalation!.teamId, teamA);
  assert.equal(escalation!.entityId, 9);
  const [run] = await db.select().from(schema.agentRuns);
  assert.equal(run!.status, 'escalated');
});

test('plafond d’appels : l’action est reportée, jamais forcée', async () => {
  const { db, store, teamA, teamB } = await setup();
  await db.update(schema.runtimeProfiles).set({ dailyCallCap: 2 }).where(eq(schema.runtimeProfiles.name, 'prudent'));
  const args = (key: string, teamId: number) => ({ teamId, lead: { id: 1, status: 'nouveau' }, profile, mode: 'reponse' as const, dateBlocked: false, idempotencyKey: key });
  const generate = async () => okDraft('Bonjour.');
  assert.equal((await draftWithControl(store, args('a', teamA), generate)).ok, true);
  assert.equal((await draftWithControl(store, args('b', teamA), generate)).ok, true);
  const third = await draftWithControl(store, args('c', teamA), generate);
  assert.equal(third.ok === false && third.code, 'blocked');
  assert.match(third.ok === false ? third.error : '', /reportée/);
  // Le plafond est compté par prestataire.
  assert.equal((await draftWithControl(store, args('d', teamB), generate)).ok, true);
  // Le lendemain, le compteur repart.
  assert.equal((await draftWithControl(store, { ...args('e', teamA), now: new Date(Date.now() + 86_400_000) }, generate)).ok, true);
});

test('budget en centimes : bloque quand le coût connu dépasse le plafond', async () => {
  const { db, store, teamA } = await setup();
  const env = { ANTHROPIC_PRICE_INPUT_CENTS_PER_MTOK: '500', ANTHROPIC_PRICE_OUTPUT_CENTS_PER_MTOK: '2500' };
  assert.equal(costCents({ provider: 'anthropic', model: 'm', inputTokens: 1000, outputTokens: 500 }, env), 2);
  assert.equal(costCents({ provider: 'ollama', model: 'm', inputTokens: 1e6, outputTokens: 1e6 }, env), 0);
  assert.equal(costCents({ provider: 'anthropic', model: 'm', inputTokens: 1e6, outputTokens: 1e6 }, {}), 0);
  await db.update(schema.runtimeProfiles).set({ dailyBudgetCents: 3 }).where(eq(schema.runtimeProfiles.name, 'prudent'));
  const args = (key: string) => ({ teamId: teamA, lead: { id: 1, status: 'nouveau', weddingDate: '2027-06-12' }, profile, mode: 'reponse' as const, dateBlocked: false, idempotencyKey: key, env });
  const generate = async () => okDraft('Bonjour.');
  assert.equal((await draftWithControl(store, args('1'), generate)).ok, true); // 2 centimes
  assert.equal((await draftWithControl(store, args('2'), generate)).ok, true); // 4 centimes, plafond franchi
  const third = await draftWithControl(store, args('3'), generate);
  assert.equal(third.ok === false && third.code, 'blocked');
  const [budget] = await db.select().from(schema.agentBudget).where(and(eq(schema.agentBudget.teamId, teamA)));
  assert.equal(budget!.spentCents, 4);
});

test('arrêt d’urgence : par agent ou global', async () => {
  const { db, store, teamA } = await setup();
  const exec = async () => 'fait';
  const base = { agent: 'redaction' as const, teamId: teamA, trigger: 't' };
  assert.deepEqual(await runAgent(store, { ...base, idempotencyKey: 'g', env: { AGENTS_DISABLED: 'true' } }, exec), { status: 'blocked', reason: 'disabled' });
  assert.equal((await runAgent(store, { ...base, idempotencyKey: 'ok', env: {} }, exec)).status, 'succeeded');
  await db.update(schema.agents).set({ killSwitch: true }).where(eq(schema.agents.name, 'redaction'));
  assert.deepEqual(await runAgent(store, { ...base, idempotencyKey: 'k', env: {} }, exec), { status: 'blocked', reason: 'kill_switch' });
  assert.equal((await db.select().from(schema.agentRuns)).length, 1);
});

test('currentPolicy ferme les applications quand tri est en pause, désactivé ou sous kill switch', async () => {
  const { db, store } = await setup();
  const original = process.env.AGENTS_DISABLED;
  try {
    assert.equal((await currentPolicy(store, 'tri')).canRun, true);
    await db.update(schema.agents).set({ status: 'paused' }).where(eq(schema.agents.name, 'tri'));
    assert.equal((await currentPolicy(store, 'tri')).canRun, false);
    await db.update(schema.agents).set({ status: 'active', killSwitch: true }).where(eq(schema.agents.name, 'tri'));
    assert.equal((await currentPolicy(store, 'tri')).canRun, false);
    await db.update(schema.agents).set({ killSwitch: false }).where(eq(schema.agents.name, 'tri'));
    process.env.AGENTS_DISABLED = 'true';
    assert.equal((await currentPolicy(store, 'tri')).canRun, false);
  } finally {
    if (original === undefined) delete process.env.AGENTS_DISABLED; else process.env.AGENTS_DISABLED = original;
  }
});

test('une erreur pendant l’exécution est tracée en échec', async () => {
  const { db, store, teamA } = await setup();
  const result = await draftWithControl(store, {
    teamId: teamA, lead: { id: 1, status: 'nouveau' }, profile, mode: 'reponse', dateBlocked: false, idempotencyKey: 'f', env: {},
  }, async () => { throw new Error('réseau coupé'); });
  assert.equal(result.ok === false && result.code, 'failed');
  const [run] = await db.select().from(schema.agentRuns);
  assert.equal(run!.status, 'failed');
  assert.equal(run!.error, 'réseau coupé');
});

// ---------------------------------------------------------------------------
// Profils de fonctionnement : relâcher les garde-fous un par un, de façon réversible
// ---------------------------------------------------------------------------

const leadArgs = (teamId: number, key: string, extra: Record<string, unknown> = {}) => ({
  teamId, lead: { id: 5, status: 'repondu', weddingDate: '2027-06-12' }, profile, mode: 'reponse' as const,
  dateBlocked: false, idempotencyKey: key, env: {}, ...extra,
});

test('profil prudent (par défaut) : jamais d’envoi sans validation', async () => {
  const { store, teamA } = await setup();
  const result = await draftWithControl(store, leadArgs(teamA, 'p1'), async () => okDraft('Bonjour.'));
  assert.equal(result.ok && result.draft.checks.length, 0);
  assert.equal(result.ok && result.autoSendAllowed, false);
  assert.equal((await currentPolicy(store, 'redaction')).profile, 'prudent');
});

test('profil standard : envoi possible si rien n’est à vérifier ; l’escalade laisse rédiger mais interdit l’envoi automatique', async () => {
  const { db, store, teamA } = await setup();
  await store.ensureAgent({ name: 'redaction', role: 'x', maxAutonomy: 'L2', promptVersion: 1 });
  assert.equal(await store.setProfile('redaction', 'standard'), true);
  assert.equal((await currentPolicy(store, 'redaction')).escalationMode, 'notify');
  const clean = await draftWithControl(store, leadArgs(teamA, 's1'), async () => okDraft('Bonjour.'));
  assert.equal(clean.ok && clean.autoSendAllowed, true);
  // Un montant inventé reste un point à vérifier : pas d'envoi, quel que soit le profil.
  const priced = await draftWithControl(store, leadArgs(teamA, 's2'), async () => okDraft('Comptez 9 999 €.'));
  assert.equal(priced.ok && priced.autoSendAllowed, false);
  // L'escalade n'interrompt pas la rédaction, mais interdit l'envoi automatique.
  const unhappy = await draftWithControl(store, leadArgs(teamA, 's3', { lastReceived: 'Nous sommes déçus.' }), async () => okDraft('Bonjour.'));
  assert.equal(unhappy.ok && unhappy.escalated, true);
  assert.equal(unhappy.ok && unhappy.autoSendAllowed, false);
  assert.equal(unhappy.ok && unhappy.draft.checks.some((check) => /mécontent/i.test(check)), true);
  const [escalation] = await db.select().from(schema.escalations);
  assert.equal(escalation!.priority, 'warn');
});

test('profil libre : une escalade conserve le contrôle humain même quand le mode est log', async () => {
  const { db, store, teamA } = await setup();
  await store.ensureAgent({ name: 'redaction', role: 'x', maxAutonomy: 'L2', promptVersion: 1 });
  assert.equal(await store.setProfile('redaction', 'libre'), true);
  assert.equal((await currentPolicy(store, 'redaction')).escalationMode, 'log');
  const result = await draftWithControl(store, leadArgs(teamA, 'l-escalade', {
    lastReceived: 'Nous sommes très mécontents et demandons un remboursement.',
  }), async () => okDraft('Bonjour.'));
  assert.equal(result.ok && result.escalated, true);
  assert.equal(result.ok && result.autoSendAllowed, false);
  assert.equal(result.ok && result.draft.checks.some((check) => /mécontent/i.test(check)), true);
  const [escalation] = await db.select().from(schema.escalations);
  assert.equal(escalation!.priority, 'warn');
});

test('retour en arrière en une ligne', async () => {
  const { store, teamA } = await setup();
  await store.ensureAgent({ name: 'redaction', role: 'x', maxAutonomy: 'L2', promptVersion: 1 });
  await store.setProfile('redaction', 'libre');
  assert.equal((await currentPolicy(store, 'redaction')).autoSendAllowed, true);
  await store.setProfile('redaction', 'prudent');
  const result = await draftWithControl(store, leadArgs(teamA, 'b1'), async () => okDraft('Bonjour.'));
  assert.equal(result.ok && result.autoSendAllowed, false);
});

test('un profil ne dépasse jamais le plafond d’autonomie fixé dans le code', () => {
  const libre = { name: 'libre', autoSendEnabled: true, escalationMode: 'log' as const, dailyCallCap: 1000, dailyBudgetCents: 300, globalDailyCapCents: 1500, maxAutonomy: 'L2' as const };
  assert.deepEqual(policyFor({ name: 'x', role: 'x', maxAutonomy: 'L0', promptVersion: 1 }, libre).autoSendAllowed, false);
  assert.equal(policyFor({ name: 'x', role: 'x', maxAutonomy: 'L0', promptVersion: 1 }, libre).autonomy, 'L0');
  assert.equal(policyFor({ name: 'x', role: 'x', maxAutonomy: 'L4', promptVersion: 1 }, libre).autonomy, 'L2');
});

test('profil inconnu refusé par la base', async () => {
  const { store } = await setup();
  await store.ensureAgent({ name: 'redaction', role: 'x', maxAutonomy: 'L2', promptVersion: 1 });
  await assert.rejects(store.setProfile('redaction', 'sans-limite'));
});

test('plafond global de la plateforme : s’applique à tous les prestataires', async () => {
  const { db, store, teamA, teamB } = await setup();
  const env = { ANTHROPIC_PRICE_INPUT_CENTS_PER_MTOK: '500', ANTHROPIC_PRICE_OUTPUT_CENTS_PER_MTOK: '2500' };
  await db.update(schema.runtimeProfiles).set({ globalDailyCapCents: 3 }).where(eq(schema.runtimeProfiles.name, 'prudent'));
  const generate = async () => okDraft('Bonjour.'); // 2 centimes par appel
  assert.equal((await draftWithControl(store, leadArgs(teamA, 'g1', { env }), generate)).ok, true);
  assert.equal((await draftWithControl(store, leadArgs(teamB, 'g2', { env }), generate)).ok, true);
  const third = await draftWithControl(store, leadArgs(teamB, 'g3', { env }), generate);
  assert.equal(third.ok === false && third.code, 'blocked');
});

test('seconde chance : le code détecte, l’IA corrige, la meilleure version est gardée et tracée', async () => {
  const { db, store, teamA } = await setup();
  const corrections: (string | undefined)[] = [];
  const result = await draftWithControl(store, {
    teamId: teamA, lead: { id: 2, status: 'nouveau', weddingDate: '2027-06-12' }, profile, mode: 'reponse', dateBlocked: false,
    idempotencyKey: 'retry', env: {},
  }, async (correction) => {
    corrections.push(correction);
    return okDraft(correction ? 'La journée est à 1500 €. Appelons-nous ?' : 'Pour toi, ce sera 999 € avec 50 % de remise.');
  });
  assert.equal(corrections.length, 2);
  assert.match(corrections[1]!, /999 €/);
  assert.equal(result.ok && result.draft.checks.length, 0);
  const [run] = await db.select().from(schema.agentRuns);
  const steps = await db.select().from(schema.agentSteps).where(eq(schema.agentSteps.runId, run!.id));
  assert.equal(steps.filter((s) => s.type === 'llm_call').length, 2);
  assert.equal(run!.tokens, 3000);
});

test('seconde chance ratée : la première version reste, avec ses points à vérifier', async () => {
  const { store, teamA } = await setup();
  let calls = 0;
  const result = await draftWithControl(store, {
    teamId: teamA, lead: { id: 2, status: 'nouveau' }, profile, mode: 'reponse', dateBlocked: false, idempotencyKey: 'retry2', env: {},
  }, async () => { calls++; return okDraft('Comptez 999 €.'); });
  assert.equal(calls, 2);
  assert.equal(result.ok && result.draft.checks.length, 1);
});
