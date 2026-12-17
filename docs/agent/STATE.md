# STATE — Aumatly Transform L0–L11 (session Manus, 16 déc. 2026)

> Relire ce fichier AU DÉBUT de chaque session/étape. Toute décision ci-dessous est acquise ; ne pas la rediscuter.

## 1. Pré-vol (Partie XIX 19.2 / XX 20.0)
- Dépôt : `oxelone5-coder/Saas-Mariages.net` (fork ; upstream `fogongaming-eng/Saas-Mariages.net` — ne JAMAIS y pousser).
- Connecteur GitHub activé (`gh` authentifié oxelone5-coder, droits admin, **aucune protection de branche**, push autorisé sur main).
- Sauvegarde : `~/aumatly-backup/START_COMMIT.txt` = `039dcdab43dbefc2080ed7c3553acc5bae8188a2` ;
  `~/aumatly-backup/aumatly-pre-transform.bundle` (`git bundle verify` OK, « The bundle records a complete history ») ;
  `~/aumatly-backup/aumatly-workdir.tgz` ; tag local/remote `backup/pre-transform` = 2f944d9 (déjà sur origin).
- POSTGRES_URL absent ; Node 22.23.4 ; npm 10.9.9 ; aucune variable de production (OPENAI_API_KEY = proxy sandbox).
- Travail : worktree `~/wt-plan` (branche `aumatly/transform-v2`), repo principal `~/Saas-Mariages.net` (main).
  Worktrees lecture : `~/wt-agenda` (agenda-calendrier), `~/wt-transform` (ancien transform).
- Tests : base PGlite jetable en mémoire ; aucun e-mail/paiement/ réseau sortant en test.

## 2. Cartographie des branches (audit L1 — confirmé)
- `main` (avant intégration) = 039dcda : 2 commits (première version + liaison Google).
- `transform` (origin) = 9 commits d'un agent précédent SUR la vieille base main : outbox/mémoire/e-mails idempotents en squelette (469 lignes), **inutilisable tel quel** (schéma et services plan-de-controle trop divergents). Concepts repris, code réécrit proprement.
- `v2-auth-google-appels` (20 commits, 25 oct) → ancêtre de `agenda-calendrier` → `sauvegarde/2026-12-08-avant-refonte` (197) → `plan-de-controle` (224, 13 déc).
- `plan-de-controle` = branche la plus avancée : **intégrée dans main par fast-forward** (commit `12da128`, poussé) le 16 déc. 2026.
- `agenda-calendrier` a 14 commits non fusionnés dans plan (drizzle 0.45.4 GHSA-gpj5-g38j-94v9, fuseau Europe/Paris, framer-motion, grille agenda, temporal-cline). plan a déjà drizzle-orm ^0.45.4 ; agenda views réimplémentées dans le portail (e7af4b2). `temporal-cline/` et `autonomous-engine/` existent dans plan mais sont exclus de tsconfig (expérimental).
- `ci/android` = 1 commit (APK 1.0.12) — non fusionné (artefact).

