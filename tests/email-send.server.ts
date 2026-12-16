import assert from 'node:assert/strict';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { eq } from 'drizzle-orm';
import * as schema from '@/lib/db/schema';
import {
  EMAIL_SEND_LEASE_MS, EMAIL_SEND_MAX_ATTEMPTS, claimEmailSend, completeEmailSend, contentFingerprint, emailSendKey,
  getEmailSend, listUncertainSends, reconcileEmailSend, sendTrackedEmail, type ProviderSender,
} from '@/lib/email-send';
import { clearFlagCache, setFlag } from '@/lib/flags';
import { sendEmail } from '@/lib/email';

// Envois d'e-mails idempotents (G5/G6) : un e-mail ne part jamais deux fois, un « incertain » n'est jamais renvoyé seul.
// Aucun trafic réel : fournisseur injecté ou `fetch` simulé.
async function base() {
  const client = new PGlite();
  const database = drizzle(client, { schema });
  await migrate(database, { migrationsFolder: './lib/db/migrations' });
  (globalThis as typeof globalThis & { __db?: unknown }).__db = database;
  const [teamA, teamB] = await database.insert(schema.teams).values([{ name: 'Studio A' }, { name: 'Studio B' }]).returning();
  const [leadA] = await database.insert(schema.leads).values({ teamId: teamA!.id, coupleName: 'Camille & Léo', source: 'manuel', email: 'camille@example.fr' }).returning();
  const [leadB] = await database.insert(schema.leads).values({ teamId: teamB!.id, coupleName: 'Inès & Sacha', source: 'manuel', email: 'ines@example.fr' }).returning();
  return { client, database, teamA: teamA!, teamB: teamB!, leadA: leadA!, leadB: leadB! };
}

function scripted(...results: Awaited<ReturnType<ProviderSender>>[]) {
  const calls: { to: string; idempotencyKey?: string }[] = [];
  const send: ProviderSender = async (args) => {
    calls.push({ to: args.to, idempotencyKey: args.idempotencyKey });
    return results.shift() ?? { ok: true, id: `msg-${calls.length}` };
  };
  return { calls, send };
}

const SENT = { ok: true as const, id: 'msg-1' };
const FAILED = { ok: false as const, error: 'adresse refusée par le fournisseur', certainty: 'failed' as const };
const UNCERTAIN = { ok: false as const, error: 'unreachable', certainty: 'uncertain' as const };

