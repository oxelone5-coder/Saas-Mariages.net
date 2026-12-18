# Feuille de route d'Aumatly

Règle : une tranche à la fois, dans cet ordre. Chaque tranche terminée ajoute une ligne en bas.

## Déjà en place (avant le 21 oct. 2026)
- Comptes, équipes, invitations, mot de passe oublié, forfaits Stripe (désactivés)
- Capture des demandes par e-mail (webhook ou relève Gmail), doublons, rattachement des réponses
- Brouillons IA (Ollama local ou Claude), relances, modèles, agenda des dates bloquées
- Connecteur local : Discord, Telegram, webhook, Google (Agenda, Sheets, Docs) en un clic
- Boîte « À traiter », rapports hebdomadaires, mémoire des échanges

## Ordre de livraison
1. ✅ Plan de contrôle v1 : constitution, garde-fous déterministes, exécutions IA tracées et plafonnées
2. ✅ Profils de fonctionnement (`prudent`, `standard`, `libre`) : relâcher les garde-fous en une commande
3. ✅ Suite d'évaluation (cas « golden ») qui doit passer avant toute modification des consignes IA
4. Expérience du prestataire refaite (`docs/EXPERIENCE-CLIENT.md`) : logos, pages vides utiles (arrivée guidée ✅)
5. Écran « Ce que l'IA a fait » : exécutions, points bloqués, escalades à traiter
6. Catalogue de prestations + devis DOCX générés depuis le modèle Aumatly, prix calculés par le code ; import d’un modèle Word du prestataire restant à planifier
7. Agenda mensuel Google/Aumatly, création d’événement explicite et export CSV des données de l’espace
8. Pilote avec 1 prestataire réel en profil `prudent` ; passage à `standard` seulement après 2 semaines sans incident et suite d'évaluation au vert
9. Stripe et paiements, en dernier

## Journal des tranches
- 2026-10-21 — Plan de contrôle v1 : `CONSTITUTION.md`, tables `agents`, `agent_runs`, `agent_steps`,
  `agent_budget`, `escalations`, `constitution_violations` ; la rédaction IA passe par `runAgent`
  (plafond d'appels, arrêt d'urgence, idempotence) et par les garde-fous des articles 4, 5 et 8.
- 2026-10-21 — Profils de fonctionnement : table `runtime_profiles`, `npm run profil`, plafond global de la
  plateforme ; l'envoi automatique de l'IA n'est possible qu'en profil `standard` ou `libre`. Corrigé : les
  migrations 0004 et 0005 étaient datées avant 0003 et auraient été sautées sur une base existante.
- 2026-10-21 — Suite d'évaluation : 8 cas dans `evals/cases` (dont 6 golden), vérifications déterministes,
  `npm run evals` sur la vraie IA, porte (golden 100 %, score ≥ 85 %, régression ≤ 5 % face à `evals/reference.json`),
  tests automatiques sur GitHub à chaque envoi.
- 2026-10-21 — Mise en place guidée : bulles en bas à droite de l'espace pro, une étape à la fois (activité et
  tarifs, réception des demandes, agenda Google en un clic, alertes téléphone, première réponse), cochées d'après la
  base ; « Plus tard » réduit le guide en pastille, qui se rouvre quand une étape vient d'être faite.
- 2026-10-21 — Après la 1re évaluation sur Qwen (87 %, 3 golden en échec) : consignes v2 (vouvoiement, montants,
  consignes cachées, date inconnue), garde-fou de vouvoiement, et seconde chance tracée (le code détecte, l'IA
  corrige une fois, la meilleure version est gardée).
- 2026-10-21 — Telegram et Discord en un clic : robot officiel « Aumatly » (aucun code à copier), accueil guidé,
  choix des messages, un salon par type (sujets Telegram, salons Discord), consignes écrites au robot Telegram et
  appliquées par l'IA (consignes v3), visibles dans Mon activité ; le robot quitte le serveur ou le groupe à la
  suppression. Corrigé : faux positifs de l'évaluation (remise refusée, budget du couple), date inconnue à demander.
- 2026-10-21 — Intégrations présentées en tête de Connexions dans le style choisi par le fondateur
  (`components/ui/integrations.tsx`) : Google, Telegram, Discord, puis « Autres applications » ; style de référence
  pour les prochains blocs. Corrigé : débordement horizontal sur téléphone (Connexions et Accueil).
- 2026-10-21 — Nouveau style graphique partout (neutre shadcn, police unique) à la demande du fondateur ;
  intégrations à l'identique du composant fourni (logos, « Connecté » émeraude, menu ⋯ pour tester, mettre en
  pause, supprimer) ; menu « Besoin d'aide ? » dans la barre latérale et sur téléphone ; page Guide d'utilisation.
- 2026-10-21 — Style appliqué partout, avec les composants fournis copiés tels quels (bouton, badge, menu déroulant
  et ses animations) ; anciennes couleurs et coins arrondis retirés de toutes les pages ; Connexions entièrement dans
  le cadre de référence ; 18 pages vérifiées sur ordinateur et téléphone (aucun débordement, aucune erreur).
