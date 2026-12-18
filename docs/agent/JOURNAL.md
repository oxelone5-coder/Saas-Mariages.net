# JOURNAL — Aumatly Transform L0–L11

Format : une entrée par lot / commit cohérent. Checklist 20.4 cochée à chaque commit.

## J-00 — Pré-vol et sauvegarde (16/12/2026)
- Commit de départ `039dcdab43dbefc2080ed7c3553acc5bae8188a2`, bundle `~/aumatly-backup/aumatly-pre-transform.bundle` vérifié (« records a complete history »), tag `backup/pre-transform` poussé sur le fork.
- `main` avancée par fast-forward sur `plan-de-controle` (commit `12da128`) : la branche la plus complète (224 commits) devient la base.
- Branche de travail `aumatly/transform-v2` créée depuis `main`.
- Branche de référence `aumatly/transform` (9 commits d'un agent précédent sur l'ancienne base) : concepts repris (outbox, e-mails idempotents, mémoire), code réécrit contre le schéma réel de `plan-de-controle`.

## J-01 — L0 état initial (gates G0)
- `npm ci` (596 paquets), `npm test`, `typecheck`, `next build`, `test:temporal` : verts sur `12da128` (logs `~/gates/g0-*.log`).
- `npm audit --omit=dev` : 9 vulnérabilités (7 modérées, 2 hautes) transitives ; traitées/justifiées en G7 (L10).
- 1er échec vitest transitoire : course due à des éditions pendant la suite ; relancé sur arbre stabilisé : 35 fichiers / 157 tests verts.

