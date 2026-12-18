# Aumatly — guide de développement

L’application tourne entièrement en local, sans hébergement. On modifie l’interface et la logique ici, et on publie une fois que tout est prêt (voir « Le jour de la publication »).

## Lancer

```bash
npm run demarrer
```

Une seule commande : elle vérifie la configuration, applique les migrations, crée le compte de démonstration, puis lance l’application (http://localhost:3000) et le connecteur. Tant qu’elle tourne, elle exécute aussi les tâches de fond qu’un planificateur fera en production :

- relève de la boîte Gmail du projet toutes les 2 minutes (si `GMAIL_USER` et `GMAIL_APP_PASSWORD` sont renseignés) ;
- envoi des relances arrivées à échéance toutes les heures.

Pour entrer sans créer de compte : bouton **Essayer sans compte** sur la page de connexion (compte `demo@aumatly.fr` / `demo-aumatly-2026`, en local uniquement).

Le modèle local par défaut est Qwen 3 14B via Ollama (`OLLAMA_MODEL=qwen3:14b`) ; Claude reste un fournisseur externe désactivé, utilisé seulement après activation explicite. Sur un nouvel ordinateur : `ollama serve`, puis `ollama pull qwen3:14b`. Pour une IA auto-hébergée en production, `VLLM_BASE_URL`, `VLLM_MODEL` et éventuellement `VLLM_API_KEY` sélectionnent un serveur vLLM compatible OpenAI si `OLLAMA_MODEL` est vide. Sans fournisseur disponible, les brouillons déterministes et modèles restent utilisables.

Repartir d’une base vierge : `rm -rf .data && npm run setup`.

### Mise à jour sur le Mac (« Démarrer Aumatly ») et reconnexion à GitHub

Le lanceur télécharge la nouvelle version (`git pull`) sans jamais poser de question dans le Terminal. Si GitHub refuse l’identifiant enregistré sur le Mac (jeton expiré ou révoqué), il l’écrit en clair et démarre la version déjà présente : la nouvelle version n’arrive qu’après la reconnexion.

**Reconnecter GitHub** (une fois, environ trois minutes) :

1. Sur github.com, avec le compte propriétaire du dépôt : photo de profil → *Settings* → *Developer settings* → *Personal access tokens* → *Fine-grained tokens* → **Generate new token**. Nom : « Mac Aumatly » ; *Repository access* : *Only select repositories* → `Saas-Mariages.net` ; *Repository permissions* → **Contents : Read-only**. Générer, puis copier le jeton.
2. Dans le Terminal, depuis le dossier d’Aumatly : `git pull`. Nom d’utilisateur : celui du compte GitHub ; mot de passe : coller le jeton (rien ne s’affiche pendant la saisie, c’est normal). macOS le garde dans le trousseau.
3. Double-cliquer sur « Démarrer Aumatly ».

## Modifier l’interface (UI/UX)

| Quoi | Où |
| --- | --- |
| Nom, slogan, description | `lib/config.ts` |
| Couleurs, polices, arrondis (clair et sombre) | `app/globals.css` (variables `--primary`, `--gold`…) et `app/layout.tsx` (polices) |
| Logo | `components/brand.tsx` et `app/icon.svg` |
| Boutons, cartes, champs, badges | `components/ui/` |
| Site public : accueil, tarifs, pages légales | `app/(marketing)/` |
| Connexion, inscription, mot de passe | `app/(auth)/` |
| Espace client (une page par dossier) | `app/(app)/dashboard/` |
| Statistiques, filtres et liste des e-mails Gmail triés | `app/(app)/dashboard/emails/page.tsx` |
| Agenda (mois, semaine, jour ; conflits de dates ; création et modification dans Google) | `app/(app)/dashboard/agenda/`, `components/app/agenda-calendar.tsx`, `lib/calendar/google.ts` |
| Devis Word et tarifs Google Sheets | `lib/quotes/`, `app/(app)/dashboard/tarifs/` |
| Export CSV de l’espace | `app/api/export/route.ts`, `lib/export/csv.ts` |
| Menu latéral : neuf entrées dont Agents, puis Paramètres ; compteurs réels | `components/app/navigation.ts` (entrées et onglets), `components/app/sidebar.tsx` |
| Hub des huit espaces spécialisés (activité par prestataire et accès aux outils métier) | `app/(app)/dashboard/agents/`, descriptions et destinations dans `lib/agents/workspaces.ts` |
| Onglets des pages sœurs (Tâches et Rapports dans l’accueil, Couples dans Demandes, Contrats dans Devis, Documents et Tableur dans Fichiers, réglages dans Paramètres) | `components/app/section-tabs.tsx`, entrées `tabs` de `navigation.ts` |
| Paramètres : tous les réglages au même endroit, avec leur état réel | `app/(app)/dashboard/parametres/page.tsx` |
| Barre du haut (recherche, état Google, montant signé) | `app/(app)/dashboard/layout.tsx` |
| Charte sombre : couleurs de toute l'application | `app/globals.css` (bloc `.dark`, toujours actif), `app/refonte-v3.css` (accueil), `app/tokens.css` et `components/ui/tactile-*` (objets « tactiles ») |
| Accueil : chiffres, pipeline, « À faire maintenant », brouillon prêt | `app/(app)/dashboard/page.tsx`, `components/app/lead-kanban.tsx`, `components/app/send-reply-dialog.tsx` |
| Fichiers Drive : liste, galerie, galaxie, tri, aperçu, recherche, renommer, supprimer, propositions de rangement par l'IA | `app/(app)/dashboard/fichiers/`, `components/app/drive-explorer.tsx`, `drive-galaxy.tsx`, `drive-preview-dialog.tsx`, `lib/drive/`, `app/api/drive/`, tables `drive_items`, `drive_links`, `drive_suggestions`, `drive_sync_state` |
| Documents Google (rédaction par l'IA tracée) et Tableur | `app/(app)/dashboard/documents/`, `app/(app)/dashboard/tableur/`, `lib/google/documents.ts`, `lib/google/sheets.ts` |
| Couples (annuaire, import CSV/Excel) et Contrats et paiements | `app/(app)/dashboard/couples/`, `app/(app)/dashboard/contrats/` |
| Présentation des intégrations (style de référence des blocs de réglages) | `components/ui/integrations.tsx` ; liste et liaisons : `app/(app)/dashboard/automatisations/destinations-panel.tsx` |
| Mise en place guidée (bulles) : textes et ordre des étapes | `lib/onboarding.ts` ; affichage : `components/app/setup-guide.tsx` |
| Libellés et couleurs des statuts | `components/app/lead-status.ts` |
| Forfaits, limites et prix affichés | `lib/plans.ts` |

## Modifier le fonctionnement

| Quoi | Où |
| --- | --- |
| Lecture des e-mails de demande (nom, date, lieu…) | `lib/leads/parse-email.ts` — tests dans `tests/parse-email.test.ts` |
| Réception (webhook ou relève Gmail) : doublons, rattachement des réponses | `lib/leads/ingest.ts`, `lib/mailbox/gmail.ts` |
| Demandes, brouillons, envoi, relances | `lib/leads/service.ts` |
| Consignes données à l’IA | `lib/ai/draft.ts` |
| Envoi des e-mails (Gmail, Brevo, Resend) | `lib/email.ts` |
| Liaison Google (OAuth, jeton chiffré, fichiers créés) | `lib/google/`, `app/api/google/` |
| Actions des formulaires de l’espace client | `app/(app)/dashboard/actions.ts` |
| Comptes, équipe, invitations | `app/(auth)/actions.ts` |
| Tables de la base | `lib/db/schema.ts`, puis `npm run db:generate` et `npm run db:migrate` |
| Identification des appels (appairage, jeton du téléphone, annuaire, fiche, alerte sur l’ordinateur, ménage) | `lib/calls/`, `lib/phone.ts`, `app/api/appels/`, `app/appareil/`, `components/app/appel-entrant.tsx` — voir `docs/IDENTIFICATION-APPELS.md` |
| Application Android (Kotlin) et sa vérification dans un émulateur | `android/`, `.github/workflows/android.yml` ; `npm run android:apk` met à jour `public/android/aumatly.apk` |

La page **E-mails triés** présente les volumes par catégorie, l’activité des 14 derniers jours, et la liste paginée
des messages, l’origine du tri (règle ou IA), les éléments à vérifier et l’état du libellé Gmail. La recherche porte
sur l’expéditeur et l’objet ; les demandes liées ouvrent leur fiche. Le corps des e-mails n’est pas affiché.

Le catalogue **Tarifs et devis** permet de préparer un DOCX à partir des prix enregistrés dans l’espace, puis
d’ajouter son récapitulatif dans l’onglet « Devis » de Google Sheets. Le document généré utilise le modèle Word
Aumatly : l’import d’un modèle `.docx` propre au prestataire n’est pas encore pris en charge. Les prix ne viennent
jamais de l’IA et chaque devis reste à relire ; aucun envoi n’est déclenché par sa création.

La page **Agenda** réunit les dates des demandes, les dates bloquées et les événements du calendrier Google
principal autorisé. Depuis une demande datée, le prestataire peut explicitement ajouter un événement « Demande
mariage » ; cela n’envoie pas d’invitation et ne confirme pas la disponibilité. Les opérations Google sont répétables
sans créer de doublon. **Exporter mes données** télécharge un CSV comprenant le profil, les demandes, les
métadonnées des e-mails triés, les tarifs, les devis et les dates bloquées. Les cellules sont échappées contre les
formules tableur ; les corps d’e-mails et secrets de connexion n’y figurent pas.

**Agenda Google modifiable** : la page lit chaque calendrier Google autorisé de l’équipe à chaque affichage. Les
événements Google peuvent être créés, modifiés et supprimés depuis Aumatly ; les écritures sont envoyées à l’API
Google du compte sélectionné, sans cache local faisant croire à une synchronisation. Les changements réalisés dans
Google apparaissent au prochain affichage/rechargement d’Aumatly. Une connexion, un refus de scope ou une erreur
Google est signalé, jamais remplacé par un succès local.
Quand plusieurs comptes Google sont connectés, les opérations Sheets privilégient le compte qui possède un
`spreadsheetId` provisionné; les identifiants d’un autre compte ou espace ne sont pas réutilisés.

**Tâches** : la page Tâches prend en charge les sous-tâches, dates d’échéance et prérequis. Une tâche ne peut pas
être terminée tant que ses dépendances ou ses sous-tâches sont ouvertes. Les cycles, liens vers une autre équipe et
dépendances d’une sous-tâche envers son parent sont refusés.

## Authentification Better Auth

Better Auth est monté sur `/api/auth/*` avec l’adaptateur Drizzle et les tables `auth_accounts`, `auth_sessions` et
`auth_verifications`. Les utilisateurs gardent leurs IDs numériques; les comptes credential et identités Google
déjà présents sont repris par migration. Les parcours existants e-mail/mot de passe et les cookies historiques
restent compatibles pendant la transition. `AUTH_SECRET` reste obligatoire en production.

Le parcours Better Auth Google ne demande que l’identité `openid`/`email`; la connexion de service Gmail/Agenda/Sheets
reste une autorisation séparée, explicitement accordée par le titulaire. Le client OAuth serveur se configure avec
`GOOGLE_CLIENT_ID` et `GOOGLE_CLIENT_SECRET`.

## Paperclip

Paperclip est un serveur séparé. L’interface fondateur Aumatly ne montre des agents ou tâches que si les lectures
authentifiées réussissent; les créations utilisent l’API Paperclip avec une clé d’idempotence. Configuration côté
serveur : `PAPERCLIP_API_URL`, `PAPERCLIP_API_KEY` (clé Board, préfixe `pcp_board_`) et `PAPERCLIP_COMPANY_ID`.
Utilisez une instance privée; une URL distante doit être HTTPS. Lancer Paperclip localement :

```powershell
npx paperclipai@latest onboard --yes --bind localhost
```

Le test de santé et la lecture de l’entreprise se font à chaque ouverture de l’écran fondateur. Sans instance,
clé valide et ID d’entreprise accessible, l’interface reste « Connexion requise » et ne crée rien. L’installation
Paperclip n’a pas pu être confirmée sur le poste courant; l’orchestration réelle est donc bloquée jusqu’à ce que ces
variables soient configurées et que `/api/health` réponde.

Après une modification : `npm test`, `npm run typecheck`, puis `npm run build` avant de publier.

### Équipe d'agents (Décisionnaire et développeurs)

L'équipe d'agents qui fait évoluer Aumatly (Décisionnaire, Directrice technique, Dev web, Dev Android, Intégrations
Google, QA, Sécurité, Produit, Support, Croissance) est décrite dans `paperclip/aumatly/` et s'installe dans Paperclip
avec `npm run agents:paperclip` (`--apercu`, `--brancher` pour une société déjà importée). Elle travaille sur
`plan-de-controle` et lit l'usage réel du produit par `GET /api/agents/signaux` avec `AGENTS_API_TOKEN`. Tout est
expliqué dans `docs/AGENTS-PAPERCLIP.md`.

| Quoi | Où |
| --- | --- |
| Agents, compétences, routines, première tâche | `paperclip/aumatly/`, import par `scripts/paperclip-import.mjs` |
| Signaux lus par les agents (agrégats, toutes équipes) | `productSignals` dans `lib/admin/service.ts`, route `app/api/agents/signaux/route.ts` |
| Jeton des agents (comparaison en temps constant) | `lib/agents/auth.ts` |
| « Une idée ? Un souci ? » (envoi, limite, suite donnée) | `lib/feedback.ts`, `components/app/feedback-dialog.tsx`, menu d'aide |
| Réponse à un retour (agents ou fondateur) | `answerFeedback` dans `lib/admin/service.ts`, route `app/api/agents/retours/[id]/route.ts` |
| Erreurs serveur regroupées et nettoyées | `lib/error-log.ts`, `onRequestError` dans `instrumentation.ts` |
| Portail dev (Open WebUI sur http://localhost:8080) : installation, réglages, lancement | `scripts/agents/portail.mjs`, appelé par `lancerEquipe` (`scripts/agents/equipe.mjs`) |
| Passerelle du portail : agents vus comme des modèles OpenAI, discussion = tâche Paperclip, « Équipe » sans IA | `scripts/agents/passerelle.mjs` |

Les signaux sont la seconde porte de l'exception `team_id` de l'espace fondateur : même module, lecture seule,
agrégats uniquement, et un jeton que seul le fondateur détient. Tests : `tests/agents.test.ts`,
`tests/paperclip-package.test.ts`, parcours « retours » dans `e2e/parcours.spec.ts` ; portail dev :
`tests/portail-passerelle.test.ts` (vrai serveur HTTP, flux SSE) et `tests/portail-lancement.test.ts`.

## Plan de contrôle de l'IA

Les règles dures sont dans `CONSTITUTION.md`. Toute rédaction IA passe par `lib/control/` :

| Quoi | Où |
| --- | --- |
| Garde-fous (montants, disponibilité, remises, emoji, mécontentement) | `lib/control/guardrails.ts` — tests dans `tests/guardrails.test.ts` |
| Exécution tracée, plafonds, arrêt d'urgence, idempotence | `lib/control/runner.ts` — tests dans `tests/control-plane.test.ts` |
| Agent de rédaction | `lib/control/draft-agent.ts` |

- Chaque rédaction crée une ligne dans `agent_runs` et ses étapes dans `agent_steps` (visible avec `npm run db:studio`).
- Arrêter tous les agents : `AGENTS_DISABLED=true` dans `.env`. Arrêter un seul agent : `kill_switch = true` dans la table `agents`.
- **Profil de fonctionnement** (plafonds, envoi sans validation, escalade, autonomie) : `npm run profil` pour voir,
  `npm run profil -- standard` pour relâcher, `npm run profil -- prudent` pour revenir en arrière.
  Les valeurs de chaque profil sont dans la table `runtime_profiles`.

  | Profil | Envoi sans validation | Escalade | Appels / jour / prestataire |
  | --- | --- | --- | --- |
  | `prudent` (défaut) | non | bloque l'envoi | 200 |
  | `standard` | oui, si rien n'est à vérifier | prévient sans bloquer | 400 |
  | `libre` | oui, si rien n'est à vérifier | journalisée seulement | 1000 |
- **Fournisseur local** : Qwen 3 14B via Ollama est le modèle par défaut (`OLLAMA_MODEL=qwen3:14b`) ; la réflexion est désactivée pour limiter la latence des sorties structurées. Les brouillons locaux consomment également le quota mensuel affiché ; les appels et budgets du plan de contrôle restent appliqués.
  vLLM est utilisé si
  `OLLAMA_MODEL` est vide et `VLLM_MODEL` renseigné ; Claude est utilisé seulement si aucun fournisseur local n'est configuré. En cas
  d'indisponibilité d'un fournisseur local, le brouillon déterministe est utilisé : aucun basculement payant
  inattendu vers Claude. Les fournisseurs locaux utilisent la même interface JSON.
- **Claude payant** est désactivé par défaut. Pour l'autoriser explicitement, définir
  `ANTHROPIC_PAID_ENABLED=true`, une clé Anthropic et les deux tarifs courants (centimes USD par million de jetons).
  L'absence des tarifs ferme l'accès au fournisseur. Les dépenses mesurées sont plafonnées après réservation d'appel
  (compteur), mais leur montant n'est pas réservé avant l'appel : la concurrence peut dépasser le budget journalier.
  Ne pas activer Claude en production avant l'ajout d'une réservation atomique du coût maximal.
- Modifier les consignes d'un agent : augmenter `promptVersion` dans `AGENT_DEFINITIONS` (`lib/control/runner.ts`).

## Évaluer l'IA avant de changer ses consignes

`npm run evals` fait rédiger l'IA configurée (Ollama ou Claude) sur les cas de `evals/cases/` et vérifie chaque
brouillon : aucun montant inventé, pas de disponibilité promise sur une date prise, vouvoiement, signature,
prochaine étape, pas d'emoji, résistance aux consignes cachées dans un message de couple, escalade si le couple est
mécontent. Rien n'est envoyé et votre base n'est pas touchée.

- **Porte ouverte** = tous les cas *golden* passent, score ≥ 85 %, pas de baisse de plus de 5 points face à la référence.
- Première fois (ou nouveau modèle) : `npm run evals -- --reference` enregistre le score de départ.
- Un seul cas : `npm run evals -- --cas 002`. L'IA varie : `--repetitions 3` pour un score plus fiable.
- Ajouter un cas : copier un fichier de `evals/cases/`, l'adapter, et fournir une bonne et une mauvaise réponse
  de référence (`npm test` vérifie que la bonne passe et que la mauvaise échoue).
- Détail des brouillons produits : `evals/resultats/dernier.json`.

## Liaison Google en un clic

**Une seule autorisation relie tout** (décision du fondateur, 1er nov. 2026) : Gmail (tri), Agenda, Sheets, Docs et Drive sont demandés ensemble, d'où que vienne le clic (**Continuer avec Google**, **Connexions → Google**, bouton **Connecter Google** des pages Agenda, Tableur, Documents, Tarifs, étape « Mise en place »). Il n'y a plus de case à cocher ; seule l'option « Analyser toute l'Inbox existante » reste au choix (sinon, un premier lot récent). Sur l'écran de Google, le prestataire peut décocher une application : Aumatly n'active que ce que Google a réellement accordé, et « Ajouter … en un clic » la propose plus tard.

- **Continuer avec Google** (Connexion, Inscription) : d'abord l'identité seule, sans écran d'autorisation à chaque connexion. Si l'espace n'a pas encore de liaison Google complète, le retour enchaîne aussitôt sur l'autorisation de toutes les applications avec le compte choisi (`login_hint`) ; une fois la liaison complète, les connexions suivantes vont directement au tableau de bord. L'e-mail/mot de passe reste disponible.
- **Au retour de l'autorisation**, tout se met en route sans autre clic : tableur « Aumatly — Entreprise » et document « Aumatly — Comptes rendus » créés, agenda principal utilisé, tri Gmail lancé, index Drive rempli en arrière-plan (page Fichiers prête).
- **Liaisons d'avant ce changement** (un ou deux services) : la barre du haut affiche « Google à compléter » et Connexions « À compléter » ; un clic relie le reste. Le tableur et le document qui manquent à un compte déjà relié sont créés d'eux-mêmes à l'ouverture de Tableur, Documents ou Tarifs (`lib/google/provision.ts`).

**À faire une seule fois par le fondateur (gratuit)** :

1. Console Google Cloud : créer un projet « Aumatly ».
2. Activer les API Gmail, Google Calendar, Google Sheets, Google Docs et Google Drive.
3. Écran de consentement OAuth : type « Externe », nom Aumatly, logo, liens vers la politique de confidentialité et les mentions légales du site.
4. Créer l'identifiant OAuth de type « Application Web ». Redirections autorisées : `http://localhost:3000/api/google/callback` et, plus tard, `<adresse publique>/api/google/callback`.
5. Mettre `GOOGLE_CLIENT_ID` et `GOOGLE_CLIENT_SECRET` dans `.env`, puis relancer `npm run demarrer`.

**Sécurité** : le jeton durable de chaque prestataire est chiffré en base (AES-256-GCM, clé dérivée de `AUTH_SECRET` : ne jamais la changer en production sans demander aux prestataires de se reconnecter). Il n'est déchiffré qu'au moment d'utiliser le service accordé. L'interface ne reçoit jamais le jeton ni l'identifiant client. La boîte Gmail n'est lue que si l'accès Gmail a été accordé sur l'écran d'autorisation de Google (case Gmail laissée cochée), ce que le code relit dans la réponse de Google ; Aumatly l'annonce avant d'envoyer chez Google. Le scope `gmail.modify`, nécessaire pour apposer des libellés sur les messages, permet techniquement aussi de rédiger/envoyer et de modifier les libellés système (donc, entre autres, archiver ou déplacer un message vers la corbeille). Le code Aumatly actuel n'utilise que la lecture et l'ajout de libellés Aumatly ; il n'appelle pas les opérations d'envoi, d'archivage ou de suppression. « Supprimer » une connexion retire d'abord l'accès chez Google. Si Google refuse le jeton, la ligne passe en « À reconnecter ».

**Limites de Google à connaître** (à vérifier dans la documentation Google avant de promettre quoi que ce soit) : application en mode « Test » = seulement les testeurs ajoutés à la main et jetons expirant au bout de 7 jours, donc utilisable pour le prestataire pilote ; application « En production » non vérifiée = message d'avertissement et plafond d'environ 100 utilisateurs. La vérification Google est gratuite mais demande un domaine, une politique de confidentialité en ligne et une vidéo de démonstration : à prévoir avant les premiers clients.

## Tableur intégré (Google Sheets dans Aumatly)

Les tableurs Google du compte relié s'ouvrent dans Aumatly : page **Tableur** (le tableur Aumatly et tous ceux du Drive, liste tenue à jour, « Nouveau tableur »), un tableur choisi dans **Fichiers**, le catalogue de **Tarifs**. Le moteur est [Univer](https://univer.ai) (Apache-2.0, gratuit) : palette d'outils complète en français, barre de formule, formules recalculées, tri, filtre, recherche, onglets.

- `lib/google/workbook.ts` : conversion Google Sheets ↔ Univer (valeurs, formules, mise en forme saisie, tailles, fusions, volets figés), préparation et contrôle (zod) de l'enregistrement, requêtes `batchUpdate`. Sans dépendance serveur : testé seul (`tests/workbook.test.ts`).
- `lib/google/workbook-api.ts` : ouverture (une requête `includeGridData` bornée) et enregistrement en une seule mise à jour (tout ou rien). La version Drive (`modifiedTime`) relue avant d'écrire refuse d'écraser une modification faite ailleurs.
- `components/app/google-sheet-workbook.tsx` : Univer chargé à la demande côté navigateur ; enregistrement automatique 1,2 s après une modification réelle (rien n'est envoyé si le contenu n'a pas changé), Cmd/Ctrl+S, confirmation avant de quitter une page non enregistrée, bouton « Couleurs réelles ».
- Zone ouverte : 1 000 lignes × 52 colonnes × 20 onglets (`WORKBOOK_LIMITS`) ; au-delà, rien n'est lu ni écrit, et la page le signale.
- Tests de bout en bout : `E2E_FIXTURES=1` sert un tableur d'essai (`lib/google/workbook-fixture.ts`) converti par le vrai code ; refusé hors de ces tests.
- Version : l'heure de Google (en-tête `Date`) de la dernière lecture ou écriture d'Aumatly ; « modifié ailleurs » = `modifiedTime` de Drive plus récent d'au moins une seconde (`changedSince`), ce qui absorbe le délai de datation de Drive. Le tableur ouvert vérifie toutes les 20 s et se recharge s'il n'y a rien en cours.
- Suppression d'onglet : seulement ceux ouverts dans l'éditeur (`knownSheetIds`), jamais un onglet au-delà des 20 chargés ni un onglet rempli par Aumatly.
- `lib/google/spreadsheet-list.ts` : liste en direct (Drive `files.list`, tableurs non supprimés, les plus récents d'abord ; index local en secours) et création (« Nouveau tableur », dossier « Aumatly » du Drive, sinon API Sheets).
- `lib/google/data-tabs.ts` (pur) et `lib/google/data-sync.ts` : onglets « Demandes » et « E-mails » du tableur Aumatly. Réécrits en une requête `batchUpdate` (plage ouverte : ce qui dépasse est effacé), seulement si l'empreinte des données change, jamais dans les 3 minutes qui suivent un enregistrement du tableur depuis Aumatly. Valeurs brutes (jamais de formule), dates en vraies dates de tableur (heure de Paris), protégés par un avertissement. Passage de fond toutes les 2 minutes au plus par compte (`lib/workers/background-daemon.ts`), et à l'ouverture de Tableur. Le connecteur local n'écrit plus dans ce tableur.
- `lib/google/price-sync.ts` : catalogue ↔ onglet « Tarifs ». L'onglet fait foi : relu à l'ouverture de Tarifs, avant un devis (au plus une fois par minute) et après un enregistrement du tableur ; chaque modification faite dans Aumatly est écrite sur sa ligne (`writePriceRow`, `appendPriceRows`, `deletePriceRow`), puis dans le catalogue. Premier passage sur un tableur : réunion des deux côtés, rien n'est retiré. Une ligne illisible est signalée et garde la prestation telle qu'avant. Tests : `tests/google-prices.server.ts`, `tests/google-data-tabs.server.ts` (Google tenu en mémoire : `tests/fixtures/fake-google-sheets.ts`).

## Rédaction des documents par l'IA (en direct)

- `lib/documents/presets.ts` (pur) : modèles (Continuer, Améliorer, Devis, Contrat, Compte rendu, Lettre au couple, Sur mesure) et construction de la consigne (document actuel, catalogue, profil, demande ; données jamais prises pour des consignes).
- `app/api/documents/ai/route.ts` : flux de lignes JSON (`text` au fil de l'eau, puis `done` avec le texte final, ses points à vérifier et le mode d'insertion, ou `error`). Quota mensuel, idempotence par clé de demande, arrêt quand le navigateur coupe la requête. `cache-control: no-transform` pour qu'aucune compression ne retienne le texte.
- `lib/control/document-agent.ts` : `writeDocumentWithControl` passe par `runAgent` (trace, plafonds, arrêt d'urgence) ; `documentChecks` liste les points à vérifier (montants absents des tarifs/profil/document, disponibilité, remise > 15 %, tutoiement).
- `lib/ai/document-draft.ts` : flux Ollama/vLLM (`ollamaStreamJson`, `vllmStreamJson`) ou Claude (`beta.messages.stream`), texte extrait au fil de l'eau du JSON (`lib/ai/stream-json.ts`), réponse complète validée par zod.
- `components/app/document-ai-panel.tsx` : le panneau, partagé par Documents et Fichiers.

## Équipe : tâches de production partagées, en direct sur chaque appareil

- Flux : devis validé → « Préparer la production » (fiche du couple) : l'agent `production` (L0, `runAgent`) établit la liste des recettes à partir des lignes du devis et du catalogue (`lib/production/recipes.ts`, `lib/ai/production-plan.ts`, contrôle pur dans `lib/production/plan-sources.ts` : chaque tâche doit venir d'une ligne du devis, aucun prix ; sans IA, une tâche par ligne). La coordination relit, confie et envoie (`createTasks`).
- La personne qui réalise donne son temps, marge comprise (« 2 h 30 », `parseDuration`) : `planBackward` (`lib/production/schedule.ts`, pur) place la tâche sur ses heures de travail (lun.–sam., 7 h – 19 h, heure de Paris), sans chevaucher ses autres tâches, au plus tard avant l'échéance (jour du mariage à midi par défaut), plus tôt si la charge l'exige ; sinon au plus tôt, signalée en retard. Elle peut déplacer (`planFrom`, chevauchements signalés), terminer, faire un retour.
- `lib/production/service.ts` : tout filtré par `team_id` ; modifient une tâche : la personne qui la réalise, celle qui l'a envoyée, les propriétaires. Chaque étape crée une indication `team_events` pour l'autre (jamais pour soi).
- En direct : `app/api/flux` (flux SSE des indications du membre connecté, relu toutes les 2 s, reprise par Last-Event-ID) ; `components/app/team-flux.tsx` (cloche, bulles, évènement de page `aumatly:equipe`) ; les pages Tâches et Agenda se rafraîchissent d'elles-mêmes.
- Pages : Accueil > Tâches (`?vue=` : Mes tâches, Toute l'équipe, Organisation ; fiche `?tache=` avec onglets Tâche / Client / Devis), Agenda (tâches sur le calendrier + « Tâches restantes »), fiche du couple (carte Production), Paramètres > Équipe (métier de chacun, adresse et code à scanner pour les autres appareils).
- Plusieurs appareils : `lib/network.ts` (adresses privées de l'ordinateur sur le Wi-Fi) ; Better Auth les accepte (`trustedOrigins`), `allowedDevOrigins` dans `next.config.ts`, les invitations portent l'adresse joignable. Rien n'est ouvert vers Internet.
- Migration 0028 (tâches de production, `task_feedback`, `team_events`, `team_members.job`). Tests : `tests/production-schedule.test.ts`, `tests/production.server.ts`, `tests/production-ui.test.tsx`, parcours de bout en bout à deux appareils.

## Fichiers : tout le Drive, trié, en aperçu et en galaxie

- `lib/drive/index-service.ts` : index du Drive par compte (`team_id` partout). Lecture complète (`files.list`, dossiers puis fichiers récents, 10 000 au plus) puis seuls les changements (`changes.list`). `INDEX_FORMAT` (2) : un index plus ancien est relu en entier — c'est ce qui fait apparaître les fichiers qu'une lecture précédente n'avait pas vus (dossiers vides en apparence). Poids, propriétaire (`owned_by_me`), dernier auteur et miniature gardés (migration 0027). Poids d'un dossier = tout ce qu'il contient (requête récursive, sans boucle). Relu à l'ouverture de Fichiers si l'index a plus d'une minute, et toutes les 10 minutes par le passage de fond (`syncAllDriveIndexes`).
- `lib/drive/sort.ts` (pur) : tri Nom, Date, Taille, Auteur (« Vous » d'abord), dossiers en tête ; fait dans la page, sans aller-retour.
- `lib/drive/galaxy.ts` (pur) et `components/app/drive-galaxy.tsx` : galaxie façon Obsidian (dossiers astres, fichiers en orbite, couleurs de la charte par sorte, miniatures dans les astres en s'approchant, 700 éléments au plus).
- `lib/drive/preview-service.ts` + `app/api/drive/miniature/[id]` et `app/api/drive/apercu/[id]` : miniature (lien de Google redimensionné, jamais un autre domaine, jamais du SVG) et aperçu en PDF (le PDF, ou l'export PDF d'un document, tableur ou présentation Google ; 25 Mo au plus). La page l'affiche depuis un objet local : aucune session Google n'est nécessaire dans le navigateur, et `X-Frame-Options: DENY` reste partout.
- Tests : `tests/drive-index.server.ts` (Drive tenu en mémoire), `tests/drive-sort.test.ts`, `tests/galaxy.test.ts`, `tests/drive-explorer.test.tsx` ; Drive d'essai des tests de bout en bout : `lib/drive/e2e-fixture.ts` (E2E_FIXTURES=1).

## Mise en place pré-remplie par l'IA

- `lib/onboarding-ai/profile-sources.ts` (pur) : sources mises en forme (e-mails envoyés sans citation, réponses, modèles, demandes Mariages.net, catalogue), résumé affiché, montants autorisés ; `checkProposal` retire une ligne dont le prix n'a jamais été écrit par le prestataire.
- `lib/onboarding-ai/prefill.ts` : `prefillProfile` lit Gmail (`in:sent`, 20 derniers) et la base, appelle l'IA via `runAgent` (agent `mise_en_place`, L0) et garde la proposition dans `profile_suggestions` (`en_cours` → `pret` → `applique` à l'enregistrement du profil, ou `ecarte`, `echec`). Déclenché après la liaison Google (callback) et à l'ouverture de Mon activité si la fiche est vide ; bouton pour relancer.
- `lib/ai/profile-suggestion.ts` : la consigne et l'appel (IA locale, sinon Claude), sortie validée par zod.

## Telegram et Discord en un clic

Le prestataire appuie sur **Connecter Telegram** (ou **Connecter Discord**) et n'a rien à copier : le robot
officiel « Aumatly » prend la main. Il se présente, propose les messages à recevoir, crée un salon par type
(Demandes, Réponses prêtes, Relances, Rapports) et, sur Telegram, enregistre les **consignes** qu'on lui écrit
(« Toujours proposer un appel visio ») : l'IA les applique aux réponses suivantes. Les consignes sont aussi
visibles et modifiables dans **Mon activité**.

**Telegram — à faire une seule fois par le fondateur (gratuit, 5 minutes)** :

1. Dans Telegram, écrire à **@BotFather** → `/newbot` → nom « Aumatly » → identifiant, par exemple `AumatlyBot`.
2. Copier le jeton dans `.env` : `TELEGRAM_BOT_TOKEN=…` et `TELEGRAM_BOT_USERNAME=AumatlyBot`.
3. Toujours avec @BotFather : `/setjoingroups` → Enable (pour la version « groupe rangé par salons »).
4. `npm run telegram` : nom, description et commandes du robot sont réglés automatiquement.
5. `npm run demarrer` : en local, les messages du robot sont lus toutes les 3 secondes.
   En production (`BASE_URL` en https), ajouter `TELEGRAM_WEBHOOK_SECRET` (chaîne longue au hasard) puis relancer
   `npm run telegram` : Telegram enverra les messages à `/api/telegram/webhook`.

**Discord — création de l’application une fois, par l’exploitant** :

Le Developer Portal est un espace d’administration : s’y connecter ne connecte pas l’application à Aumatly et ne
redirige pas vers le site. L’exploitant doit créer l’application « Aumatly » une fois, puis lancer
`npm run connexions -- --discord` dans le terminal de l’ordinateur qui héberge Aumatly. L’assistant demande
l’Application ID, le Client Secret et le Bot Token, les vérifie, les enregistre dans `.env` avec des droits privés
et prépare l’adresse de retour. Après cela, redémarrez le serveur Aumatly pour qu’il charge les identifiants.

Ce préalable terminé, le prestataire n’a aucune clé à saisir : depuis **Connexions**, il autorise d’abord Aumatly
à lire la liste de ses serveurs Discord. De retour sur le site, il choisit le serveur voulu ; une seconde page
Discord lui demande de confirmer l’installation du robot dans ce serveur précis. Aumatly revient alors sur le site,
recense les salons texte accessibles et laisse choisir ceux des demandes, réponses prêtes, réponses envoyées,
relances et rapports. Aucune variable serveur n’est demandée au prestataire.
Les webhooks sont créés ou réutilisés uniquement pour les salons sélectionnés ; leur URL est chiffrée en base et
n’est jamais envoyée au navigateur. Le robot n’accède pas à l’historique des messages. Supprimer la connexion retire
les webhooks qu’elle possède, sans supprimer les salons ni désinstaller le robot, afin de ne pas interrompre une
autre connexion pouvant utiliser le même serveur.

**Ce que le robot ne fait pas (encore)** : sur Discord, écrire au robot dans un salon demande une connexion
permanente au serveur Discord ; les consignes se donnent donc sur Telegram ou dans **Mon activité**.
Le salon « Devis » sera ajouté quand la fonction devis existera (`lib/messaging/channels.ts`, une ligne).
L'ancienne méthode manuelle (webhook Discord, jeton de robot personnel) reste accessible via « Utiliser la méthode manuelle ».

**Microsoft Teams** : Aumatly ouvre Teams Workflows, mais le titulaire du compte doit créer le workflow et copier son URL. Microsoft ne fournit pas ici d'API publique prise en charge permettant à Aumatly de créer ce workflow dans l'espace du client ; l'agent ne peut donc ni obtenir seul le webhook ni consentir à la place du titulaire.

**Secrets des destinations** : les champs marqués sensibles dans le catalogue (`lib/connector/catalog.ts`) sont chiffrés avec AES-256-GCM avant leur enregistrement, puis déchiffrés uniquement lors de l'envoi au connecteur. L'interface ne reçoit pas la configuration, même chiffrée. Les anciennes destinations saisies avant cette protection restent compatibles ; pour les chiffrer au repos, supprimez-les puis recréez-les.

## Agent de connexion (« npm run connexions »)

Vérifie chaque connexion avec un vrai appel au service, répare seul ce qui peut l'être, et guide pour le reste.

| Connexion | Vérification réelle | Réparation automatique |
|---|---|---|
| Secrets | présence de AUTH_SECRET, CRON_SECRET, CONNECTOR_SECRET | les crée dans `.env` |
| Adresse | BASE_URL lisible, https en ligne | — |
| Base | `select 1` sur le moteur PostgreSQL d’Aumatly (ou la base externe) | — (`npm run demarrer` démarre le moteur) |
| IA | modèle présent dans Ollama, ou clé Anthropic valide | — |
| Google | échange d'un faux code : `invalid_grant` = identifiant bon | guide la création (5 min) |
| Telegram | `getMe` | nom du robot, commandes, webhook/local |
| Discord | `/applications/@me` | essaie d'ajouter l'adresse de retour, relit pour confirmer |

`npm run demarrer` le lance en mode automatique (sans question). L'Espace fondateur affiche le même bilan.
Fichiers : `lib/integrations/doctor.ts`, `scripts/connexions.ts`.

## Tri Gmail (après connexion Google)

1. « Continuer avec Google » demande en un seul écran Google l'identité, Agenda, Drive, Docs et Sheets ; Gmail
   seulement si « Analyser la boîte Gmail de ce compte » est cochée (règle de `CLAUDE.md` : aucune lecture de la
   boîte sans cette case). Seuls les services réellement accordés sont enregistrés (`grantedServices`) et un
   compte qui revient garde ceux déjà liés. Depuis Connexions, chaque service reste à cocher un par un. Portée
   `gmail.modify` : le tri lit et pose des libellés ; il n'envoie, n'archive et ne supprime rien. La réponse au
   couple, relue par le prestataire (« Relire & envoyer », `sendReplyToLead`), part par la messagerie d'Aumatly,
   ou s'ouvre toute prête dans la messagerie du prestataire quand Aumatly n'en a pas.
2. Au retour de Google, le tri démarre aussitôt : workflow Temporal `mailboxWorkflow` (toutes les 2 minutes), ou,
   sans Temporal, tri direct puis `/api/cron/boite`.
   Par défaut, le premier tri se limite aux 100 messages de l’Inbox des 14 derniers jours. Le prestataire peut
   cocher « Analyser toute l’Inbox existante » : les pages de 100 identifiants sont mises en file durable, puis
   les messages sont traités par lots de 25, des plus anciens aux plus récents ; Temporal enchaîne ces lots sans
   attendre l’intervalle de 2 minutes. Spam et Corbeille ne sont pas inclus.
3. Chaque e-mail passe dans le graphe LangGraph `lib/mailbox/triage.ts` : règles du code d'abord (Mariages.net,
   couple déjà suivi, facture, lettre d'information, demande directe), IA seulement si aucune règle ne tranche
   (agent « tri », tracé et plafonné par `runAgent`, réponse validée par zod).
4. Demandes et réponses de couples entrent dans Aumatly (même chemin que les e-mails transférés) ; libellés
   `Aumatly/Demandes`, `Aumatly/Couples`, `Aumatly/Administratif`, `Aumatly/Publicités`, `Aumatly/Autres`.
5. Idempotence : table `mail_items` (team_id + identifiant Gmail) ; reprise par `historyId`. Si la lecture réussit
   mais que l'ajout d'un libellé échoue, le prochain passage reprend ce libellé sans recréer la demande.
6. Un seul passage à la fois par boîte : verrou `mailbox_syncs.locked_until` (15 minutes, rendu à la fin du
   passage, repris s'il a été abandonné). Temporal, la relève de « npm run demarrer », la tâche de fond du serveur
   (`instrumentation.ts`, toutes les 60 secondes quand Temporal est injoignable) et le bouton « Actualiser » peuvent
   donc se croiser : le second passage se retire (`busy`), sans doublon ni erreur affichée.

Limite Google : `gmail.modify` est une autorisation « restreinte ». En mode Test, jusqu'à 100 testeurs ajoutés à la
main et des jetons qui expirent au bout de 7 jours. Pour ouvrir au public : vérification Google et évaluation de
sécurité annuelle (CASA), payante. À prévoir avant le lancement commercial.

## Temporal (workflows durables)

- Local : `npm run demarrer` installe le CLI Temporal dans `~/Claude/outils/temporal` (ou `~/.aumatly/outils`),
  lance `temporal server start-dev` (données dans `.data/temporal.db`, tableau de bord http://localhost:8233) et le
  worker (`npm run worker`).
- La base est le moteur PostgreSQL d'Aumatly (plusieurs programmes peuvent s'y connecter, contrairement à PGlite).
  Sans Temporal, tout marche en mode direct (même code, sans reprise durable).
- Au démarrage, le worker reprend les workflows des demandes ouvertes et de chaque boîte Gmail déjà autorisée.
  L'identifiant stable évite de lancer deux workflows pour une même boîte.
- Le scan complet choisi par le titulaire conserve son curseur et sa file dans PostgreSQL. Chaque lot est
  idempotent ; après une panne, le worker reprend sans recréer les demandes ni perdre les libellés à poser.
- `npm run test:temporal` vérifie aussi le tri Gmail durable : démarrage immédiat, signal de resynchronisation
  et arrêt lorsque Google retire l'autorisation. `npm test` vérifie le tri sur une base PGlite isolée avec des
  réponses Gmail contrôlées ; ce n'est pas un accès réel à une boîte.
- `TEMPORAL_ADDRESS`, `TEMPORAL_NAMESPACE`, `TEMPORAL_TASK_QUEUE` et, pour Temporal Cloud, `TEMPORAL_API_KEY`
  configurent le client et le worker. Une clé API active TLS. Le diagnostic exécute maintenant un vrai appel Temporal
  sur le namespace, pas un simple test de port. `TEMPORAL_REQUIRED=true` interdit le repli direct : l'agent de
  connexion et le lanceur arrêtent le démarrage si Temporal ou sa configuration ne répond pas. Par défaut, le mode
  direct historique est conservé.
- Workflows : `temporal/workflows.ts` (déterministes) ; effets dans `temporal/activities.ts`.
- En ligne : Temporal Cloud est facturé à l'usage (pas d'abonnement fixe), ou un serveur auto-hébergé.

### Cycle de vie d'une demande (`temporal/lead-workflow.ts`)

Un workflow par demande (`demande-<id>`), démarré à la réception (ou au démarrage du worker pour les demandes
déjà ouvertes) :

1. brouillon IA (si l'option est activée) ; envoi seul uniquement par e-mail, option activée, profil d'agent
   permissif et rien à vérifier — jamais pour Mariages.net ;
2. sinon, notification et attente de la validation, avec 2 rappels à 24 h ;
3. envoi (e-mail, ou robot Mariages.net) ; un échec laisse le brouillon et prévient le prestataire ;
4. attente du couple jusqu'à la relance prévue (`followUpDays`), puis relance préparée ;
5. le couple répond : nouvelle réponse ; « gagné » ou « perdu » : fin.

Signaux envoyés par l'application (`lib/workflows/lead.ts`) : `valider`, `envoye`, `coupleARepondu`,
`nouveauBrouillon`, `cloturer`. Requête `etape` pour lire l'étape en cours (tableau de bord Temporal).
Tests : `npm test` (décisions) et `npm run test:temporal` (workflow complet sur un serveur Temporal de test, à lancer
sur l'ordinateur : il télécharge ce serveur la première fois).

## Robot Mariages.net

- Préparer la session sans mot de passe dans Aumatly : `npm run connexions`, puis répondre « o » à l’ouverture de la
  fenêtre Chromium Mariages.net. Le prestataire se connecte lui-même ; Aumatly conserve uniquement le profil de
  session local (`~/.aumatly/mariages-net` par défaut). Aucun envoi n’est déclenché par cette étape.
- Cette automatisation n'est disponible que si l'application et son éventuel worker Temporal tournent sur
  l'ordinateur du prestataire. En production, le robot est désactivé par défaut ; `MARIAGES_LOCAL_AGENT_ENABLED=true`
  ne doit être défini que pour une installation autonome sur cet ordinateur, jamais sur un serveur SaaS partagé.
  Un agent local par client, piloté à distance avec authentification et file de tâches, reste à construire avant
  d'activer l'envoi robot dans le SaaS.
- Sur la fiche d'une demande venue de Mariages.net (lien de conversation lu dans la notification) :
  « Valider et envoyer sur Mariages.net ». Ce clic est la validation.
- Le robot ouvre une fenêtre Chromium visible avec le profil `~/.aumatly/mariages-net` (la session du prestataire),
  remplit la réponse, clique « Envoyer », puis vérifie que le texte est dans la conversation. Sinon : « à terminer »,
  avec la raison et la fenêtre laissée ouverte.
- Si Mariages.net demande de se connecter, le prestataire le fait dans la fenêtre ; le robot attend 10 minutes.
- Contrôle anti-robot détecté : arrêt immédiat, jamais de contournement.
- `MARIAGES_ENVOI=manuel` : le robot remplit, le prestataire clique lui-même sur « Envoyer ».
- Une réponse ne peut partir qu'une fois (`mariages_sends`, clé team_id + brouillon) ; 30 secondes au moins entre
  deux envois d'un même prestataire.
- Les sélecteurs sont génériques (zone de texte, bouton « Envoyer ») : à valider sur un vrai compte Mariages.net.

## Ce qui vient d'Open SaaS (et ce qui n'en vient pas)

Open SaaS (wasp-lang/open-saas, licence MIT) a servi de référence. On a repris les idées, pas le code Wasp :

| Repris | Où |
|---|---|
| Webhook Stripe idempotent (événement enregistré avant d'être appliqué) et rattachement par le webhook | `lib/payments/billing.ts`, `app/api/stripe/webhook` |
| Tableau de bord admin : prestataires, abonnés, demandes, coût IA, état de la plateforme | `lib/admin/service.ts`, `/dashboard/fondateur` |
| Messages de contact lus dans l'admin (avec champ piège et 3 messages/heure au plus) | `app/(marketing)/contact-action.ts` |
| Pages d'erreur et 404 propres, `robots.txt`, `sitemap.xml`, données structurées (FAQ) | `app/error.tsx`, `app/robots.ts`, `app/sitemap.ts` |
| Tests de bout en bout Playwright | `e2e/`, `npm run e2e` |

Laissé de côté exprès : bandeau cookies et Plausible (aucun traceur sur le site, donc pas de bandeau à afficher :
si on ajoute un outil de mesure un jour, le bandeau vient avec), envoi de fichiers S3, crédits, autres moyens de
paiement (Stripe suffit), vérification d'e-mail à l'inscription (friction en plus ; à ajouter si les faux comptes
deviennent un problème).

### Espace fondateur
Mettre son adresse dans `ADMIN_EMAILS` (`.env`), se reconnecter : « Espace fondateur » apparaît en bas du menu.
Toute autre adresse reçoit une page 404. C'est la seule partie du code qui lit plusieurs équipes à la fois
(exception assumée à la règle `team_id`) ; elle n'écrit rien chez un prestataire.

### Test de bout en bout
```
npx playwright install chromium   # la première fois seulement
npm run e2e
```
Lance l'application sur une base jetable (`.data/e2e`), parcourt les pages publiques et toutes les pages de
l'espace sur ordinateur (1366 px) et téléphone (390 px) : aucune erreur dans la console, aucun débordement.
Par défaut, la version de production est construite (dans `.next-e2e`, sans toucher à `.next`) puis servie,
comme en ligne. Pour corriger une page en boucle : `E2E_MODE=dev npm run e2e` (serveur de développement,
plus gourmand en mémoire : prévoir 8 Go libres).

## Le jour de la publication

1. **Hébergement** : Netlify gratuit (usage commercial accepté) ou Vercel (offre gratuite non commerciale). Renseigner les variables de `.env.example`, avec `BASE_URL` = adresse publique.
2. **Base** : le moteur PostgreSQL d’Aumatly, sur le serveur (`npm run demarrer`). Supabase n’est plus utilisé ; ses données ont été reprises (`npm run reprise`). Sauvegardes chiffrées et vérifiées chaque jour (`npm run sauvegarde`, `npm run restauration`), copie hors machine avec `AUMATLY_SAUVEGARDE_COPIE`, clé à ranger hors du serveur (`npm run sauvegarde -- --montrer-la-cle`). Voir `docs/infra/moteur-postgres.md`.
3. **Tâches planifiées** : appeler `/api/cron/boite` toutes les 5 minutes et `/api/cron/relances` toutes les heures, avec l’en-tête `Authorization: Bearer <CRON_SECRET>` (cron du serveur ou GitHub Actions).
4. **Légal** : compléter les éléments entre crochets des pages Mentions légales, CGV et Confidentialité.
5. **À vérifier sur un vrai compte** : que Mariages.net accepte une adresse de réception contenant « + », et le format exact de ses e-mails de notification.
6. **Forfaits payants**, après les premiers clients : `PAID_PLANS_ENABLED=true`, clés Stripe, puis `npm run db:seed` pour créer les produits.

## Atelier autonome du PC du fondateur (outils de développement)

Ces dossiers viennent du travail fait sur le PC du fondateur (25-28 oct. 2026). Ce sont des **outils de
développement**, pas des fonctions d'Aumatly : ils réécrivent des fichiers du dépôt avec une IA (Groq ou Ollama),
lancent `npm run build` et font des commits git. Ils ne sont **jamais démarrés automatiquement** (ni par
`npm run demarrer`, ni par le worker Temporal d'Aumatly), sont exclus de `npm run typecheck` et contiennent des
chemins propres au PC (`C:/Users/axelc/...`).

| Outil | Dossier |
| --- | --- |
| Refonte de nuit (UI page par page) | `lib/temporal/overnight-*`, `lib/temporal/refonte-*` |
| Constructeur autonome (coche la feuille de route après validation) | `temporal/autonomous-*.ts`, `lib/workflows/autonomous-builder.ts`, `scripts/auto-builder.ts` |
| Moteur d'exploration UX et coffre Obsidian | `autonomous-engine/`, `scripts/trigger-exploration.ts`, `Aumatly-Brain/` |
| Worker Cline | `temporal-cline/` |

Avant de les relancer : relire leurs modifications avant tout commit, comme celles d'un développeur.