## 3. Ce qui existe déjà dans plan-de-controle (= nouveau main)
- Next.js 15.5.x, React 19.1, TS 5.8, Drizzle 0.45.4, zod 4.6, PGlite/Postgres 17 embedded (`scripts/moteur-postgres.mjs`), Stripe, Better Auth, Tailwind 4, radix, lucide, framer-motion, Univer (tableur), playwright, vitest, node:test.
- **Temporal déjà présent** : `temporal/` (worker, lead-workflow « leadLifecycleWorkflow » signals valider/envoye/coupleARepondu/nouveauBrouillon/cloturer, query etape ; mailboxWorkflow ; shared.ts ids `demande-<id>`, `boite-gmail-<id>`), `lib/workflows/lead.ts` (startLeadWorkflow/signalLead best-effort), `lib/leads/bootstrap.ts` + `lib/mailbox/bootstrap.ts`, `lib/temporal/connection.ts` (TEMPORAL_ADDRESS, TEMPORAL_API_KEY, TEMPORAL_REQUIRED, TEMPORAL_DISABLED), tests-temporal/lead-workflow.test.ts (TestWorkflowEnvironment time-skipping, **3/3 passent**, rc=0 le 16/12 17:38).
- **Constitution** (CONSTITUTION.md v1.1) + `lib/control/runner.ts` (runAgent : kill switch AGENTS_DISABLED, plafonds, idempotence, agent_runs/agent_steps, escalades, violations), `guardrails.ts`, `draft-agent.ts`, `document-agent.ts`, store drizzle (`lib/control/store.ts`). AGENT_DEFINITIONS : redaction, tri, tri-drive, compte_rendu, mise_en_place, production, assistance, assistant.
- `lib/ai/knowledge.ts` (compileKnowledge : winRate, délai médian, fast/slow reply, relances avant signature, montant moyen, questions, exemples gagnants) — **à conserver comme source analytique**.
- IA : Ollama/vLLM local, Claude opt-in, OpenRouter/Gemini/xAI via assistant-ia ; `lib/ai/draft.ts` generateDraft (prompt FR avec `<messages_du_couple>` = données non fiables).
- Envoi : `lib/email.ts` (Brevo/Resend/Gmail SMTP), `sendLeadEmail` puis `recordSentMessage` = **risque de doublon si crash entre les deux** (P0). Mariages.net robot : `lib/mariages/sends.ts` reserveSend (verrou en base).
- Relances : cron `/api/cron/relances` (vercel.json quotidien 8h UTC) : notifyDueFollowUps + generateDueReports + processDueFollowUps. Mailbox sync : workflow Temporal loop 2 min.
- Automatisations : `lib/automations/` (catalog, service, journal, view, context) + page `/dashboard/activite`.
- Portail « nouvelle interface » = fork Open WebUI Svelte **hors dépôt** (installé par scripts/agents/portail.mjs ; porte d'entrée scripts/portail/entree.mjs port 8080 ; API Next `/api/aumatly/v1/*` ; lib/portail/*.ts services + session/acces/route.ts). Le dépôt contient l'API + l'ancien dashboard Next (`app/(app)/dashboard/*`, 47 pages) ; pas de fork Svelte ici.
- Schéma : `lib/db/schema.ts` (~1200 lignes) + migrations 0000–0037 (appliquées par drizzle-kit generate + migrate.ts). Tests serveur : PGlite + `migrate(database,{migrationsFolder:'./lib/db/migrations'})` + `globalThis.__db = database` (services utilisent singleton `db` proxy → lit globalThis ? vérifier lib/db/drizzle.ts : getDb ne lit PAS globalThis.__db des tests… en fait `globalForDb.__db` ; les tests posent `(globalThis as any).__db = database` = MÊME objet que globalForDb !) → d'où les services singleton fonctionnent en test.

## 4. Décisions structurantes (ADR en cours de rédaction dans docs/architecture/decisions/)
- **ADR-001 Temporal = orchestrateur** (déjà installé v1.25.0 ; défaut). Emetteur unique relances = Temporal si joignable + flag `temporal.lead_workflow`, sinon cron. Envois partagent la clé d'idempotence ⇒ bascule sans doublon.
- **ADR-002 Mémoire native PostgreSQL** (pas de MemoryOS/Qdrant) : tables memory_sources, memory_entries (+tsvector 'french' généré), memory_entry_versions (immuable), memory_relations (graphe générique memory/lead/quote/task/drive…), memory_conflicts, memory_consolidation_runs, memory_retrieval_events. Inspiré de MemoryOS (MemorySourceEvent/MemoryVersion change_type/change_reason/changed_by) et Agent Memory (provenance, versions, consolidation proposée, correction). Licences MIT vérifiées (agent-memory Tigerless MIT ; memory-api MIT).
- **ADR-003 Recherche** : PostgreSQL plein texte français (tsvector GIN) + ILIKE sans accents + filtres structurés ; pgvector seulement si benchmark ≥ démonstration (non intégré).
- **ADR-004 Outbox transactionnel** : tables outbox_events, dispatcher SKIP LOCKED + bail 2 min, ordre par agrégat, backoff 5s→1h, 12 essais → dead (rejouable), rétention 30 j, outcome temporal|legacy|none.
- **ADR-005 Envois idempotents** : email_sends (pending→sending→sent|failed|uncertain), clé `{teamId}:{purpose}:{leadId}:{draftId|count}` ; Resend Idempotency-Key header ; « uncertain » jamais renvoyé sans réconciliation (UI console).
- **ADR-006 Visualisation** : graphe 2D canvas natif (force layout ~150 lignes, sans dépendance), pas de 3D ; multi-panneaux CRM React natif (splitters récursifs, sélection liée, palette Cmd+K) — adaptation des concepts de Tradoor (AGPL→concepts seulement), EdgeDepth (AGPL), FlowSurface (GPL), Orderflow Station (MIT), Cortex (MIT), CodeOrb (MIT), day-trader-skill (MIT : skills en dossiers SKILL.md + références + schémas + outils).
- Flags : table feature_flags + env FEATURE_*. Drapeaux : temporal.lead_workflow, temporal.schedules, outbox.dispatch, email.idempotent_send, memory.enabled, memory.ai_proposals, memory.consolidation, memory.retrieval_in_draft, crm.workspace, crm.graph, automations.studio, analytics.advanced.

## 5. Licences vérifiées des références (rapports : ~/research/A-terminaux-agents.md, C-systemes-temporal.md)
- MIT : day-trader-skill, cortex (A21-devs), codeorb (ethanplusai), orderflow-station (silenccy), agent-memory (Tigerless), memory-api/MemoryOS, RAINWORLDS/P-vs-NP-Visualizer.
- AGPL-3.0-only : tradoor, edgedepth-terminal (concepts/UX uniquement, aucun code copié). GPL-3.0-or-later : flowsurface. LGPLv3 : nautilus_trader (concepts). Apache-2.0 : hummingbot (concepts). sky1241/p-egal-np… : pas de licence explicite (moteur manquant dans le clone ; PowerShell/GDI). P vs NP visualizer : Matplotlib, pas WebGL.
- Références A (details) : Tradoor workspace/splits/tabs/desktops/sélection liée/fusion locale-serveur ; EdgeDepth panels stables/docks bornés/replay/densité ; FlowSurface arbre récursif de splits, état par pane ; Orderflow Station registre de panels, link groups, settings contractuels ; Cortex schémas de validation, citations probatoires, consentement fail-closed ; CodeOrb graphe progressif, recherche clavier ; day-trader-skill 11 compétences, contrats JSON, outils Python déterministes, confirmation humaine.
- Libs graphe : évaluer (3d-force-graph, react-force-graph MIT ; reagraph ; sigma.js MIT ; three.js MIT ; r3f MIT) → décision : canvas natif 2D, zéro dépendance.

## 6. G0 (état initial) — preuves
- `~/gates/g0-plan.log` : npm ci OK (596 paquets), npm test OK, typecheck OK, `next build` OK, rc=0 (sur 12da128, 16/12 17:20–17:28).
- `~/gates/test-temporal.log` : rc=0 (tests Temporal temps accéléré OK).
- `~/gates/g0-detail.log` : npm audit --omit=dev = 9 vuln. (7 moderate, 2 high) — à traiter/justifier dans gate G7 (tar, terser… via playwright/next). npm test rc=1 + vitest 1 échec = **course due à mes éditions pendant les tests** (schéma modifié en cours d'exécution) ; vitest : help-center-ui.test.tsx 1 échec « Ouvrez Paramètres › Profils… » à vérifier après stabilisation (`~/gates/g0-detail2.log`).

## 7. Lots (plan d'exécution ajusté)
- **Fait** : L0 (G0) ; L1 audit initial ; intégration main (ff 12da128) ; branche aumatly/transform-v2 ; schéma transform + migration `0038_transform_outbox_memory.sql` (additive, testée sur PGlite vide : FTS fr OK, SKIP LOCKED OK, 66 tables) ; `lib/flags.ts` ; `lib/outbox/events.ts` ; `lib/outbox/service.ts` ; `lib/outbox/dispatcher.ts` (v1) ; `tests/outbox.server.ts` (15 sous-tests OK : contrats, déduplication, ordre par agrégat, bail, lettres mortes, Temporal joignable/indisponible/désactivé, isolation d'équipe, date bloquée, flags). Corrigé : `claimOutboxEvents` mappait mal les lignes brutes (snake_case → `rowToOutboxEvent`). Signal Temporal `miseAJour` ajouté (workflow + LeadEvent). `startLeadWorkflowHandle`/`signalLeadHandle` (stricts, lèvent) ; `startLeadWorkflow`/`signalLead` = au mieux sur la base des stricts. Colonnes `leads.lossReason`, `teams.timezone/followUpHour/followUpWeekdaysOnly` ajoutées (migration 0038). Règle ordre : un échec bloque les événements suivants du MÊME agrégat.
- **En cours (moi, séquentiel)** :
  1. `lib/email-send.ts` machine à états + intégration `lib/email.ts` (Idempotency-Key Resend) + `sendLeadEmail` idempotent + `processDueFollowUps` clé `followup:lead:{id}:{count}` + `sendLeadDraft` email idem + tests (faux fournisseur).
  2. Outbox branché DANS les transactions de `lib/leads/service.ts` (createLead, recordSentMessage, recordReceivedMessage, updateLeadStatus) + `createLead` en db.transaction ; `blockedDates` actions → outbox blocked_date.changed ; lossReason param updateLeadStatus.
  3. `lib/followup-time.ts` (Europe/Paris, heure d'envoi, jours ouvrés ; teams.timezone/followUpHour/followUpWeekdaysOnly) + `nextFollowUp` utilise ça ; workflow `followUpInMs` inchangé (snapshot) ; signal `miseAJour` ajouté au workflow (lead-workflow.ts) + lead-logic LeadEvent 'miseAJour'.
  4. `lib/workflows/lead.ts` : `startLeadWorkflowHandle`/`signalLeadHandle` (workflowId|null) ; lib/outbox/dispatcher bridge ; worker `temporal/worker.ts` démarre `startOutboxLoop()` + schedules (`lib/temporal/schedules.ts` : schedules Temporal quotidiens relances/rapports/consolidation mémoire/purge outbox) ; cron `/api/cron/relances` respecte emetteur (skip processDueFollowUps si Temporal joignable) ; route `/api/cron/outbox`.
  5. Mémoire : `lib/memory/*` (sources, write+versions, conflicts, search FTS+trigram, context builder avec provenance/confiance/validité/contradictions + budget tokens + journal memory_retrieval_events, consolidation déterministe + agent proposals via runAgent 'memoire', fusion duplicates), intégration `createAiDraft` (bloc mémoire délimité + flag memory.retrieval_in_draft), agents AGENT_DEFINITIONS += memoire/suivi/analyse, API `/api/aumatly/v1/memoire/*` + `/graphe`, pages `/dashboard/memoire`, `/dashboard/graphe`.
  6. CRM/UI (sous-agents en parallèle, fichiers neufs surtout) : `/dashboard/poste` multi-panneaux (Cmd+K, splitters persistés, sélection liée, panneaux Infos/Conversation/Mémoire/Tâches/Devis/Relations/Analyse) ; `/dashboard/analyse` (funnel, heatmap délai×conversion, saisonnalité, prévisions avec hypothèses, sources, raisons de perte, comparaison périodes, géographie) ; `/dashboard/automatisations/studio` (éditeur visuel SVG : déclencheur/conditions/délais/actions/validation, drag/zoom, dry-run, table automation_flows) ; `/dashboard/graphe` (canvas force 2D) ; `/dashboard/systeme` (console ops : outbox, emails uncertain→réconcilier, workflows Temporal, schedules, runs mémoire, agents, flags).
  7. Docs : docs/audit/*.md (12), docs/architecture/* (10 + decisions/ADR-001..006 + agents), docs/implementation/* (10), Mermaid (13), tableau comparatif références, docs/agent/{JOURNAL,DECISIONS,BACKLOG,NON_VERIFIE,RESTE_A_FAIRE_MANUEL}.md ; STATE.md à jour.
  8. Gates : `scripts/gates.mjs` (`npm run gates`) + `.github/workflows/gates.yml` : G1 typecheck+tests+vitest, G2 migrations (vide + avec données + introspection vs drizzle + restauration PGlite), G3 isolation (tests team A/B par module : outbox, email, mémoire, graphe, analytics), G4 déterminisme (scan temporal/lead-workflow.ts interdit Date.now/Math.random/fetch/db + replay), G5 pannes (outbox: dispatcher down, lease expirée, doublons, ordre ; email: uncertain jamais renvoyé), G6 idempotence emails, G7 secrets (scan regex) + npm audit + logs sans PII (test scrub), G8 flags (désactivation → legacy).
  9. L10/L11 : recette (e2e Playwright existant + nouveaux), merge dans main + push (ff/--no-ff sur aumatly/transform-v2 → main), rapport final, RESTE_A_FAIRE_MANUEL.

## 8. Contraintes de travail
- Aucun appel réseau réel dans les tests (e-mail/IA/Stripe/Google simulés). Aucun e-mail réel, aucun paiement, aucun déploiement.
- Un seul agent écrit un fichier donné à la fois ; sous-agents : NE PAS committer, ne pas toucher package.json, lib/db/schema.ts, migrations, navigation.ts, service.ts, workflows, flags.ts, outbox/*.
- Gates vertes avant commit ; commit = responsabilité cohérente ; après chaque lot : STATE.md, JOURNAL.md, commit, push sur aumatly/transform-v2 puis merge --no-ff dans main + push.
- Services : accepter `database: Db = db` en paramètre (tests PGlite). Tests node: `tests/*.test.ts` (node:test) ; tests serveur `tests/*.server.ts` (base réelle) — lancés via `npm test` (liste explicite dans package.json) : **ajouter tout nouveau fichier .server.ts à la liste de package.json** ; tests UI `*.test.tsx` via vitest.
- Node test runs en parallèle : ne pas modifier de fichiers pendant une suite de tests (migration/schéma) → course.

## 9. Journal des gates après fondations (16/12 ~17:50)
- node tests + vitest 157/157 + tsc : verts avant email-send (log ~/gates/*).
- Prochain : lib/email-send.ts (machine à états), intégration lib/email.ts, outbox dans lib/leads/service.ts.


## Session Manus — 17/12/2026 (reprise concrète depuis le main distant)

### Base et sauvegarde de cette session
- Dépôt cloné depuis `oxelone5-coder/Saas-Mariages.net`; commit initial réellement observé : `5b4c4562aaeb22100a4a6e1f9c44e6c7d0a1b371` (main).
- Sauvegarde vérifiée hors dépôt : `/home/ubuntu/aumatly-backup/START_COMMIT.txt`, `/home/ubuntu/aumatly-backup/aumatly-pre-transform.bundle` (`git bundle verify` OK), `/home/ubuntu/aumatly-backup/aumatly-workdir.tgz` (sans `.env*`, `node_modules`, `.next`). Le tag distant préexistant `backup/pre-transform` pointait ailleurs; il n’a pas été écrasé. Tag local distinct : `backup/pre-transform-5b4c4562aaeb`.
- Branche de travail active : `aumatly/2026-12-17-tenant-security`, issue du main observé `5b4c456`. Elle est poussée sur le fork; PR #1 vers `main` ouverte. Dernier SHA vérifié par `git ls-remote` : `95aa5b59a7c6652892df3acb1e628d9bc4aeb7cc`.

### État vérifié et corrections réalisées
- `main` inclut déjà L3–L4 (outbox, machine d’état d’envoi e-mail, relances Temporal). La branche de travail a depuis ajouté le service mémoire tenant-scoped, le contexte de brouillon feature-flagged, l’API de propositions/conflits et `/dashboard/memoire`; ces changements ne sont pas encore intégrés à `main`.
- P0 multi-tenant : dans `lib/leads/service.ts`, ajout d’une vérification serveur `teamId + leadId` avant génération IA, écriture d’un message envoyé/reçu, changement de statut et envoi d’e-mail; verrou du dossier durant les mutations transactionnelles; filtres de tenant ajoutés aux suppressions de brouillons et mises à jour. `tests/lead-events.server.ts` couvre l’usurpation d’un dossier B par l’équipe A et vérifie l’absence d’appel fournisseur, de messages, d’événement ou de changement d’état. Test ciblé : 8/8 réussis.
- Dépendances : `npm audit fix` a appliqué des mises à jour compatibles dans le lockfile, notamment Next 15.5.31 (sans bascule majeure). Ajout d’un override `postcss: $postcss` pour que Next utilise la version PostCSS corrigée déjà verrouillée à la racine. `drizzle-kit`, `@tailwindcss/postcss`, `autoprefixer`, `postcss` et `tailwindcss` sont classés dans `devDependencies` (outils de génération/build, non utilisés par le code runtime). L’override `tar@8` a été retiré : il exige Node >=22 alors que README.md annonce Node 20+, et aurait donc rompu la compatibilité annoncée.
- Risque restant mesuré : `npm audit --omit=dev` signale encore 4 vulnérabilités modérées liées à la chaîne `drizzle-kit` / `@esbuild-kit` (peer optionnel de Better Auth, présent comme outil de migration). L’audit complet indique en outre une vulnérabilité élevée `tar` dans la chaîne de build Tailwind; elle est hors dépendances runtime depuis le reclassement des outils CSS. Aucun `--force` ni upgrade majeur appliqué.

### Gates exécutées sur un `npm ci` propre
- `npm ci` : exit 0 (595 paquets ajoutés; npm signale encore les vulnérabilités indiquées ci-dessus).
- `npm test` : exit 0; 907 tests dénombrés, 902 réussis, 0 échoué, 5 ignorés.
- `npm run typecheck` : exit 0.
- `npm run test:temporal` : exit 0, 6/6.
- `npm run build` : exit 0.
- `git diff --check` : propre avant mise à jour documentaire (à relancer avant commit).

### Prochaines actions obligatoires, sans clôturer L0–L11
1. Continuer L6 : implémenter consolidation déterministe/proposée, budget explicite du contexte, exploration graphe et tests ciblés des routes/actions; publier chaque tranche vérifiée sur la branche/PR.
2. Reprendre l’audit multi-tenant des autres services, Server Actions, routes API, exports et notifications : le correctif existant ne prétend pas couvrir tout le dépôt.
3. Avancer L7–L9 en vérifiant l’existant : ingestion durable, contexte IA explicable, CRM analytique et poste de travail; conserver une liste factuelle des lacunes restantes.
4. Exécuter L10/L11 : gates panne/sécurité/performance, recette E2E, consolidation autorisée vers `main`, documentation et liste de tout blocage manuel.
5. Ne pas déployer en production, envoyer de vrais e-mails, payer ni modifier des données de production.


### Handoff après l’exécution
- Commits publiés sur le fork : `3c497ac`, `3357cc9`, `831bd6e`, `67101d8`, `c52b5cc` (branche `aumatly/2026-12-17-tenant-security`). PR #1 reste ouverte; `main` n’a pas été modifiée ni fusionnée.
- Le connecteur GitHub est authentifié comme `oxelone5-coder`; pushes autorisés et réussis sur le fork. Aucune protection n’a été contournée. Ne pas pousser sur l’upstream `fogongaming-eng`.


## Session Manus — lot mémoire L6 (17/12/2026, tranche implémentée)
- Ajout de `lib/memory/types.ts`, `service.ts` et `context.ts` contre les colonnes réellement présentes dans `schema.ts` et la migration 0038. L’ancien `origin/transform:lib/memory/*` n’a pas été fusionné : il visait des colonnes absentes (`sourceType`, `supersededById`, relations `fromId/toId`, statut `active`).
- `writeMemory` écrit provenance, entrée et version dans une transaction; vérifie l’appartenance de la source et de tout dossier lead associé; déduplique les sources par référence tenant; détecte des contradictions de concept, journalise leurs révisions et crée des arêtes `contradicts`. La contradiction ne choisit jamais un gagnant automatiquement.
- `searchMemory` est tenant-scoped, filtre entrées supprimées/supersédées/invalides, ne retourne par défaut que les mémoires `confirmed`, avec recherche français PostgreSQL `tsvector` et ILIKE.
- Confirmation/rejet historisés; la confirmation simple d’une entrée conflictuelle est refusée. `resolveMemoryConflict` est transactionnel : justification obligatoire, membre du conflit vérifié dans l’équipe, gagnant confirmé, perdant déprécié, versions et conflit mis à jour ensemble.
- API portail ajoutée : `/api/aumatly/v1/memoire` (GET/POST) et `/api/aumatly/v1/memoire/conflits` (GET/PATCH sous `/[id]`). Authentification d’équipe, contrôle d’origine pour mutations, validation Zod, flag `memory.enabled`; le POST ne peut pas injecter un statut `confirmed` ni des payloads arbitraires de provenance.
- `createAiDraft` utilise le contexte uniquement si `memory.retrieval_in_draft` est actif. Seules les entrées confirmées/courantes à confiance suffisante sont proposées; le prompt les balise comme données, pas consignes. L’événement de récupération ne stocke pas le texte des messages.
- `tests/memory.server.ts` ajouté au script `npm test`; test PGlite couvre provenance/versionnage, conflits sans arbitrage implicite, résolution humaine, recherche, liens lead inter-tenant et source cross-tenant.
- Vérifications observées pour l’interface mémoire : `npm test` exit 0, `npm run typecheck` exit 0, `npm run build` exit 0. Suite complète au lot consolidation : node 563/567 pass (4 skip, 0 fail), Vitest 299/300 (1 skip, 0 fail), connecteur 41/41; typecheck, build et test PGlite ciblé exit 0.
- La page `/dashboard/memoire` est désormais exposée dans les onglets Accueil; elle affiche les propositions, connaissances confirmées et conflits, avec formulaires d’arbitrage server-action tenant-scoped. API PATCH ajoutée pour confirmer/rejeter une proposition; POST supporte `supersedesId` pour une correction historisée hors conflit.
- `consolidateMemory` identifie les doublons exacts (concept + sujet + contenu normalisé) parmi les entrées courantes confirmées/proposées, produit un rapport `requiresHumanReview` et un run `memory_consolidation_runs`; aucune entrée n’est fusionnée, dépréciée ou supprimée. Test PGlite : répétabilité, absence de mutation automatique et isolation d’équipe.
- La page Mémoire expose maintenant le lancement manuel sous `memory.enabled` + `memory.consolidation`, et affiche les cinq derniers rapports. Les suggestions sont consultables; aucune action de résolution/dédoublonnage n’est encore proposée.
- **L6 reste partiel** : orchestration Temporal, actions de résolution des suggestions de consolidation, graphe, tests de routes/actions, budget tokens explicite et propositions IA restent à faire. L7/L8–L11 ne sont pas achevés.
- Le connecteur GitHub a été activé après l’accord utilisateur; la branche `aumatly/2026-12-17-tenant-security` est publiée sur le fork, PR #1 ouverte vers `main`. Les prochains lots vérifiés sont poussés sur cette même branche/PR.