- 2026-10-21 — Paiement fiable (repris d'Open SaaS) : chaque événement Stripe enregistré et appliqué une seule fois
  (`processed_webhook_events`), libéré si le traitement échoue pour que Stripe le renvoie ; le webhook rattache
  lui-même le paiement à l'équipe (`checkout.session.completed`), même si le client ferme l'onglet avant le retour.
  Corrigé : la page de retour connectait l'utilisateur à partir d'un identifiant Stripe ; elle exige maintenant
  d'être déjà connecté à l'équipe payée.
- 2026-10-21 — Espace fondateur (repris d'Open SaaS) : prestataires, abonnés, demandes, coût IA, inscriptions sur
  14 jours, état de la plateforme (arrêt d'urgence, IA, paiement, escalades) et messages du site ; réservé à
  `ADMIN_EMAILS`, 404 pour les autres. Formulaire de contact sur l'accueil (champ piège, 3 messages/heure).
- 2026-10-21 — Finitions : page 404 et pages d'erreur en français dans le style, `robots.txt`, `sitemap.xml`,
  données structurées ; test de bout en bout Playwright (`npm run e2e`, ordinateur et téléphone). Corrigé : erreur
  d'hydratation intermittente du menu d'aide (trouvée par le test), FAQ qui promettait « toujours relu » alors que
  l'envoi automatique existe, fichier `.bak` oublié.
- 2026-10-21 — Corrigé : « Rédiger une réponse » et « Rédiger une relance » semblaient faire la même chose. Un seul
  bouton ; le code décide d'après la conversation (dernier message du prestataire sans réponse = relance, sinon
  réponse), le titre et le message de confirmation le disent.
- 2026-10-21 — Connexion à Aumatly fiabilisée : cookie de session « Secure » seulement en https (Safari refusait la
  session sur http://localhost), redirection de 127.0.0.1 vers l'adresse de BASE_URL (cookies et retours
  Google/Discord), secret de repli en local uniquement.
- 2026-10-21 — Agent de connexion (`npm run connexions`, lancé aussi par `npm run demarrer`) : vérifie secrets,
  adresse, base, IA, Google, Telegram, Discord par de vrais appels ; crée les secrets manquants, règle le robot
  Telegram, guide pas à pas (page ouverte, saisie masquée, vérification immédiate) ; bilan dans l'Espace fondateur.
- 2026-10-21 — Tri Gmail à la connexion Google (LangGraph) : règles du code puis IA tracée (agent « tri »),
  libellés « Aumatly/… », demandes créées automatiquement ; lecture seulement après connexion Google avec Gmail
  coché ; reprise par historyId ; « à reconnecter » si Google retire l'accès ; état visible dans Connexions.
- 2026-10-21 — Temporal : workflows durables (tri Gmail toutes les 2 min, envoi Mariages.net après validation),
  worker et serveur local lancés et installés par `npm run demarrer` ; repli direct sans Temporal.
- 2026-10-21 — Robot Mariages.net (Playwright, décision du fondateur) : poste la réponse validée dans la session du
  prestataire, vérifie l'envoi, s'arrête devant un contrôle anti-robot, aucun mot de passe stocké, un envoi par
  brouillon ; testé sur de fausses pages, à valider sur un vrai compte.
- 2026-10-22 — Cycle de vie d'une demande dans Temporal (un workflow par demande) : brouillon IA, validation du
  prestataire avec 2 rappels à 24 h, envoi (e-mail ou robot Mariages.net), attente du couple, relance au jour
  prévu, nouvelle réponse si le couple écrit, clôture sur « gagné »/« perdu ». Signaux depuis l'application,
  reprise des demandes existantes au démarrage du worker, relances du planificateur désactivées sous Temporal.
  Tests : logique pure (`npm test`) et workflow sur serveur Temporal de test (`npm run test:temporal`).
- 2026-10-22 — Expéditeurs de demandes déclarés (domaines ou adresses), en plus de Mariages.net ; agent de
  connexion : vérification de Temporal et du navigateur du robot ; lanceur « Démarrer Aumatly.command ».
  Google Cloud configuré pour le fondateur (projet, API Gmail, écran de consentement, testeur, identifiant Web).
- 2026-10-22 — Fiabilité Temporal : le diagnostic vérifie maintenant le namespace par appel API (et non plus seulement
  le port), client et worker partagent les paramètres TLS/API key ; `TEMPORAL_REQUIRED=true` bloque le repli direct
  et laisse une erreur explicite. Audit IA/coûts ajouté dans `docs/ARCHITECTURE-IA.md` ; application des plafonds
  de coût et quotas équitables restent des tranches suivantes.
- 2026-10-22 — Premier adaptateur d'inférence auto-hébergée vLLM compatible OpenAI : rédaction et tri Gmail
  sélectionnent Ollama puis vLLM depuis `.env`, valident les sorties JSON et tracent modèle, jetons et latence dans
  le plan de contrôle. L'évaluation réelle du modèle et les plafonds budgétaires atomiques restent obligatoires
  avant la production.
- 2026-10-22 — Claude API désactivé par défaut et fermé si les tarifs ne sont pas configurés ; activation payante
  explicite requise. Sortie limitée à 1 200 jetons pour les brouillons et repli fournisseur supprimé. Le budget
  continue d'être vérifié sur le coût mesuré ; une réservation atomique du coût maximal par appel reste nécessaire
  avant d'activer Claude en production.
- 2026-10-22 — Qwen 3 14B devient le modèle local par défaut (Ollama), diagnostic corrigé pour recommander le bon
  modèle ; statut Connexions compatible Ollama/vLLM. L’agent `npm run connexions` ouvre une fenêtre Chromium locale
  pour que le prestataire crée lui-même sa session Mariages.net, sans transmettre d’identifiants et sans envoyer.
  Évaluation locale : 93 %, mais trois cas golden ont basculé sur le brouillon de secours (sortie Qwen absente ou
  invalide) ; porte de production fermée jusqu’à une évaluation Qwen entièrement verte.
- 2026-10-22 — Parcours nouvel arrivant vérifié par E2E : inscription, session, guide, première demande d’exemple
  et page Connexions. L’avertissement Google indique désormais les prérequis OAuth et l’URL de callback au lieu
  de laisser croire que la liaison du compte client est comprise dans la configuration serveur. Estimations IA
  étendues à 10/100/1 000/10 000 clients et trois niveaux d’usage ; Gmail et Mariages.net réels restent à tester
  avec des comptes autorisés et leur consentement, non disponibles dans cette tranche.
- 2026-10-22 — Envoi Playwright Mariages.net bloqué par défaut en production : le profil Chromium appartient au
  processus serveur, pas à chaque prestataire. Seule une installation autonome peut l'activer explicitement ;
  l'agent local multi-client avec file authentifiée reste un prérequis avant le SaaS hébergé.
- 2026-10-22 — Quota mensuel de brouillons appliqué quel que soit le fournisseur, avec réservation atomique isolée
  par équipe et libération en cas d'échec ; compteur visible et promesse « sans limite » retirée. Qwen 3 passe les
  8 évaluations réelles (100 %) avec réflexion étendue désactivée. Corrigée aussi une course de navigation après la
  connexion manuelle du robot. Vérifications locales : `npm test` (216), tests de workflow Temporal (4),
  typecheck, build, 14 E2E (ordinateur/téléphone). Le CLI Temporal est installé ; le serveur local (port 7233,
  namespace `default`) et le worker répondent. Son bootstrap filtre désormais chaque lecture par équipe ; quatre
  workflows ouverts ont été repris dans la base configurée avec l'accord du fondateur. Ce serveur de développement
  SQLite n'est pas une infrastructure Temporal de production. Les tests réels Google/Gmail et Mariages.net restent
  à faire avec les comptes de test et le consentement de leurs titulaires.
- 2026-10-22 — Webhooks Discord créés via le droit minimal « Gérer les webhooks », chiffrés en base et réutilisés
  à la reconnexion, y compris après une interruption avant sauvegarde ; les secrets des destinations manuelles
  sont chiffrés avant stockage et refusés explicitement si leur déchiffrement échoue. Le diagnostic Google distingue
  maintenant client OAuth configuré et compte réellement autorisé. Teams reste assisté : le titulaire crée son
  workflow Microsoft et fournit l'URL, car aucune API publique prise en charge ne permet à Aumatly de le faire à
  sa place. Tests automatisés et typecheck vérifiés ; aucune connexion réelle n'a été créée sans identifiants et
  consentement du titulaire.
- 2026-10-22 — Parcours Discord clarifié : l’écran Connexions n’expose plus les noms de variables serveur et
  indique que l’intégration est configurée une seule fois par l’agent Aumatly ; `npm run connexions -- --discord`
  lance directement son assistant, qui vérifie puis enregistre les identifiants localement. La connexion au portail
  développeur et la création de l’application restent sous le contrôle de son propriétaire.
- 2026-10-22 — Cartographie Discord après autorisation : retour dans Connexions avec état d’analyse, recensement
  des catégories et salons texte, choix du routage par type d’information, puis création ou réutilisation de
  webhooks chiffrés par salon. Chaque destination a ses propres webhooks ; un échec d’enregistrement nettoie les
  nouvelles créations et une nouvelle cartographie supprime les anciens webhooks devenus inutiles. La suppression
  d’une connexion ne désinstalle pas le robot du serveur, pour ne pas interrompre une autre connexion partageant ce
  serveur. Validé : `npm test` (224 tests), `npm run typecheck`, `npm run build` et `npm run e2e` (14 tests).
  Aucun serveur Discord réel n’a été connecté pendant ces tests : l’échange OAuth nécessite l’application et le
  consentement du propriétaire.
- 2026-10-22 — Bouton Discord : lorsque l’application Aumatly est configurée, « Connecter » ouvre directement
  l’autorisation Discord au lieu d’afficher un écran intermédiaire. Si elle ne l’est pas, l’écran explique
  explicitement le prérequis plutôt que de laisser croire que l’autorisation a démarré.
- 2026-10-22 — Blocage de première configuration Discord expliqué : le Developer Portal n’est pas un flux OAuth
  et ne redirige pas vers Aumatly après connexion. Le parcours documente désormais la création unique de
  l’application par l’exploitant, l’usage de l’assistant local et le redémarrage nécessaire après l’écriture de
  `.env`. Les prestataires retrouvent ensuite le flux OAuth et la sélection des salons dans Aumatly.
- 2026-10-22 — Connexion Discord en deux étapes : l’utilisateur autorise d’abord la lecture de ses serveurs,
  choisit un serveur dans Aumatly, puis confirme explicitement l’installation du robot dans Discord. La liste
  ne contient que les serveurs possédés ou administrables ; le jeton utilisateur n’est pas conservé. Tests
  ciblés ajoutés pour les URL OAuth, les permissions et le filtrage des serveurs.
- 2026-10-23 — Fiabilisation du tri Gmail après erreur partielle : si un e-mail est déjà enregistré mais que
  l’ajout de son libellé a échoué, le workflow retente le libellé sans recréer la demande. Le test Temporal
  vérifie le premier tri, la resynchronisation par signal et l’arrêt quand Google retire l’accès. Au démarrage,
  le worker reprend désormais les workflows Gmail des connexions déjà enregistrées, filtrés équipe par équipe.
  Gmail est décoché par défaut. Le titulaire peut demander l’historique complet de l’Inbox : pages de 100,
  file PostgreSQL idempotente et traitement chronologique par lots de 25, repris automatiquement par Temporal.
  Les tests OAuth confirment que seule la sélection de Gmail demande `gmail.modify`. Aucun compte réel ni
  message réel n’a été utilisé pour ces validations.
- 2026-10-23 — Authentification Google en premier sur Connexion/Inscription, en complément du mot de passe :
  compte Aumatly créé ou retrouvé depuis l’e-mail Google vérifié, identifiant Google stable enregistré, espace
  prestataire initialisé avec ses modèles. La première étape ne demande que `openid`/`email`; l’accès Gmail
  restreint est ensuite demandé séparément, uniquement après consentement explicite. Le même identifiant Google
  est contrôlé avant d’enregistrer le jeton et de démarrer le workflow Temporal. Google a refusé le test réel
  avec `403 access_denied` avant toute lecture lors de la première tentative.
- 2026-10-23 — Test réel Gmail du compte pilote après consentement explicite : connexion OAuth réussie, workflow
  `mailboxWorkflow` visible `RUNNING` dans Temporal et scan de l’Inbox réel en cours, sans simulation. Au relevé,
  à 12:08 UTC, 720 messages étaient traités et libellés, 2 249 restaient dans la file persistée après l’inventaire
  de 30 pages.
  Le tri n’a envoyé, archivé ni supprimé aucun message. Aucun message n’était classé comme demande ou couple :
  aucun brouillon client réel n’a donc été créé. Au premier relevé, l’IA locale `ollama:qwen3:14b` avait effectué
  122 appels tracés sans coût fournisseur. Les sorties non validées sont conservées comme décisions `defaut`
  et classées dans « Autres ». La fin du scan historique complet reste à confirmer.
- 2026-10-23 — Ajout de « E-mails triés » : compteurs et répartition par catégorie, activité de réception sur
  14 jours, recherche par expéditeur/objet, filtres et pagination, résultat du tri et lien vers la demande
  associée. Les données restent isolées par équipe et l’écran n’expose pas le corps des e-mails.
- 2026-10-23 — Devis DOCX calculés uniquement depuis le catalogue tarifaire de l’équipe, synchronisation du
  catalogue et du récapitulatif des devis via Google Sheets, contrôle explicite avant tout envoi ; agenda mensuel
  avec événements Google/Aumatly et création idempotente sur validation du prestataire ; export CSV du profil,
  des demandes, e-mails (métadonnées), tarifs, devis et dates bloquées avec neutralisation des formules tableur.
  Les statistiques e-mail distinguent les règles, l’IA et les messages à vérifier. Tests de calcul, isolation
  d’équipe, génération DOCX, calendrier idempotent et échappement CSV ajoutés.
- 2026-10-24 — Liaison Google autorisée pour plusieurs comptes par espace : le callback des intégrations reste lié
  à la session Aumatly, sans imposer son identité Google au compte de service. Les e-mails Gmail sont désormais
  idempotents par destination, avec migration conservant les lignes historiques non attribuables ; un test couvre
  deux boîtes de la même équipe qui réutilisent un identifiant Gmail.
- 2026-10-24 — Better Auth installé avec Drizzle, route `/api/auth/*`, IDs numériques préservés et reprise des hash
  bcrypt/identités Google existants; sessions historiques conservées pendant la transition. Agenda Google devient
  modifiable depuis Aumatly et lit tous les comptes autorisés; créations idempotentes, édition/suppression côté
  Google. Sheets préfère le compte dont le tableur est provisionné. Tâches natives ajoutées avec sous-tâches,
  prérequis, blocages et refus des cycles.
- 2026-10-24 — Connecteur Paperclip réel (santé, entreprise, roster, tâches et création idempotente) et diagnostic
  fondateur ajoutés. Le serveur local n’a pas été installé/démarré avec succès sur le poste; l’interface reste
  explicitement non configurée tant que `PAPERCLIP_API_URL`, `PAPERCLIP_API_KEY` et `PAPERCLIP_COMPANY_ID` ne sont
  pas renseignés et vérifiés.
- 2026-10-25 — Fiabilisation des connexions sur le vrai produit (`plan-de-controle`). Changer de compte dans le même
  navigateur (Google, inscription, démo, nouveau mot de passe) ouvrait l’ancien espace : la session Better Auth du
  compte précédent restait prioritaire. Chaque connexion passe désormais par `openSession`, qui remplace ou ferme
  cette session ; une connexion par mot de passe vérifié ne bloque plus sur « La connexion sécurisée a échoué ».
  Mise à niveau d’une base en service (état 0013, schéma identique à la production) testée de bout en bout :
  0018 rattache les e-mails déjà triés à la boîte de leur équipe (sinon relus et retriés en double), 0019 ferme à
  l’API publique de Supabase les nouvelles tables (empreintes de mots de passe, sessions, tâches). « À reconnecter »
  s’affiche dès qu’un jeton Google est illisible (clé changée) et disparaît après une synchronisation réussie ;
  un `.env` incomplet n’accuse plus le compte Google du prestataire. `npm run connexions` relie la base Supabase
  pas à pas et prévient quand un dossier neuf démarre sans réglages. Dépôt réparé : lanceur Mac de nouveau
  exécutable et bien nommé, verrou npm synchronisé (`npm ci` de la CI), fins de ligne Unix.
- 2026-10-25 — Bouton « Actualiser » du tri Gmail (E-mails triés et Connexions) : passage immédiat pour les boîtes de
  l’équipe, en plus du tri automatique toutes les 2 minutes ; au plus une relance toutes les 30 secondes par boîte,
  boîtes « à reconnecter » sautées, page mise à jour d’elle-même jusqu’au nouveau passage. Même chemin que le tri
  automatique (signal Temporal `synchroniserMaintenant`, sinon passage direct), donc sans doublon.
- 2026-10-25 — Démarrage fiable d’un dossier copié (constaté sur le Mac du fondateur : « tsx: Permission denied »,
  puis « L’agent de connexion a bloqué le démarrage »). `npm run demarrer` rend leur droit d’exécution aux
  programmes de node_modules (`scripts/repare-executables.mjs`), réinstalle proprement (`npm ci`) si des liens sont
  devenus des copies, et lance tsx et Next avec Node directement. L’assistant des réglages essentiels n’est plus
  marqué « fait » quand il n’a pas pu démarrer ; il n’affiche que la base, Google et les secrets, et repropose la
  saisie d’une adresse ou d’un code mal collé. L’application démarre avant l’installation de Temporal et du
  navigateur du robot ; le navigateur s’ouvre tout seul quand elle répond. Lanceur Mac protégé contre sa propre mise
  à jour pendant qu’il tourne.
  L’adresse Supabase se colle telle que « Connect » l’affiche (avec [YOUR-PASSWORD]) et le mot de passe à part,
  encodé par l’assistant (un @, : ou / ne casse plus l’adresse) ; l’adresse reçue s’affiche mot de passe masqué.
  Vérifié de bout en bout sur un vrai serveur Postgres : saisie, enregistrement, 20 migrations, application.
  Plus simple encore : l’identifiant du projet Supabase (ou l’adresse de sa page) et le mot de passe suffisent ;
  l’assistant ouvre la page de réinitialisation du mot de passe et trouve seul le serveur du projet (pooler de la
  bonne région). Saisie masquée corrigée : un collage long ou sur plusieurs lignes ne s’affiche plus.
- 2026-10-26 — Sortie de Supabase : Aumatly fait tourner son propre moteur PostgreSQL 17 (`scripts/moteur-postgres.mjs`,
  binaires npm épinglés, données dans `~/.aumatly/postgres`), créé et lancé par `npm run demarrer` : aucun compte chez
  un tiers, aucun mot de passe à saisir, ni pause ni quota. Rôles séparés (administrateur / application sans droits
  d’administration), écoute locale seulement, fuseau UTC. Audit du dépôt (aucun usage de supabase-js, Auth, Storage,
  Realtime ou Edge Functions) et plan dans `docs/infra/moteur-postgres.md`. Reprise de l’essentiel de Nuptia
  (`npm run reprise`) : tout ou rien, identifiants et connexions conservés, sans doublon ; répétée avec l’export réel
  sur un vrai serveur (connexion et demandes vérifiées dans l’application). Prochaine étape : sauvegardes testées.
- 2026-10-26 — Constaté sur le Mac du fondateur : la mise à jour n’était pas arrivée (un autre agent avait modifié
  sept fichiers du dossier, ce qui bloquait `git pull`) ; l’ancienne version tournait sur une base locale vide avec le
  compte de démonstration, et Google n’était pas relié (`.env` sans identifiant Google). Corrigé : le lanceur met de
  côté (git stash) les fichiers modifiés hors mise à jour ; la question Google revient à chaque démarrage tant que
  Google manque, sans question oui/non : l’ID client d’Aumatly est connu, seul le code secret est demandé, page de la
  console ouverte au bon endroit ; aucune donnée fictive dans le vrai produit (compte de démonstration seulement avec
  SEED_DEMO=1, jamais repris) ; arrêt net si une ancienne fenêtre occupe le port 3000 ; Temporal « en attente » et
  non « en panne » pendant le démarrage.
- 2026-10-26 — Vérifié sur le Mac du fondateur : moteur PostgreSQL, worker Temporal et Google reliés ; connexion avec
  son vrai compte Google puis liaison Gmail, Agenda, Sheets et Docs réussies, tri Gmail lancé. La simple connexion
  avec Google ne redemande plus les services déjà accordés (identité seule, choix du compte, aucun jeton durable) :
  l’écran « application non validée » n’apparaît plus qu’en reliant Gmail ou un autre service, jusqu’à la validation
  de l’application par Google.
- 2026-10-26 — Tri Gmail du fondateur suivi dans Temporal (historique complet, ~2 900 e-mails) : un lot sur six
  échouait puis repassait au nouvel essai, sans cause lisible. Un échec dit désormais son étape et sa raison (contrainte
  refusée par la base, connexion coupée…) dans Connexions, le journal du worker et Temporal. Les appels Gmail et le
  jeton sont réessayés après une coupure réseau ou un refus passager (429, 5xx), jamais après une autorisation retirée ;
  un libellé déjà créé est repris (409). Page « E-mails triés » en erreur sur le moteur PostgreSQL : une date passée
  dans une expression SQL libre était refusée par postgres.js ; corrigé dans le pilote, vérifié sur un vrai serveur.
- 2026-10-26 — Sauvegardes de la base (`lib/db/sauvegarde.ts`) : export cohérent de toutes les tables (COPY, une
  transaction en lecture seule), chiffré AES-256-GCM (clé locale 600, affichée seulement à la demande dans le
  Terminal), aussitôt restauré dans une base jetable et relu à l’octet près ; quotidien et automatique avec
  `npm run demarrer`, rétention 7 jours + 4 semaines, copie hors machine (`AUMATLY_SAUVEGARDE_COPIE`), état dans le
  bilan des connexions. `npm run restauration -- <fichier>` remet une sauvegarde (Aumatly arrêté) en gardant
  l’ancienne base. Testé sur un vrai serveur (aller-retour identique, mauvaise clé, fichier altéré, ligne refusée).
- 2026-10-31 — Travail du PC du fondateur (25-28 oct.) repris dans le vrai produit, sans rien perdre des deux
  côtés : la fusion repart du vrai point de départ du PC (une partie de ses fichiers datait d’avant Better Auth,
  l’agenda multi-comptes et Paperclip, qui sont donc gardés). Arrivent : charte sombre partout, Fichiers Drive
  (index, recherche, renommer, supprimer, rangement proposé par l’IA tracée), Documents et Tableur Google, Couples
  (import CSV/Excel plafonné et sans doublon), Contrats et paiements, agenda mois/semaine/jour avec conflits de
  dates, lecture des e-mails triés, réponse au couple après relecture (partie par la messagerie d’Aumatly, ou
préparée dans la messagerie du prestataire ; jamais depuis sa boîte Gmail, que le tri ne fait qu’étiqueter). Rendus réels : création
  d’événement écrite dans Google Agenda (ou date bloquée), compteurs et chiffres du menu et de l’accueil tirés de la
  base, montants des contrats (centimes/euros) et acompte saisi par le prestataire, rapports sans statut jamais
  posé. Retirés : demande d’exemple, faux dossiers et fausse connexion des écrans abandonnés, pages en double
  (redirigées). Tri Gmail : un seul passage à la fois par boîte (verrou en base), indispensable avec la tâche de
  fond du serveur venue du PC ; la cause des échecs intermittents du 26 oct. reste à confirmer sur le Mac.
  Migrations 0020 à 0023. Tests de bout en bout lancés sur la version de production (construite puis servie,
  `E2E_MODE=dev` pour le serveur de développement) ; la police Inter est livrée avec l’application, la
  construction ne dépend plus de Google Fonts.
- 2026-10-31 — Équipe d'agents Paperclip dans la version réelle : le Décisionnaire et son équipe (technique, Dev web,
  Dev Android, Intégrations Google, QA, Sécurité, Produit, Support, Croissance), restés sur `v2-auth-google-appels`,
  sont repris dans `paperclip/aumatly/`, alignés sur `CONSTITUTION.md` et `CLAUDE.md` (aucune simulation, Gmail
  seulement après la case cochée, aucun envoi depuis la boîte du prestataire), branchés sur `plan-de-controle` et sur
  Claude Opus 5.5 / Sonnet 5.5 ; import prudent (`npm run agents:paperclip`, agents et routines en pause) et
  `--brancher` pour la société déjà importée. Boucle réelle avec le produit : « Une idée ? Un souci ? » dans le menu
  d'aide (migration 0024), signaux agrégés `GET /api/agents/signaux` (jeton `AGENTS_API_TOKEN`, aucun nom de couple ni
  contenu Gmail), réponse des agents ou du fondateur visible par le prestataire, erreurs serveur regroupées et
  nettoyées (`onRequestError`). L'application Android d'identification d'appel reste à reprendre de la même branche.