test('envoi idempotent : un seul e-mail par clé, pannes incertaines jamais renvoyées (G5/G6)', async (t) => {
  const { client, database, teamA, teamB, leadA, leadB } = await base();
  t.after(async () => { await client.close(); clearFlagCache(); });
  const input = (teamId: number, leadId: number, key: string, to: string) => ({
    teamId, leadId, idempotencyKey: key, purpose: 'reply' as const, to, subject: 'Votre demande', text: 'Bonjour…', fromName: 'Studio',
  });

  await t.test('clés : stables, anonymes, bornées', () => {
    assert.equal(emailSendKey({ teamId: 3, purpose: 'followup', leadId: 9, discriminator: 'relance-2' }), '3:followup:lead:9:relance-2');
    assert.equal(emailSendKey({ teamId: 3, purpose: 'reply', leadId: 9, discriminator: 'a b/c@d' }), '3:reply:lead:9:abcd', 'aucun caractère exotique ni adresse');
    assert.notEqual(contentFingerprint('Bonjour Léa'), contentFingerprint('Bonjour Léo'));
    assert.equal(contentFingerprint('x').length, 16);
  });

  await t.test('premier envoi, puis toute nouvelle demande avec la même clé renvoie le résultat sans renvoyer', async () => {
    const provider = scripted(SENT, SENT);
    const key = emailSendKey({ teamId: teamA.id, purpose: 'reply', leadId: leadA.id, discriminator: 'fp-1' });
    const first = await sendTrackedEmail(database, input(teamA.id, leadA.id, key, leadA.email!), provider.send, { idempotent: true });
    assert.equal(first.ok, true);
    assert.ok(first.ok && first.send?.status === 'sent' && first.send.providerMessageId === 'msg-1' && !first.duplicate);
    assert.equal(provider.calls[0]!.idempotencyKey, key, 'la clé accompagne l’appel au fournisseur (en-tête Idempotency-Key)');
    const again = await sendTrackedEmail(database, input(teamA.id, leadA.id, key, leadA.email!), provider.send, { idempotent: true });
    assert.ok(again.ok && again.duplicate, 'rejoue sans nouvel envoi');
    assert.equal(provider.calls.length, 1, 'le fournisseur n’a été appelé qu’une fois');
    // Même clé dans un autre espace : c'est un autre envoi.
    const other = await sendTrackedEmail(database, input(teamB.id, leadB.id, `${key}:bis`, leadB.email!), provider.send, { idempotent: true });
    assert.ok(other.ok && !other.duplicate);
    assert.equal(provider.calls.length, 2);
  });

  await t.test('un envoi en cours n’est pas réclamé deux fois ; un bail expiré devient incertain (jamais renvoyé seul)', async () => {
    const key = emailSendKey({ teamId: teamA.id, purpose: 'followup', leadId: leadA.id, discriminator: 'relance-1' });
    const base = { teamId: teamA.id, leadId: leadA.id, idempotencyKey: key, purpose: 'followup' as const, subject: 'Suite', workerId: 'w1' };
    const now = new Date();
    const claimed = await claimEmailSend(database, { ...base, now });
    assert.equal(claimed.kind, 'claimed');
    const second = await claimEmailSend(database, { ...base, workerId: 'w2', now: new Date(now.getTime() + 1000) });
    assert.equal(second.kind, 'busy', 'bail vivant');
    const expired = await claimEmailSend(database, { ...base, workerId: 'w3', now: new Date(now.getTime() + EMAIL_SEND_LEASE_MS + 1000) });
    assert.equal(expired.kind, 'uncertain', 'processus mort : l’e-mail est peut-être parti');
    assert.match(expired.kind === 'uncertain' ? expired.send.lastError ?? '' : '', /bail expiré/);
    // Une nouvelle tentative (nouveau token) est impossible : l'envoi est bloqué jusqu'à réconciliation humaine.
    const provider = scripted(SENT);
    const blocked = await sendTrackedEmail(database, input(teamA.id, leadA.id, key, leadA.email!), provider.send, { idempotent: true });
    assert.equal(blocked.ok, false);
    assert.ok(!blocked.ok && blocked.status === 'uncertain');
    assert.equal(provider.calls.length, 0, 'rien n’est renvoyé');
    // Un jeton périmé ne peut pas clore l'envoi (seul le titulaire du bail écrit).
    assert.equal(await completeEmailSend(database, { teamId: teamA.id, id: claimed.kind === 'claimed' ? claimed.send.id : 0, token: 'autre-processus', status: 'sent' }), false);
  });

  await t.test('incertain : aucune seconde tentative automatique, réconciliation humaine nominative', async () => {
    const key = emailSendKey({ teamId: teamA.id, purpose: 'reply', leadId: leadB.id, discriminator: 'fp-uncertain' });
    const provider = scripted(UNCERTAIN, SENT);
    const first = await sendTrackedEmail(database, input(teamA.id, leadB.id, key, leadB.email!), provider.send, { idempotent: true });
    assert.ok(!first.ok && first.status === 'uncertain');
    const retry = await sendTrackedEmail(database, input(teamA.id, leadB.id, key, leadB.email!), provider.send, { idempotent: true });
    assert.ok(!retry.ok && retry.status === 'uncertain');
    assert.equal(provider.calls.length, 1, 'jamais un second envoi');
    const row = (await listUncertainSends(database, teamA.id)).find((r) => r.idempotencyKey === key);
    assert.ok(row, 'l’envoi incertain est listé pour réconciliation');
    assert.equal((await listUncertainSends(database, teamB.id)).length, 0, 'autre espace : invisible');
    assert.equal(await reconcileEmailSend(database, { teamId: teamB.id, id: row!.id, userId: 1, outcome: 'sent' }), false, 'pas de décision inter-espaces');
    assert.equal(await reconcileEmailSend(database, { teamId: teamA.id, id: row!.id, userId: 42, outcome: 'sent', note: 'Vu dans la boîte du couple' }), true);
    const after = await getEmailSend(database, teamA.id, row!.id);
    assert.equal(after?.status, 'sent');
    assert.equal(after?.reconciledByUserId, 42);
    assert.equal(await reconcileEmailSend(database, { teamId: teamA.id, id: row!.id, userId: 42, outcome: 'failed' }), false, 'une seule décision');
  });

  await t.test('échec certain : reprise autorisée jusqu’au maximum, puis épuisé', async () => {
    const key = emailSendKey({ teamId: teamA.id, purpose: 'reply', leadId: leadA.id, discriminator: 'fp-fail' });
    const provider = scripted(...Array.from({ length: EMAIL_SEND_MAX_ATTEMPTS }, () => FAILED));
    for (let attempt = 1; attempt <= EMAIL_SEND_MAX_ATTEMPTS; attempt++) {
      const result = await sendTrackedEmail(database, input(teamA.id, leadA.id, key, leadA.email!), provider.send, { idempotent: true });
      assert.ok(!result.ok && result.status === 'failed', `essai ${attempt}`);
    }
    assert.equal(provider.calls.length, EMAIL_SEND_MAX_ATTEMPTS);
    const exhausted = await sendTrackedEmail(database, input(teamA.id, leadA.id, key, leadA.email!), provider.send, { idempotent: true });
    assert.ok(!exhausted.ok && exhausted.status === 'exhausted');
    assert.equal(provider.calls.length, EMAIL_SEND_MAX_ATTEMPTS, 'plus aucun appel au fournisseur');
  });

  await t.test('flag désactivé : envoi simple, aucune trace (comportement historique)', async () => {
    await setFlag({ teamId: teamA.id, key: 'email.idempotent_send', enabled: false }, database);
    const provider = scripted(SENT, SENT);
    const key = emailSendKey({ teamId: teamA.id, purpose: 'reply', leadId: leadA.id, discriminator: 'fp-legacy' });
    const first = await sendTrackedEmail(database, input(teamA.id, leadA.id, key, leadA.email!), provider.send);
    const second = await sendTrackedEmail(database, input(teamA.id, leadA.id, key, leadA.email!), provider.send);
    assert.ok(first.ok && first.send === null && !first.duplicate);
    assert.ok(second.ok && !second.duplicate);
    assert.equal(provider.calls.length, 2, 'l’ancien chemin n’a pas de protection : comportement identique à avant');
    assert.equal((await database.select().from(schema.emailSends).where(eq(schema.emailSends.idempotencyKey, key))).length, 0);
    await setFlag({ teamId: teamA.id, key: 'email.idempotent_send', enabled: true }, database);
  });
});

