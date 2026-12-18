/**
 * Synchronisation Gmail sur une vraie base (PGlite) et un faux Gmail : tri, libellés, demandes créées,
 * reprise sans doublon, isolation entre prestataires, autorisation retirée.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { eq } from 'drizzle-orm';
import * as schema from '../lib/db/schema';
import { buildGoogleConfig } from '../lib/google/destination';
import { requalifyMailItem, syncMailbox, type SyncDeps } from '../lib/mailbox/sync';

const SECRET = 'secret-de-test-assez-long-pour-hkdf';
const b64 = (text: string) => Buffer.from(text).toString('base64url');

type FakeMessage = { id: string; from: string; subject: string; text: string; headers?: Record<string, string> };

function fakeGmail(messages: FakeMessage[], options: { revoked?: boolean; historyGone?: boolean; failLabelOnce?: boolean } = {}) {
  const labels: { id: string; name: string }[] = [];
  const applied: Record<string, string[]> = {};
  const modifications: { id: string; removeLabelIds?: string[]; addLabelIds?: string[] }[] = [];
  const counts = { get: 0, createLabel: 0, applyLabel: 0 };
  let added: string[] = [];
  const fn = (async (input: string | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
    if (url.hostname === 'oauth2.googleapis.com') return options.revoked ? reply({ error: 'invalid_grant' }, 400) : reply({ access_token: 'acces' });
    const path = url.pathname.replace('/gmail/v1/users/me', '');
    if (path === '/profile') return reply({ emailAddress: 'pro@gmail.com', historyId: '100' });
    if (path === '/messages' && (init?.method ?? 'GET') === 'GET') {
      const size = Number(url.searchParams.get('maxResults') ?? 100);
      const start = Number(url.searchParams.get('pageToken') ?? 0);
      const page = messages.slice(start, start + size);
      return reply({
        messages: page.map((m) => ({ id: m.id })),
        ...(start + page.length < messages.length ? { nextPageToken: String(start + page.length) } : {}),
      });
    }
    if (path === '/history') return options.historyGone ? reply({}, 404) : reply({ history: added.map((id) => ({ messagesAdded: [{ message: { id } }] })), historyId: '200' });
    if (path === '/labels' && init?.method === 'POST') {
      counts.createLabel++;
      const label = { id: `L${labels.length + 1}`, name: JSON.parse(String(init.body)).name };
      labels.push(label);
      return reply(label);
    }
    if (path === '/labels') return reply({ labels });
    const modify = path.match(/^\/messages\/(.+)\/modify$/);
    if (modify) {
      counts.applyLabel++;
      if (options.failLabelOnce && counts.applyLabel === 1) throw new Error('échec temporaire du libellé');
      const payload = JSON.parse(String(init!.body));
      modifications.push({ id: modify[1]!, ...payload });
      applied[modify[1]!] = payload.addLabelIds ?? [];
      return reply({});
    }
    const get = path.match(/^\/messages\/(.+)$/);
    if (get) {
      counts.get++;
      const m = messages.find((x) => x.id === get[1])!;
      const headers = [{ name: 'From', value: m.from }, { name: 'Subject', value: m.subject }, { name: 'Message-ID', value: `<${m.id}@test>` },
        ...Object.entries(m.headers ?? {}).map(([name, value]) => ({ name, value }))];
      return reply({ id: m.id, threadId: `t-${m.id}`, internalDate: String(Date.now()), payload: { mimeType: 'text/plain', headers, body: { data: b64(m.text) } } });
    }
    return reply({ error: 'inconnu' }, 404);
  }) as typeof fetch;
  return Object.assign(fn, { labels, applied, modifications, counts, addLater: (ids: string[]) => { added = ids; } });
}

async function setup(gmailHistory?: 'all') {
  const db = drizzle(new PGlite(), { schema });
  await migrate(db, { migrationsFolder: './lib/db/migrations' });
  const [a] = await db.insert(schema.teams).values({ name: 'Studio A' }).returning();
  const [b] = await db.insert(schema.teams).values({ name: 'Studio B' }).returning();
  const config = buildGoogleConfig({ email: 'pro@gmail.com', refreshToken: 'durable', services: ['gmail'], gmailHistory }, SECRET);
  const [dest] = await db.insert(schema.destinations).values({ teamId: a!.id, kind: 'google', label: 'Google', config }).returning();
  return { db, teamA: a!.id, teamB: b!.id, destId: dest!.id };
}

const MESSAGES: FakeMessage[] = [
  { id: 'm3', from: 'Promo <newsletter@boutique.fr>', subject: '-50 % ce week-end', text: 'Soldes', headers: { 'List-Unsubscribe': '<mailto:x>' } },
  { id: 'm2', from: 'Banque <contact@banque.fr>', subject: 'Votre facture d’octobre', text: 'Montant dû' },
  { id: 'm1', from: 'Mariages.net <notifications@mariages.net>', subject: 'Nouvelle demande de Léa & Tom', text: 'Nom : Léa & Tom\nE-mail : lea@gmail.com\nDate du mariage : 12 juin 2027' },
];

function deps(fetchFn: typeof fetch, created: { teamId: number; id: string }[] = []): SyncDeps {
  return {
    fetch: fetchFn, secret: SECRET, credentials: { clientId: 'id', clientSecret: 's' }, classify: () => null,
    handlers: { ingest: async (teamId, message) => { created.push({ teamId, id: message.id }); return { leadId: null }; } },
  };
}

test('première synchronisation : tout est trié et libellé, la demande part dans Aumatly', async () => {
  const { db, teamA, destId } = await setup();
  const gmail = fakeGmail(MESSAGES);
  const created: { teamId: number; id: string }[] = [];
  const stats = await syncMailbox(db, teamA, destId, deps(gmail, created));
  assert.equal(stats.status, 'operationnelle');
  assert.deepEqual(stats.sorted, { demande: 1, administratif: 1, publicite: 1 });
  assert.deepEqual(created, [{ teamId: teamA, id: 'm1' }]);
  assert.equal(gmail.labels.length, 5, 'les 5 libellés Aumatly sont créés');
  assert.deepEqual(Object.keys(gmail.applied).sort(), ['m1', 'm2', 'm3']);
  const items = await db.select().from(schema.mailItems).where(eq(schema.mailItems.teamId, teamA));
  assert.equal(items.length, 3);
  assert.ok(items.every((i) => i.labeled && i.decidedBy === 'regle'));
  const [sync] = await db.select().from(schema.mailboxSyncs);
  assert.equal(sync!.historyId, '100');
});

test('L0 conserve la classification comme proposition; le passage à L1 reprend ingestion et libellé', async () => {
  const { db, teamA, destId } = await setup();
  const gmail = fakeGmail([MESSAGES[2]!]);
  const created: { teamId: number; id: string }[] = [];
  const l0 = await syncMailbox(db, teamA, destId, { ...deps(gmail, created), canApply: async () => false });
  assert.equal(l0.status, 'operationnelle');
  assert.deepEqual(created, [], 'pas de création de demande en mode proposition');
  assert.deepEqual(gmail.applied, {}, 'pas de label Gmail posé à L0');
  let [item] = await db.select().from(schema.mailItems).where(eq(schema.mailItems.teamId, teamA));
  assert.equal(item!.category, 'demande');
  assert.equal(item!.labeled, false);
  assert.match(item!.reason!, /^À valider — /);

  const l1 = await syncMailbox(db, teamA, destId, { ...deps(gmail, created), canApply: async () => true });
  assert.equal(l1.status, 'operationnelle');
  assert.deepEqual(created, [{ teamId: teamA, id: 'm1' }], 'la proposition validée est ingérée une fois');
  assert.deepEqual(Object.keys(gmail.applied), ['m1']);
  [item] = await db.select().from(schema.mailItems).where(eq(schema.mailItems.teamId, teamA));
  assert.equal(item!.labeled, true);
  assert.equal(item!.leadId, null, 'le faux handler ne crée pas réellement de prospect');
});

test('deux boîtes Google d’une équipe restent indépendantes même si Gmail réutilise un identifiant', async () => {
  const { db, teamA, destId } = await setup();
  const config = buildGoogleConfig({ email: 'second@gmail.com', refreshToken: 'durable-second', services: ['gmail'] }, SECRET);
  const [second] = await db.insert(schema.destinations).values({ teamId: teamA, kind: 'google', label: 'Google secondaire', config }).returning();
  const firstGmail = fakeGmail([{ id: 'same-id', from: 'Info <newsletter@example.fr>', subject: 'Actualités', text: 'Nouveautés', headers: { 'List-Unsubscribe': '<mailto:x>' } }]);
  const secondGmail = fakeGmail([{ id: 'same-id', from: 'Banque <contact@banque.fr>', subject: 'Facture', text: 'Montant dû' }]);

  assert.equal((await syncMailbox(db, teamA, destId, deps(firstGmail))).status, 'operationnelle');
  assert.equal((await syncMailbox(db, teamA, second!.id, deps(secondGmail))).status, 'operationnelle');

  const items = await db.select().from(schema.mailItems).where(eq(schema.mailItems.teamId, teamA));
  assert.equal(items.length, 2);
  assert.deepEqual(new Set(items.map((item) => item.destinationId)), new Set([destId, second!.id]));
});

test('requalification validée: retire les anciens labels Aumatly avant d’en poser un nouveau et persiste la décision', async () => {
  const { db, teamA, teamB, destId } = await setup();
  const gmail = fakeGmail([MESSAGES[2]!]);
  gmail.labels.push({ id: 'OLD-DEMANDE', name: 'Aumatly/Demandes' });
  const [item] = await db.insert(schema.mailItems).values({
    teamId: teamA, destinationId: destId, gmailId: 'm1', category: 'demande', decidedBy: 'ia',
    reason: 'Proposition IA', labeled: true,
  }).returning();
  const result = await requalifyMailItem(db, teamA, item!.id, 'administratif', { clientId: 'id', clientSecret: 'secret' }, SECRET, gmail);
  assert.deepEqual(result, {});
  const change = gmail.modifications.at(-1)!;
  assert.deepEqual(change.removeLabelIds, ['OLD-DEMANDE']);
  assert.equal(change.addLabelIds?.length, 1);
  let [updated] = await db.select().from(schema.mailItems).where(eq(schema.mailItems.id, item!.id));
  assert.equal(updated!.category, 'administratif');
  assert.equal(updated!.decidedBy, 'utilisateur');
  assert.equal(updated!.labeled, true);
  assert.match(updated!.reason!, /confirmée manuellement/);
  const denied = await requalifyMailItem(db, teamB, item!.id, 'demande', { clientId: 'id', clientSecret: 'secret' }, SECRET, gmail);
  assert.equal(denied.error, 'E-mail introuvable.');
  [updated] = await db.select().from(schema.mailItems).where(eq(schema.mailItems.id, item!.id));
  assert.equal(updated!.category, 'administratif', 'une autre équipe ne peut pas modifier la ligne');
});

test('relancer la synchronisation ne retraite rien et ne recrée pas les libellés', async () => {
  const { db, teamA, destId } = await setup();
  const gmail = fakeGmail(MESSAGES);
  await syncMailbox(db, teamA, destId, deps(gmail));
  const gets = gmail.counts.get;
  gmail.addLater([]);
  const again = await syncMailbox(db, teamA, destId, deps(gmail));
  assert.equal(again.read, 0);
  assert.equal(gmail.counts.get, gets);
  assert.equal(gmail.counts.createLabel, 5);
});

test('reprise après échec de libellé : retente le libellé sans recréer la demande', async () => {
  const { db, teamA, destId } = await setup();
  const gmail = fakeGmail([MESSAGES[2]!], { failLabelOnce: true });
  const created: { teamId: number; id: string }[] = [];
  const first = await syncMailbox(db, teamA, destId, deps(gmail, created));
  assert.equal(first.status, 'erreur');
  assert.deepEqual(created, [{ teamId: teamA, id: 'm1' }]);
  const [unlabeled] = await db.select().from(schema.mailItems).where(eq(schema.mailItems.teamId, teamA));
  assert.equal(unlabeled!.labeled, false);

  const retried = await syncMailbox(db, teamA, destId, deps(gmail, created));
  assert.equal(retried.status, 'operationnelle');
  assert.equal(retried.read, 0);
  assert.equal(retried.skipped, 1);
  assert.deepEqual(created, [{ teamId: teamA, id: 'm1' }]);
  const [labeled] = await db.select().from(schema.mailItems).where(eq(schema.mailItems.teamId, teamA));
  assert.equal(labeled!.labeled, true);
  assert.deepEqual(Object.keys(gmail.applied), ['m1']);
});

test('un échec dit à quelle étape et pour quelle raison (base, réseau, Gmail), sans la requête ni ses valeurs', async () => {
  const { db, teamA, destId } = await setup();
  const label = await syncMailbox(db, teamA, destId, deps(fakeGmail([MESSAGES[2]!], { failLabelOnce: true })));
  assert.equal(label.status, 'erreur');
  assert.equal(label.error, 'Pose du libellé : échec temporaire du libellé');
  let [sync] = await db.select().from(schema.mailboxSyncs);
  assert.equal(sync!.lastError, label.error, 'la même cause est affichée dans Connexions');

  // Erreur de la base telle que Drizzle la remonte : la requête et ses valeurs restent hors du message.
  const second = await setup();
  const refused = Object.assign(new Error('Failed query: insert into "leads" ("couple_name") values ($1)\nparams: Léa & Tom'), {
    cause: Object.assign(new Error('duplicate key value violates unique constraint "leads_team_external_idx"'), { code: '23505' }),
  });
  const base = await syncMailbox(second.db, second.teamA, second.destId, {
    ...deps(fakeGmail([MESSAGES[2]!])),
    handlers: { ingest: async () => { throw refused; } },
  });
  assert.equal(base.error, 'Création de la demande : duplicate key value violates unique constraint "leads_team_external_idx" (23505)');

  // Connexion coupée pendant la lecture d'un e-mail (fetch de Node : la raison est dans « cause »).
  const third = await setup();
  const gmail = fakeGmail([MESSAGES[2]!]);
  const cut = (async (input: string | URL, init?: RequestInit) => {
    if (/\/messages\/m1$/.test(new URL(String(input)).pathname)) {
      throw new TypeError('fetch failed', { cause: Object.assign(new Error('other side closed'), { code: 'UND_ERR_SOCKET' }) });
    }
    return gmail(input, init);
  }) as typeof fetch;
  const network = await syncMailbox(third.db, third.teamA, third.destId, deps(cut));
  assert.equal(network.error, 'Lecture d’un e-mail : other side closed (UND_ERR_SOCKET)');
  [sync] = await third.db.select().from(schema.mailboxSyncs);
  assert.equal(sync!.lastError, network.error);
});

test('historique complet : parcourt toutes les pages, traite les plus anciens d’abord et reprend un lot échoué', async () => {
  const { db, teamA, destId } = await setup('all');
  const messages = Array.from({ length: 130 }, (_, index) => {
    const id = `m${String(129 - index).padStart(3, '0')}`;
    return {
      id,
      from: 'Mariages.net <notifications@mariages.net>',
      subject: 'Nouvelle demande de mariage',
      text: `Nom : Couple ${id}\nE-mail : ${id}@exemple.fr\nDate du mariage : 12 juin 2027`,
    };
  });
  const gmail = fakeGmail(messages, { failLabelOnce: true });
  const created: { teamId: number; id: string }[] = [];

  let stats = await syncMailbox(db, teamA, destId, deps(gmail, created));
  assert.equal(stats.initialScanPending, true);
  assert.equal(stats.read, 0, 'la première page est mise en file avant le traitement');
  stats = await syncMailbox(db, teamA, destId, deps(gmail, created));
  assert.equal(stats.status, 'erreur', 'l’échec transitoire du premier lot est remonté');
  assert.equal(stats.read, 1);

  let batches = 0;
  while (stats.initialScanPending || batches === 0) {
    stats = await syncMailbox(db, teamA, destId, deps(gmail, created));
    batches++;
    assert.ok(batches < 20, 'la reprise du scan doit progresser');
  }

  const items = await db.select().from(schema.mailItems).where(eq(schema.mailItems.teamId, teamA));
  const [sync] = await db.select().from(schema.mailboxSyncs).where(eq(schema.mailboxSyncs.destinationId, destId));
  const queued = await db.select().from(schema.mailboxScanItems).where(eq(schema.mailboxScanItems.teamId, teamA));
  assert.equal(items.length, 130);
  assert.ok(items.every((item) => item.labeled));
  assert.equal(queued.length, 0);
  assert.equal(sync!.initialScanPhase, 'complete');
  assert.equal(sync!.historyId, '100', 'les nouveaux e-mails reçus pendant le scan seront repris par historyId');
  assert.deepEqual(created.map((item) => item.id), messages.map((message) => message.id).reverse());
  assert.equal(gmail.counts.get, 130, 'aucun message n’est relu après reprise du lot échoué');
});

test('reprise : seuls les nouveaux messages sont lus ; point de reprise oublié par Gmail = relecture sans doublon', async () => {
  const { db, teamA, destId } = await setup();
  const messages = [...MESSAGES];
  const gmail = fakeGmail(messages);
  await syncMailbox(db, teamA, destId, deps(gmail));
  messages.push({ id: 'm4', from: 'Léa <lea@gmail.com>', subject: 'Re: votre réponse', text: 'Merci !' });
  gmail.addLater(['m4']);
  const next = await syncMailbox(db, teamA, destId, deps(gmail));
  assert.equal(next.read, 1);
  const gone = fakeGmail(messages, { historyGone: true });
  const replay = await syncMailbox(db, teamA, destId, deps(gone));
  assert.equal(replay.read, 0);
  assert.equal(replay.skipped, 4);
});

test('isolation : une autre équipe ne peut pas synchroniser cette boîte', async () => {
  const { db, teamB, destId } = await setup();
  const stats = await syncMailbox(db, teamB, destId, deps(fakeGmail(MESSAGES)));
  assert.equal(stats.status, 'non_connecte');
  assert.equal((await db.select().from(schema.mailItems)).length, 0);
});

test('autorisation retirée chez Google : « à reconnecter », rien n’est lu', async () => {
  const { db, teamA, destId } = await setup();
  const stats = await syncMailbox(db, teamA, destId, deps(fakeGmail(MESSAGES, { revoked: true })));
  assert.equal(stats.status, 'a_reconnecter');
  const [dest] = await db.select().from(schema.destinations).where(eq(schema.destinations.id, destId));
  assert.equal((dest!.config as Record<string, string>).reconnect, 'true');
  const [sync] = await db.select().from(schema.mailboxSyncs);
  assert.equal(sync!.status, 'a_reconnecter');
});

test('boîte de nouveau lisible (reconnexion, bonne clé restaurée) : « à reconnecter » disparaît', async () => {
  const { db, teamA, destId } = await setup();
  const [before] = await db.select().from(schema.destinations).where(eq(schema.destinations.id, destId));
  await db.update(schema.destinations)
    .set({ config: { ...(before!.config as Record<string, string>), reconnect: 'true' } })
    .where(eq(schema.destinations.id, destId));
  const stats = await syncMailbox(db, teamA, destId, deps(fakeGmail(MESSAGES)));
  assert.equal(stats.status, 'operationnelle');
  const [dest] = await db.select().from(schema.destinations).where(eq(schema.destinations.id, destId));
  const config = dest!.config as Record<string, string>;
  assert.equal(config.reconnect, undefined, 'le badge « À reconnecter » ne reste pas affiché sur une boîte qui marche');
  assert.ok(config.refreshTokenEnc, 'le jeton chiffré est conservé');
});

test('identifiants Google absents du serveur : erreur explicite, le compte du prestataire n’est pas accusé', async () => {
  const { db, teamA, destId } = await setup();
  const gmail = fakeGmail(MESSAGES);
  const stats = await syncMailbox(db, teamA, destId, { ...deps(gmail), credentials: null });
  assert.equal(stats.status, 'erreur');
  const [dest] = await db.select().from(schema.destinations).where(eq(schema.destinations.id, destId));
  assert.equal((dest!.config as Record<string, string>).reconnect, undefined, 'aucun « À reconnecter » pour un .env incomplet');
  const [sync] = await db.select().from(schema.mailboxSyncs);
  assert.match(sync!.lastError ?? '', /npm run connexions/);
  assert.equal(gmail.counts.get, 0);
});

test('sans Gmail coché, aucune lecture de la boîte', async () => {
  const { db, teamA } = await setup();
  const config = buildGoogleConfig({ email: 'x@gmail.com', refreshToken: 'r', services: ['calendar'] }, SECRET);
  const [dest] = await db.insert(schema.destinations).values({ teamId: teamA, kind: 'google', label: 'Agenda', config }).returning();
  const gmail = fakeGmail(MESSAGES);
  const stats = await syncMailbox(db, teamA, dest!.id, deps(gmail));
  assert.equal(stats.status, 'non_connecte');
  assert.equal(gmail.counts.get, 0);
});

test('deux synchronisations simultanées de la même boîte : une seule lit Gmail, l’autre se retire sans erreur', async () => {
  const { db, teamA, destId } = await setup();
  const gmail = fakeGmail(MESSAGES);
  // Le premier passage reste bloqué sur la lecture des messages : le second arrive pendant ce temps.
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const slow = (async (input: string | URL, init?: RequestInit) => {
    if (/\/messages\/m\d$/.test(new URL(String(input)).pathname)) await gate;
    return gmail(input, init);
  }) as typeof fetch;
  const created: { teamId: number; id: string }[] = [];
  const first = syncMailbox(db, teamA, destId, deps(slow, created));
  await new Promise((resolve) => setTimeout(resolve, 50));
  const second = await syncMailbox(db, teamA, destId, deps(gmail, created));
  assert.equal(second.busy, true, 'le second passage voit qu’un tri est déjà en cours');
  assert.equal(second.status, 'operationnelle', 'ce n’est pas une panne');
  assert.equal(second.read, 0);
  release();
  const done = await first;
  assert.equal(done.status, 'operationnelle');
  assert.equal(gmail.counts.get, 3, 'chaque message n’est lu qu’une fois');
  assert.deepEqual(created, [{ teamId: teamA, id: 'm1' }], 'une seule demande créée');
  // Le verrou est rendu : le passage suivant travaille normalement.
  const third = await syncMailbox(db, teamA, destId, deps(gmail, created));
  assert.equal(third.busy, undefined);
  assert.equal(third.status, 'operationnelle');
});

test('un verrou abandonné (processus arrêté en plein tri) expire et ne bloque pas la boîte', async () => {
  const { db, teamA, destId } = await setup();
  await syncMailbox(db, teamA, destId, deps(fakeGmail(MESSAGES)));
  await db.update(schema.mailboxSyncs).set({ lockedUntil: new Date(Date.now() - 1000), lockToken: 'ancien-processus' });
  const gmail = fakeGmail(MESSAGES);
  const stats = await syncMailbox(db, teamA, destId, deps(gmail));
  assert.equal(stats.busy, undefined);
  assert.equal(stats.status, 'operationnelle');
  const [sync] = await db.select().from(schema.mailboxSyncs);
  assert.equal(sync!.lockedUntil, null, 'le verrou est rendu à la fin du passage');
});