- 2026-10-31 — Identification des appels Android reprise dans la version réelle (elle était restée sur
  `v2-auth-google-appels`) : appairage du téléphone par QR code (code de 10 minutes à usage unique, jeton par appareil
  dont seule l'empreinte est gardée, retirable dans Connexions), annuaire de l'équipe, appel signalé et affiché sur
  l'ordinateur avec « Voir plus », fiche sans brouillon, numéros inconnus effacés après 24 h, application Android 1.0.7
  (validée dans l'émulateur le 24 oct.) et sa vérification automatique sur GitHub. Les numéros existants des demandes
  sont reconnus sous toutes leurs écritures, sans nouvelle colonne. Migration 0025. Condition réelle : le téléphone ne
  joint Aumatly qu'en https, l'appairage s'ouvre donc quand Aumatly est en ligne (Connexions l'explique d'ici là).
- 2026-11-01 — Interface simplifiée à la demande du fondateur : le menu passe de vingt liens en quatre groupes à six
  entrées claires (Accueil, Demandes, E-mails, Agenda, Devis et contrats, Fichiers) et une entrée **Paramètres** qui
  rassemble enfin tous les réglages (Mon activité, Connexions, Modèles de réponse, Équipe, Abonnement, Mes données,
  Journal, Compte) avec leur état réel. Les pages sœurs deviennent des onglets en haut de page. Plus aucun détail
  technique (variables du serveur, commandes) n'est montré aux prestataires : il reste réservé au fondateur. Menu
  téléphone : la croix referme le menu et la pastille « Mise en place » ne cache plus la déconnexion.
- 2026-11-01 — Création d'une demande parfois bloquée sur « Un instant… » (environ une fois sur vingt-cinq, constaté
  en rejouant 120 créations d'affilée) : la cause était l'écran de chargement global de l'espace
  (`dashboard/loading.tsx`, venu du PC), qui empêchait par moments la redirection décidée par le serveur de s'appliquer.
  Écran retiré : 240 créations sur 240 aboutissent, et une page introuvable renvoie de nouveau un vrai code 404.
- 2026-11-01 — Mise à jour sur le Mac : GitHub a refusé l'identifiant enregistré (« Invalid username or token »), et
  Aumatly a redémarré sans prévenir sur la version du 26 octobre. Le lanceur ne pose plus jamais de question dans le
  Terminal (il aurait attendu une réponse sans démarrer) : il dit en clair que GitHub refuse l'accès et renvoie à
  « Reconnecter GitHub » dans DEVELOPPEMENT.md. Les fichiers non suivis ne sont plus mis de côté qu'en cas de
  collision réelle avec la mise à jour. Vérifié sur un dépôt d'essai : mise à jour normale, collision, refus GitHub.
- 2026-11-01 — Google en une seule autorisation (demande du fondateur : « lorsque le compte Google est lié, tout doit
  être automatique ») : Gmail, Agenda, Sheets, Docs et Drive sont demandés ensemble depuis tous les boutons, sans case à
  cocher. « Continuer avec Google » vérifie d'abord l'identité, puis enchaîne sur l'autorisation tant que la liaison de
  l'espace n'est pas complète ; ensuite, plus d'écran d'autorisation à chaque connexion. Au retour : tableur et document
  créés, tri Gmail lancé, index Drive rempli. Les liaisons anciennes, limitées à un ou deux services, s'affichent « À
  compléter » (un clic relie le reste) ; un tableur ou un document manquant est créé seul à l'ouverture de Tableur,
  Documents ou Tarifs. Connexions montre enfin, pour chaque compte, ce qui est relié et ce qui manque. Règle Gmail de
  CLAUDE.md mise à jour : l'accès accordé sur l'écran de Google tient lieu de case cochée, jamais contourné s'il est retiré.
- 2026-11-01 — Tableur intégré (demande du fondateur : « le tableur ne s'affiche pas dans Aumatly, il n'y a pas de palette
  d'outils ») : les tableurs Google s'ouvrent dans Aumatly (Tableur, Fichiers, Tarifs) avec la palette d'un vrai tableur
  — gras, couleurs, bordures, fusion, alignements, formats de nombre, formules recalculées, tri, filtre, recherche,
  onglets — en français et en thème sombre (bouton « Couleurs réelles »). Chaque modification part dans Google Sheets
  peu après, en une seule mise à jour ; rien n'est écrit à la simple ouverture, et une modification faite ailleurs entre-
  temps n'est jamais écrasée (version Drive comparée). Zone ouverte : 1 000 lignes × 52 colonnes × 20 onglets, le reste
  intact. Moteur Univer (Apache-2.0, gratuit). L'ancienne grille de cases (valeurs seules) est retirée.
- 2026-11-01 — E-mails : le message ouvert était illisible (le tiroir passait sous le voile flouté) ; corrigé, avec un
  test de non-régression. Les statistiques s'animent au survol et s'expliquent au clic (ce que veut dire chaque catégorie,
  le tri par règles, par l'IA, ce qui est à vérifier, le détail d'un jour), avec un lien vers les e-mails concernés ; la
  rangée de catégories au-dessus de la liste est retirée (le filtre passe par les statistiques).
- 2026-11-01 — Tableur tenu à jour tout seul (demande du fondateur : « un bouton nouveau tableur ; Importer depuis Google
  Sheets ne sert à rien ; toutes les données des mails dans le tableur automatiquement ») : la page Tableur liste en
  direct les tableurs du Drive (les siens et ceux partagés, recherche, date et auteur de la dernière modification) et
  crée un tableur vide en un clic (« Nouveau tableur », rangé dans le dossier Aumatly du Drive, ouvert aussitôt). Le
  tableur Aumatly a deux onglets remplis par Aumatly à chaque changement : « Demandes » (toutes les fiches, liens vers
  Aumatly) et « E-mails » (chaque e-mail trié : catégorie, règle ou IA, libellé Gmail, demande liée, lien vers l'e-mail
  dans le bon compte Gmail). Une seule mise à jour Google par passage, seulement si les données ont changé, jamais pendant
  qu'on modifie le tableur ; valeurs brutes (un objet « =… » reste du texte) ; l'ancien onglet Demandes est d'abord copié
  à part ; onglets protégés par un avertissement dans Google et en lecture seule dans Aumatly. Le catalogue des Tarifs
  suit l'onglet Tarifs sans import : relu à l'ouverture, avant chaque devis et après un enregistrement du tableur, et
  chaque modification faite dans Aumatly est écrite sur la même ligne du tableur (une ligne illisible ne retire jamais sa
  prestation). Le tableur ouvert se recharge seul quand il change ailleurs (jamais par-dessus une saisie). Corrigé au
  passage : un enregistrement depuis Aumatly pouvait supprimer les onglets au-delà des 20 ouverts ; un délai de datation
  de Drive pouvait faire croire à une modification faite ailleurs ; le connecteur local ajoutait des doublons de demandes
  dans le tableur (USER_ENTERED, formules interprétées).
- 2026-11-01 — Haut de page, menu et abonnement (demande du fondateur) : « Google connecté » et « 0 € signés » retirés du
  haut de page ; à leur place, la pastille **Abonnement** (la future place d'Omi, endormie tant qu'on ne la touche pas)
  montre l'offre en cours, ses limites et où en est le mois (réponses IA, demandes reçues, utilisateurs), puis mène aux
  offres. Le menu perd son encadré d'équipe en haut ; en bas, comme dans les assistants d'IA : la photo du compte Google
  (lue dans Drive, déjà accordé : aucune autorisation de plus), le nom, l'offre en petit dessous et « Profiter de
  l'offre ». La page Abonnement liste désormais les offres même pendant le lancement. Google n'apparaît plus en haut que
  lorsqu'il demande une action (reconnecter, compléter la liaison).
- 2026-11-01 — Rédaction des documents par l'IA, en direct (demande du fondateur : « voir le texte qui s'écrit en temps
  réel, comme ChatGPT », « pas besoin d'écrire un long pavé », « s'adapter à ce qui est déjà écrit ou à des presets ») :
  dans Documents et dans les documents de Fichiers, un panneau « Rédiger avec l'IA » propose des modèles en un clic
  (Continuer, Améliorer, Devis, Contrat, Compte rendu, Lettre au couple, Sur mesure), une demande au choix et des
  précisions facultatives. Le texte s'affiche pendant qu'il s'écrit (flux de l'IA locale ou de Claude, réponse complète
  ensuite validée en JSON + zod), avec « Arrêter » ; puis « Ajouter à la fin » ou « Remplacer le document » après
  relecture. L'IA part du document déjà écrit, des tarifs du catalogue (repris tels quels, jamais de total calculé par
  elle), du profil et de la demande. Les points à vérifier (montant absent des tarifs, disponibilité promise, remise au-delà
  de 15 %, tutoiement) s'affichent avant insertion — un montant du catalogue n'est plus refusé à tort. Causes des échecs
  corrigées : réponse locale coupée à 700 jetons (désormais 2 500, contexte 8 192), consignes jointes par des « \n »
  littéraux. Agent `compte_rendu` en version 2 (L0 : il propose, le prestataire insère).
