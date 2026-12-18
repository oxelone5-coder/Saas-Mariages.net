/**
 * Fiche d'une demande dans la nouvelle interface (refonte du 8 déc. 2026) : brouillon, modèle, envoi validé, réponse
 * du client, informations, suppression, nouvelle demande, devis. Base réelle (PGlite) ; chaque action reste dans
 * l'espace connecté, et une demande d'un autre espace répond « introuvable ».
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { and, eq } from 'drizzle-orm';
import * as schema from '@/lib/db/schema';
import {
  ajouterReponseClient, appliquerModele, creerDemande, creerDevis, enregistrerBrouillon, envoyerReponse, genererBrouillon, informationsSchema,
  messagesDe, modifierDemande, supprimerBrouillon, supprimerDemande,
} from '@/lib/portail/fiche';
import { ficheDemande } from '@/lib/portail/demandes';
import { persistAiDraft } from '@/lib/leads/service';

test('fiche du portail : écrire, envoyer, corriger, chiffrer, chaque prestataire chez soi', async (t) => {
  const client = new PGlite();
  const database = drizzle(client, { schema });
  await migrate(database, { migrationsFolder: './lib/db/migrations' });
  (globalThis as typeof globalThis & { __db?: unknown }).__db = database;
  t.after(async () => { await client.close(); });
  // Ni IA ni envoi d'e-mail configurés dans cet essai : les chemins qui en dépendent répondent clairement.
  for (const cle of ['GEMINI_API_KEY', 'ANTHROPIC_API_KEY', 'OLLAMA_URL', 'GMAIL_USER', 'GMAIL_APP_PASSWORD', 'AI_PROVIDER']) delete process.env[cle];

  const [teamA, teamB] = await database.insert(schema.teams).values([{ name: 'Studio A' }, { name: 'Traiteur B' }]).returning();
  const [camille, bruno] = await database.insert(schema.users).values([
    { email: 'camille@studio-a.fr', name: 'Camille', passwordHash: 'x' },
    { email: 'bruno@traiteur-b.fr', name: 'Bruno', passwordHash: 'x' },
  ]).returning();
  assert.ok(teamA && teamB && camille && bruno);
  const a = { team: teamA, user: camille };
  const b = { team: teamB, user: bruno };
  const [lea, ines] = await database.insert(schema.leads).values([
    { teamId: teamA.id, coupleName: 'Léa et Hugo', email: 'lea@exemple.fr', weddingDate: '2027-06-12', status: 'nouveau' },
    { teamId: teamA.id, coupleName: 'Inès et Tom', status: 'nouveau', sourceUrl: null },
  ]).returning();
  const [demandeB] = await database.insert(schema.leads).values([{ teamId: teamB.id, coupleName: 'Couple B', status: 'nouveau' }]).returning();
  assert.ok(lea && ines && demandeB);
  await database.insert(schema.leadMessages).values({ teamId: teamA.id, leadId: lea.id, kind: 'received', body: 'Êtes-vous libres le 12 juin ?' });

  await t.test('brouillon : écrit à la main, corrigé, supprimé ; un seul par demande', async () => {
    assert.deepEqual(await enregistrerBrouillon(a, lea.id, { objet: 'Re: votre mariage', corps: 'Bonjour Léa' }), { ok: true });
    assert.deepEqual(await enregistrerBrouillon(a, lea.id, { objet: 'Re: votre mariage', corps: 'Bonjour Léa et Hugo' }), { ok: true });
    const brouillons = (await messagesDe(teamA.id, lea.id)).filter((m) => m.kind === 'draft');
    assert.equal(brouillons.length, 1);
    assert.equal(brouillons[0]?.body, 'Bonjour Léa et Hugo');
    assert.equal(brouillons[0]?.aiGenerated, false);
    assert.deepEqual(brouillons[0]?.checks, [], 'un brouillon manuel ne prétend pas conserver des contrôles IA');
    assert.equal((await ficheDemande(teamA.id, lea.id))?.brouillon?.body, 'Bonjour Léa et Hugo');
    await persistAiDraft(database, teamA.id, lea.id, 'reponse', {
      subject: 'Re: votre mariage', body: 'Nous pouvons étudier votre demande.', checks: ['Disponibilité à confirmer'],
    });
    let ia = (await messagesDe(teamA.id, lea.id)).find((message) => message.kind === 'draft');
    assert.equal(ia?.aiGenerated, true);
    assert.deepEqual(ia?.checks, ['Disponibilité à confirmer'], 'les contrôles accompagnent exactement le brouillon IA stocké');
    const [current] = await database.select().from(schema.leadMessages)
      .where(and(eq(schema.leadMessages.teamId, teamA.id), eq(schema.leadMessages.leadId, lea.id), eq(schema.leadMessages.kind, 'draft')));
    await database.update(schema.leadMessages).set({ checks: ['obsolète'] }).where(eq(schema.leadMessages.id, current!.id));
    assert.deepEqual(await enregistrerBrouillon(a, lea.id, { objet: 'Re: votre mariage', corps: 'Texte modifié par Camille.' }), { ok: true });
    ia = (await messagesDe(teamA.id, lea.id)).find((message) => message.kind === 'draft');
    assert.equal(ia?.body, 'Texte modifié par Camille.');
    assert.deepEqual(ia?.checks, [], 'un contrôle d’une ancienne version est invalidé après édition humaine');
    assert.deepEqual(await supprimerBrouillon(a, lea.id), { ok: true });
    assert.equal((await messagesDe(teamA.id, lea.id)).some((m) => m.kind === 'draft'), false);
  });

  await t.test('modèle de réponse : celui de l’espace, variables remplies ; jamais celui d’un autre espace', async () => {
    const [modeleA] = await database.insert(schema.templates).values({ teamId: teamA.id, name: 'Première réponse', kind: 'reponse', subject: 'Votre mariage', body: 'Bonjour {{prenoms}}, pour le {{date}}.' }).returning();
    const [modeleB] = await database.insert(schema.templates).values({ teamId: teamB.id, name: 'Autre', kind: 'reponse', subject: 'X', body: 'Y' }).returning();
    assert.ok(modeleA && modeleB);
    assert.deepEqual(await appliquerModele(a, lea.id, modeleA.id), { ok: true });
    const brouillon = (await messagesDe(teamA.id, lea.id)).find((m) => m.kind === 'draft');
    assert.equal(brouillon?.subject, 'Votre mariage');
    assert.ok(!brouillon?.body.includes('{{') && brouillon?.body.includes('Léa et Hugo'), 'variables remplies');
    const refus = await appliquerModele(a, lea.id, modeleB.id);
    assert.equal(refus.ok, false);
    assert.equal(!refus.ok && refus.statut, 404);
    assert.equal((await ficheDemande(teamA.id, lea.id))?.outils.modeles.length, 1, 'la fiche ne liste que les modèles de l’espace');
  });

  await t.test('envoi validé par la messagerie du prestataire : enregistré une seule fois, statut « répondu »', async () => {
    const premier = await envoyerReponse(a, lea.id, { objet: 'Re: votre mariage', corps: 'Nous sommes disponibles.', via: 'messagerie' }, () => {});
    assert.equal(premier.ok, true);
    assert.ok(premier.ok && premier.mailto?.startsWith('mailto:lea%40exemple.fr?'));
    const second = await envoyerReponse(a, lea.id, { objet: 'Re: votre mariage', corps: 'Nous sommes disponibles.', via: 'messagerie' }, () => {});
    assert.ok(second.ok && second.message.includes('déjà partie'), 'double clic : rien n’est renvoyé');
    const envoyes = (await messagesDe(teamA.id, lea.id)).filter((m) => m.kind === 'sent');
    assert.equal(envoyes.length, 1);
    assert.equal((await messagesDe(teamA.id, lea.id)).some((m) => m.kind === 'draft'), false, 'le brouillon part avec l’envoi');
    const [apres] = await database.select().from(schema.leads).where(eq(schema.leads.id, lea.id));
    assert.equal(apres?.status, 'repondu');
    assert.ok(apres?.firstResponseAt);
  });

  await t.test('envoi impossible : pas de lien Mariages.net, pas d’e-mail configuré ; dit clairement, rien d’enregistré', async () => {
    const mariages = await envoyerReponse(a, ines.id, { objet: 'Re', corps: 'Bonjour', via: 'mariages' }, () => {});
    assert.equal(mariages.ok, false);
    assert.ok(!mariages.ok && mariages.erreur.includes('Mariages.net'));
    const email = await envoyerReponse(a, ines.id, { objet: 'Re', corps: 'Bonjour', via: 'email' }, () => {});
    assert.equal(email.ok, false);
    assert.equal((await messagesDe(teamA.id, ines.id)).filter((m) => m.kind === 'sent').length, 0);
  });

  await t.test('brouillon par l’IA : sans IA configurée, la fiche le dit au lieu d’échouer en silence', async () => {
    const resultat = await genererBrouillon(a, lea.id, 'proposer une dégustation');
    assert.equal(resultat.ok, false);
    assert.equal(!resultat.ok && resultat.statut, 409);
    assert.equal((await ficheDemande(teamA.id, lea.id))?.outils.ia, false);
  });

  await t.test('réponse du client reçue ailleurs : ajoutée, la relance s’arrête', async () => {
    await database.update(schema.leads).set({ nextFollowUpAt: new Date(Date.now() + 86_400_000) }).where(eq(schema.leads.id, lea.id));
    assert.deepEqual(await ajouterReponseClient(a, lea.id, 'Super, merci !'), { ok: true });
    const [apres] = await database.select().from(schema.leads).where(eq(schema.leads.id, lea.id));
    assert.equal(apres?.nextFollowUpAt, null);
    assert.ok((await messagesDe(teamA.id, lea.id)).some((m) => m.kind === 'received' && m.body === 'Super, merci !'));
  });

  await t.test('informations corrigées à la main, date au format français comprise', async () => {
    // Comme la route : le corps passe d'abord par le schéma (date française, nombres saisis en texte).
    const entree = informationsSchema.parse({
      coupleName: 'Inès et Tom Martin', email: 'ines@exemple.fr', phone: '06 12 34 56 78', weddingDate: '14/08/2027', guests: '90', location: 'Annecy', budget: '8 000', notes: 'Végétarien',
    });
    const resultat = await modifierDemande(a, ines.id, entree);
    assert.deepEqual(resultat, { ok: true });
    const [apres] = await database.select().from(schema.leads).where(eq(schema.leads.id, ines.id));
    assert.equal(apres?.coupleName, 'Inès et Tom Martin');
    assert.equal(apres?.weddingDate, '2027-08-14');
    assert.equal(apres?.guests, 90);
    assert.equal(apres?.budget, 8000);
  });

  await t.test('nouvelle demande : formulaire ou e-mail collé, dans l’espace connecté', async () => {
    const formulaire = await creerDemande(a, { mode: 'formulaire', demande: { coupleName: 'Emma et Lucas', email: 'emma@exemple.fr', phone: null, weddingDate: '2027-09-04', guests: 120, location: 'Lyon', budget: null, message: 'Bonjour' } });
    assert.ok(formulaire.ok);
    assert.equal(formulaire.ok && formulaire.lead.teamId, teamA.id);
    assert.equal(formulaire.ok && formulaire.lead.source, 'manuel');
    const email = await creerDemande(a, { mode: 'email', texte: 'Objet : Demande de devis\nDe : Chloé <chloe@exemple.fr>\nBonjour, nous nous marions le 12 juin 2027 à Lyon, environ 80 invités.' });
    assert.ok(email.ok);
    assert.equal(email.ok && email.lead.teamId, teamA.id);
  });

  await t.test('devis : prix du catalogue de l’espace seulement, la demande passe en « devis envoyé »', async () => {
    const [menu, boissons] = await database.insert(schema.priceItems).values([
      { teamId: teamA.id, name: 'Menu mariage', priceCents: 4500, unit: 'personne', vatRate: 10 },
      { teamId: teamA.id, name: 'Forfait boissons', priceCents: 1200, unit: 'personne', vatRate: 20 },
    ]).returning();
    const [ailleurs] = await database.insert(schema.priceItems).values({ teamId: teamB.id, name: 'Autre', priceCents: 100, unit: 'forfait' }).returning();
    assert.ok(menu && boissons && ailleurs);
    assert.equal((await ficheDemande(teamA.id, lea.id))?.outils.catalogue.length, 2);
    const devis = await creerDevis(a, lea.id, { lignes: [{ priceItemId: menu.id, quantity: 100, variant: null, options: [] }, { priceItemId: boissons.id, quantity: 100, variant: null, options: [] }], remisePourcent: 0, validiteJours: 30 });
    assert.ok(devis.ok, !devis.ok ? devis.erreur : '');
    const [ligne] = await database.select().from(schema.quotes).where(and(eq(schema.quotes.teamId, teamA.id), eq(schema.quotes.leadId, lea.id)));
    assert.ok(ligne && ligne.totalCents > 0);
    const [apres] = await database.select().from(schema.leads).where(eq(schema.leads.id, lea.id));
    assert.equal(apres?.status, 'devis');
    const prixEtranger = await creerDevis(a, lea.id, { lignes: [{ priceItemId: ailleurs.id, quantity: 1, variant: null, options: [] }], remisePourcent: 0, validiteJours: 30 });
    assert.equal(prixEtranger.ok, false, 'une prestation d’un autre espace n’entre pas dans le devis');
  });

  await t.test('isolation : aucune action sur la demande d’un autre espace', async () => {
    const actions = [
      enregistrerBrouillon(b, lea.id, { objet: 'x', corps: 'y' }),
      supprimerBrouillon(b, lea.id),
      envoyerReponse(b, lea.id, { objet: 'x', corps: 'y', via: 'messagerie' }, () => {}),
      ajouterReponseClient(b, lea.id, 'x'),
      modifierDemande(b, lea.id, informationsSchema.parse({ coupleName: 'Pirate' })),
      creerDevis(b, lea.id, { lignes: [{ priceItemId: 1, quantity: 1, variant: null, options: [] }], remisePourcent: 0, validiteJours: 30 }),
      genererBrouillon(b, lea.id),
      supprimerDemande(b, lea.id),
    ];
    for (const resultat of await Promise.all(actions)) {
      assert.equal(resultat.ok, false);
      assert.equal(!resultat.ok && resultat.statut, 404);
    }
    const [toujours] = await database.select().from(schema.leads).where(eq(schema.leads.id, lea.id));
    assert.equal(toujours?.coupleName, 'Léa et Hugo');
  });

  await t.test('suppression d’une demande de l’espace', async () => {
    assert.deepEqual(await supprimerDemande(a, ines.id), { ok: true });
    assert.equal((await database.select().from(schema.leads).where(eq(schema.leads.id, ines.id))).length, 0);
    assert.equal((await database.select().from(schema.leads).where(eq(schema.leads.id, demandeB.id))).length, 1);
  });
});
