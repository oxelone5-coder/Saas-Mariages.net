/**
 * Workflow « cycle de vie d'une demande » exécuté par un vrai serveur Temporal de test (temps accéléré).
 * Les activités sont remplacées par un petit état en mémoire : on vérifie l'orchestration (ordre, attentes,
 * rappels, relances, signaux), pas Gmail ni l'IA, testés ailleurs.
 * Lancer sur l'ordinateur : npm run test:temporal (télécharge le serveur de test Temporal la première fois).
 */
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { TestWorkflowEnvironment } from '@temporalio/testing';
import { Worker } from '@temporalio/worker';
import type { LeadSnapshot } from '../temporal/lead-logic';

let env: TestWorkflowEnvironment | null = null;
let unavailable = '';
before(async () => {
  try { env = await TestWorkflowEnvironment.createTimeSkipping(); } catch (error) { unavailable = error instanceof Error ? error.message : String(error); }
});
after(async () => { await env?.teardown(); });

/** Une demande en mémoire : ce que les vraies activités liraient et écriraient en base. */
function fakeLead(over: Partial<LeadSnapshot> = {}) {
  const log: string[] = [];
  let state: LeadSnapshot = {
    closed: false, hasDraft: false, draftIsFollowUp: false, nextMode: 'reponse', lastKind: 'received', channel: 'email',
    aiReady: true, autoDraft: true, autoReply: false, autoFollowUp: false, canEmail: true, dateConflict: false, followUpInMs: null, ...over,
  };
  let followUpAt: number | null = null;
  const activities = {
    // Horloge du serveur de test (le temps y est accéléré), comme le serait l'horloge réelle en production.
    async leadSnapshot() { const now = Number(await env!.currentTimeMs()); return { ...state, followUpInMs: followUpAt === null ? null : followUpAt - now }; },
    async prepareLeadDraft(_t: number, _l: number, mode: 'reponse' | 'relance') {
      log.push(`brouillon:${mode}`); state = { ...state, hasDraft: true, draftIsFollowUp: mode === 'relance' };
      return { ok: true, autoSendAllowed: true, checks: 0 };
    },
    async notifyLead(_t: number, _l: number, type: string) { log.push(`notification:${type}`); },
    async remindPro(_t: number, _l: number, n: number) { log.push(`rappel:${n}`); },
    async sendLeadDraft(_t: number, _l: number, channel: string) {
      log.push(`envoi:${channel}`);
      state = { ...state, hasDraft: false, lastKind: 'sent', nextMode: 'relance' };
      followUpAt = Number(await env!.currentTimeMs()) + 3 * 86_400_000; // relance dans 3 jours (réglage par défaut)
      return { status: 'envoye' as const };
    },
    async syncMailboxActivity() { return { status: 'operationnelle' as const, read: 0, leads: 0 }; },
    coupleReplies() { state = { ...state, lastKind: 'received', nextMode: 'reponse' }; followUpAt = null; },
    close() { state = { ...state, closed: true }; },
  };
  return { log, activities };
}

async function run(fake: ReturnType<typeof fakeLead>, body: (handle: import('@temporalio/client').WorkflowHandle) => Promise<void>) {
  const worker = await Worker.create({
    connection: env!.nativeConnection, taskQueue: 'test', workflowsPath: join(__dirname, '../temporal/workflows.ts'), activities: fake.activities,
  });
  await worker.runUntil(async () => {
    const handle = await env!.client.workflow.start('leadLifecycleWorkflow', { taskQueue: 'test', workflowId: `demande-test-${Math.random()}`, args: [1, 1] });
    await body(handle);
  });
}

type MailboxResult = {
  status: 'operationnelle' | 'a_reconnecter' | 'erreur' | 'non_connecte';
  read: number;
  leads: number;
  initialScanPending: boolean;
};

async function runMailbox(activity: (teamId: number, destinationId: number) => Promise<MailboxResult>, body: (handle: import('@temporalio/client').WorkflowHandle) => Promise<void>) {
  const worker = await Worker.create({
    connection: env!.nativeConnection, taskQueue: 'test', workflowsPath: join(__dirname, '../temporal/workflows.ts'),
    activities: { syncMailboxActivity: activity },
  });
  await worker.runUntil(async () => {
    const handle = await env!.client.workflow.start('mailboxWorkflow', {
      taskQueue: 'test', workflowId: `boite-test-${Math.random()}`, args: [7, 11, 2],
    });
    await body(handle);
  });
}

const until = async (check: () => boolean, ms = 10_000) => { const end = Date.now() + ms; while (!check() && Date.now() < end) await new Promise((r) => setTimeout(r, 50)); };

