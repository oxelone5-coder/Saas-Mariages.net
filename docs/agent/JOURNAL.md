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

## Lot L12-1 — registry et contrats agentiques
- Branche : `aumatly/transform-v4`, depuis `main` validée.
- Audit : les huit agents (`redaction`, `tri`, `tri-drive`, `compte_rendu`, `mise_en_place`, `production`, `assistance`, `assistant`) partagent déjà `runAgent`; aucune seconde implémentation de runtime n’a été créée.
- Ajouts : `lib/control/contracts.ts`, `docs/architecture/03-l12-agent-platform.md`, `tests/control-contracts.test.ts`.
- Contrats : skills/outils versionnés, permissions déclaratives, mission/tâche/handoff team-scoped, idempotency-key obligatoire et validation des dépendances.
- Décision : lot sans migration pour ne pas figer prématurément la persistance; PostgreSQL reste la source de vérité, Temporal restera l’orchestrateur durable.
- Validation : tests ciblés 5/5 PASS; `npm run typecheck` PASS; `npm test` PASS (298 applicatifs, 1 ignoré explicite, 41 connecteur).
- Effets externes : aucun fournisseur, e-mail, paiement ou déploiement déclenché.
- Retour arrière : revert du commit du lot; les fondations L10/L11 et les tables de contrôle existantes restent inchangées.

## Lot L12-2 — Agent Runtime commun
- Ajout de `lib/control/runtime.ts` : discovery par agent, chargement de skills, outils autorisés, contexte mission/tâche et mémoire injectable.
- L’exécution reste centralisée par `runAgent` : budgets, idempotence, kill switch, escalades et `agent_runs`/`agent_steps` sont conservés.
- Ajout de `tests/control-runtime.test.ts` : identité fonctionnelle des agents, mémoire team-scoped, refus d’approbation humaine et versionnement des skills.
- Aucun scheduler, aucune migration et aucun accès fournisseur introduits; les handlers métier seront raccordés via la future Tool Infrastructure L12-5.
- Documentation : `docs/implementation/12-l12-2-agent-runtime.md`.
- Validation intermédiaire : 9 tests ciblés PASS, typecheck PASS.

## Lot L12-3 — Mission Engine
- Ajout de la migration additive `0039_low_skrulls.sql` et des tables `agent_missions`, `agent_mission_tasks`, `agent_mission_task_dependencies`, `agent_mission_attempts`.
- Décision structurante : réutiliser `work_tasks` comme projection CRM optionnelle au lieu de créer une seconde table générique de tâches.
- `lib/missions/service.ts` persiste les plans dans une transaction, vérifie les dépendances et cycles, applique l’idempotence par équipe, calcule les tâches `ready` et publie les événements Outbox de mission.
- `lib/outbox/dispatcher.ts` route les événements de mission vers le démarrage idempotent de `missionWorkflow`, sans accès DB direct dans un workflow.
- Tests ciblés PGlite : 2/2 PASS ; `npm run typecheck` : PASS.
- Retour arrière : revert du commit du lot ; la migration est additive et ne supprime pas les tables historiques.


## Lot L12-4 — Multi-Agent Orchestration
- Ajout de `agent_handoffs` et de `lib/missions/handoffs.ts` pour la délégation entre agents fonctionnels.
- Les transitions sont bornées (`proposed`, `accepted`, `rejected`, `completed`), team-scoped, idempotentes et protégées contre les mises à jour concurrentes.
- Les mutations sont transactionnelles avec Outbox et réutilisent `missionWorkflow`; aucun runtime conversationnel parallèle n’est introduit.
- Migration `0040_slimy_serpent_society.sql` générée et typecheck PASS.
- Gate complète à exécuter avant commit/push de ce lot.

## Lot L12-5 — Tool Infrastructure
- Ajout de `lib/control/tool-gateway.ts` pour une exécution unifiée des outils avec schémas Zod, allowlist du registre, contrôle d’agent, sandbox et validation des sorties.
- Les écritures restent soumises à `runAgent`, aux politiques d’autonomie et à l’approbation humaine ; aucun outil inconnu ou non découvert ne peut être appelé.
- Test runtime ciblé : 5/5 PASS ; typecheck : PASS.
- Gate complète : PASS ; commit initial poussé puis correction documentaire en cours.


## Reprise d’audit et durcissement runtime — 18 décembre 2026

La copie de référence à `4dc0097` a été reprise sur la branche dédiée `agents/aumatly-l12-mission-temporal-2026-12-18`. La gate complète après modifications a terminé avec le code 0; G3, G5, G6, G7 et G8 ont été exécutées. Aucun commit ni push.