- 2026-11-01 — Mise en place pré-remplie par l'IA (demande du fondateur : « l'IA pré-remplit et la personne valide
  derrière ») : dès que Google est relié (et à l'ouverture de Mon activité si la fiche est vide), l'IA prépare la fiche
  d'activité à partir des données réelles du prestataire — ses e-mails envoyés (Gmail, citations retirées), ses réponses
  envoyées depuis Aumatly, ses modèles, les demandes reçues via Mariages.net, son catalogue et le nom de son compte
  Google ; l'adresse de réponse est celle du compte Gmail. Rien n'est enregistré : les champs vides du formulaire sont
  remplis et repérés « proposé par l'IA », le prestataire corrige et enregistre (ou écarte la proposition). Un prix que
  le prestataire n'a jamais écrit est retiré avec sa ligne et signalé. Bouton « Pré-remplir avec l'IA » pour relancer.
  Nouvel agent `mise_en_place` (L0, tracé et plafonné), table `profile_suggestions` (migration 0026). La vitrine
  Mariages.net elle-même n'est pas lue : seules les demandes qu'elle envoie par e-mail le sont.
- 2026-11-01 — Fichiers : tout le Drive, trié, visible et en galaxie (demande du fondateur : « vue galaxie type Obsidian
  avec des illustrations », « tri par taille, par date et par auteur », « que tous les fichiers s'affichent, pas juste les
  dossiers, et qu'on puisse les visualiser »). Cause des dossiers vides en apparence : l'index, commencé avant l'accès
  complet à Drive, n'était tenu à jour que par les changements ; il est désormais versionné et relu en entier quand il
  date d'une version précédente (migration 0027 : poids, propriétaire, dernier auteur, miniature). Trois affichages :
  Liste (colonnes Auteur, Modifié, Taille, cliquables), Galerie (miniatures des photos, PDF et documents) et Galaxie
  (dossiers en astres, fichiers en orbite, couleurs de la charte, miniatures en s'approchant). Tri Nom, Date, Taille
  (un dossier pèse tout ce qu'il contient), Auteur. Un clic ouvre l'aperçu dans Aumatly : PDF et fichiers Google lus en
  PDF, photos en grand, propriétaire et dernier auteur, « Modifier dans Aumatly » pour documents et tableurs,
  « Ouvrir dans Drive ». Index relu à l'ouverture de Fichiers et toutes les 10 minutes en fond. Plus d'attente sans fin
  quand Drive n'est pas relié : la raison et « Relier Google Drive ».
- 2026-11-07 — Aumatly en équipe, sur plusieurs appareils : tâches de production partagées (demande du fondateur : « un
  devis est créé, les recettes sont validées avec le client… le cuisinier écrit le temps que cela prend et Aumatly crée
  la tâche »). Depuis le devis validé, l'IA (agent `production`, L0) établit la liste des recettes ; la coordination la
  relit, la confie et l'envoie. Le cuisinier la reçoit en direct (bulle et cloche, sur chacun de ses appareils), indique
  son temps marge comprise, et la tâche se place d'elle-même sur son planning avant le mariage (au plus près de
  l'événement, plus tôt quand la charge l'exige, signalée en retard sinon). Il la déplace, la termine, fait des retours
  affichés en direct chez la personne qui l'a envoyée. Fiche de tâche à onglets Tâche / Client / Devis ; tâches dans
  l'Agenda avec la liste des tâches restantes qui se met à jour seule. Les autres appareils du Wi-Fi ouvrent Aumatly par
  l'adresse de l'ordinateur (code à scanner dans Paramètres > Équipe) ; métier de chaque membre. Migration 0028.
  Après le passage de Copilot : rien de cassé dans le code (ses deux retouches sont reprises) ; bandeau « version
  d'essai » quand des données fictives tournent, et avertissement quand Aumatly est ouvert dans le navigateur d'un
  éditeur de code (Google y refuse la connexion).
- 2026-11-07 — Tâches refaites dans l'Agenda (retour du fondateur : « tout doit être dans Agenda… on ne peut pas créer
  des nouvelles tâches correctement… le visuel est horrible »). Onglets Calendrier / Tâches ; « + Nouvelle tâche » en un
  clic (Agenda, accueil, espace des tâches) : titre, pour qui, client et son devis, échéance, temps ; second onglet
  « Depuis un devis (IA) ». Espace des tâches en grand (plein écran possible) : la tâche actuelle occupe l'écran, à droite
  l'historique dans l'ordre du temps (terminées, en cours, temps à indiquer, à venir). Fil de discussion par tâche entre
  profils, en direct. Accueil d'un profil d'équipe centré sur ses tâches ; compteur de tâches sur « Agenda ».
  `/dashboard/taches` redirige vers `/dashboard/agenda/taches`.
- 2026-11-07 — IA des tâches de données : Gemini (Google) en priorité, Grok (xAI) en option (choix laissé à Claude par le
  fondateur : « grande capacité d'utilisation quasi illimitée »). Fournisseur compatible OpenAI (`lib/ai/cloud.ts`),
  `gemini-2.5-flash-lite` pour les données, `gemini-2.5-flash` pour les longs documents du Drive ; tri, préremplissage,
  tâches, rapports et documents passent par lui dès que GEMINI_API_KEY est dans .env, toujours via runAgent (coût compté
  et plafonné). L'agent de connexion vérifie la clé par un vrai appel.
- 2026-11-07 — Profils et connexion par QR code (demande du fondateur : « on a plusieurs profils que l'on peut créer…
  la limitation au nombre de profils, pas d'appareils… tu scannes un QR code et tu es connecté à un profil »). Migration
  0029 (`users.kind`, `users.sessions_valid_after`, `profile_logins`). Le propriétaire crée un profil (nom, métier) dans la
  limite de l'offre ; « Connecter un appareil » affiche un QR code à usage unique (10 min, seule l'empreinte est gardée)
  vers l'adresse de l'ordinateur sur le Wi-Fi ; le téléphone qui le scanne est connecté au profil 30 jours (durée
  glissante) et arrive sur ses tâches. « Déconnecter ses appareils » invalide toutes ses sessions ; retirer un profil
  aussi. Paramètres > Profils remplace Équipe ; l'invitation par e-mail reste possible.
- 2026-11-07 — Paramètres façon ChatGPT (demande du fondateur, cahier des charges §5) : en mode Paramètres, la barre
  latérale remplace le menu par les catégories de réglages (retour vers l'espace, recherche des réglages en haut) ;
  l'accueil des Paramètres affiche une grande recherche et les catégories avec leur état réel. Une seule recherche
  globale, en haut de la barre latérale (clients, devis, tâches, prestations, réglages) : la recherche de l'en-tête
  disparaît. Nouvelle page Paramètres > Intelligence artificielle (IA en service vérifiée en direct, consommation du mois,
  étapes pour brancher Gemini ; la clé n'est jamais affichée).
- 2026-11-07 — « Client » à la place de « couple » dans toute l'interface (demande du fondateur). Onglet et pages
  `/dashboard/clients` (les anciennes adresses `/dashboard/couples` redirigent) ; libellés, messages, documents (devis
  Word et PDF) et pages publiques. Gardés tels quels : les identifiants techniques (`coupleName`, catégorie de tri
  `couple`), la reconnaissance des e-mails et des fichiers importés (« Nom du couple », colonne « Couple ») et le dossier
  Drive existant « Aumatly - Couples ».
- 2026-11-07 — Tableaux comme des fichiers (demande du fondateur : « remplace Ouvrir le tableur par + nouveau tableau…
  avec des options de préremplissage… l'IA demande voulez-vous créer… puis le met constamment à jour… ça s'affiche comme
  un fichier avec un logo de tableau »). Onglet Fichiers › Tableaux : chaque tableur Google du Drive en fichier (logo,
  nom, date, badges « Tenu à jour », « Rempli par Aumatly », « Partagé ») avec recherche, Ouvrir, Renommer et Supprimer
  (corbeille du Drive, après confirmation ; le tableur Aumatly ne se supprime pas d'ici). « + Nouveau tableau » : vide par
  défaut, ou prérempli avec les clients, devis, prestations ou tâches (tenu à jour si on le coche), ou avec un modèle de
  colonnes créé dans le dialogue. Aumatly propose « Voulez-vous créer le tableau … ? » dès qu'une source a assez de
  données ; rien n'est créé sans « Créer le tableau », « Non merci » ne revient pas. Les tableaux tenus à jour sont
  réécrits par le passage de fond quand leurs données changent (onglet protégé par un avertissement, lecture seule dans
  l'éditeur, recréé s'il est supprimé ; les autres onglets restent au prestataire). Ouverture rapide : liste lue dans
  l'index du Drive, tableau chargé en flux avec aperçu, plus d'attente de 4 s ni de liste Drive complète à chaque
  ouverture. Migration 0030 (`sheet_templates`, `managed_spreadsheets`, champs de prestation).
- 2026-11-07 — Bibliothèque de prestations (demande du fondateur : « + nouvelle prestation… outil mal configuré et mal
  placé »). Devis et contrats › Prestations remplace l'ancienne liste de formulaires : « + Nouvelle prestation » ouvre une
  fiche en sections (nom, catégorie, description ; prix HT, unité de facturation, TVA, quantité proposée, durée ;
  formules à un autre prix ; options payantes ; conditions ; images et documents envoyés dans le Drive, dossier
  Aumatly › Prestations, ou liens). Cartes rangées par catégorie avec recherche, filtres, Modifier, Dupliquer, Retirer
  (après confirmation). Les devis proposent la formule et les options de chaque prestation, aux prix de la bibliothèque
  (jamais calculés par l'IA) ; l'onglet Tarifs du tableur Aumatly reste synchronisé (relu 1,2 s au plus à l'ouverture),
  et « + Nouveau tableau » crée un tableau des prestations (formules, options et conditions comprises).
- 2026-11-07 — Mise en place validée en une fenêtre (demande du fondateur : « l'utilisateur n'est pas embêté à remplir
  tout lui-même, il valide juste ce que l'agent a récupéré pendant le chargement… en un pop-up, et les corrections se font
  dans les paramètres »). Dès la liaison Google (et à la première entrée dans l'espace), Aumatly rassemble la fiche sans
  attendre de clic : signature et nom d'expéditeur réglés dans Gmail (téléphone, site, ville et métier lus par règles
  écrites), adresse Gmail reliée, puis, si l'IA est configurée, présentation, offres, tarifs, zone et ton (sous
  `runAgent`, montants absents des sources retirés). Une fenêtre « Votre fiche est prête » s'ouvre alors : chaque champ
  indique sa provenance (« Signature Gmail », « IA… », « Déjà enregistré ») ou « À compléter » ; « Valider ma fiche »
  enregistre tout, « Plus tard » la referme pour 24 h. Paramètres › Profil de l'entreprise montre la date de récupération,
  ses sources et « Relancer la récupération » (sans IA aussi). Migration 0031 (téléphone et site du profil, provenance et
  date de récupération).
- 2026-11-07 — Tâches proposées après la signature d'un devis (demande du fondateur : « même l'IA peut créer et
  automatiser les tâches »). Dès qu'un devis passe « signé », l'accueil et Agenda › Tâches proposent « Devis signé ·
  Léa & Thomas : voulez-vous préparer les tâches ? » : « Préparer les tâches » ouvre la préparation par l'IA (liste lue
  dans le devis sous `runAgent`, relue, chaque tâche confiée puis envoyée), « Non merci » ne revient pas. La proposition
  s'arrête d'elle-même dès qu'une tâche cite le devis. Migration 0032 (`quotes.tasks_declined_at`).
- 2026-11-07 — Statistiques des e-mails façon GitHub (cahier Copilot §5). Un calendrier de l'année (une case par jour,
  heure de Paris, une seule teinte de plus en plus claire avec l'activité, survol qui donne le détail) ; un clic sur un
  jour ouvre sa répartition par catégorie puis ses e-mails. « Statistiques détaillées » ouvre la vue animée : chiffres
  clés qui défilent, barres par mois, par jour de la semaine et par heure, et les chiffres en tableau. Lecture seule de ce
  qu'Aumatly a déjà trié ; aucun accès Gmail supplémentaire.
- 2026-11-07 — Centre d'aide et assistance (cahier Copilot §9). Aide et support (Paramètres › Aide) : une grande
  recherche, les sujets, 24 articles écrits ; « Demander » trouve les articles les plus proches puis, si l'IA est
  configurée, rédige une réponse à partir d'eux seuls (agent `assistance` sous `runAgent`, un article inventé n'est jamais
  cité). « Écrire à l'équipe » crée une demande suivie avec ses états (Nouveau, En attente, En cours, En attente de votre
  réponse, Résolu), la réponse de l'assistant et la page d'origine. Espace fondateur › Assistance : toutes les demandes,
  à traiter d'abord, réponse et changement d'état. Dix demandes ouvertes au plus par espace. Migration 0033.
- 2026-11-07 — « Client » au lieu de « couple » hors de l'interface aussi : en-têtes des onglets Google (Demandes,
  Devis ; l'ancien en-tête « Couple » d'un onglet Devis devient « Client » au prochain devis, s'il n'a pas été modifié),
  récapitulatifs envoyés aux outils reliés et application téléphone (fiche d'appel, réglages, notifications).
- 2026-11-07 — TVA à virgule (taux réduits 5,5 % et 2,1 %, outre-mer 8,5 %) : saisie « 5,5 » ou « 5.5 » dans « Nouvelle
  prestation » (taux proposés : 20, 10, 5,5, 2,1, 0), lecture de l'onglet Tarifs (« 5,5 % » compris), calcul du devis,
  Word et PDF (« TVA 5,5 % »), export et tableaux (la colonne garde la décimale). Migration 0034 (`price_items.vat_rate`
  en numeric(5,2), sans perte : 20 reste 20).
- 2026-11-07 — Tableur Aumatly d'une grande boîte : la mise à jour des onglets Demandes et E-mails échouait par délai
  dépassé (constaté sur le Mac). Elle attend désormais jusqu'à 90 s et reste sous 8 Mo (limite de Google : 10 Mo) en
  laissant de côté les e-mails les plus anciens ; les plus récents sont toujours écrits.
- 2026-11-08 — Clé Gemini collée dans Aumatly : Paramètres › Intelligence artificielle montre où créer la clé
  (aistudio.google.com/apikey) et un champ « Collez votre clé Gemini ». La clé est vérifiée chez Google (liste des modèles,
  comme Aumatly l'utilisera), écrite dans le `.env` de l'ordinateur (remplacée d'un coup, droits gardés) et mise en
  service sans redémarrer ; jamais réaffichée. Réservé au responsable de l'installation, absent d'un hébergement en ligne.
  Modèles par défaut passés à `gemini-3.5-flash-lite` (données) et `gemini-3.8-flash` (Drive) : les modèles 2.5 ne sont
  plus ouverts aux nouvelles clés ; la vérification signale un modèle non ouvert à la clé.
- 2026-11-08 — Refonte de l'expérience, chantier 1 « Arrivée » (demande du fondateur : « la mise en place doit être
  automatisée », « les informations données ne sont pas claires et font un peu cheap »). Plus de guide « Mise en place »
  en bas à droite ni de liste d'étapes. À l'arrivée, une seule fenêtre « Bienvenue, {prénom} » montre la fiche préparée
  depuis le compte Google en trois blocs lisibles (Votre activité ; Vos coordonnées ; Vos offres et votre ton), chacun
  avec « Modifier » ; « C'est parfait » enregistre tout, « Plus tard » la repousse d'un jour. Pendant la collecte, un
  aperçu qui se remplit et « Découvrir en attendant ». Accueil d'un compte neuf : une phrase et une action (« Connecter
  Google », ou « Tout est prêt » une fois relié). Sur les Demandes, un indice unique et refermable propose d'être
  prévenu sur son téléphone (Telegram, Discord, WhatsApp) tant qu'aucune alerte n'est reliée. Spécification et plans :
  `docs/superpowers/specs/2026-11-08-refonte-experience-design.md`, `docs/superpowers/plans/2026-11-08-chantier-1-arrivee.md`.
- 2026-11-08 — Refonte de l'expérience, chantier 2 « Fondations, menu, Accueil ». Charte précisée (cartes #0C0C0C,
  surfaces #111111 et #171717, séparation fine #1F1F1F, texte non essentiel #5C5C5C ; contraste vérifié par un test) ;
  composants communs : en-tête à 24 px, onglets soulignés sans cadre, ligne de liste de 56 px, chiffre neutre, état vide
  avec une action. Menu à huit entrées (Accueil, Demandes, E-mails, Agenda, Tâches, Devis et contrats, Tableur, Fichiers) ;
  les tâches sont servies à /dashboard/taches (l'ancienne adresse affiche la même page, sans redirection) ; le compte passe
  en haut à droite (compte, abonnement, aide, idée, déconnexion), les limites de l'offre sur la page Abonnement. Accueil
  calme : « À faire » (réponses, relances dues, dates en double, tâches du jour), quatre chiffres neutres, pipeline avec
  un menu « Déplacer ». 262 couleurs écrites en dur remplacées par les jetons (garde par un test) ; Demandes en lignes ;
  Fichiers avec un seul bouton principal « Nouveau » ; erreurs Drive lisibles (« Google Drive ne répond pas pour
  l'instant ») au lieu de « fetch failed ». Plan : `docs/superpowers/plans/2026-11-08-chantier-2-fondations.md`.
- 2026-11-08 — Refonte de l'expérience, chantier 3 « Tâches à part » (demande du fondateur : « séparer les tâches de
  l'agenda », « on ne peut pas les supprimer »). Migration 0035 : suppression douce des tâches (deleted_at,
  deleted_by_id). Page /dashboard/taches au menu : groupes En retard, Aujourd'hui, À venir, Terminées ; « Les miennes /
  Toute l'équipe » ; case ronde pour terminer ; « … » : Modifier, Supprimer (créateur ou propriétaire). Supprimer retire
  la ligne et propose « Annuler » pendant 8 s (trace dans le fil de l'équipe, retirée si l'on annule). La tâche s'ouvre
  dans un panneau à quatre onglets : Détails (description, client, devis, modification du titre, de l'échéance, de la
  durée et de la personne), Planning, Équipe, Échanges. L'Agenda ne montre plus que des événements.
  Plan : `docs/superpowers/plans/2026-11-08-chantier-3-taches.md`.
- 2026-11-08 — Chantier 4 « Tableur au menu » : l'entrée Tableur ouvre directement le tableur Aumatly (onglets Demandes,
  E-mails, Tarifs, Devis) ; « Tous les tableaux » ouvre sur le côté une liste verticale (logo, nom, date, auteur), la
  recherche, « + Nouveau tableau » et des propositions discrètes. Erreur de chargement lisible avec « Réessayer ».
  Plan : `docs/superpowers/plans/2026-11-08-chantier-4-tableur.md`.
  Correctif : un tableau supprimé ou fermé dans Google le dit clairement (plus de « a répondu 404 ») et propose « Voir
  tous les tableaux ».
- 2026-11-08 — Chantier 5 « E-mails » : un seul cadre « Activité » bascule entre le calendrier et les barres des douze mois
  (les cases glissent vers leur mois puis s'empilent ; retour inverse ; fondu si mouvement réduit), période de douze mois
  civils partout ; « Voir plus » ouvre en plein écran chiffres clés, mois, jours, heures, catégories, tri et tableau ; une
  ligne de chiffres (Tous, catégories, « À vérifier ») remplace les huit cartes au-dessus de la liste ; un seul état vide.
  Plan : `docs/superpowers/plans/2026-11-08-chantier-5-emails.md`.
- 2026-11-08 — Chantier 6 « Paramètres » : une seule recherche des réglages, celle de la barre latérale ; l'accueil des
  réglages liste les catégories avec l'état réel de chacune, sans second champ ni compteur d'usage.
  Plan : `docs/superpowers/plans/2026-11-08-chantier-6-parametres.md`.
- 2026-11-08 — Chantier 7 « Textes » : une garde (`tests/textes.test.ts`) refuse les points médians, les libellés en
  capitales et les phrases de plus de 80 caractères sous un titre ; quinze phrases d'en-tête réécrites au « vous ».
  Plan : `docs/superpowers/plans/2026-11-08-chantier-7-textes.md`.
- 2026-11-14 — Chantier 8 « Petites attentions » (demande du fondateur : le calendrier écrit un mot à la connexion,
  404 et chargement personnalisés, mise en place originale et courte). L'Accueil du responsable ouvre sur le calendrier
  des e-mails, qui écrit le mot une fois par onglet (« Bienvenue » au tout premier passage, « Bonjour » le matin, un mot
  de la journée, « Bonsoir », « Bon retour » après une semaine), le garde trois secondes puis prend les couleurs des
  jours ; sur téléphone il glisse d'un bout à l'autre du mot ; fondu si mouvement réduit. Paramètres › Salutation :
  le calendrier écrit le mot, un texte au-dessus du calendrier, ou rien (cookie de ce navigateur, sans changement de
  schéma). La fenêtre de la fiche attend la fin du mot. Espace neuf : trois étapes en clair (Google relié, fiche
  validée, premier e-mail rangé) et une seule action à la fois. Page introuvable sobre (barre latérale gardée dans
  l'espace, code 404 rendu) ; fine barre de progression quand une page tarde plus de 400 ms, la page affichée restant
  en place. Décision du fondateur (14 nov., 12 h 11) : les cases servent l'animation de bienvenue, et seulement elle ;
  le reste du site reste professionnel et clair.
  Plan : `docs/superpowers/plans/2026-11-14-chantier-8-petites-attentions.md`.
- 2026-11-14 — Chantier 9 « Cohérence et identité », première partie (demande du fondateur : même esthétique et même
  mécanique partout, pro et clair). Carte commune sans halo bleu (onze pages ne sont plus bleutées) ; Connexions aux
  gestes des Paramètres (sections titrées à 16 px, plus de cadres gris, badge d'état commun) ; chaque page des
  Paramètres porte le nom de son entrée du menu ; plus de vert écrit en dur ni d'accent décoratif, plus d'émoji ;
  notifications de démonstration au format des vraies ; la garde des textes lit aussi les phrases construites. Reste :
  le jeu d'icônes, choisi par le fondateur sur une planche comparative.
  Plan : `docs/superpowers/plans/2026-11-14-chantier-9-identite-coherence.md`.
- 2026-11-14 — Chantier 10 « Centre des automatisations » (décision du fondateur du même jour : les automatisations à
  risque ne s'activent que dans les Paramètres). Paramètres › Automatisations rassemble ce qu'Aumatly fait seul :
  « Préparer pour vous » (le brouillon à chaque demande) et « Envoyer à votre place » (première réponse et relances
  sans relecture, désactivées par défaut), plus les délais de relance. Activer un envoi passe par une fenêtre qui dit ce
  qui change, quand rien ne part et le risque, avec une case « J'ai compris : je prends la responsabilité de ces
  envois » ; désactiver se fait en un clic, même quand l'envoi est devenu indisponible. Chaque changement est inscrit
  au Journal (personne, heure, version de l'avertissement acceptée ; `AUTOMATION_ON:<id>:<version>`), une seule fois
  même en cas de double clic ; seul le propriétaire modifie. L'accueil des Paramètres et la page Demandes montrent les
  envois réellement actifs ; Connexions n'a plus la section « Réponses et relances ». Sans changement de schéma ; le
  journal des validations complet (avant et après, agent, données) attend le dégel du schéma. Aussi : halo violet et
  cyan qui suivait la souris retiré (décision du fondateur, 18 h 45) ; la base locale PGlite écrit les heures en UTC
  (une heure de trop à Paris auparavant) ; l'alerte « Appel entrant » part de l'heure du serveur (un appel signalé
  juste à l'ouverture de la page était manqué) ; la croix des fenêtres se lit « Fermer la fenêtre ».
  Plan : `docs/superpowers/plans/2026-11-14-chantier-10-centre-automatisations.md`.
- 2026-11-14 — Transferts d'appels entre appareils (travail du fondateur, intégré à sa demande) : depuis le téléphone
  relié, l'appel en cours ou sa fiche part vers un autre appareil de l'équipe (choix de l'appareil, fenêtre pendant
  l'appel, réglages des appels dans l'application Android), qui le reçoit avec la fiche du client ; routes
  `/api/appels/appareils`, `appareil/courant`, `transferer`, `transferts`, table `call_transfers` (migration 0036,
  appliquée au prochain lancement). Corrigé à l'intégration : retirer un appareil échouait s'il avait des transferts,
  un numéro trop long faisait échouer l'enregistrement, l'adresse « transférer » portait un accent ; destinataire et
  demande vérifiés dans l'équipe, chaque requête filtrée par équipe. Tests serveur et de bout en bout (49 parcours).
- 2026-11-15 — Équipe d'agents ouverte, hors de l'abonnement Claude (demande du fondateur du 14 nov., 23 h 28 et 23 h 38) :
  21 agents dans Paperclip (direction, technique, qualité, sécurité, produit, croissance, mémoire), chacun sur OpenCode
  et le routeur de modèles d'Aumatly (`scripts/agents/routeur.mjs`, 127.0.0.1:4141) qui enchaîne les quotas gratuits
  (Gemini, OpenRouter « :free », puis Mistral, Cerebras, Groq, GitHub Models, NVIDIA si leurs clés sont posées) et finit
  toujours par le modèle local d'Ollama, une requête à la fois ; jamais la clé Gemini facturée du produit. Les agents se
  confient des sous-tâches, se relisent et partagent ce qu'ils apprennent (compétence `aumatly-collaboration`,
  `docs/equipe/`) ; le Décisionnaire recrute seul jusqu'à 50 agents ; le fondateur n'est sollicité que pour une nouvelle
  fonctionnalité ou ce que la constitution lui réserve. « Démarrer Aumatly » lance le routeur, Ollama (modèle
  `qwen3.5:9b` téléchargé une fois, puis `aumatly-local` à grand contexte) et Paperclip (version vérifiée), importe
  l'équipe ou la met à jour en place quand `paperclip/aumatly/` change, règle réveils et droits, réveille le
  Décisionnaire, archive l'ancienne équipe sous Claude et rappelle le jeton GitHub manquant ; `EQUIPE_AGENTS=pause` met
  la société en pause. Vérifié sur un vrai Paperclip (2026.1106.0) : import, mise à jour, vérification de chaque agent
  par OpenCode jusqu'au modèle, réveil, pause et reprise. Reste au fondateur : ses clés gratuites dans `.env` et le
  jeton GitHub dans Paperclip. Doc : `docs/AGENTS-PAPERCLIP.md`. Plan : `docs/superpowers/plans/2026-11-15-equipe-ouverte.md`.
- 2026-11-15 — Application Android : la compilation signée échouait sur GitHub depuis l'intégration des transferts
  d'appels (style de bouton « FilledButton » inexistant dans Material 1.12). Le bouton plein utilise
  `Widget.Material3.Button` ; un test vérifie chaque style Material 3 des écrans (`tests/android-ressources.test.ts`).
- 2026-11-15 — Réglage de l'équipe d'agents en un double-clic (« Configurer l'équipe d'agents », demande du
  fondateur) : l'assistant ouvre chaque page (OpenRouter, Google AI Studio en nouveau projet, formulaire GitHub
  prérempli), prend la clé copiée, la vérifie auprès du service et la range dans `.env` sans l'afficher ; la clé Gemini
  facturée du produit est refusée. Le lancement range le jeton GitHub dans les secrets de Paperclip et le remplace s'il
  change (un secret posé à la main n'est jamais touché).
- 2026-11-15 — Limites de l'équipe réglées (demande du fondateur) : garde-fou de mémoire (au plus 2 agents au travail en
  même temps sur un Mac de 16 Go, 1 à 6 selon la mémoire vive ; les suivants attendent au lieu de saturer la mémoire),
  modèle local choisi d'après la mémoire (`qwen3.5:9b` dès 16 Go, `qwen3.5:4b` en dessous), Ollama lancé avec un seul
  modèle et une requête à la fois. Le routeur relit toutes les 12 h la liste des modèles gratuits d'OpenRouter (avec
  outils, grand contexte, jamais un payant) : un modèle disparu ne bloque plus l'équipe. GitHub Models (fermé le
  30 juillet 2026) retiré, Cerebras (carte bancaire exigée) désactivé ; Groq et Mistral proposés en option dans
  l'assistant de réglage. Restent au fondateur : 10 $ de crédit OpenRouter une fois (50 → 1 000 requêtes gratuites par
  jour) et un serveur 24 h sur 24, s'il le souhaite.
- 2026-11-15 — Équipe d'agents sans payer OpenRouter (décision du fondateur : pas de 10 $) : réglages de base Gemini,
  Groq et OpenRouter gratuit (50 requêtes par jour, sans crédit), Groq passant avant OpenRouter. Ollama Cloud et Mistral,
  d'abord retenus, sont devenus payants (pages relues le 15 nov. : Ollama Cloud se paie à l'usage, l'offre gratuite de
  Mistral n'active plus les clés d'API) : retirés de l'assistant, désactivés dans le routeur. Un
  fournisseur limité à N requêtes à la fois passe la main au suivant quand il est occupé au lieu de faire attendre. Boucle de réveil signalée chez Paperclip (paperclipai/paperclip#13513,
  version 2026.831.1) vérifiée dans le code de la version utilisée : déjà corrigée en 2026.1106.0 (le commentaire d'un
  agent ne réveille pas son auteur, un jeton d'agent expiré est refusé) ; un test interdit de redescendre sous cette
  version. Donner du travail à l'équipe :
  une tâche dans Paperclip, assignée au Décisionnaire (doc : `docs/AGENTS-PAPERCLIP.md`) ; pas d'interface maison,
  Paperclip (MIT) en tient lieu.
- 2026-11-15 — Réglage de l'équipe fait par Claude (demande du fondateur) : mode guidé de l'assistant. Claude crée les
  comptes et les clés dans le navigateur de l'application Claude ; le fondateur clique seulement « Copier » ; l'assistant
  prend la clé dans le presse-papiers (uniquement pendant l'étape annoncée et au format attendu), la vérifie, la range,
  écrit l'avancement sans la clé, puis démarre Aumatly.
- 2026-11-15 — Architecture indépendante (décision du fondateur) : `docs/ARCHITECTURE-INDEPENDANTE.md` fixe les principes
  (aucune dépendance à un quota commercial, exécution auto-hébergée, composants remplaçables, données chez nous), l'état
  vérifié du dépôt, ce qui est écarté (n8n, plateformes commerciales, API de modèles comme socle), le registre des
  modèles, les limites physiques et les étapes (Mac, VM gratuite, serveur à carte graphique). L'équipe d'agents ne
  requiert plus que l'accès GitHub ; les quotas gratuits deviennent des accélérateurs facultatifs.
- 2026-11-15 — Première séance réelle de l'équipe, deux pannes corrigées : (1) pendant le téléchargement du modèle
  local, le routeur répondait « Gemini : pas de clé ; Groq : pas de clé… », d'où un Décisionnaire qui réclamait des clés
  d'API et proposait une feuille de route « hypothétique » ; le routeur dit désormais que le modèle de l'ordinateur n'est
  pas encore prêt, ne cite plus les accélérateurs non réglés, et réessaie le modèle local au bout de 30 s (au lieu de
  5 min) ; consigne d'équipe : jamais de clé d'API demandée, une panne se signale à DevOps avec son message exact, rien
  d'hypothétique. (2) Paperclip ouvert sans « Démarrer Aumatly » : les séances échouaient en « ECONNREFUSED » ; le
  garde-fou de chaque séance relance maintenant le routeur s'il ne répond pas.
- 2026-11-15 — Moteurs des agents triés par leurs performances (demande du fondateur : OpenCode n'est plus partout).
  Trois moteurs libres sur le modèle du Mac, sans clé : OpenCode, Hermes Agent (dossier Hermes à part) et Codex CLI
  (fournisseur local imposé à chaque appel, jamais le compte ChatGPT). Banc d'essai réel dans une société Paperclip à
  part : code qui doit passer des tests, analyse vérifiée au chiffre près, rédaction sous contraintes ; réussir = faire
  le travail et fermer la tâche. Chaque classe (`cerveau`, `code`, `rapide`) reçoit le moteur au meilleur taux de
  réussite, puis le plus rapide ; OpenCode par défaut tant qu'aucun n'a réussi. Lancé seul en arrière-plan quand des
  résultats manquent ou ont plus de 7 jours. Contexte du modèle porté à 64K (Hermes l'exige). Aussi corrigés : le
  Décisionnaire resté « error » après une séance ratée n'était jamais réveillé, et il était réveillé hors de sa tâche,
  donc sans le dépôt (dossier de secours vide) ; il l'est maintenant dans sa tâche ouverte du projet.
- 2026-11-15 — Premier banc réel sur le Mac : OpenCode a fait le travail (tests verts) mais ne savait pas fermer sa
  tâche dans Paperclip (commandes inventées, puis `npx paperclip@latest`, un paquet npm sans rapport). Chaque agent,
  de l'équipe comme du banc, a maintenant à la fin de ses consignes le protocole Paperclip concret (trois commandes
  curl avec les variables fournies, rien à installer). Le banc attend aussi la séance que Paperclip relance après un
  échec passager, pose le dossier de travail sur l'agent avant chaque tâche et arrête les séances d'un banc
  interrompu.
- 2026-11-15 — Un seul agent à la fois sur un Mac de 16 Go (mesuré : à deux, chaque requête au modèle local attendait
  plus de 5 minutes, OpenCode l'abandonnait puis recommençait sans fin ; seul, 2 min 30 pour la première réponse puis
  quelques secondes). Le garde-fou de mémoire écrit « Créneau obtenu » dans le journal de chaque séance : le banc
  d'essai mesure la durée du travail sans l'attente du créneau, et laisse 90 minutes par tâche.
- 2026-11-15 — Le dépôt cloné par Paperclip pour l'équipe était sur `main` (sans `paperclip/` ni la feuille de route) au
  lieu de `plan-de-controle` : « Démarrer Aumatly » le place maintenant sur la branche du projet, sans jamais toucher à
  un travail en cours d'un agent.
- 2026-11-15 — Consignes des 21 agents : la ligne « classe de modèle (routeur de modèles d'Aumatly) » faisait chercher
  au Décisionnaire un routeur sur des ports inventés pendant ses séances ; remplacée par la classe de travail et le
  modèle de l'ordinateur, partagé et lent. Le Décisionnaire ne lit plus la capacité du routeur.
- 2026-11-15 — Même patience pour chaque moteur face au modèle local : 30 minutes avant la première réponse. Au banc
  réel, OpenCode 2 abandonnait sa première requête à 5 minutes (attente des premiers octets) et recommençait : 13 minutes
  pour le premier pas d'une séance ; Codex avait le même délai, Hermes déjà 15 minutes. Réglé pour les agents OpenCode
  de l'équipe comme du banc (configuration que Paperclip fusionne à chaque séance, vérifiée avec le vrai code de son
  adaptateur), pour Codex et pour Hermes. Un agent du banc dont les réglages changent est remis à jour même si Paperclip
  masque les valeurs (empreinte notée sur l'agent).
- 2026-11-21 — Le modèle des agents ne tenait pas dans le Mac de 16 Go : `qwen3.5:9b` s'y était installé en version MLX
  (nvfp4), 17 Go en mémoire avec le contexte de 64K (11,7 Go d'échange disque relevés dans le Moniteur d'activité,
  plus de 5 minutes pour lire les consignes d'un agent, 11 minutes pour un pas de travail). Base désormais nommée en
  version GGUF : `qwen3.5:9b-q4_K_M`, mesurée à 6,5 Go en 64K, 139 jetons lus et 15 écrits par seconde. Le lancement
  refait `aumatly-local` quand sa base change de format ; le banc note ses résultats par modèle de base. Les séances
  d'agents ne relancent plus le routeur de modèles, qu'aucun moteur n'utilise (12 relances inutiles du 15 au 21 nov.).
- 2026-11-21 — Paperclip ne démarrait plus : une définition de service macOS (launchd) laissée par une autre
  installation de Paperclip, périmée et jamais chargée, faisait échouer ses vérifications de démarrage. Aumatly lance
  Paperclip au premier plan en écartant ces vérifications de service (PAPERCLIP_SERVICE_MANAGED).
- 2026-11-21 — OpenCode, mis à jour tout seul sur le Mac, refuse l'option « --dir » que l'adaptateur de Paperclip passe
  à chaque séance : toutes les séances OpenCode (équipe et banc) échouaient en une seconde. Le garde-fou des créneaux
  retire l'option et donne ce dossier comme dossier de travail (cwd et PWD), ce qui marche avec toutes les versions.
- 2026-11-21 — Banc d'essai fiabilisé après son premier vrai passage : un essai que le moteur n'a pas pu faire n'est
  plus noté comme un échec (« non compté », refait au lancement suivant, les autres essais du moteur reportés) ; une
  tâche par essai (Paperclip dédoublonnait les titres : Hermes avait été jugé sur la tâche d'OpenCode) ; agents du banc
  créés avec l'exécution classique de Paperclip (l'agent Codex était refusé) ; un moteur refusé n'arrête plus le banc.
- 2026-11-21 — Portail dev (demande du fondateur, 15 nov.) : Open WebUI sur http://localhost:8080, installé par
  « Démarrer Aumatly » dans `~/Claude/outils/open-webui` (uv vérifié par son empreinte, Python 3.12 géré par uv, sans
  Docker), sur ce Mac seulement et sans compte. La passerelle `scripts/agents/passerelle.mjs` présente le Décisionnaire
  (par défaut), chaque agent et l'« Équipe » comme des modèles : une discussion est une vraie tâche Paperclip, chaque
  message un commentaire, les réponses des agents reviennent dans la discussion et leur travail s'affiche en direct ;
  l'« Équipe » montre qui fait quoi et met en pause, relance ou arrête après « oui », sans IA. Fichiers joints passés
  aux agents, « Régénérer » sans doublon, journaux de séance lus par pages, suivi arrêté avec le bouton stop.
- 2026-11-21 — Banc d'essai : l'agent Hermes du banc restait « en vérification » chez Paperclip (test de son moteur en
  échec) et sa séance attendait en file plus d'une heure. Un agent retenu est désormais relancé une fois puis l'essai
  est « non compté » au bout de 12 minutes, avec la raison. Réglages Hermes complétés pour ce test (clé factice
  « ollama », fournisseur « auto ») ; il bute encore sur le Hermes personnel du fondateur réglé sur « nous ».
- 2026-11-21 — Équipe résiliente : l'agent Codex du banc était retenu par Paperclip (sa sonde n'est lancée que pour
  une commande nommée `codex`) : commande écrite en `~/.aumatly/bin/codex/codex`. Paperclip, arrêté net à 13 h 45 par
  une erreur de son journal, est désormais relancé par le lanceur (cinq fois par heure au plus) et tourne en mode
  production (journal écrit directement) ; le banc et la passerelle du portail attendent son retour.
- 2026-12-07 — Portail unifié, phase 0 (`docs/ARCHITECTURE_MIGRATION_AUMATLY.md`, décision du 28 nov.) : OpenWebUI
  devient l'interface d'Aumatly derrière une porte d'entrée (`scripts/portail/entree.mjs`, une adresse, un compte
  Aumatly par en-tête de confiance) ; API métier `app/api/aumatly/v1` (session, accueil, demandes, statut,
  déconnexion) sur les services existants, filtre `team_id` ; interface `~/Claude/outils/open-webui-aumatly`
  (navigation Aumatly, Accueil, Demandes, fiche) ; agents réservés au fondateur, connecté le premier par le lanceur.
  Derrière `AUMATLY_PORTAIL_UNIFIE=1` (retour arrière : retirer la ligne) ; validation dans
  `docs/RAPPORT_VALIDATION_PORTAIL.md`.
- 2026-12-07 (après-midi) — Portail unifié, correction du fondateur : écrans Aumatly reconstruits sur les vrais
  composants d'OpenWebUI 0.13.4 (onglets de page, registre natif des éléments épinglés et section repliable de la
  barre latérale, liste des notes, analyses et chronologie d'exécution, bulles et zone de saisie de la discussion,
  panneau latéral des notes, onglet des réglages), thème sombre par défaut, nom et logo Aumatly. Nouvelle page
  Supervision des agents de l'espace (`/api/aumatly/v1/supervision`, `/executions/[id]`, lecture seule, propriétaire
  seulement, filtre `team_id`). Inventaire et licence : `docs/AUDIT_COMPOSANTS_OPENWEBUI.md`. **À trancher avant 50
  utilisateurs sur 30 jours** : licence entreprise ou accord écrit d'Open WebUI Inc., sinon remettre leur marque.
- 2026-12-07 (soir) — Portail unifié, finalisation demandée par le fondateur : icônes Iconoir exactes (celles de la
  barre latérale d'OpenWebUI), palette tirée du logo (prune et or, plus de bleu), statuts discrets (glyphes des
  statuts de dossiers d'OpenWebUI : seuls les dossiers en cours en prune, répondu, signé et perdu en gris) ; section
  « Messagerie » (conversations avec les clients, pastille de nouveau message, aperçu, « À répondre »), lue à
  l'ouverture (`leads.last_viewed_at`, migration 0037) ; fiche en messagerie humaine (client à gauche, vous à droite,
  séparateurs de jour, longs messages repliés, pièces jointes ouvertes dans Gmail, devis en cartes) et panneau Profil,
  Devis, Documents, Tâches ; page Statistiques (`/api/aumatly/v1/statistiques` : demandes par source avec la période
  précédente, délai de première réponse, devis, signatures). L'envoi des réponses et la création des devis restent
  dans l'ancienne fiche (rédaction automatique inchangée) : prochaine tranche à migrer.
- 2026-12-08 — Portail unifié, retour du fondateur : couleurs d'origine d'Open WebUI (palette du logo retirée),
  discussions avec les clients tout en bas de la barre latérale au format exact de la liste des conversations
  d'Open WebUI (groupes par période, aperçu au survol), sections vides masquées pour un prestataire.
- 2026-12-08 (matin) — Portail unifié activé sur le Mac du fondateur (`AUMATLY_PORTAIL_UNIFIE=1`, `ADMIN_EMAILS`) ;
  « Démarrer Aumatly » lance la nouvelle interface avec l'application, sans attendre l'équipe d'agents, et l'ouvre
  seule dans le navigateur (l'ancienne en recours) ; « Continuer avec Google » lancé depuis le portail y revient
  (`origineRetourPortail`, origine revérifiée). Interface : listes sans sous-catégories de période, Répondu et Perdu
  plus sombres.
- 2026-12-08 (après-midi) — Refonte : abandon progressif de l'ancienne interface (`docs/REFONTE_INTERFACE_AUMATLY.md`).
  Accent violet du logo à la place du bleu d'Open WebUI ; éléments de chatbot retirés (notes, espace de travail,
  playground, administration ; plus d'assistant ni d'onglet « Nouvelle conversation » pour un prestataire). Migrés
  dans la nouvelle interface, avec API v1, tests PGlite et redirection des anciennes adresses : fiche (réponse,
  brouillon, modèles, envoi, devis du catalogue, profil, suppression, Google Agenda), nouvelle demande, tâches,
  clients, recherche de l'espace. Restent dans l'ancienne : e-mails, agenda, devis et contrats, documents,
  connexions, paramètres, aide.
- 2026-12-08 (soir) — Refonte, suite : e-mails (`/emails` : activité, catégories, à vérifier, lecture Gmail en
  lecture seule, requalification, actualisation) et fichiers Google Drive (`/fichiers` : dossiers, recherche, aperçu,
  création, renommage, suppression, actualisation) et documents Google (`/documents/[id]` : écriture dans Aumatly,
  enregistrement dans Google Docs, impression, rédaction par l'IA en direct) migrés dans la nouvelle interface, avec
  API v1, tests PGlite et redirection des anciennes adresses. API v1 du tableur prête (tableaux, propositions,
  modèles, classeur) ; sa page attend l'accord sur l'éditeur Univer. Plus d'interface de discussion pour personne,
  fondateur compris.
- 2026-12-08 (fin de soirée) — Refonte, suite : tâches complètes (« Placer » sur le planning, « Déplacer »,
  « Préparer la production » d'un devis par l'IA, propositions des devis signés), tableur (`/tableur` : éditeur
  Univer ajouté avec l'accord du fondateur ; aucun tableau prérempli ni ouvert d'office, nouveau tableau vierge ou
  depuis un modèle, « Enregistrer comme modèle », modèles modifiables et supprimables) et corbeille de Google Drive
  (récupérable 30 jours) pour les suppressions depuis Fichiers et le Tableur. Anciennes adresses redirigées.
- 2026-12-12 — Refonte, suite : agenda migré dans la nouvelle interface (`/agenda` : vues mois, semaine et jour,
  mariages et conflits de date, dates bloquées créées et libérées, événements Google Agenda créés, modifiés et
  supprimés, anciennes adresses reprises), avec API v1 et tests PGlite.
- 2026-12-12 — Refonte, suite : devis et contrats migrés dans la nouvelle interface (`/devis` : bibliothèque de
  prestations créée, modifiée, dupliquée et retirée, formules, options et fichiers joints dans Google Drive, prix
  relus dans l'onglet Tarifs ; contrats : devis préparés et signés, « Le client a signé », acompte reçu), avec API v1,
  tests PGlite et redirection de `/dashboard/tarifs` et `/dashboard/contrats`.
- 2026-12-12 (soir) — Mission « bibliothèque, visualisations et IA » : phase 1 (audit, 52 dépôts vérifiés, plan,
  décisions attendues du fondateur : `docs/MISSION-BIBLIOTHEQUE-IA.md`) ; phase 2 livrée dans la nouvelle interface :
  assistant IA dans un panneau à droite (largeur réglable et gardée), page courante marquée dans la barre latérale,
  Contrats et Accueil au style de l'écran Analyses d'Open WebUI. Aucune dépendance ni migration.
- 2026-12-12 (nuit) — Phase 3 de la mission bibliothèque et IA : page Bibliothèque de la nouvelle interface
  (`lib/portail/bibliotheque.ts`, `GET /api/aumatly/v1/bibliotheque`) : devis, contrats, rapports et fichiers Drive
  classés par nature, origine, client et date ; vue d'ensemble, filtres, recherche dans le texte, vue par mois. Tests :
  nature des fichiers, filtres, isolation entre espaces. Graphe des relations à suivre.
- 2026-12-12 (nuit) — Phase 4 de la mission bibliothèque et IA, première tranche : vue « œil » de chaque élément de la
  Bibliothèque (`lib/portail/visualisation.ts`, `GET /api/aumatly/v1/bibliotheque/<clé>`, page `/bibliotheque/<clé>`) :
  devis et contrats (montants du devis, répartition, repères calculés, comparaison, analyse sourcée sans IA, PDF
  original), fichiers Drive et rapports. Tests : montants jamais recalculés, catégories, contrat, isolation, clés.
- 2026-12-12 (nuit) — Phase 4, deuxième tranche : chiffres de chaque espace métier (`lib/portail/chiffres-espaces.ts`,
  `GET /api/aumatly/v1/statistiques/espace`) en tête des pages Demandes, Devis et contrats, Clients et Tâches ; PDF des
  devis corrigé (accents et euro en WinAnsi, pages au-delà d'une page). Tests : chiffres par espace, fenêtres,
  portée des tâches, isolation ; encodage et pagination du PDF.
- 2026-12-13 — Mission bibliothèque et IA, fin de la phase 3 : relations d'un élément (`lib/portail/relations.ts`,
  `GET /api/aumatly/v1/bibliotheque/<clé>/relations`, onglet Relations de la vue « œil » avec une petite carte) :
  client, dossier, rétroliens du numéro de devis ou du nom de fichier, tâches et e-mails du client. Reconnaissance du
  client par son nom partagée entre bibliothèque, vue « œil » et relations. Tests : contrat, fichier par son dossier,
  rétroliens, dédoublonnage, isolation, clés.
- 2026-12-13 — Phase 5, première tranche : outils métier de l'assistant, en lecture seule, comme serveur d'outils
  OpenAPI d'Open WebUI, sans dépendance (`lib/portail/outils-ia.ts`, `GET /api/aumatly/v1/outils/openapi.json`,
  `POST /api/aumatly/v1/outils/<nom>`) : chercher dans la bibliothèque, ouvrir un élément, ses relations, comparer de 2
  à 5 devis, chiffres d'un espace. Le lanceur du portail déclare le serveur (`TOOL_SERVER_CONNECTIONS`, témoins de la
  personne transmis : chaque appel est fait avec sa session et filtré sur son espace) ; l'interface l'offre dans chaque
  discussion. Tests : document OpenAPI, entrées validées, montants repris tels quels, isolation, déclaration du lanceur ;
  essai de bout en bout avec un modèle d'essai qui appelle un outil par Open WebUI.
- 2026-12-13 — Phase 5, deuxième tranche : connexion de l'assistant à un modèle (décision du fondateur : l'assistant
  propose d'emblée de se connecter au modèle de la personne ou d'installer un modèle local). Fournisseurs
  préconfigurés (`lib/assistant-ia/connexion.ts`) : OpenRouter en un clic (OAuth PKCE officiel), clés d'OpenAI,
  d'Anthropic, de Google (Gemini), de Mistral, service compatible OpenAI ; abonnements grand public dits sans détour ;
  jamais de mot de passe. Modèle local (`lib/assistant-ia/local.ts`) : Ollama détecté, modèles installés et leurs outils,
  modèle conseillé selon la mémoire téléchargé par l'API d'Ollama. Connexion pour l'installation, écrite dans `.env` par
  son responsable (`AUMATLY_ASSISTANT_*`), sinon l'IA des tâches. Passerelle compatible OpenAI
  (`/api/aumatly/v1/ia/v1`, `lib/assistant-ia/passerelle.ts`) : chaque échange sous `runAgent` (agent `assistant`, L0 :
  trace, plafonds du jour, arrêt d'urgence, coût annoncé par OpenRouter), flux relayé tel quel, session de la personne
  transmise par Open WebUI. Lanceur : connexion à la passerelle, fiche du modèle « Assistant Aumatly » ouverte à tous
  (outils d'Aumatly, consignes datées, sans les outils intégrés d'Open WebUI). Tests : fournisseurs, choix du modèle,
  écriture de `.env` sans rendre la clé, refus clairs, Ollama, PKCE, flux, trace, plafonds, arrêt, isolation ; essai
  de bout en bout avec un service compatible puis un modèle local d'essai.
- 2026-12-18 — Reprise sur le fork : correction du contrôle d’envoi de l’agent `redaction`. Un client mécontent conserve
  un point à vérifier et interdit l’envoi automatique pour les profils `standard` et `libre`, conformément à l’article 7
  de la Constitution; l’escalade reste journalisée et la rédaction du brouillon n’est pas interrompue. Tests de
  régression ciblés : `tests/control-plane.test.ts`, 17/17 réussis. Validation locale : `npm run typecheck` réussi;
  `npm test` passe 298 tests applicatifs et 41 tests connecteur, avec 1 test Temporal ignoré faute de
  `TEMPORAL_TEST_ADDRESS`. La cartographie des huit agents et les repères d’interface d’observabilité sont consignés
  dans `docs/architecture/REPRISE-2026-12-18.md`. Aucun test externe ni déploiement n’a eu lieu.
- 2026-12-18 — Espace Agents dans Aumatly : entrée principale au tableau de bord, huit rôles spécialisés, activité
  réelle des exécutions filtrée sur l’espace, et destinations vers les outils métier existants. Le hub ne lance pas
  d’action et ne duplique ni `runAgent` ni les permissions. Validations : typecheck réussi; tests ciblés, 12/12;
  `npm test`, 298 réussis et 1 ignoré faute de `TEMPORAL_TEST_ADDRESS`; connecteur, 41/41. La suite E2E complète
  a terminé avec 47 succès, 2 échecs dus au sélecteur qui comptait aussi les sous-titres « Périmètre »; sélecteur
  corrigé, parcours prestataire relancé sur ordinateur et téléphone, 2/2 réussis. Les interfaces métier détaillées
  restent dans leurs modules d’origine : le hub centralise les accès et les traces, pas encore les outils eux-mêmes.
  La consolidation visuelle complète par agent — dont l’intégration du chat IA — reste une suite de travail.