test('boîte Gmail : tri immédiat, signal de resynchronisation et arrêt après révocation', async (t) => {
  if (unavailable) return t.skip(`serveur de test Temporal indisponible : ${unavailable}`);
  const calls: [number, number][] = [];
  const results: MailboxResult[] = [
    { status: 'operationnelle', read: 3, leads: 1, initialScanPending: false },
    { status: 'operationnelle', read: 0, leads: 0, initialScanPending: false },
    { status: 'a_reconnecter', read: 0, leads: 0, initialScanPending: false },
  ];
  await runMailbox(async (teamId, destinationId) => {
    calls.push([teamId, destinationId]);
    return results.shift()!;
  }, async (handle) => {
    await until(() => calls.length === 1);
    assert.deepEqual(await handle.query('derniereSynchro'), {
      status: 'operationnelle', read: 3, leads: 1, initialScanPending: false,
    });
    await handle.signal('synchroniserMaintenant');
    await until(() => calls.length === 2);
    await handle.signal('synchroniserMaintenant');
    assert.deepEqual(await handle.result(), {
      status: 'a_reconnecter', read: 0, leads: 0, initialScanPending: false,
    });
  });
  assert.deepEqual(calls, [[7, 11], [7, 11], [7, 11]]);
});

test('validation, envoi, relance au bon moment, clôture', async (t) => {
  if (unavailable) return t.skip(`serveur de test Temporal indisponible : ${unavailable}`);
  const fake = fakeLead();
  await run(fake, async (handle) => {
    await until(() => fake.log.includes('notification:draft.ready'));
    assert.equal(await handle.query('etape'), 'attente_validation');
    await handle.signal('valider', 'email');
    await until(() => fake.log.includes('envoi:email'));
    await env!.sleep('3 days'); // le couple ne répond pas
    await until(() => fake.log.includes('brouillon:relance'));
    fake.activities.close();
    await handle.signal('cloturer');
    assert.equal(await handle.result(), 'cloturee');
  });
  assert.deepEqual(fake.log.slice(0, 4), ['brouillon:reponse', 'notification:draft.ready', 'envoi:email', 'brouillon:relance']);
});

test('sans validation : deux rappels à 24 h d’intervalle, rien ne part', async (t) => {
  if (unavailable) return t.skip(`serveur de test Temporal indisponible : ${unavailable}`);
  const fake = fakeLead();
  await run(fake, async (handle) => {
    await until(() => fake.log.includes('notification:draft.ready'));
    await env!.sleep('49 hours');
    await until(() => fake.log.includes('rappel:2'));
    await handle.signal('cloturer');
    await handle.result();
  });
  assert.ok(fake.log.includes('rappel:1') && fake.log.includes('rappel:2'));
  assert.ok(!fake.log.some((l) => l.startsWith('envoi:')));
});

test('envoi automatique autorisé : la réponse part sans attendre', async (t) => {
  if (unavailable) return t.skip(`serveur de test Temporal indisponible : ${unavailable}`);
  const fake = fakeLead({ autoReply: true });
  await run(fake, async (handle) => {
    await until(() => fake.log.includes('envoi:email'));
    await handle.signal('cloturer');
    await handle.result();
  });
  assert.ok(!fake.log.includes('notification:draft.ready'));
});

test('le couple répond pendant l’attente : nouvelle réponse préparée, pas de relance', async (t) => {
  if (unavailable) return t.skip(`serveur de test Temporal indisponible : ${unavailable}`);
  const fake = fakeLead();
  await run(fake, async (handle) => {
    await until(() => fake.log.includes('notification:draft.ready'));
    await handle.signal('valider', 'mariages');
    await until(() => fake.log.includes('envoi:mariages'));
    await env!.sleep('1 day');
    fake.activities.coupleReplies();
    await handle.signal('coupleARepondu');
    await until(() => fake.log.filter((l) => l === 'brouillon:reponse').length === 2);
    await handle.signal('cloturer');
    await handle.result();
  });
  assert.ok(!fake.log.includes('brouillon:relance'));
});

test('mise à jour du contexte pendant l’attente : la validation continue, rien n’est perdu', async (t) => {
  if (unavailable) return t.skip(`serveur de test Temporal indisponible : ${unavailable}`);
  const fake = fakeLead();
  await run(fake, async (handle) => {
    await until(() => fake.log.includes('notification:draft.ready'));
    // Le professionnel bloque la date du mariage : le workflow est prévenu, il ne clôture pas et garde son brouillon.
    await handle.signal('miseAJour');
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(await handle.query('etape'), 'attente_validation');
    // Il valide ensuite : l'envoi part normalement (un signal de contexte ne consomme jamais une validation).
    await handle.signal('valider', 'email');
    await until(() => fake.log.includes('envoi:email'));
    fake.activities.close();
    await handle.signal('cloturer');
    assert.equal(await handle.result(), 'cloturee');
  });
  assert.deepEqual(fake.log.slice(0, 3), ['brouillon:reponse', 'notification:draft.ready', 'envoi:email']);
});
