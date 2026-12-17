import assert from 'node:assert/strict';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { and, asc, eq } from 'drizzle-orm';
import * as schema from '@/lib/db/schema';
import {
  createAiDraft, createLead, getLeadForTeam, getLeadMessages, recordReceivedMessage, recordSentMessage, sendLeadEmail, updateLeadStatus,
} from '@/lib/leads/service';
import { clearFlagCache } from '@/lib/flags';
import { partsInZone } from '@/lib/followup-time';

// Événements métier d'une demande : écrits dans la même transaction que les données, envois jamais doublés.
// Base réelle (PGlite), fournisseur simulé (fetch), aucun trafic.
test('demandes : événements durables, envois idempotents, statut et motif de perte', async (t) => {
  const saved = { ...process.env };
  const realFetch = globalThis.fetch;
  const client = new PGlite();
  const database = drizzle(client, { schema });
  await migrate(database, { migrationsFolder: './lib/db/migrations' });
  (globalThis as typeof globalThis & { __db?: unknown }).__db = database;
  t.after(async () => {
    await client.close(); clearFlagCache(); globalThis.fetch = realFetch;
    for (const key of ['BREVO_API_KEY', 'EMAIL_FROM', 'RESEND_API_KEY', 'GMAIL_USER', 'GMAIL_APP_PASSWORD']) delete process.env[key];
    Object.assign(process.env, saved);
  });
  for (const key of ['BREVO_API_KEY', 'EMAIL_FROM', 'RESEND_API_KEY', 'GMAIL_USER', 'GMAIL_APP_PASSWORD']) delete process.env[key];
  process.env.BREVO_API_KEY = 'clé-de-test';
  process.env.EMAIL_FROM = 'Studio <studio@example.fr>';
  let sent = 0;
  globalThis.fetch = (async () => { sent++; return new Response(JSON.stringify({ messageId: `brevo-${sent}` }), { status: 201, headers: { 'content-type': 'application/json' } }); }) as unknown as typeof fetch;

  const [teamA, teamB] = await database.insert(schema.teams).values([{ name: 'Studio A' }, { name: 'Studio B' }]).returning();
  const [owner] = await database.insert(schema.users).values({ email: 'owner@a.fr', name: 'Propriétaire', passwordHash: 'x' }).returning();
  const team = async (id: number) => (await database.select().from(schema.teams).where(eq(schema.teams.id, id)))[0]!;
  const events = async (teamId: number) => (await database.select().from(schema.outboxEvents)
    .where(eq(schema.outboxEvents.teamId, teamId)).orderBy(asc(schema.outboxEvents.id)));

  await t.test('createLead : demande, message et événement `lead.created` écrits ensemble, une seule fois par externalId', async () => {
    const input = { coupleName: 'Camille & Léo', email: 'camille@example.fr', phone: null, weddingDate: '2027-06-12', guests: 100, location: 'Lyon', budget: 25000, message: 'Bonjour, disponible ?' };
    const lead = await createLead(await team(teamA!.id), input, { source: 'site', externalId: 'mail-1' });
    assert.ok(lead);
    const dup = await createLead(await team(teamA!.id), input, { source: 'site', externalId: 'mail-1' });
    assert.equal(dup, null, 'e-mail reçu deux fois : aucune demande en double');
    const rows = await events(teamA!.id);
    assert.equal(rows.length, 1);
    assert.equal(rows[0]!.eventType, 'lead.created');
    assert.deepEqual(rows[0]!.payload, { leadId: lead!.id, source: 'site' }, 'identifiants seulement');
    assert.equal(rows[0]!.status, 'pending');
    // Le même e-mail reçu par un autre espace : une demande distincte, un événement distinct.
    const other = await createLead(await team(teamB!.id), { ...input, email: 'camille@example.fr' }, { source: 'site', externalId: 'mail-1' });
    assert.ok(other && other.id !== lead!.id);
  });

  await t.test('sendLeadEmail : un seul e-mail par contenu, message enregistré, relance planifiée, événement `lead.sent`', async () => {
    const teamRow = await team(teamA!.id);
    const lead = (await createLead(teamRow, { coupleName: 'Inès & Sacha', email: 'ines@example.fr', phone: null, weddingDate: null, guests: null, location: null, budget: null, message: 'Bonjour' }, { source: 'manuel' }))!;
    const message = { subject: 'Votre demande', body: 'Bonjour Inès & Sacha, avec plaisir…', isFollowUp: false, aiGenerated: true };
    const first = await sendLeadEmail(teamRow, lead, message, null);
    assert.deepEqual(first, { ok: true });
    const second = await sendLeadEmail(teamRow, lead, message, null);
    assert.deepEqual(second, { ok: true }, 'second clic : succès, sans second envoi');
    assert.equal(sent, 1, 'le fournisseur n’a été appelé qu’une fois');
    const messages = await getLeadMessages(teamA!.id, lead.id);
    assert.equal(messages.filter((m) => m.kind === 'sent').length, 1, 'un seul message envoyé enregistré');
    const stored = await database.select().from(schema.emailSends).where(and(eq(schema.emailSends.teamId, teamA!.id), eq(schema.emailSends.leadId, lead.id)));
    assert.equal(stored.length, 1);
    assert.equal(stored[0]!.status, 'sent');
    assert.equal(stored[0]!.purpose, 'reply');
    assert.ok(!stored[0]!.idempotencyKey.includes('@'), 'aucune donnée personnelle dans la clé');
    const after = (await getLeadForTeam(teamA!.id, lead.id))!;
    assert.equal(after.status, 'repondu');
    assert.equal(after.firstResponseAt !== null, true);
    assert.ok(after.nextFollowUpAt, 'relance planifiée');
    const local = partsInZone(after.nextFollowUpAt!, teamRow.timezone);
    assert.equal(local.hour, teamRow.followUpHour, 'à l’heure locale du prestataire');
    assert.ok([1, 2, 3, 4, 5].includes(new Date(Date.UTC(local.year, local.month - 1, local.day)).getUTCDay()), 'en semaine');
    const rows = (await events(teamA!.id)).filter((e) => e.eventType === 'lead.sent');
    assert.equal(rows.length, 1);
    assert.equal((rows[0]!.payload as { leadId: number }).leadId, lead.id);
    // Une autre équipe peut écrire le même contenu pour une autre demande sans collision de clé.
    assert.notEqual((await createLead(await team(teamB!.id), { coupleName: 'Eva & Tom', email: null, phone: null, weddingDate: null, guests: null, location: null, budget: null, message: null }, { source: 'manuel' }))!.id, lead.id);
  });

  await t.test('relance : clé par compteur (jamais deux fois la même relance), envoi différent pour la relance suivante', async () => {
    const teamRow = await team(teamA!.id);
    const [lead] = await database.insert(schema.leads).values({ teamId: teamRow.id, coupleName: 'Relance Test', source: 'manuel', email: 'relance@example.fr', status: 'repondu' }).returning();
    const before = sent;
    const relance = { subject: 'Suite', body: 'Une petite relance…', isFollowUp: true, aiGenerated: false };
    assert.deepEqual(await sendLeadEmail(teamRow, lead!, relance, null), { ok: true });
    assert.deepEqual(await sendLeadEmail(teamRow, lead!, relance, null), { ok: true }, 'même relance : pas de second envoi');
    assert.equal(sent - before, 1);
    const stored = (await database.select().from(schema.emailSends).where(and(eq(schema.emailSends.teamId, teamRow.id), eq(schema.emailSends.leadId, lead!.id))))[0]!;
    assert.equal(stored.purpose, 'followup');
    assert.match(stored.idempotencyKey, /relance-1$/, 'compteur de relance dans la clé');
    const after = (await getLeadForTeam(teamRow.id, lead!.id))!;
    assert.equal(after.followUpCount, 1);
    // La relance suivante (compteur 1) est une autre clé : elle part.
    const next = { ...relance, body: 'Deuxième relance…' };
    assert.deepEqual(await sendLeadEmail(teamRow, after, next, null), { ok: true });
    assert.equal(sent - before, 2);
  });

  await t.test('recordSentMessage : reprise avec la même clé ne crée pas de second message', async () => {
    const teamRow = await team(teamA!.id);
    const [lead] = await database.insert(schema.leads).values({ teamId: teamRow.id, coupleName: 'Reprise', source: 'manuel', status: 'nouveau' }).returning();
    const message = { subject: null, body: 'Envoyé depuis la messagerie', isFollowUp: false, aiGenerated: false };
    const a = await recordSentMessage(teamRow, lead!, message, null, { idempotencyKey: '3:reply:lead:99:fp-1' });
    const b = await recordSentMessage(teamRow, lead!, message, null, { idempotencyKey: '3:reply:lead:99:fp-1' });
    assert.deepEqual([a.recorded, b.recorded], [true, false]);
    assert.equal((await getLeadMessages(teamRow.id, lead!.id)).filter((m) => m.kind === 'sent').length, 1);
    assert.equal((await events(teamRow.id)).filter((e) => e.eventType === 'lead.sent' && (e.payload as { leadId: number }).leadId === lead!.id).length, 1);
  });

  await t.test('recordReceivedMessage : deux fois le même e-mail reçu = un message, un événement `lead.replied`', async () => {
    const teamRow = await team(teamA!.id);
    const [lead] = await database.insert(schema.leads).values({ teamId: teamRow.id, coupleName: 'Réponse', source: 'manuel', email: 'reponse@example.fr', status: 'repondu', nextFollowUpAt: new Date() }).returning();
    assert.equal(await recordReceivedMessage(teamRow, lead!, 'Oui, on est libres !', 'gmail-abc'), true);
    assert.equal(await recordReceivedMessage(teamRow, lead!, 'Oui, on est libres !', 'gmail-abc'), false);
    const after = (await getLeadForTeam(teamRow.id, lead!.id))!;
    assert.equal(after.nextFollowUpAt, null, 'les relances s’arrêtent');
    const replied = (await events(teamRow.id)).filter((e) => e.eventType === 'lead.replied' && (e.payload as { leadId: number }).leadId === lead!.id);
    assert.equal(replied.length, 1);
  });

  await t.test('updateLeadStatus : motif de perte conservé pour une perte, effacé pour une signature', async () => {
    const teamRow = await team(teamA!.id);
    const [lead] = await database.insert(schema.leads).values({ teamId: teamRow.id, coupleName: 'Issue', source: 'manuel', status: 'devis' }).returning();
    await updateLeadStatus(teamRow, lead!, 'perdu', null, owner!.id, 'budget');
    const lost = (await getLeadForTeam(teamRow.id, lead!.id))!;
    assert.equal(lost.lossReason, 'budget');
    const change = (await events(teamRow.id)).find((e) => e.eventType === 'lead.status_changed' && (e.payload as { leadId: number }).leadId === lead!.id)!;
    assert.deepEqual(change.payload, { leadId: lead!.id, from: 'devis', to: 'perdu', lossReason: 'budget' });
    await updateLeadStatus(teamRow, lost, 'gagne', 28000, owner!.id, 'budget');
    const won = (await getLeadForTeam(teamRow.id, lead!.id))!;
    assert.equal(won.signedAmount, 28000);
    assert.equal(won.lossReason, null, 'un motif de perte ne survit pas à une signature');
  });

  await t.test('isolation : un dossier d’une autre équipe est rejeté avant tout effet IA, écriture ou e-mail', async () => {
    const teamArow = await team(teamA!.id);
    const teamBrow = await team(teamB!.id);
    const [foreignLead] = await database.insert(schema.leads).values({
      teamId: teamBrow.id, coupleName: 'Dossier privé B', source: 'manuel', email: 'prive-b@example.fr', status: 'nouveau',
      message: 'Informations réservées à B',
    }).returning();
    const beforeSent = sent;
    const beforeAEvents = (await events(teamArow.id)).length;
    await assert.rejects(createAiDraft(teamArow, foreignLead!, 'reponse'), /Demande introuvable dans cet espace/);
    await assert.rejects(recordSentMessage(teamArow, foreignLead!, { subject: null, body: 'fuite', isFollowUp: false, aiGenerated: false }, null), /Demande introuvable dans cet espace/);
    await assert.rejects(recordReceivedMessage(teamArow, foreignLead!, 'message usurpé'), /Demande introuvable dans cet espace/);
    await assert.rejects(sendLeadEmail(teamArow, foreignLead!, { subject: 'test', body: 'fuite', isFollowUp: false, aiGenerated: false }, null), /Demande introuvable dans cet espace/);
    await assert.rejects(updateLeadStatus(teamArow, foreignLead!, 'gagne', 99999, owner!.id), /Demande introuvable dans cet espace/);
    assert.equal(sent, beforeSent, 'aucun appel au fournisseur');
    assert.equal((await getLeadMessages(teamBrow.id, foreignLead!.id)).length, 0, 'aucun message injecté dans l’autre équipe');
    assert.equal((await getLeadForTeam(teamBrow.id, foreignLead!.id))!.status, 'nouveau', 'statut inchangé');
    assert.equal((await events(teamArow.id)).length, beforeAEvents, 'aucun événement publié dans l’équipe appelante');
  });
});
