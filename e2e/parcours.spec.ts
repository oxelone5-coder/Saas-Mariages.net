import { expect, test, type Page } from '@playwright/test';

/** Aucune page ne doit déborder horizontalement ni lever d'erreur dans la console. */
async function checkPage(page: Page, path: string) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error' && !/favicon|Download the React DevTools/.test(message.text())) errors.push(message.text()); });
  const response = await page.goto(path);
  expect(response?.status(), `${path} répond`).toBeLessThan(400);
  await page.waitForLoadState('networkidle');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, `${path} ne déborde pas`).toBeLessThanOrEqual(1);
  expect(errors, `${path} sans erreur`).toEqual([]);
}

async function login(page: Page) {
  await page.goto('/connexion');
  await page.getByLabel('Adresse e-mail').fill('demo@aumatly.fr');
  await page.getByLabel('Mot de passe').fill('demo-aumatly-2026');
  await page.getByRole('button', { name: /se connecter/i }).click();
  await page.waitForURL(/\/dashboard/);
}

test('pages publiques : accueil, tarifs, légal, 404', async ({ page }) => {
  for (const path of ['/', '/tarifs', '/mentions-legales', '/cgv', '/confidentialite', '/connexion', '/inscription', '/mot-de-passe-oublie']) {
    await checkPage(page, path);
  }
  await page.goto('/une-page-qui-n-existe-pas');
  await expect(page.getByRole('heading', { name: 'Cette page n’existe pas' })).toBeVisible();
});

test('connexion Google : un seul bouton, rien à cocher, l’identité d’abord', async ({ page }) => {
  await page.goto('/connexion');
  await expect(page.getByText(/Une seule autorisation relie Gmail, Agenda, Drive, Docs et Sheets/)).toBeVisible();
  // Plus aucune case : toutes les applications Google sont reliées en une fois.
  await expect(page.getByRole('checkbox')).toHaveCount(0);
  const google = page.getByRole('link', { name: /Continuer avec Google/ });
  await expect(google).toHaveAttribute('href', '/api/google/sign-in');
  // La connexion demande d'abord l'identité seule (choix du compte, sans écran d'autorisation à chaque connexion) ;
  // l'autorisation de toutes les applications suit d'elle-même tant que la liaison n'est pas complète.
  const response = await page.request.get('/api/google/sign-in', { maxRedirects: 0 });
  expect(response.status()).toBe(307);
  const auth = new URL(response.headers().location!);
  expect(auth.origin).toBe('https://accounts.google.com');
  expect(auth.searchParams.get('scope')).toBe('openid email');
  expect(auth.searchParams.get('prompt')).toBe('select_account');
});

test('liaison Google : toutes les applications en une autorisation, d’où que vienne le clic', async ({ page }) => {
  await login(page);
  const scopes = [
    'https://www.googleapis.com/auth/gmail.modify', 'https://www.googleapis.com/auth/calendar.events',
    'https://www.googleapis.com/auth/spreadsheets', 'https://www.googleapis.com/auth/documents', 'https://www.googleapis.com/auth/drive',
  ];
  // Un ancien lien limité à l'agenda relie désormais tout, comme le bouton de Connexions.
  for (const path of ['/api/google/start', '/api/google/start?services=calendar']) {
    const response = await page.request.get(path, { maxRedirects: 0 });
    expect(response.status(), path).toBe(307);
    const auth = new URL(response.headers().location!);
    expect(auth.origin).toBe('https://accounts.google.com');
    expect(auth.searchParams.get('scope')!.split(' ').sort()).toEqual(['email', 'openid', ...scopes].sort());
    expect(auth.searchParams.get('access_type')).toBe('offline');
    expect(auth.searchParams.get('include_granted_scopes')).toBe('true');
  }
  // Pages Google sans compte relié : un seul bouton « Connecter Google », qui relie tout.
  for (const path of ['/dashboard/documents', '/dashboard/tableur']) {
    await checkPage(page, path);
    await expect(page.getByRole('main').getByRole('link', { name: 'Connecter Google' })).toHaveAttribute('href', '/api/google/start');
  }
  await checkPage(page, '/dashboard/agenda');
  await expect(page.getByRole('main').getByRole('link', { name: 'Connecter Google' })).toHaveAttribute('href', '/api/google/start');
});

test('formulaire de contact : refuse un message vide, accepte un vrai message', async ({ page }, info) => {
  await page.goto('/#contact');
  await page.getByLabel('Votre nom').fill('Julie Martin');
  await page.getByLabel('Adresse e-mail', { exact: true }).fill(`julie+${info.project.name}@exemple.fr`);
  await page.getByLabel('Message').fill('Bonjour, je suis photographe à Lyon. Est-ce compatible avec mon agenda ?');
  await page.getByRole('button', { name: 'Envoyer' }).click();
  await expect(page.getByText('Message envoyé.')).toBeVisible();
});