Le patch modifie `runner.ts`, `contracts.ts`, `runtime.ts`, `tool-gateway.ts` et `tests/control-runtime.test.ts`. Il retarde le chargement mémoire jusqu’après l’admission du run, lie le contexte à l’identité du run, applique le plafond codé de l’agent, et exige une autorité injectée pour valider les approbations. Les écritures échouent fermé si aucun exécuteur d’isolation n’est configuré. Les validations exécutées après ce patch sont `npm run typecheck` PASS et 7/7 tests runtime PASS.

L’audit a invalidé l’affirmation antérieure selon laquelle `missionWorkflow` existait déjà : le dispatcher le demande, mais `temporal/workflows.ts` ne l’exporte pas et `temporal/activities.ts` ne possède aucune activité de mission. Les six tests Temporal actuels ne couvrent pas ce flux. Le runtime et la gateway n’ont pas de branchement métier de production repéré; l’exécuteur isolé et le vérificateur d’approbation de production restent à fournir.

Les recommandations visuelles et les captures d’interfaces réelles sont consignées hors dépôt dans `VISUAL_REFERENCE_BENCHMARK.md`. Les workspaces spécialisés et les graphes opérationnels restent des lots L13 à construire.

Suite : raccorder uniquement des handlers métier réels, puis ajouter les validations de concurrence, reprise et annulation. Aucun e-mail, paiement, appel externe à effet, migration de production, déploiement ou opération upstream n’a été effectué.


## L12-3 — Workflow Temporal mission fail-closed — 18 décembre 2026
- Création de la branche locale `agents/aumatly-l12-mission-temporal-2026-12-18`; les changements antérieurs sont conservés, sans commit ni push.
- `missionWorkflow` est maintenant exporté et appelle `runMissionActivity`; l’identifiant est centralisé dans `temporal/shared.ts`.
- `blockMissionWithoutTaskHandlers` valide l’équipe et bloque les tâches pending/ready et la mission si aucun handler métier n’est enregistré. Aucun faux résultat, appel agent ou tentative n’est créé.
- Couverture : PGlite confirme team-scope, blocage, répétition et absence de sortie; Temporal confirme l’export, l’appel d’activité et la propagation du résultat.
- Résultats ciblés : typecheck PASS; Mission Engine 3/3; Outbox 16/16; Temporal mission 1/1.
- `npm run gates` : code 0; G3, G5, G6, G7 et G8 exécutées; recette manuelle séparée. Aucun service externe, migration production, e-mail, paiement ou déploiement.
- Suite : implémenter un handler métier réel à travers `runAgent`/permissions/outils, puis les tentatives, reprises, annulations et tests de concurrence.


## L12-3/L12-4 — Transitions persistées et statuts alignés — 18 décembre 2026
- Le commit précédent `1d7f7cd` est suivi du commit `8f0c51c`, poussé sur la branche dédiée du fork `oxelone5-coder/Saas-Mariages.net`; aucun upstream n’a été utilisé.
- `contracts.ts` reprend maintenant les constantes de statuts de `schema.ts` au lieu des enums désynchronisés.
- `service.ts` ajoute le claim CAS d’une tâche ready, sa tentative avec clé d’idempotence, le résultat atomique, le retry différé borné et le déblocage de dépendances dans une transaction Outbox.
- Les tests PGlite couvrent le team-scope, la répétition d’un claim/résultat, la disponibilité conditionnelle des tâches et les transitions d’acceptation/rejet/complétion des handoffs.
- Validation : typecheck PASS; `tests/mission-engine.server.ts` 7/7 PASS, avec deux claims simultanés; `npm run gates` code 0. 306 tests applicatifs PASS, 1 ignoré déclaré, 41 tests connecteur PASS, build et migrations PASS; G3, G5, G6, G7 et G8 exécutées.
- Relecture complète du diff et `git diff --check` : PASS. Le lot est commité (`8f0c51c`) et publié; cette clôture documentaire est enregistrée dans un commit séparé.
- Limite explicite : le worker Temporal reste fail-closed faute de handler métier enregistré; aucune tâche agentique n’a été exécutée.
- Audit de la prochaine tranche : `prepareLeadDraft` existe et passe par `runAgent`, mais n’est pas un handler mission. Un claim répété avec la même clé renvoie la tentative `running`; il ne suffit pas à empêcher deux activités simultanées ni à récupérer un résultat métier après crash. Aucun branchement n’a été ajouté avant la définition de ce protocole.