## J-02 — L3 Outbox, L3b envois idempotents, L4 relances Temporal, drapeaux
**Commit** : voir `git log` (branche `aumatly/transform-v2`).
- Migration additive `0038_transform_outbox_memory.sql` (aucune donnée détruite ; `drizzle-kit generate` : « No schema changes » après). Tables : `outbox_events`, `email_sends`, `feature_flags`, `memory_sources`, `memory_entries` (tsvector généré), `memory_entry_versions`, `memory_relations`, `memory_conflicts`, `memory_consolidation_runs`, `memory_retrieval_events`, `automation_flows`. Toutes avec `team_id`.
- `lib/flags.ts` : résolution env > espace > plateforme > défaut, paires exclusives (`flagPair`), cache 15 s.
- `lib/outbox/{events,service,dispatcher,publish}.ts` : contrats Zod, `FOR UPDATE SKIP LOCKED`, ordre par agrégat, bail 2 min, recul 5 s → 1 h, 12 essais → lettre morte rejouable, purge 30 j, `legacy` si Temporal désactivé.
- `lib/email-send.ts` + `lib/email.ts` : machine à états `pending → sending → sent | failed | uncertain` ; « uncertain » jamais renvoyé sans réconciliation humaine nominative ; `Idempotency-Key` envoyé à Resend et Brevo ; classification de certitude des échecs par fournisseur.
- `lib/leads/service.ts` : `createLead`, `recordSentMessage`, `recordReceivedMessage`, `updateLeadStatus` écrivent données + événement dans UNE transaction ; `sendLeadEmail` idempotent (clé par relance ou empreinte du contenu) ; `leads.lossReason` (motif choisi par le pro).
- `temporal/lead-workflow.ts` : signal `miseAJour` (ne clôture pas, ne déclenche pas de rappel) ; `lib/workflows/lead.ts` : variantes strictes `startLeadWorkflowHandle`/`signalLeadHandle`.
- Relances : `lib/followup-time.ts` (heure locale du prestataire, jours ouvrés, fuseaux, changements d'heure) ; colonnes `teams.timezone/followUpHour/followUpWeekdaysOnly`.
- Planificateur : `lib/workflows/schedules.ts` (`maintenance-quotidienne`, entretien idempotent `lib/leads/maintenance.ts`), worker démarre outbox + schedule ; routes `/api/cron/relances` (entretien commun, émetteur unique) et `/api/cron/outbox`.
- Dates bloquées : actions agenda + profil écrivent l'événement `blocked_date.changed` dans la transaction.
- Tests : `tests/outbox.server.ts` (15), `tests/email-send.server.ts` (12), `tests/lead-events.server.ts` (7), `tests/followup-time.test.ts` (8), `tests-temporal/lead-workflow.test.ts` (+1 : miseAJour).
- Bugs trouvés et corrigés : lignes brutes snake_case du claim non mappées ; cycle d'import `schema.ts ↔ schema-transform.ts` (tables `undefined` en ESM) → tables fusionnées dans `schema.ts` ; rappel immédiat après `miseAJour` ; Resend renvoie les coupures réseau en `application_error` (classées « incertain »).

### Checklist 20.4 — J-02
- [x] Diff limité au périmètre du lot (outbox, e-mails, relances, flags, schéma additif).
- [x] Typecheck, tests node, vitest, Temporal, build verts (log `~/gates/L2-all.log`).
- [x] Aucun skip/only ; tests affaiblis : non.
- [x] Toutes les requêtes filtrées par `teamId` (test d'isolation dans outbox + email + lead-events).
- [x] Aucun secret ni donnée personnelle (clés d'envoi sans adresse ; événements d'identifiants seulement).
- [x] Aucun effet externe réel : fournisseurs simulés (`fetch` stub, sender injecté).
- [x] Retour arrière : flags `outbox.dispatch`, `email.idempotent_send`, `temporal.schedules` à `false` → chemin historique ; migration additive (rollback = drop des nouvelles tables).
- [x] STATE.md à jour.

### Ajout J-02 : test instable `help-center-ui` corrigé (L10-anticipé)
- Cause : la région « Réponse de l’assistant » existe dès l’attente (`asking`) ; le test lisait le texte final sans attendre. 1 échec sur ~3 sur `main` (préexistant, sans lien avec le lot).
- Correction du test (pas du produit) : `findByText` au lieu de `getByText`. 10/10 exécutions vertes.

--- PRE-FLIGHT APPEND ---
- 17/12/2026 : clone complet, sauvegarde /home/ubuntu/aumatly-backup vérifiée (bundle complet), travail sur aumatly/transform-v3.

## Lot L0-L2 — validation et commit
- `npm run typecheck` : PASS.
- `npm test` : PASS, 41 tests.
- `npm run gates` : PASS après correction de G2 pour Drizzle Kit installé ; migration générée uniquement sous `.data/migrations-gate`.
- `npm run build` : PASS dans la gate.
- Relecture adverse : aucun `after()`/déclenchement direct Gmail restant sur les chemins modifiés ; le fallback legacy est post-commit et conditionné à l’outbox désactivée.
- Retour arrière : revert du commit de ce lot ou restauration depuis `backup/pre-transform`.
- Commit préparé : fondations ingestion durable, mémoire versionnée, gates CI et documentation initiale.

## Lot mémoire applicative — API et brouillons IA
- Ajout de `app/api/memory/route.ts` : GET recherche, POST écriture provenance, PATCH correction utilisateur.
- Toutes les opérations utilisent le contexte de session et forcent `teamId` côté serveur ; aucune équipe n’est acceptée depuis le payload.
- `createAiDraft` récupère le contexte mémoire limité au lead et journalise la récupération via `buildMemoryContext` ; les contenus non confirmés sont explicitement signalés au modèle.
- `npm run typecheck` : PASS.
- Tests serveur ciblés outbox/lead : PASS, 22 tests.
- Retour arrière : revert du commit de ce lot ; les tables mémoire existantes restent compatibles.
- Gate post-API mémoire : PASS (`npm run gates`), sortie conservée dans `/tmp/aumatly-gates-after-memory-api.log`.

## Lot tests mémoire multi-tenant
- Ajout de `tests/memory.server.ts` sur PGlite réel.
- Vérifie création avec provenance, version initiale et correction, conservation des versions, conflit de deux valeurs, préférence d’une entrée confirmée et absence de fuite entre équipes.
- Test ciblé : PASS, 1 sous-test.
- `npm test` complet après ajout : PASS.
- Retour arrière : revert du commit ; le service et les migrations restent inchangés.

## Lot interface mémoire
- Ajout de `/dashboard/memoire` : recherche locale, catégories, confiance, provenance, version et confirmation utilisateur.
- Ajout de l’entrée Mémoire dans la navigation principale.
- L’interface utilise exclusivement les données de l’équipe chargées par `requireTeam()` et la correction passe par l’API protégée.
- Typecheck : PASS.
- Test mémoire PGlite : PASS.
- Retour arrière : revert du commit d’interface.
- Correction post-gate UI : Mémoire rattachée aux réglages pour préserver les huit entrées principales ; textes conformes aux règles éditoriales.
- Tests navigation/textes : 10/10 PASS.
- `npm run gates` relancé : PASS.

## Lot consolidation mémoire déterministe
- Ajout de `consolidateMemory(teamId, database)`.
- Fusion uniquement des contenus strictement identiques, avec `supersededBy` et `deletedAt` sur le doublon.
- Les contenus différents ne sont jamais fusionnés ; les conflits ouverts sont comptés dans le run.
- Chaque exécution écrit `memory_consolidation_runs` avec statut, compteurs et rapport sans données personnelles.
- Typecheck et test PGlite mémoire : PASS.

## Lot consolidation planifiée
- Le maintenance quotidien Temporal existant consolide désormais chaque équipe quand `memory.consolidation` est actif.
- Ajout de `POST /api/memory/consolidate`, authentifié par session et toujours limité à l’équipe courante.
- Aucun accès DB dans le workflow Temporal : la consolidation reste une activité applicative appelée par le workflow de maintenance.
- Typecheck : PASS ; mémoire : PASS ; test Temporal ignoré uniquement faute de `TEMPORAL_TEST_ADDRESS`.

## Lot API versionnée mémoire et graphe
- Ajout des alias `/api/aumatly/v1/memoire` et `/consolider` vers les handlers protégés existants.
- Ajout de `/api/aumatly/v1/memoire/graphe`, limité à l’équipe courante et à 200 relations.
- Aucune logique métier dupliquée ; les mêmes contrôles de session, origine et teamId restent appliqués.
- Typecheck et test mémoire : PASS.

## Lot interface graphe mémoire
- Ajout de `/dashboard/graphe` listant les relations réellement présentes, limitées à l’équipe par `requireTeam()`.
- Ajout de l’onglet Graphe mémoire dans les réglages sans modifier les huit entrées principales.
- Typecheck : PASS ; test mémoire serveur : PASS ; navigation/textes : 10/10 PASS.

## Lot poste CRM
- Ajout de `/dashboard/poste` avec trois panneaux team-scoped : demandes récentes, conversation et mémoire liée.
- Les liens renvoient aux fiches réelles et aucune donnée fictive n’est injectée.
- Ajout de l’onglet Poste CRM.
- Typecheck et tests navigation/textes : PASS.

## Lot gates G3/G5/G7
- `scripts/gates.mjs` exécute désormais explicitement le test d’isolation mémoire (G3), le test de fiabilité outbox (G5) et les tests Temporal (G7).
- Le rapport `.data/gates.json` conserve le statut de chaque gate ; les tests Temporal restent compatibles avec l’absence de serveur en marquant les cas indisponibles comme ignorés.

## Lot console opérationnelle
- Ajout de `/dashboard/systeme`, team-scoped, avec état réel de la file outbox, des envois d’e-mails, des agents, des consolidations mémoire, des escalades et des drapeaux locaux.
- Aucun corps d’e-mail ni contenu personnel n’est affiché ; les événements sont limités et les statuts incertains restent explicitement visibles.
- Navigation et conventions UI validées : typecheck et 10 tests navigation/textes PASS.

## Lot actions opératoires
- Ajout des actions serveur de réconciliation des e-mails incertains et de reprise des événements outbox en lettre morte.
- Accès réservé au propriétaire de l’espace, contrôle d’identifiant team-scoped, confirmation avant action et revalidation de la console.
- Une réconciliation marque explicitement envoyé ou non envoyé ; elle ne relance jamais automatiquement un e-mail incertain.

## Recette E2E
- `npm run e2e` après installation de Chromium Playwright : 49 tests passés, 1 ignoré volontairement.
- Le cas ignoré est le parcours deux appareils, exécuté une seule fois sur le projet ordinateur ; le skip sur téléphone est déclaré dans le test.
- La recette couvre les pages publiques, authentification, espace prestataire, demandes, devis, fichiers, export, appels, menu, tableur, équipe, aide et automatisations.

## Lot analyse
- Ajout de `/dashboard/analyse` avec funnel des statuts, délai médian de première réponse, montant moyen signé et motifs de perte.
- Les indicateurs sont calculés à partir des demandes de l’espace courant ; les hypothèses et limites sont affichées dans l’interface.
- Navigation, typecheck et 10 tests navigation/textes : PASS.

## Lot studio automatisations
- Ajout de `/dashboard/automatisations/studio` avec rendu SVG des graphes automation_flows réels de l’espace.
- Les flux affichent nœuds, liaisons, modèle, version et état ; aucun flux fictif n’est ajouté.
- Typecheck et 10 tests navigation/textes : PASS.

## Lot édition et dry-run du studio
- Ajout d’un éditeur JSON version 1 pour les graphes automation_flows persistés.
- Validation serveur : nœuds uniques, liaisons valides, déclencheur obligatoire et fin obligatoire.
- Actions protégées par propriétaire et équipe : enregistrer, activer, mettre en pause ou remettre en brouillon.
- Dry-run local déterministe : valide la structure sans exécuter d’action externe.
- Typecheck et 10 tests navigation/textes : PASS.

## Lot explicitation G6/G8
- La gate officielle distingue maintenant G6 idempotence des envois e-mail et G8 désactivation/réactivation des feature flags.
- Les deux contrôles réutilisent les tests serveur PGlite sans réseau ni secret réel.

## Lot runbooks L11
- Ajout de `RESTE_A_FAIRE_MANUEL.md` et `NON_VERIFIE.md` avec séparation entre preuves locales et vérifications externes.
- Les limites production, secrets, fournisseurs, Temporal distant, Stripe, Google et charge sont explicitement documentées.

## Lot contrat graphe automatisation
- Extraction du contrat de graphe dans `lib/automations/graph.ts`, indépendant des actions serveur.
- Ajout de trois tests unitaires : graphe minimal, déclencheur et fin obligatoires, identifiants et liaisons valides.
- Validation ciblée : typecheck et 13 tests PASS.

## Lot correctif planning — durée courte et gate G1
- La gate complète après `3e0242c` a détecté une régression réelle dans `tests/production-edit.server.ts` : 180 minutes produisaient un créneau de 15 heures calendaires (`54 000 000 ms`) en agrégeant le soir et le lendemain matin.
- Correction : le planificateur expose `preferContinuous`; les créations et modifications explicites de durée privilégient un créneau continu dans une même journée, tandis que le contrat historique multi-journées reste inchangé pour les placements génériques et les tâches longues.
- Couverture ajoutée dans `tests/production-schedule.test.ts` ; test ciblé : 8/8 PASS ; typecheck : PASS.
- Suite officielle `npm test` après correction : 298 tests applicatifs PASS, 1 ignoré volontairement, puis 41 tests connecteur PASS, 0 échec.
- Aucun fournisseur externe, e-mail réel, paiement ou déploiement déclenché.
- Prochaine étape : `npm run gates` complet, puis commit/push et intégration contrôlée dans `main` si toutes les gates restent vertes.

## Recette finale sur main — 2026-12-18
- Après fusion `b6ae62b`, `npm run e2e` : 49 tests PASS sur 50, 1 test ignoré volontairement (duplication du scénario multi-appareils téléphone ; scénario exécuté avec succès dans le projet ordinateur avec second contexte téléphone).
- `main` local et `origin/main` sont alignés sur `b6ae62b`; `aumatly/transform-v3` et son remote sont alignés sur `d0f08dc`; l’arbre de travail est propre.
- La gate G0-G8, la suite `npm test`, le typecheck, le build inclus dans la gate et la recette E2E sont validés. Les vérifications externes listées dans les runbooks restent volontairement non réalisées sans accès production ni autorisation de déploiement.

## Reprise 2026-12-18 — sauvegarde et pré-vol
- Cloné `https://github.com/oxelone5-coder/Saas-Mariages.net.git`; HEAD `f336daf193f6b2f7e16c35bc253d63b626aa4990`, branche initiale `main`, arbre propre.
- Avant inspection détaillée : bundle créé et vérifié (histoire complète), archive de travail créée sans `.env*`, `node_modules`, `.next`; 1 522 entrées listées. L’aperçu initial avec `head` a clos un pipeline par SIGPIPE (code 141); archive vérifiée ensuite en listant intégralement dans un fichier, sans perte.
- Un tag `backup/pre-transform` préexistant pointait déjà vers une révision différente; conservé intact. Tag de sauvegarde local `backup/pre-transform-20261218` ajouté à `f336daf`.
- `POSTGRES_URL` absent; aucun service externe appelé. GitHub CLI authentifié `oxelone5-coder`; seule l’URL du fork utilisateur est configurée comme `origin`.
- Branche locale `aumatly/transform` créée depuis la révision sauvegardée. Audit du contenu et des fonctionnalités d’agents non commencé au moment de cette entrée.

## Checkpoint GitHub — 2026-12-18 09:57 CET
- À la demande de l’utilisateur, les changements sont publiés directement sur la branche GitHub `aumatly/transform`, sans toucher à `main` et sans déploiement. Premier checkpoint : `d3db67d docs: record verified L11 resume checkpoint`.
- Vérification des refs distantes : `main=f336daf`; `transform-v3=d0f08dc` est déjà dans l’ascendance de l’intégration `main`; `transform-v2=60d721e` est historique. `2026-12-17-tenant-security=980cc03` diverge avec 8 commits spécifiques et reste à examiner; aucun changement de cette branche n’est appliqué.
- Prévol L0 de cette reprise : ni `npm ci`, ni tests, ni typecheck, build, gates, E2E ou évaluations n’ont été exécutés. L’évaluateur `evals/run.ts` appelle un modèle réel s’il est configuré et écrit les brouillons dans `evals/resultats/dernier.json`; son exécution attend l’inspection de la configuration sans lire de secrets.
- `scripts/gates.mjs` crée `.data`, puis lance `npm ci`, typecheck, suite de tests, build, génération de migration sous `.data`, tests ciblés mémoire/outbox/e-mail/flags et tests Temporal. Il écrit le résultat JSON sous `.data/gates.json`; aucune API fournisseur n’est explicitement appelée par ce script.
- Audit en lecture seule des 8 agents métier et 21 profils Paperclip en cours. Alerte à vérifier : la persistance des étapes pourrait contenir prompts, e-mails ou sorties personnelles tronqués, mais non expurgés.

## Checkpoint documentation — audits agents et références — 2026-12-18
- Rapports statiques archivés dans `docs/agent/audits/01-agents-metier.md` à `04-produit-croissance-contenu.md`; notes sourcées ajoutées à `docs/agent/AUDIT-REFERENCES-AGENTS.md`.
- Audit des huit agents produit et 21 profils Paperclip : ils sont distincts. Capacités à préserver : spécialités, validation Zod, plafonds/quotas, idempotence, approbation, isolation, provenance, règles déterministes, outillage borné et escalade humaine.
- Lacunes consignées à reproduire avant modification : couverture de l’arrêt global/kill switch, preuve de lecture agenda, permissions/provenance des actes Drive, validation de devis signé, traces d’invocation et résultat des outils assistant, escalade support, préremplissage sous arrêt et politique owner/member.
- CI/gouvernance : opt-in Gmail décrit et flux OAuth/E2E contradictoires; CI sans E2E ni `npm audit`; manifeste Paperclip avec `dangerouslySkipPermissions: true` et sans allowlist explicite. Aucun changement de ces règles dans ce lot.
- Références de conception étudiées : day-trader-skill, Cortex, CodeOrb. Pas de code externe repris.
- Comparaison distante observée : 8 commits propres sur `tenant-security`, 30 commits du tronc absents, diff agrégé 18 fichiers (mémoire, routes, tests, lockfile inclus). Statistiques seules consultées; aucun portage.
- Commandes exécutées : `git status --short --branch`, `git log -3`, `git remote -v`, `git log origin/main..origin/aumatly/2026-12-17-tenant-security`, `git diff --stat`, `git show --stat`. Résultat : branche `aumatly/transform`, HEAD `7a107c7`, remote vers le fork uniquement; aucun code applicatif modifié.
- Checklist checkpoint documentaire : [x] périmètre limité aux rapports et documents; [x] aucun test affaibli; [x] aucun secret/donnée personnelle ajouté; [x] aucun fournisseur/effet externe; [x] retour arrière par revert du commit; [x] STATE/JOURNAL mis à jour. Tests/typecheck/gates restent requis au G0.
- Retour arrière : revert du commit documentaire; les copies proviennent des audits statiques en lecture seule.

## G0 exécuté — 2026-12-18 (base f336daf, branche aumatly/transform)
- Contrôle préalable des fichiers/noms de secrets : `.env.example` est le seul fichier d’environnement au niveau racine; aucune valeur n’a été affichée. `POSTGRES_URL`/`DATABASE_URL` et clés fournisseur vérifiées absentes; clé OpenAI proxy sandbox neutralisée via `env -u` pour les commandes.
- `npm ci --no-audit --no-fund` : code 0, 596 paquets en 25 s; avertissements de dépréciation pour `@esbuild-kit/esm-loader@2.6.5` et `@esbuild-kit/core-utils@3.3.2`.
- `npm test` : code 0; TAP rapporte 571 tests, 567 pass, 0 fail, 4 skipped, 0 todo. Sortie complète `/home/ubuntu/terminal_full_output/2026-12-18_09-16-18_217478_412.txt`.
- `npm run typecheck` : code 0 (`tsc --noEmit`), `/tmp/aumatly-g0-typecheck.log`.
- `npm run build` : code 0 (Next 15.5.28); compilation a émis un avertissement Webpack non bloquant sur dépendance dynamique sous `@temporalio/common`, importée par `lib/workflows/client.ts`. Routes compilées, y compris `/dashboard/analyse`, `/automatisations/studio`, `/graphe`, `/memoire`, `/poste`, `/systeme`. Sortie complète `/home/ubuntu/terminal_full_output/2026-12-18_09-20-58_962013_412.txt`.
- Les commandes ont utilisé des environnements sans clés IA/Google/Stripe/e-mail/base et `NEXT_TELEMETRY_DISABLED=1`; aucune route d’évaluation externe n’a été exécutée. Aucune base distante, aucun e-mail, paiement, workflow distant ni déploiement.
- Checklist G0 : [x] installation; [x] tests; [x] typecheck; [x] build; [x] sorties exactes conservées; [x] échecs/avertissements distingués. Le warning Temporal est préexistant à toute modification applicative; investigation de sa conséquence runtime à suivre au besoin.
- Retour arrière : aucun changement applicatif induit; les sorties sont des fichiers temporaires et peuvent être supprimées. Les dépendances sont restaurées depuis `package-lock.json`.
- Note de réparation checkpoint : le commit `647c869` avait remplacé les anciens STATE/JOURNAL au lieu d’y ajouter les nouvelles sections. Les deux fichiers ont été restaurés intégralement depuis `0f4b0d7` puis les preuves G0 réappliquées; ce commit correctif ne supprime aucun historique.