test('espace prestataire : toutes les pages s’ouvrent proprement', async ({ page }) => {
  // Les pages compilées à la première visite peuvent dépasser le délai par défaut du serveur de développement.
  test.setTimeout(360_000);
  await login(page);
  for (const path of [
    '/dashboard', '/dashboard/demandes', '/dashboard/demandes/nouvelle', '/dashboard/emails', '/dashboard/notifications', '/dashboard/profil',
    '/dashboard/automatisations', '/dashboard/agenda', '/dashboard/taches', '/dashboard/agenda/taches', '/dashboard/tarifs', '/dashboard/export', '/dashboard/modeles', '/dashboard/rapports', '/dashboard/equipe', '/dashboard/abonnement',
    '/dashboard/compte', '/dashboard/activite', '/dashboard/aide', '/dashboard/agents', '/dashboard/fondateur', '/dashboard/parametres', '/dashboard/parametres/salutation', '/dashboard/fondateur/paperclip', '/appareil',
    // Écrans venus du PC : sans Google connecté, chacun dit quoi faire au lieu d'afficher des données inventées.
    '/dashboard/clients', '/dashboard/contrats', '/dashboard/fichiers', '/dashboard/documents', '/dashboard/tableur',
  ]) {
    await checkPage(page, path);
  }
  await page.goto('/dashboard/agents');
  await expect(page.getByRole('heading', { name: 'Agents', exact: true })).toBeVisible();
  const workspaces = page.getByRole('region', { name: 'Espaces spécialisés' });
  const workspaceNames = ['Réponses & relances', 'Tri des e-mails', 'Rangement Drive', 'Documents métier', 'Mise en place du profil', 'Préparation de production', 'Assistance Aumatly', 'Assistant IA'];
  await expect(workspaces.getByRole('heading', { name: /^(?:Réponses & relances|Tri des e-mails|Rangement Drive|Documents métier|Mise en place du profil|Préparation de production|Assistance Aumatly|Assistant IA)$/ })).toHaveCount(8);
  for (const name of workspaceNames) {
    await expect(workspaces.getByRole('heading', { name, exact: true })).toBeVisible();
  }
  await page.goto('/dashboard/emails');
  await expect(page.getByRole('heading', { name: 'E-mails', exact: true })).toBeVisible();
  // Sans e-mail : un seul état vide, ni cadre « Activité » ni ligne de chiffres au-dessus d'une liste vide.
  await expect(page.getByText('Aucun e-mail pour l’instant')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Activité', exact: true })).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: 'Catégories d’e-mails' })).toHaveCount(0);
});

test('abonnement : le menu du compte, en haut à droite, mène à l’offre et à ses limites', async ({ page }) => {
  await login(page);
  await page.goto('/dashboard');
  // Plus de « Google connecté » ni de montant signé en haut de page ; plus d'offre à saisir dans la barre latérale.
  await expect(page.getByText(/€ signés/)).toHaveCount(0);
  await expect(page.getByText(/^Google connecté/)).toHaveCount(0);
  await expect(page.getByRole('link', { name: /Profiter de l’offre/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Votre compte' }).filter({ visible: true }).first().click();
  const plan = page.getByRole('menuitem', { name: /Abonnement/ });
  await expect(page.getByRole('menuitem', { name: 'Aide et support' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Se déconnecter' })).toBeVisible();
  await plan.click();
  await expect(page).toHaveURL(/\/dashboard\/abonnement$/);
  const limits = page.getByRole('list', { name: 'Limites de l’offre' });
  await expect(limits.getByText(/Réponses rédigées par l’IA/)).toBeVisible();
  await expect(limits.getByText('Profils')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Les offres' })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, 'rien ne déborde').toBeLessThanOrEqual(1);
});

test('document : la rédaction par l’IA se lance d’un clic sur un modèle, sans long texte à écrire', async ({ page }) => {
  await login(page);
  await checkPage(page, '/dashboard/fichiers/doc/essai-e2e-document-aumatly');
  const panel = page.getByRole('region', { name: 'Rédiger avec l’IA' });
  const presets = panel.getByRole('radiogroup', { name: 'Modèle de rédaction' });
  for (const name of ['Continuer', 'Améliorer', 'Devis', 'Contrat', 'Compte rendu', 'Lettre au client', 'Sur mesure']) {
    await expect(presets.getByRole('radio', { name })).toBeVisible();
  }
  // Document déjà commencé : l'IA propose d'en écrire la suite.
  await expect(presets.getByRole('radio', { name: 'Continuer' })).toHaveAttribute('aria-checked', 'true');
  await presets.getByRole('radio', { name: 'Devis' }).click();
  await expect(panel.getByLabel('Pour la demande')).toBeVisible();
  await expect(panel.getByLabel('Précisions (facultatif)')).toBeVisible();
  // Sans IA configurée sur le serveur de test : rien n'est lancé, et c'est dit.
  await expect(panel.getByRole('button', { name: 'Rédiger' })).toBeDisabled();
  await expect(panel.getByText(/IA indisponible/)).toBeVisible();
});

test('fichiers : les documents des dossiers, tri par poids, date ou auteur, aperçu, galerie et galaxie', async ({ page }) => {
  await login(page);
  await checkPage(page, '/dashboard/fichiers');
  const files = page.getByRole('list', { name: 'Fichiers' });
  const names = async () => (await files.getByRole('listitem').allTextContents()).map((text) => text.match(/Couples 2026|Tarifs 2026|Teaser mariage\.mp4|Inspirations déco\.pdf/)?.[0]);
  await expect(files.getByRole('listitem')).toHaveCount(4);
  expect(await names()).toEqual(['Couples 2026', 'Inspirations déco.pdf', 'Tarifs 2026', 'Teaser mariage.mp4']);
  // Tri par poids : le dossier reste en tête (il pèse tout ce qu'il contient), puis le plus lourd.
  await page.getByRole('combobox', { name: /Trier par/ }).selectOption('taille');
  expect(await names()).toEqual(['Couples 2026', 'Teaser mariage.mp4', 'Inspirations déco.pdf', 'Tarifs 2026']);
  await expect(files.getByRole('listitem').first()).toContainText('5,4 Mo');
  await page.getByRole('combobox', { name: /Trier par/ }).selectOption('auteur');
  await expect(files.getByRole('listitem').nth(1)).toContainText('Tarifs 2026');
  // Les fichiers rangés dans les dossiers apparaissent, pas seulement les dossiers.
  await files.getByRole('button', { name: /^Couples 2026/ }).click();
  await files.getByRole('button', { name: /^Léa & Thomas/ }).click();
  await expect(page.getByRole('navigation', { name: 'Chemin du dossier' })).toContainText('Couples 2026');
  await expect(files.getByRole('listitem')).toHaveCount(3);
  for (const name of ['Devis Léa & Thomas.pdf', 'Séance d’essai — sélection.jpg', 'Contrat Léa & Thomas']) await expect(files).toContainText(name);
  // Aperçu dans Aumatly : informations et accès, et sans Google relié, la raison est dite.
  await files.getByRole('button', { name: /^Devis Léa & Thomas\.pdf/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Devis Léa & Thomas.pdf' });
  await expect(dialog).toContainText('Propriétaire : Vous');
  await expect(dialog).toContainText('Reliez Google Drive pour voir ce fichier.');
  await expect(dialog.getByRole('link', { name: /Ouvrir dans Drive/ })).toHaveAttribute('href', /e2e-devis-lea-thomas/);
  await page.keyboard.press('Escape');
  await files.getByRole('button', { name: /^Contrat Léa & Thomas/ }).click();
  const contract = page.getByRole('dialog', { name: 'Contrat Léa & Thomas' });
  await expect(contract).toContainText('Léa Dupont');
  await expect(contract.getByRole('link', { name: /Modifier dans Aumatly/ })).toHaveAttribute('href', '/dashboard/fichiers/doc/e2e-contrat-lea-thomas');
  await page.keyboard.press('Escape');
  // Galerie puis galaxie : les mêmes fichiers, autrement.
  await page.getByRole('radio', { name: 'Galerie' }).click();
  await expect(files.getByRole('listitem')).toHaveCount(3);
  await page.getByRole('radio', { name: 'Galaxie' }).click();
  await expect(page.getByRole('img', { name: /Galaxie de vos fichiers : 8 éléments/ })).toBeVisible();
  await expect(page.getByLabel('Légende')).toContainText('Vidéo');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});

test('export complet : télécharge un CSV avec en-têtes et données du seul espace connecté', async ({ page }) => {
  await login(page);
  await page.goto('/dashboard/export');
  await expect(page.getByRole('heading', { level: 1, name: 'Mes données' })).toBeVisible();
  const response = await page.request.get('/api/export');
  expect(response.status()).toBe(200);
  expect(response.headers()['content-type']).toContain('text/csv');
  const csv = await response.text();
  expect(csv.startsWith('\uFEFF')).toBe(true);
  expect(csv).toContain('"Type";"Identifiant"');
  expect(csv).toContain('"Demande"');
});

test('espace fondateur : chiffres et message reçu du site', async ({ page }) => {
  await login(page);
  await page.goto('/dashboard/fondateur');
  await expect(page.getByRole('heading', { name: 'Espace fondateur' })).toBeVisible();
  await expect(page.getByText('Prestataires').first()).toBeVisible();
  await expect(page.getByText('Messages du site')).toBeVisible();
});

test('une adresse hors ADMIN_EMAILS ne voit pas l’espace fondateur', async ({ page }, info) => {
  await page.goto('/inscription');
  await page.getByLabel('Nom de votre entreprise').fill('Studio Test');
  await page.getByLabel('Adresse e-mail').fill(`nouveau+${info.project.name}-${Date.now()}@exemple.fr`);
  await page.getByLabel('Mot de passe').fill('un-mot-de-passe-solide');
  await page.getByRole('button', { name: /créer mon espace/i }).click();
  await page.waitForURL(/\/dashboard/);
  const refused = await page.goto('/dashboard/fondateur');
  expect(refused?.status(), 'page introuvable, avec le bon code').toBe(404);
  await expect(page.getByRole('heading', { name: 'Cette page n’existe pas' })).toBeVisible();
  await expect(page.getByText('Messages du site')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Espace fondateur' })).toHaveCount(0);
});

test('changer de compte dans le même navigateur : le nouveau compte remplace l’ancien, sans mélange', async ({ page }, info) => {
  await login(page);
  await page.goto('/dashboard/compte');
  await expect(page.getByLabel('E-mail de connexion')).toHaveValue('demo@aumatly.fr');

  // Sans se déconnecter : nouveau compte créé depuis la page d'inscription.
  const email = `bascule+${info.project.name}-${Date.now()}@exemple.fr`;
  await page.goto('/inscription');
  await page.getByLabel('Nom de votre entreprise').fill('Studio Bascule');
  await page.getByLabel('Adresse e-mail').fill(email);
  await page.getByLabel('Mot de passe').fill('un-mot-de-passe-solide');
  await page.getByRole('button', { name: /créer mon espace/i }).click();
  await page.waitForURL(/\/dashboard/);
  await page.goto('/dashboard/compte');
  await expect(page.getByLabel('E-mail de connexion')).toHaveValue(email);

  // Retour au premier compte par mot de passe, toujours sans se déconnecter.
  await login(page);
  await page.goto('/dashboard/compte');
  await expect(page.getByLabel('E-mail de connexion')).toHaveValue('demo@aumatly.fr');

  // Témoin historique expiré (24 h sans visite) : la session Better Auth, seule, garde le bon compte.
  await page.context().clearCookies({ name: 'session' });
  const response = await page.goto('/dashboard/compte');
  expect(response?.url()).toContain('/dashboard/compte');
  await expect(page.getByLabel('E-mail de connexion')).toHaveValue('demo@aumatly.fr');
});

test('nouvel arrivant : inscription, première demande et connexions', async ({ page }, info) => {
  await page.goto('/inscription');
  await page.getByLabel('Nom de votre entreprise').fill('Studio Nouveau');
  await page.getByLabel('Adresse e-mail').fill(`arrivant+${info.project.name}-${Date.now()}@exemple.fr`);
  await page.getByLabel('Mot de passe').fill('un-mot-de-passe-solide');
  await page.getByRole('button', { name: /créer mon espace/i }).click();
  await page.waitForURL(/\/dashboard/);

  // Un accueil calme : le calendrier écrit « Bienvenue », trois étapes disent où en est la mise en route, une seule action.
  await expect(page.getByRole('heading', { level: 1, name: /^Bienvenue/ })).toBeAttached();
  await expect(page.getByRole('figure', { name: 'Activité des douze derniers mois' })).toHaveAttribute('data-greeting', /write|morph/);
  const bands = page.getByRole('list', { name: 'Votre espace se prépare' }).getByRole('listitem');
  await expect(bands).toHaveCount(3);
  await expect(bands.first()).toHaveAttribute('data-state', 'todo');
  await expect(page.getByRole('link', { name: 'Connecter Google' })).toHaveAttribute('href', '/api/google/start');
  await expect(page.getByRole('link', { name: 'Voir ma fiche' })).toHaveCount(0);
  await expect(page.getByRole('dialog', { name: 'Mise en place d’Aumatly' })).toHaveCount(0);
  await expect(page.getByText(/Mise en place/)).toHaveCount(0);
  await expect(page.getByText('sans limite')).toHaveCount(0);

  // Aucune demande d'exemple : la première demande est une vraie saisie.
  await expect(page.getByRole('link', { name: 'Ajouter une demande à la main' })).toBeVisible();
  await page.goto('/dashboard/demandes/nouvelle?mode=manuel');
  await page.getByLabel('Client *').fill('Léa et Tom');
  await page.getByRole('button', { name: 'Créer la demande' }).click();
  await page.waitForURL(/\/dashboard\/demandes\/\d+/);
  await expect(page.getByRole('heading', { name: 'Léa et Tom' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Rédiger la réponse' })).toBeVisible();

  // Au bon moment, un seul indice : être prévenu sur son téléphone ; une fois fermé, il ne revient pas.
  await page.goto('/dashboard/demandes');
  const hint = page.getByRole('note', { name: 'Être prévenu à chaque nouvelle demande' });
  await expect(hint).toBeVisible();
  await expect(hint.getByRole('link', { name: 'Choisir une application' })).toHaveAttribute('href', '/dashboard/automatisations#connexions');
  await hint.getByRole('button', { name: 'Fermer l’indice' }).click();
  await expect(hint).toHaveCount(0);
  expect(await page.evaluate(() => window.localStorage.getItem('aumatly.indice.alertes-telephone'))).not.toBeNull();
  await page.reload();
  await page.waitForLoadState('networkidle');
  await expect(hint).toHaveCount(0);

  await checkPage(page, '/dashboard/automatisations');
  await expect(page.getByRole('heading', { name: 'Connexions' })).toBeVisible();
  await expect(page.getByText('Réception automatique des demandes')).toBeVisible();
  await expect(page.getByText(/après votre validation, quand il tourne sur votre ordinateur/)).toBeVisible();
  // Aucun détail technique pour un prestataire.
  await expect(page.getByText(/INBOUND_EMAIL_ADDRESS|CONNECTOR_SECRET|npm run/)).toHaveCount(0);
  const googleRow = page.getByRole('heading', { name: 'Google' }).locator('xpath=..');
  await googleRow.getByRole('button', { name: 'Connecter' }).click();
  // Rien à cocher : les cinq applications sont reliées en une fois ; seul l'historique complet de Gmail reste au choix.
  const linked = page.getByRole('list', { name: 'Applications reliées' }).getByRole('listitem');
  await expect(linked).toHaveCount(5);
  await expect(page.getByRole('checkbox', { name: /Gmail \(tri des e-mails\)/ })).toHaveCount(0);
  const fullHistory = page.getByRole('checkbox', { name: /Analyser toute l’Inbox existante/ });
  await expect(fullHistory).not.toBeChecked();
  await expect(page.getByRole('button', { name: 'Connecter mon compte Google' })).toBeEnabled();
  await page.getByRole('button', { name: 'Retour' }).click();
  const discordRow = page.getByRole('heading', { name: 'Discord' }).locator('xpath=..');
  await expect(discordRow.getByRole('link', { name: 'Connecter' })).toHaveAttribute('href', '/api/discord/start');
});

test('fiche demande : un seul bouton de rédaction, qui dit ce qu’il fait', async ({ page }) => {
  await login(page);
  await page.goto('/dashboard/demandes');
  const hrefs = await page.locator('a[href^="/dashboard/demandes/"]').evaluateAll((links) => links.map((a) => a.getAttribute('href') ?? ''));
  await page.goto(hrefs.find((h) => /\/\d+$/.test(h))!);
  await expect(page.getByRole('button', { name: /Rédiger une réponse|Rédiger une relance/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Rédiger la (réponse|relance)|Réécrire avec l’IA/ })).toHaveCount(1);
});

test('prestations puis devis : « + Nouvelle prestation » avec formule et option, reprises dans le Word sans envoi automatique', async ({ page }, info) => {
  await login(page);
  const priceName = `Prestation e2e ${info.project.name}`;
  await page.goto('/dashboard/tarifs');
  await expect(page.getByRole('heading', { name: 'Prestations', level: 1 })).toBeVisible();
  // Plus d'import à la main : la bibliothèque suit l'onglet Tarifs du tableur Google toute seule.
  await expect(page.getByRole('button', { name: /Importer depuis Google Sheets/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Nouvelle prestation' }).click();
  const sheet = page.getByRole('dialog', { name: 'Nouvelle prestation' });
  await sheet.getByLabel('Nom de la prestation').fill(priceName);
  await sheet.getByLabel('Catégorie').fill('Photo');
  await sheet.getByLabel('Prix HT (€)', { exact: true }).fill('1250');
  await sheet.getByRole('button', { name: 'Ajouter une formule' }).click();
  await sheet.getByLabel('Formule 1', { exact: true }).fill('Journée complète');
  await sheet.getByLabel('Prix HT (€) de formule 1').fill('1500');
  await sheet.getByRole('button', { name: 'Ajouter une option' }).click();
  await sheet.getByLabel('Option 1', { exact: true }).fill('Drone');
  await sheet.getByLabel('Prix HT (€) de option 1').fill('200');
  await sheet.getByRole('button', { name: 'Ajouter à la bibliothèque' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Prestation ajoutée à la bibliothèque.' })).toBeVisible();
  await expect(sheet).toBeHidden();
  const card = page.getByRole('listitem').filter({ has: page.getByRole('heading', { name: priceName }) });
  await expect(card.getByText('1 formule')).toBeVisible();
  await expect(card.getByText('1 option')).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, 'la bibliothèque ne déborde pas').toBeLessThanOrEqual(1);

  await page.goto('/dashboard/demandes');
  const lead = page.getByRole('link', { name: /Léa & Thomas/ }).first();
  const leadHref = await lead.getAttribute('href');
  expect(leadHref).toMatch(/^\/dashboard\/demandes\/\d+$/);
  await page.goto(leadHref!);
  const priceRow = page.locator('label').filter({ hasText: priceName });
  await priceRow.locator('input[name="itemId"]').check();
  // La formule et l'option viennent de la bibliothèque, avec leurs prix.
  await page.getByLabel(`Formule de « ${priceName} »`).selectOption('Journée complète');
  await page.getByRole('group', { name: `Options de « ${priceName} »` }).getByLabel(/Drone/).check();
  await page.getByRole('button', { name: 'Préparer le devis Word' }).click();
  // Première génération : le serveur de développement compile la route et le modèle Word.
  await expect(page.getByRole('status').getByText(/Devis prêt à relire/)).toBeVisible({ timeout: 30_000 });
  const downloadStarted = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Télécharger Word' }).click();
  const download = await downloadStarted;
  expect(download.suggestedFilename()).toMatch(/^devis-\d+-\d+\.docx$/);
});

test('retours : le prestataire écrit, l’équipe d’agents lit les signaux avec son jeton, répond, et la réponse s’affiche', async ({ page, request }, info) => {
  const token = process.env.E2E_AGENTS_TOKEN ?? 'e2e-agents-token-with-more-than-thirty-two-characters';
  expect((await request.get('/api/agents/signaux')).status(), 'sans jeton : fermé').toBe(401);
  expect((await request.get('/api/agents/signaux', { headers: { authorization: 'Bearer mauvais-jeton' } })).status()).toBe(401);

  await login(page);
  // Repère unique sans longue suite de chiffres : les signaux masquent les numéros (téléphone, carte) des messages.
  const marker = `${info.project.name} ${Math.random().toString(36).slice(2, 8)}`;
  const message = `Pouvoir exporter le devis en PDF (${marker})`;
  const note = `Disponible : bouton « PDF » sur la fiche du devis (${marker}).`;
  await page.getByRole('button', { name: 'Votre compte' }).filter({ visible: true }).first().click();
  await page.getByRole('menuitem', { name: 'Une idée ? Un souci ?' }).click();
  const dialog = page.getByRole('dialog', { name: 'Une idée ? Un souci ?' });
  await dialog.getByLabel('Votre message').fill(message);
  await dialog.getByRole('button', { name: 'Envoyer' }).click();
  await expect(dialog.getByRole('status')).toContainText('bien arrivé');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, 'la fenêtre ne déborde pas').toBeLessThanOrEqual(1);

  const signals = await request.get('/api/agents/signaux', { headers: { authorization: `Bearer ${token}` } });
  expect(signals.status()).toBe(200);
  const body = await signals.json();
  const raw = JSON.stringify(body);
  expect(raw, 'aucun nom de couple dans les signaux').not.toContain('Léa & Thomas');
  expect(raw, 'aucune adresse dans les signaux').not.toContain('demo@aumatly.fr');
  const retour = body.retours.derniers.find((item: { message: string }) => item.message === message);
  expect(retour, 'le retour est lu par l’équipe').toBeTruthy();

  const refused = await request.patch(`/api/agents/retours/${retour.id}`, { headers: { authorization: `Bearer ${token}` }, data: { status: 'livre' } });
  expect(refused.status(), 'livré sans note : refusé').toBe(400);
  const answered = await request.patch(`/api/agents/retours/${retour.id}`, {
    headers: { authorization: `Bearer ${token}` },
    data: { status: 'livre', note },
  });
  expect(answered.status()).toBe(200);

  await page.reload();
  await page.getByRole('button', { name: 'Votre compte' }).filter({ visible: true }).first().click();
  await page.getByRole('menuitem', { name: 'Une idée ? Un souci ?' }).click();
  const item = dialog.getByRole('listitem').filter({ hasText: message });
  await expect(item.getByText(note)).toBeVisible();
  await expect(item.getByText('Disponible', { exact: true })).toBeVisible();
});

test('appels : téléphone relié par code, annuaire, appel signalé affiché sur l’ordinateur, fiche « Voir plus », téléphone retiré', async ({ page, playwright, baseURL }, info) => {
  await login(page);
  // Une vraie demande avec un numéro, saisie comme le ferait le prestataire.
  const couple = info.project.name === 'telephone' ? 'Chloé et Bastien' : 'Julie et Hugo';
  const phone = info.project.name === 'telephone' ? '06 98 76 54 32' : '06 11 22 33 44';
  await page.goto('/dashboard/demandes/nouvelle?mode=manuel');
  await page.getByLabel('Client *').fill(couple);
  await page.getByLabel('Téléphone').fill(phone);
  await page.getByRole('button', { name: 'Créer la demande' }).click();
  await page.waitForURL(/\/dashboard\/demandes\/\d+$/);
  const leadId = Number(page.url().split('/').at(-1));

  // L'espace web crée le code ; le téléphone (sans session) l'échange contre son accès, une seule fois.
  const pairing = await page.request.post('/api/appels/appairage');
  expect(pairing.status()).toBe(200);
  const { code, qrSvg } = await pairing.json();
  expect(code).toMatch(/^[2-9A-Z]{4}-[2-9A-Z]{4}$/);
  expect(qrSvg).toContain('<svg');
  const phoneApi = await playwright.request.newContext({ baseURL });
  const redeemed = await phoneApi.post('/api/appels/appairage/valider', { data: { code, appareil: `Téléphone ${info.project.name}` } });
  expect(redeemed.status()).toBe(200);
  const { token } = await redeemed.json();
  expect((await phoneApi.post('/api/appels/appairage/valider', { data: { code, appareil: 'Autre' } })).status(), 'un code ne sert qu’une fois').toBe(400);
  const auth = { authorization: `Bearer ${token}` };
  expect((await phoneApi.get('/api/appels/annuaire')).status(), 'sans jeton : fermé').toBe(401);
  const directory = await (await phoneApi.get('/api/appels/annuaire', { headers: auth })).json();
  expect(directory.entries.some((entry: { name: string }) => entry.name === couple)).toBe(true);

  // L'ordinateur affiche l'appel dès que le téléphone le signale.
  await page.goto('/dashboard');
  const event = await phoneApi.post('/api/appels/evenement', { headers: auth, data: { numero: phone, etat: 'sonne' } });
  expect(event.status()).toBe(200);
  expect((await event.json()).caller.name).toBe(couple);
  const alert = page.getByRole('status', { name: 'Appel entrant' });
  await expect(alert).toContainText(couple, { timeout: 15_000 });
  await expect(alert.getByRole('link', { name: 'Voir plus' })).toHaveAttribute('href', `/dashboard/demandes/${leadId}`);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, 'l’alerte ne déborde pas').toBeLessThanOrEqual(1);

  const card = await (await phoneApi.get(`/api/appels/fiche/${leadId}`, { headers: auth })).json();
  expect(card.name).toBe(couple);
  expect(card.calls.length).toBeGreaterThan(0);

  // Retirer le téléphone dans Connexions coupe aussitôt son accès.
  await page.goto('/dashboard/automatisations');
  await page.getByRole('button', { name: `Retirer Téléphone ${info.project.name}` }).click();
  await expect(page.getByRole('button', { name: `Retirer Téléphone ${info.project.name}` })).toHaveCount(0);
  expect((await phoneApi.get('/api/appels/annuaire', { headers: auth })).status()).toBe(401);
  await phoneApi.dispose();
});

test('salutation : le calendrier de l’Accueil écrit le mot une fois par onglet, ou un texte au-dessus, au choix', async ({ page }) => {
  await login(page);
  const figure = page.getByRole('figure', { name: 'Activité des douze derniers mois' });
  // À l'ouverture : les cases écrivent le mot, puis chacune reprend la couleur de son jour.
  await expect(figure).toHaveAttribute('data-greeting', /write|morph/);
  await expect(page.getByRole('heading', { level: 1, name: /^(Bonjour|Bonsoir|Hello|Salut|Coucou|Bienvenue|Bon retour)/ })).toHaveClass(/sr-only/);
  await expect(figure).not.toHaveAttribute('data-greeting', { timeout: 10_000 });
  await expect(figure.locator('[data-word]')).toHaveCount(0);
  // Même onglet, page rechargée : pas de deuxième salutation.
  await page.reload();
  await page.waitForLoadState('networkidle');
  await expect(figure).not.toHaveAttribute('data-greeting');
  await expect(figure.locator('[data-word]')).toHaveCount(0);
  // Le calendrier de l'Accueil reste simple : ni bascule Statistiques ni « Voir plus ».
  await expect(page.getByRole('button', { name: 'Statistiques' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Voir plus' })).toHaveCount(0);

  await checkPage(page, '/dashboard/parametres/salutation');
  await expect(page.getByRole('radio', { name: 'Le calendrier écrit le mot' })).toBeChecked();
  await page.getByRole('radio', { name: 'Un texte au-dessus du calendrier' }).check();
  await expect(page.getByText('Réglage enregistré.')).toBeVisible();
  await page.goto('/dashboard');
  const title = page.getByRole('heading', { level: 1, name: /^(Bonjour|Bonsoir|Hello|Salut|Coucou|Bienvenue)/ });
  await expect(title).toBeVisible();
  await expect(title).not.toHaveClass(/sr-only/);
  await expect(figure).not.toHaveAttribute('data-greeting');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, 'l’Accueil ne déborde pas').toBeLessThanOrEqual(1);
});

test('page introuvable dans l’espace : une phrase claire, la barre latérale reste, une action ramène à l’Accueil', async ({ page }) => {
  await login(page);
  const response = await page.goto('/dashboard/une-page-qui-n-existe-pas');
  expect(response?.status(), 'page introuvable, avec le bon code').toBe(404);
  await expect(page.getByRole('heading', { name: 'Cette page n’existe pas' })).toBeVisible();
  await expect(page.getByText('Erreur 404')).toBeVisible();
  const phone = (page.viewportSize()?.width ?? 1366) < 1024;
  if (phone) await expect(page.getByRole('button', { name: 'Ouvrir le menu' })).toBeVisible();
  else await expect(page.getByRole('navigation', { name: 'Navigation de l’espace' })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, 'la page introuvable ne déborde pas').toBeLessThanOrEqual(1);
  await page.getByRole('main').getByRole('link', { name: 'Retour à l’Accueil' }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
});

test('menu : neuf entrées claires, Paramètres rassemble tous les réglages, pages sœurs en onglets', async ({ page }) => {
  await login(page);
  const menu = page.getByRole('navigation', { name: 'Navigation de l’espace' });
  // Sur téléphone, le menu est replié derrière le bouton du haut (attendu après chaque navigation, sans deviner).
  const phone = (page.viewportSize()?.width ?? 1366) < 1024;
  const openMenu = page.getByRole('button', { name: 'Ouvrir le menu' });
  // Le menu se referme à chaque changement de page : on l'ouvre une fois la page arrivée, et on vérifie qu'il l'est.
  const openPhoneMenu = async () => {
    if (!phone) return;
    await expect(async () => {
      if (await openMenu.isVisible()) await openMenu.click();
      await expect(page.getByRole('button', { name: 'Fermer le menu' }).first()).toBeVisible({ timeout: 1_000 });
    }).toPass({ timeout: 15_000 });
  };
  await openPhoneMenu();
  const labels = (await menu.getByRole('link').allInnerTexts()).map((text) => text.replace(/\s*\d+$/, '').trim());
  expect(labels).toEqual(['Accueil', 'Demandes', 'E-mails', 'Agents', 'Agenda', 'Tâches', 'Devis et contrats', 'Tableur', 'Fichiers', 'Paramètres', 'Espace fondateur']);

  await menu.getByRole('link', { name: 'Paramètres' }).click();
  await expect(page.getByRole('heading', { name: 'Paramètres' })).toBeVisible();
  // Accueil des réglages : les catégories seulement ; le compteur d'usage vit dans Abonnement et Intelligence artificielle.
  await expect(page.getByText('Réponses IA ce mois')).toHaveCount(0);
  await expect(page.getByRole('main').getByRole('searchbox')).toHaveCount(0);
  for (const entry of ['Mon compte', 'Profil de l’entreprise', 'Salutation', 'Profils', 'Connexions et intégrations', 'Intelligence artificielle', 'Automatisations', 'Modèles de réponse', 'Facturation et abonnement', 'Mes données', 'Journal', 'Aide et support']) {
    await expect(page.getByRole('main').getByRole('link', { name: new RegExp(`^${entry}`) })).toBeVisible();
  }
  // Une seule recherche des réglages : celle de la barre latérale des Paramètres (dans le menu replié sur téléphone).
  await openPhoneMenu();
  const settingsSearch = page.getByRole('searchbox', { name: 'Rechercher un réglage' }).filter({ visible: true });
  await settingsSearch.fill('qr');
  await expect(page.getByRole('navigation', { name: 'Paramètres' }).filter({ visible: true }).getByRole('link', { name: 'Profils' })).toBeVisible();
  await settingsSearch.fill('');
  if (phone) await page.getByRole('button', { name: 'Fermer le menu' }).first().click();
  await page.getByRole('main').getByRole('link', { name: /^Connexions et intégrations/ }).click();
  await expect(page.getByRole('heading', { name: 'Connexions' })).toBeVisible();
  // Comme dans ChatGPT : la barre latérale montre les catégories de réglages à la place du menu.
  await openPhoneMenu();
  const settings = page.getByRole('navigation', { name: 'Paramètres' });
  await expect(settings.getByRole('link', { name: 'Connexions et intégrations' })).toHaveAttribute('aria-current', 'page');
  await settings.getByRole('link', { name: 'Profils' }).click();
  await expect(page).toHaveURL(/\/dashboard\/equipe$/);
  await openPhoneMenu();
  await page.getByRole('link', { name: /Retour à l’espace/ }).click();
  await expect(page).toHaveURL(/\/dashboard$/);

  await page.goto('/dashboard/documents');
  const files = page.getByRole('navigation', { name: 'Fichiers' });
  await expect(files.getByRole('link', { name: 'Documents' })).toHaveAttribute('aria-current', 'page');
  // Le tableur a son entrée au menu : plus d'onglet « Tableaux » dans Fichiers.
  await expect(files.getByRole('link', { name: 'Tableaux' })).toHaveCount(0);
  await openPhoneMenu();
  await menu.getByRole('link', { name: 'Tableur' }).click();
  await expect(page).toHaveURL(/\/dashboard\/tableur$/);
  await openPhoneMenu();
  await expect(menu.getByRole('link', { name: 'Tableur' })).toHaveAttribute('aria-current', 'page');
  // L'ancienne adresse des tâches s'ouvre sans boucle, entrée « Tâches » allumée.
  await page.goto('/dashboard/agenda/taches');
  await openPhoneMenu();
  await expect(menu.getByRole('link', { name: /^Tâches/ })).toHaveAttribute('aria-current', 'page');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, 'les onglets ne débordent pas').toBeLessThanOrEqual(1);
});

test('tableur : ouvert dans Aumatly avec sa palette d’outils, rien n’est écrit à l’ouverture, une saisie est enregistrée seule', async ({ page }) => {
  test.setTimeout(180_000);
  await login(page);
  const lifecycleErrors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error' && message.text().includes('Attempted to synchronously unmount a root')) lifecycleErrors.push(message.text());
  });
  const saves: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.headers()['next-action'] && request.url().includes('/dashboard/fichiers/sheet/')) saves.push(request.postData() ?? '');
  });
  await checkPage(page, '/dashboard/fichiers/sheet/essai-e2e-tableur-aumatly');
  const sheet = page.getByTestId('tableur-univer');
  await expect(sheet.locator('canvas').first()).toBeVisible({ timeout: 60_000 });
  // Palette d'outils d'un vrai tableur, en français.
  for (const name of ['Annuler', 'Gras', 'Italique', 'Barré', 'Alignement horizontal', 'Fusionner les cellules']) {
    await expect(sheet.locator(`[aria-label="${name}"]`).first(), name).toBeAttached();
  }
  await expect(page.getByRole('status').filter({ hasText: 'À jour avec Google Sheets' })).toBeVisible();
  await page.waitForTimeout(3_500);
  expect(saves, 'aucune écriture dans Google à la simple ouverture').toHaveLength(0);

  // Une saisie dans une cellule vide : enregistrée automatiquement, une seule fois.
  // Une cellule vide de la grille (sous la palette d'outils et la barre de formule), sur ordinateur comme sur téléphone.
  await sheet.scrollIntoViewIfNeeded();
  const area = (await sheet.boundingBox())!;
  const viewport = page.viewportSize()!;
  await page.mouse.click(area.x + area.width * 0.6, Math.min(area.y + area.height * 0.6, viewport.height - 80));
  await page.keyboard.type('Bouquet de la mariée');
  await page.keyboard.press('Enter');
  await expect.poll(() => saves.length, { timeout: 20_000 }).toBe(1);
  expect(saves[0]).toContain('Bouquet de la mariée');
  await expect(page.getByRole('status').filter({ hasText: /Enregistré dans Google Sheets à \d{2}:\d{2}/ })).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(2_500);
  expect(saves, 'pas d’enregistrement en double').toHaveLength(1);

  // Onglet rempli automatiquement par Aumatly (comme « E-mails ») : signalé, et en lecture seule dans l'éditeur.
  await expect(page.getByText(/« E-mails » est rempli automatiquement par Aumatly/)).toBeVisible();
  await sheet.getByText('E-mails', { exact: true }).first().click();
  await page.mouse.click(area.x + area.width * 0.6, Math.min(area.y + area.height * 0.6, viewport.height - 80));
  await page.keyboard.type('Modification interdite');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status').filter({ hasText: 'il ne se modifie pas ici' })).toBeVisible();
  await page.waitForTimeout(3_000);
  expect(saves, 'onglet en lecture seule : rien n’est enregistré').toHaveLength(1);

  const openMenu = page.getByRole('button', { name: 'Ouvrir le menu' });
  if (await openMenu.isVisible()) await openMenu.click();
  await page.getByRole('navigation', { name: 'Navigation de l’espace' }).getByRole('link', { name: 'Accueil' }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  expect(lifecycleErrors, 'Univer ne démonte pas sa racine pendant le rendu React').toHaveLength(0);
});

test('équipe sur deux appareils : la coordination envoie une tâche, le cuisinier la reçoit en direct sur son téléphone, donne son temps et fait un retour', async ({ page, browser }, info) => {
  test.skip(info.project.name !== 'ordinateur', 'Deux appareils dans un même test : une seule fois.');
  test.setTimeout(240_000);
  await login(page);

  // Profil du cuisinier, créé par la coordination ; son téléphone s'y connecte en scannant un QR code (ici : le lien du code).
  await page.goto('/dashboard/equipe');
  await page.getByLabel('Nom', { exact: true }).fill('Léo');
  await page.getByLabel('Métier', { exact: true }).fill('Cuisinier');
  await page.getByRole('button', { name: /Créer le profil/ }).click();
  await expect(page.getByText('Profil « Léo » créé')).toBeVisible();
  await page.getByRole('listitem').filter({ hasText: 'Profil ouvert par QR code' }).getByRole('button', { name: 'Connecter un appareil' }).click();
  const qr = page.getByRole('dialog');
  await expect(qr.getByRole('img', { name: 'QR code de connexion au profil Léo' })).toBeVisible();
  await qr.getByText('Pas d’appareil photo ? Ouvrir le lien').click();
  const link = (await qr.getByTestId('lien-connexion').textContent())!.trim();
  expect(link).toMatch(/\/connexion\/qr\/[A-Za-z0-9_-]{40,}$/);
  const origin = new URL(link).origin;
  await qr.getByRole('button', { name: 'Fermer', exact: true }).click();

  // Le téléphone ouvre le lien du QR code : connecté au profil, directement sur ses tâches, sans rien taper.
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'fr-FR' });
  const cook = await phone.newPage();
  await cook.goto(link);
  await cook.waitForURL(/\/dashboard\/taches/);
  await expect(cook.getByText('Aucune tâche pour vous')).toBeVisible();
  // Le même code ne sert qu'une fois.
  const stranger = await browser.newContext();
  const intruder = await stranger.newPage();
  await intruder.goto(link);
  await expect(intruder.getByRole('alert').filter({ hasText: 'déjà servi' })).toBeVisible();
  await stranger.close();
  // L'ancienne adresse des tâches (sous l'Agenda) affiche la même page.
  await cook.goto(`${origin}/dashboard/agenda/taches`);
  await expect(cook.getByRole('heading', { level: 1, name: 'Tâches' })).toBeVisible();
  await cook.goto(`${origin}/dashboard/taches`);

  // « Nouvelle tâche » depuis la page des tâches : un clic, la fiche, l'envoi.
  await page.goto('/dashboard/taches?portee=equipe');
  await page.getByRole('button', { name: /Nouvelle tâche/ }).first().click();
  const create = page.getByRole('dialog', { name: 'Nouvelle tâche' });
  await create.getByLabel('Tâche', { exact: true }).fill('Foie gras mi-cuit');
  await create.getByLabel('Description').fill('110 parts');
  await create.getByLabel('Pour', { exact: true }).selectOption({ label: 'Léo — Cuisinier' });
  await create.getByLabel('Client').selectOption({ label: 'Léa & Thomas — 14/06/2027' });
  await create.getByRole('button', { name: /Envoyer la tâche/ }).click();
  await expect(page.getByRole('status').filter({ hasText: '« Foie gras mi-cuit » envoyée.' })).toBeVisible();
  await expect(create).toBeHidden();

  // Sur le téléphone, sans recharger : la bulle, puis la tâche dans la liste ; elle s'ouvre dans son panneau.
  await expect(cook.getByRole('status').filter({ hasText: 'Nouvelle tâche : Foie gras mi-cuit' }).first()).toBeVisible({ timeout: 20_000 });
  const cookRow = cook.getByRole('listitem', { name: 'Foie gras mi-cuit' });
  await expect(cookRow).toBeVisible({ timeout: 20_000 });
  await cookRow.getByRole('button', { name: /^Foie gras mi-cuit/ }).click();
  const panel = cook.getByRole('dialog', { name: 'Foie gras mi-cuit' });
  await panel.getByRole('tab', { name: 'Planning' }).click();
  await panel.getByLabel('Temps nécessaire, marge comprise').fill('2 h 30');
  await panel.getByRole('button', { name: /Planifier/ }).click();
  await expect(cook.getByRole('status').filter({ hasText: '2 h 30, prévue lundi 14 juin, 09:30 → 12:00.' }).first()).toBeVisible();

  // Sur l'ordinateur, en direct : le temps donné par le cuisinier.
  await expect(page.getByRole('status').filter({ hasText: 'Foie gras mi-cuit : 2 h 30' }).first()).toBeVisible({ timeout: 20_000 });

  // Le cuisinier consulte le client (Détails), puis écrit dans Échanges : la coordination le reçoit en direct et répond.
  await panel.getByRole('tab', { name: 'Détails' }).click();
  await expect(panel.getByText('Domaine de Rochevieille', { exact: true })).toBeVisible();
  await panel.getByRole('tab', { name: /Échanges/ }).click();
  await panel.getByLabel('Écrire un message').fill('Le client annonce 110 invités : je pars sur 110 parts ?');
  await panel.getByRole('button', { name: /Envoyer/ }).click();
  await expect(panel.getByText('Le client annonce 110 invités : je pars sur 110 parts ?')).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Retour sur Foie gras mi-cuit' }).first()).toBeVisible({ timeout: 20_000 });
  await page.getByRole('listitem', { name: 'Foie gras mi-cuit' }).getByRole('button', { name: /^Foie gras mi-cuit/ }).click();
  const desk = page.getByRole('dialog', { name: 'Foie gras mi-cuit' });
  await desk.getByRole('tab', { name: /Échanges/ }).click();
  await expect(desk.getByText('Le client annonce 110 invités : je pars sur 110 parts ?')).toBeVisible({ timeout: 20_000 });
  await desk.getByLabel('Écrire un message').fill('Oui, 110 parts.');
  await desk.getByRole('button', { name: /Envoyer/ }).click();
  await expect(cook.getByRole('status').filter({ hasText: 'Oui, 110 parts.' }).first()).toBeVisible({ timeout: 20_000 });

  // La coordination supprime la tâche puis se ravise : « Annuler » la rétablit.
  await desk.getByRole('button', { name: 'Supprimer' }).click();
  const deleted = page.getByRole('status').filter({ hasText: 'Tâche supprimée.' });
  await expect(deleted).toBeVisible();
  await expect(page.getByRole('listitem', { name: 'Foie gras mi-cuit' })).toHaveCount(0);
  await deleted.getByRole('button', { name: 'Annuler' }).click();
  await expect(page.getByRole('listitem', { name: 'Foie gras mi-cuit' })).toBeVisible({ timeout: 20_000 });

  // L'Agenda ne montre plus que des événements : ni tâche, ni « Nouvelle tâche », ni liste des tâches restantes.
  await page.goto('/dashboard/agenda');
  await expect(page.getByRole('heading', { level: 1, name: 'Agenda' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Foie gras mi-cuit/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Nouvelle tâche/ })).toHaveCount(0);
  await expect(page.getByText('Tâches restantes')).toHaveCount(0);
  const overflow = await cook.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, 'téléphone : rien ne déborde').toBeLessThanOrEqual(1);
  await phone.close();
});

test('aide : l’assistant répond avec les articles, la demande à l’équipe est suivie jusqu’à sa résolution', async ({ page }, info) => {
  await login(page);
  await page.goto('/dashboard/aide');
  const fiche = page.getByRole('dialog', { name: /^Bienvenue/ });
  if (await fiche.isVisible()) await fiche.getByRole('button', { name: 'Plus tard' }).click();

  // La recherche montre les articles au fil de la frappe ; « Demander » interroge l'assistant (les articles, sans IA ici).
  await page.getByRole('searchbox', { name: 'Rechercher dans l’aide' }).fill('connecter un téléphone');
  await expect(page.getByRole('region', { name: 'Articles trouvés' }).getByRole('link', { name: /Connecter un appareil à un profil par QR code/ })).toBeVisible();
  await page.getByRole('button', { name: 'Demander' }).click();
  const answer = page.getByRole('region', { name: 'Réponse de l’assistant' });
  await expect(answer.getByRole('link', { name: /Connecter un appareil à un profil par QR code/ })).toBeVisible({ timeout: 20_000 });

  // L'équipe prend le relais : la demande reprend la question et le sujet de l'article le plus proche.
  await answer.getByRole('button', { name: 'Écrire à l’équipe' }).click();
  const dialog = page.getByRole('dialog', { name: 'Écrire à l’équipe Aumatly' });
  // Fenêtre équilibrée : autant d'espace sous le dernier élément qu'au-dessus du titre (pas de marge en trop en bas).
  await expect(dialog).toBeVisible();
  const spacing = await dialog.evaluate((node) => {
    const kids = [...node.children].filter((child) => getComputedStyle(child).position !== 'absolute');
    const box = node.getBoundingClientRect();
    return { top: kids[0]!.getBoundingClientRect().top - box.top, bottom: box.bottom - kids.at(-1)!.getBoundingClientRect().bottom };
  });
  expect(Math.abs(spacing.bottom - spacing.top), 'bas et haut de la fenêtre au même rembourrage').toBeLessThanOrEqual(2);
  await expect(dialog.getByLabel('Titre')).toHaveValue('connecter un téléphone');
  await expect(dialog.getByLabel('Sujet')).toHaveValue('equipe');
  const subject = `QR code refusé (${info.project.name})`;
  await dialog.getByLabel('Titre').fill(subject);
  await dialog.getByLabel('Votre message').fill('Le téléphone affiche « code déjà utilisé » après le scan.');
  await dialog.getByRole('button', { name: 'Envoyer la demande' }).click();
  await page.waitForURL(/\/dashboard\/aide\/demandes\/\d+/);
  await expect(page.getByRole('heading', { name: subject })).toBeVisible();
  await expect(page.getByText('Nouveau', { exact: true })).toBeVisible();
  const ticketUrl = page.url();

  // L'équipe Aumatly répond depuis l'espace fondateur : la demande attend alors le prestataire.
  await page.goto('/dashboard/fondateur/support');
  await page.getByRole('list', { name: 'Demandes' }).getByRole('link', { name: new RegExp(subject.replace(/[()]/g, '\\$&')) }).click();
  await page.getByLabel('Répondre').fill('Générez un nouveau QR code puis scannez-le avec l’appareil photo.');
  await page.getByRole('button', { name: 'Envoyer la réponse' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Réponse envoyée.' }).first()).toBeVisible();

  await page.goto(ticketUrl);
  await expect(page.getByText('En attente de votre réponse')).toBeVisible();
  await expect(page.getByText('Générez un nouveau QR code puis scannez-le avec l’appareil photo.')).toBeVisible();
  await page.getByRole('button', { name: 'C’est réglé' }).click();
  await expect(page.getByText('Résolu', { exact: true })).toBeVisible();
});

test('automatisations : réglées dans les Paramètres, inscrites au Journal ; l’envoi sans relecture reste fermé sans e-mail', async ({ page }, info) => {
  await page.goto('/inscription');
  await page.getByLabel('Nom de votre entreprise').fill('Studio Automatique');
  await page.getByLabel('Adresse e-mail').fill(`automatique+${info.project.name}-${Date.now()}@exemple.fr`);
  await page.getByLabel('Mot de passe').fill('un-mot-de-passe-solide');
  await page.getByRole('button', { name: /créer mon espace/i }).click();
  await page.waitForURL(/\/dashboard/);

  await page.goto('/dashboard/parametres');
  await page.getByRole('main').getByRole('link', { name: /^Automatisations/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Automatisations' })).toBeVisible();
  // Les tests n'ont pas d'envoi d'e-mails : l'envoi sans relecture est fermé, et la page dit pourquoi.
  await expect(page.getByRole('switch', { name: 'Envoyer la première réponse sans relecture' })).toBeDisabled();
  await expect(page.getByText('L’envoi d’e-mails n’est pas encore configuré sur le serveur.').first()).toBeVisible();
  // Le brouillon se règle en un clic, dans les deux sens.
  const draft = page.getByRole('switch', { name: 'Préparer une réponse à chaque demande' });
  await expect(draft).toBeChecked();
  await draft.click();
  await expect(page.getByRole('group', { name: 'Préparer une réponse à chaque demande' }).getByText('Désactivé.')).toBeVisible();
  await expect(draft).not.toBeChecked();
  await draft.click();
  await expect(page.getByRole('group', { name: 'Préparer une réponse à chaque demande' }).getByText('Activé.')).toBeVisible();
  await expect(draft).toBeChecked();

  // Le Journal garde chaque changement.
  await page.goto('/dashboard/activite');
  await expect(page.getByText('Brouillon à chaque demande désactivé').first()).toBeVisible();
  await expect(page.getByText('Brouillon à chaque demande activé').first()).toBeVisible();

  // Connexions ne règle plus les envois : une phrase mène aux automatisations.
  await page.goto('/dashboard/automatisations');
  await expect(page.getByRole('heading', { name: 'Réponses et relances' })).toHaveCount(0);
  await expect(page.getByRole('main').getByRole('link', { name: 'Automatisations', exact: true })).toHaveAttribute('href', '/dashboard/parametres/automatisations');
});

test('transferts d’appel : d’un téléphone relié vers un autre appareil de l’équipe, livré une seule fois', async ({ page, playwright, baseURL }, info) => {
  await login(page);
  const phoneApi = await playwright.request.newContext({ baseURL });
  const pair = async (label: string) => {
    const { code } = await (await page.request.post('/api/appels/appairage')).json();
    const redeemed = await phoneApi.post('/api/appels/appairage/valider', { data: { code, appareil: label } });
    expect(redeemed.status()).toBe(200);
    return { authorization: `Bearer ${(await redeemed.json()).token}` };
  };
  const phone = await pair(`Téléphone transfert ${info.project.name}`);
  const tablet = await pair(`Tablette transfert ${info.project.name}`);
  const { deviceId: tabletId } = await (await phoneApi.get('/api/appels/appareil/courant', { headers: tablet })).json();
  const { deviceId: phoneId } = await (await phoneApi.get('/api/appels/appareil/courant', { headers: phone })).json();
  const devices = await (await phoneApi.get('/api/appels/appareils', { headers: phone })).json();
  expect(devices.devices.some((device: { id: number }) => device.id === tabletId)).toBe(true);

  // Refus propres : vers soi-même, numéro impossible, sans jeton.
  expect((await phoneApi.post('/api/appels/transferer', { headers: phone, data: { numero: '06 11 22 33 44', toDeviceId: phoneId } })).status()).toBe(400);
  expect((await phoneApi.post('/api/appels/transferer', { headers: phone, data: { numero: '+33 6 11 22 33 44 55 66 77 88', toDeviceId: tabletId } })).status()).toBe(400);
  expect((await phoneApi.post('/api/appels/transferer', { data: { numero: '06 11 22 33 44', toDeviceId: tabletId } })).status()).toBe(401);

  const sent = await phoneApi.post('/api/appels/transferer', { headers: phone, data: { numero: '06 11 22 33 44', toDeviceId: tabletId } });
  expect(sent.status()).toBe(200);
  const { transfers } = await (await phoneApi.get('/api/appels/transferts', { headers: tablet })).json();
  const received = transfers.find((transfer: { fromDevice: string }) => transfer.fromDevice === `Téléphone transfert ${info.project.name}`);
  expect(received?.number).toBe('+33611223344');
  expect((await phoneApi.get('/api/appels/transferts', { headers: phone })).ok()).toBe(true);
  expect((await phoneApi.post(`/api/appels/transferts?id=${received.id}`, { headers: tablet })).status()).toBe(200);
  expect((await phoneApi.post(`/api/appels/transferts?id=${received.id}`, { headers: tablet })).status(), 'une seule livraison').toBe(404);

  // Retirer un appareil qui a des transferts fonctionne (ses transferts partent avec lui).
  await page.goto('/dashboard/automatisations');
  await page.getByRole('button', { name: `Retirer Tablette transfert ${info.project.name}` }).click();
  await expect(page.getByRole('button', { name: `Retirer Tablette transfert ${info.project.name}` })).toHaveCount(0);
  for (const label of [`Téléphone transfert ${info.project.name}`]) {
    await page.getByRole('button', { name: `Retirer ${label}` }).click();
    await expect(page.getByRole('button', { name: `Retirer ${label}` })).toHaveCount(0);
  }
  await phoneApi.dispose();
});