test('fournisseurs : certitude des échecs et en-tête Idempotency-Key (fetch simulé, aucun trafic)', async (t) => {
  const saved = { ...process.env };
  t.after(() => {
    for (const key of ['BREVO_API_KEY', 'RESEND_API_KEY', 'EMAIL_FROM', 'GMAIL_USER', 'GMAIL_APP_PASSWORD']) delete process.env[key];
    Object.assign(process.env, saved);
  });
  for (const key of ['BREVO_API_KEY', 'RESEND_API_KEY', 'GMAIL_USER', 'GMAIL_APP_PASSWORD']) delete process.env[key];
  const realFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = realFetch; });
  const args = { to: 'couple@example.fr', subject: 'Bonjour', text: 'Texte', fromName: 'Studio A', idempotencyKey: 'team:reply:lead:1:fp-1' };

  await t.test('Brevo : 5xx incertain, 4xx refus certain, en-tête idempotency-key transmis', async () => {
    process.env.BREVO_API_KEY = 'clé-de-test'; process.env.EMAIL_FROM = 'Studio <studio@example.fr>';
    const seen: Headers[] = [];
    globalThis.fetch = (async (_url: string, init: RequestInit) => {
      seen.push(new Headers(init.headers));
      const status = seen.length === 1 ? 503 : 422;
      return new Response(JSON.stringify({ message: `erreur ${status}` }), { status, headers: { 'content-type': 'application/json' } });
    }) as unknown as typeof fetch;
    const five = await sendEmail(args);
    assert.ok(!five.ok && five.certainty === 'uncertain');
    const four = await sendEmail(args);
    assert.ok(!four.ok && four.certainty === 'failed');
    assert.equal(seen[0]!.get('idempotency-key'), args.idempotencyKey);
  });

  await t.test('Brevo : réseau coupé = incertain ; succès = identifiant du fournisseur', async () => {
    process.env.BREVO_API_KEY = 'clé-de-test'; process.env.EMAIL_FROM = 'Studio <studio@example.fr>';
    globalThis.fetch = (async () => { throw new TypeError('fetch failed'); }) as unknown as typeof fetch;
    const cut = await sendEmail(args);
    assert.ok(!cut.ok && cut.certainty === 'uncertain');
    globalThis.fetch = (async () => new Response(JSON.stringify({ messageId: 'brevo-1' }), { status: 201, headers: { 'content-type': 'application/json' } })) as unknown as typeof fetch;
    const ok = await sendEmail(args);
    assert.deepEqual(ok, { ok: true, id: 'brevo-1' });
  });

  await t.test('Resend : refus d’API = certain, exception réseau = incertain', async () => {
    delete process.env.BREVO_API_KEY; delete process.env.GMAIL_USER; delete process.env.GMAIL_APP_PASSWORD;
    process.env.RESEND_API_KEY = 're_test'; process.env.EMAIL_FROM = 'Studio <studio@example.fr>';
    let headers: Headers | null = null;
    globalThis.fetch = (async (_url: string, init: RequestInit) => {
      headers = new Headers(init.headers);
      return new Response(JSON.stringify({ statusCode: 422, name: 'validation_error', message: 'adresse invalide' }), { status: 422, headers: { 'content-type': 'application/json' } });
    }) as unknown as typeof fetch;
    const refused = await sendEmail(args);
    assert.ok(!refused.ok && refused.certainty === 'failed');
    assert.equal(headers!.get('idempotency-key'), args.idempotencyKey);
    globalThis.fetch = (async () => { throw new TypeError('fetch failed'); }) as unknown as typeof fetch;
    const cut = await sendEmail(args);
    assert.ok(!cut.ok && cut.certainty === 'uncertain');
    globalThis.fetch = (async () => new Response(JSON.stringify({ id: 're-1' }), { status: 200, headers: { 'content-type': 'application/json' } })) as unknown as typeof fetch;
    const ok = await sendEmail(args);
    assert.deepEqual(ok, { ok: true, id: 're-1' });
  });

  await t.test('aucun fournisseur : échec certain (rien ne part)', async () => {
    delete process.env.RESEND_API_KEY; delete process.env.EMAIL_FROM;
    const none = await sendEmail(args);
    assert.ok(!none.ok && none.certainty === 'failed' && none.error === 'not_configured');
  });
});
