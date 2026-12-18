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
- Lot en cours : ingestion durable, service mémoire natif, gates G0-G8 et CI.

## État au 2026-12-17 — après API mémoire
- Branche distante : `aumatly/transform-v3`.
- Dernier commit poussé : `fb82c28 feat(memory): expose tenant-scoped API and draft context`.
- `npm run gates` post-API : PASS (G0, typecheck, tests, build, génération migration isolée, scan Temporal).
- API mémoire disponible dans `app/api/memory/route.ts` avec GET/POST/PATCH et contexte authentifié.
- Le brouillon IA récupère désormais une mémoire pertinente limitée au lead et journalise la récupération.
- Prochaine étape obligatoire : tests d’intégration mémoire sur PGlite (provenance, versions, conflit, isolation inter-équipe), puis interface de consultation/correction et consolidation Temporal.

## État après tests mémoire
- `tests/memory.server.ts` est maintenant inclus dans `npm test`.
- PGlite : provenance, versionnement, conflit et isolation inter-équipe validés.
- Suite complète `npm test` : PASS.
- Prochaine étape : UI de consultation/correction mémoire puis consolidation déterministe et orchestration Temporal.

## État après interface mémoire
- Page `/dashboard/memoire` et navigation poussées dans le prochain commit.
- Consultation et confirmation des connaissances disponibles ; l’historique reste conservé par le service mémoire.
- Prochaine étape : consolidation déterministe, agents mémoire et orchestration Temporal/schedules.

## État après consolidation déterministe
- `consolidateMemory` est implémentée et couverte par PGlite.
- Doublons stricts fusionnés ; contradictions conservées ouvertes ; exécution tracée par équipe.
- Prochaine étape : endpoint protégé de déclenchement et branchement Temporal/schedule.

## État après branchement Temporal
- Consolidation quotidienne branchée sur `maintenanceWorkflow` via `runDailyMaintenance`.
- Endpoint manuel `POST /api/memory/consolidate` disponible et team-scoped.
- Prochaine étape : gate complète, puis console opérationnelle et tests panne/isolation G3-G8.

## État après API versionnée
- Contrats `/api/aumatly/v1/memoire`, `/consolider` et `/graphe` disponibles.
- Les endpoints sont team-scoped et réutilisent les services mémoire natifs.
- Prochaine étape : gate complète puis CRM multi-panneaux et gates de panne/isolation restantes.

## État après interface graphe
- `/dashboard/graphe` est disponible pour consulter les relations mémoire réelles.
- Les routes mémoire, la page mémoire et le graphe sont maintenant accessibles dans l’espace authentifié.
- Prochaine étape : gate complète puis CRM multi-panneaux, console ops et recette des gates G3-G8.

## État après poste CRM
- `/dashboard/poste` fournit le premier poste multi-panneaux réel : demandes, échanges et mémoire.
- Les interactions avancées et panneaux supplémentaires restent à compléter dans L7-L10.
- Prochaine étape : gate complète, tests d’isolation/pannes et console opérationnelle.

## Gates renforcées
- G3 isolation mémoire, G5 fiabilité outbox et G7 tests Temporal sont maintenant des étapes officielles de `npm run gates`.
- G6/G8 nécessitent encore une recette d’intégration contrôlée et une vérification opérationnelle finale.

## État après console opérationnelle
- `/dashboard/systeme` fournit une vue de contrôle réelle et team-scoped des sous-systèmes Aumatly.
- Les actions de réconciliation d’un e-mail incertain et de reprise outbox restent à brancher avec confirmation et journalisation.
- Prochaine étape : gate complète puis actions opératoires et recette E2E.

## État après actions opératoires
- La console Système permet maintenant de trancher un e-mail incertain et de rejouer un événement outbox mort.
- Les actions sont réservées au propriétaire, protégées par équipe et journalisées dans les tables existantes.
- Prochaine étape : gate complète, puis recette E2E et vérification finale des manques L7-L11.

## Recette E2E validée
- Playwright : 49 passés, 1 ignoré volontairement sur 50.
- Le test ignoré est la duplication du parcours multi-appareils sur le projet téléphone ; le parcours est passé sur ordinateur avec un second contexte téléphone.
- Aucune régression E2E observée après les lots mémoire, CRM et console Système.

## État après analyse
- `/dashboard/analyse` couvre les indicateurs réels du funnel CRM, les délais, pertes et hypothèses explicables.
- Les prévisions avancées et comparaisons temporelles restent volontairement non calculées tant qu’un volume de données et une définition stable ne les justifient pas.
- Prochaine étape : gate complète, puis audit final des fonctionnalités L7-L11 restantes.

## État après studio automatisations
- Le studio visualise désormais les graphes persistés et team-scoped des automatisations.
- L’édition graphique et le dry-run restent à compléter si des flux réels nécessitent ces opérations ; le studio ne masque pas l’absence de données.
- Prochaine étape : gate complète puis intégration finale des lots validés dans main.

## État après édition du studio
- Le studio permet désormais de modifier et de valider les graphes persistés, puis de changer leur état avec contrôle propriétaire.
- Le dry-run ne déclenche aucun e-mail, appel IA, notification ou workflow ; il vérifie uniquement le graphe fourni.
- Prochaine étape : gate complète puis réintégration de ce lot dans main et poursuite de l’audit L10-L11.

## Gates L10 explicites
- G6 et G8 sont maintenant des étapes nommées du rapport `npm run gates`, en plus de G3, G5 et G7.
- Les tests restent team-scoped et sans fournisseur externe ; la recette manuelle demeure une étape distincte de L11.

## Runbooks L11
- Les éléments manuels et non vérifiables localement sont maintenant documentés dans deux fichiers dédiés.
- Aucun service externe ni déploiement n’a été déclenché ; les preuves locales restent les gates, tests et recette Playwright.
- Prochaine étape : gate finale et audit de branche avant la clôture réelle de L11.

## Contrat graphe testé
- La validation des graphes du studio est partagée entre l’interface serveur et un module déterministe testé.
- Les erreurs de structure sont détectées avant écriture en base.
- Prochaine étape : gate complète, intégration main et audit final de livraison.

## État après correction de la gate G1 — 2026-12-18
- Cause : `planBackward` pouvait choisir une fenêtre de créneaux traversant la nuit pour une durée courte ; l’écart calendaire dépassait alors la durée de travail demandée.
- Correction : option `preferContinuous` dans le planificateur ; les créations et modifications explicites de durée l’activent, sans modifier le placement multi-journées historique utilisé pour les tâches longues ou la réorganisation.
- Couverture : test dédié de 180 minutes ; 8/8 tests du planificateur PASS ; typecheck PASS.
- Suite officielle : 298 tests applicatifs PASS, 1 ignoré volontairement, 41 tests connecteur PASS, aucun échec.
- Gate complète à relancer avant commit et intégration dans `main`.

## Clôture technique L10 — main intégrée
- Fusion `b6ae62b` poussée sur `main` après gate G0-G8 verte.
- Recette finale `npm run e2e` sur `main` : 49 PASS, 1 ignoré volontairement, aucun échec.
- Les deux branches et leurs références distantes sont alignées ; arbre local propre.
- L11 externe reste explicitement séparé : secrets réels, fournisseurs, Temporal distant, Stripe test, restauration réelle, charge et déploiement nécessitent un environnement autorisé et ne sont pas prétendus réalisés.

## État après L12-1 — registre et contrats agentiques — 2026-12-18
- Branche de travail : `aumatly/transform-v4`, créée depuis `main` propre et alignée sur `origin/main`.
- Audit formalisé dans `docs/architecture/03-l12-agent-platform.md` : les huit agents existants restent fondés sur `runAgent`, `ControlStore`, les profils, budgets, escalades, idempotence et kill switches.
- Ajout de `lib/control/contracts.ts` : registry dérivé de `AGENT_DEFINITIONS`, skills et outils versionnés, contrats Zod de missions/tâches/handoffs/plans et contrôles de team scope/dépendances.
- Aucun doublon d’agent, aucune migration et aucun scheduler secondaire introduits. La persistance durable des missions est volontairement reportée après validation du schéma et des benchmarks.
- Tests L12 ciblés : 5/5 PASS. Typecheck : PASS. Suite officielle : 298 tests applicatifs PASS, 1 ignoré explicite, 41 tests connecteur PASS.
- Prochaine étape : revue du contrat puis lot L12-2 avec persistance additive, Outbox transactionnelle et activité Temporal, sans accès direct à PostgreSQL depuis les workflows.

## État après L12-2 — Agent Runtime commun — 2026-12-18
- Ajout de `lib/control/runtime.ts`, environnement commun réutilisant obligatoirement `runAgent`.
- Le runtime découvre les skills et outils propres à chaque agent, construit un contexte team-scoped et charge une mémoire injectée avec provenance et avertissements.
- Les handlers de skills et d’outils sont injectés : aucun accès réseau ou base n’est imposé au runtime; les services Aumatly restent les propriétaires des règles métier.
- Les outils sont revalidés à l’exécution selon l’autonomie effective et l’approbation humaine explicite.
- Tests ciblés L12-1/L12-2 : 9/9 PASS. Typecheck : PASS.
- Prochaine étape : gates complètes puis raccordement progressif aux outils métier et préparation de L12-3 Mission Engine.


## État après L12-3 — Mission Engine — 2026-12-18
- Ajout de `agent_missions`, `agent_mission_tasks`, `agent_mission_task_dependencies` et `agent_mission_attempts` dans la migration additive `0039_low_skrulls.sql`.
- `work_tasks` n’est pas doublée : les tâches agentiques peuvent la référencer pour leur projection opérationnelle humaine.
- Ajout de `lib/missions/service.ts` : validation Zod, idempotence team-scoped, DAG sans cycle, priorité, états ready/running/succeeded/failed et reprise de readiness.
- Les mutations publient `mission.created`, `mission.task_ready` et `mission.status_changed` dans l’Outbox transactionnelle ; le dispatcher prépare le démarrage idempotent de `missionWorkflow`.
- Tests ciblés PGlite : 2/2 PASS ; typecheck : PASS.
- L12-3 est livré sur la branche de travail, mais L12-4 à L12-10 restent à construire ; le projet global n’est pas terminé.


## État après L12-4 — Multi-Agent Orchestration — 2026-12-18
- Ajout de `agent_handoffs` dans la migration additive `0040_slimy_serpent_society.sql`.
- `lib/missions/handoffs.ts` implémente délégation, acceptation, rejet et complétion avec contrôle team scope, idempotence, transitions autorisées et protection contre les courses concurrentes.
- Les handoffs publient `mission.handoff_proposed` et `mission.handoff_changed`; le dispatcher les rattache au workflow de mission existant.
- Typecheck : PASS. La gate complète post-modifications a terminé avec le code 0; G3, G5, G6, G7 et G8 ont été exécutées.


## État après L12-5 — Tool Infrastructure — 2026-12-18
- Ajout de `lib/control/tool-gateway.ts` : registre d’outils, validation Zod entrée/sortie, allowlist agent, sandbox obligatoire pour les écritures et erreurs codées.
- La gateway réutilise `AgentRuntime.invokeTool` et `runAgent`; elle ne crée aucun chemin d’exécution parallèle.
- Tests runtime ciblés : 5/5 PASS ; typecheck : PASS.
- Gate complète post-modifications : code 0; G3, G5, G6, G7 et G8 exécutées. L12-6 à L12-10 restent à construire.


## Reprise audit L12/L13 — 18 décembre 2026

- L’état distant observé au départ était `aumatly/transform-v4` à `4dc0097`, `main` à `f336daf`, divergence `0 6`. Aucun upstream ni modification distante n’a été utilisé.
- Le travail de cette reprise est isolé dans la branche locale `agents/aumatly-l12-mission-temporal-2026-12-18`, créée depuis le HEAD vérifié. Le remote de cette copie est un chemin local de travail; aucun commit ni push n’a été effectué.
- La gate complète `npm run gates` après les corrections et le workflow mission s’est terminée avec le code de sortie 0. Les gates exécutables sont vertes; G3, G5, G6, G7 et G8 ont été exécutées. La recette manuelle reste distincte.
- Durcissement local de L12-2/L12-5 : contexte chargé après admission, contexte lié au run, plafond codé appliqué à la découverte des outils, approbation vérifiée par une autorité injectée et refus des écritures sans exécuteur isolé.
- Validations après correction : `npm run typecheck` PASS et `tests/control-runtime.test.ts` PASS, 7/7.
- Le dépôt ne fournit pas encore d’autorité d’approbation ou d’exécuteur isolé de production; le runtime et la gateway n’ont pas de caller métier de production repéré. Les tests utilisent des doubles et ne prouvent pas l’isolation effective.
- Progression L12-3/L12-4 : `missionWorkflow` est maintenant exporté et enregistré avec `runMissionActivity`. L’activité PGlite bloque explicitement les tâches faute de handler métier, sans produire de succès artificiel. Les tests Temporal couvrent l’export et le résultat d’activité (7 tests au total); PGlite vérifie le blocage, l’isolation d’équipe et l’idempotence.
- L13 reste à construire : aucun registre exploitable des huit workspaces; les graphes observés sont une liste mémoire et un SVG d’automatisation édité en JSON. Référence visuelle et benchmark : `/home/ubuntu/aumatly-audit/VISUAL_REFERENCE_BENCHMARK.md`.
- Limites restantes : aucun handler métier des huit agents n’est raccordé; les tâches demeurent bloquées. Les tentatives, reprise, annulation et transitions de concurrence ne sont pas implémentées ni validées. Ne présenter ni l’exécution des agents ni les workspaces comme opérationnels. Aucun commit ni push n’a été réalisé; `upstream` n’a pas été touché.


## État après raccordement Temporal fail-closed des missions — 2026-12-18
- Branche conforme aux consignes : `agents/aumatly-l12-mission-temporal-2026-12-18`, créée depuis le HEAD audité, avec les modifications non commitées conservées.
- `missionWorkflow` est exporté; le worker fournit `runMissionActivity`; l’identifiant de workflow est centralisé.
- Sans handler métier de production, `blockMissionWithoutTaskHandlers` place mission et tâches pending/ready en `blocked`; aucun résultat ni succès agentique n’est fabriqué.
- Tests ciblés : TypeScript PASS; PGlite Mission Engine 3/3; Outbox 16/16; Temporal mission 1/1.
- `npm run gates` : code 0; gates exécutables vertes; G3, G5, G6, G7 et G8 exécutées; recette manuelle séparée.
- Restent à faire avant exécution réelle : handlers métiers, tentatives, reprise, annulation, transitions concurrentes, tests de handoff et alignement des contrats/statuts. Aucun commit ou push.


## État après transitions persistées du Mission Engine — 2026-12-18
- Le commit `1d7f7cd` (raccordement Temporal fail-closed) et le lot de transitions `8f0c51c` sont publiés sur `agents/aumatly-l12-mission-temporal-2026-12-18` dans le fork `oxelone5-coder/Saas-Mariages.net`; aucun push vers `upstream`.
- `lib/control/contracts.ts` dérive les statuts mission/tâche des constantes DB, et rejette les anciennes valeurs `waiting`/`queued`.
- `lib/missions/service.ts` fournit le claim CAS, la création idempotente de tentatives, la terminaison de tentative, le retry borné avec disponibilité différée et le déblocage transactionnel des dépendances avec événement Outbox.
- Tests PGlite `tests/mission-engine.server.ts` : 7/7 PASS, dont course simultanée de claims, transitions nominales, team-scope, retries et statuts de handoff. `npm run typecheck` PASS.
- `npm run gates` : code 0; 306 tests applicatifs PASS, 1 ignoré déclaré, 41 tests connecteur PASS, build et migrations PASS; G3, G5, G6, G7 et G8 exécutées. Recette manuelle séparée.
- Le diff complet a été relu et `git diff --check` passe. Le commit `8f0c51c` est poussé sur la branche dédiée; la mise à jour documentaire de clôture est enregistrée dans le commit suivant.
- Limite : `runMissionActivity` n’appelle pas ces opérations et bloque toujours faute de handler métier enregistré. L’exécution agentique, la concurrence du chemin complet, l’annulation et la reprise Temporal ne sont pas validées.
- Audit de poursuite : `prepareLeadDraft` est une capacité existante via `runAgent`, mais aucun adaptateur de tâche mission ne l’enregistre. Le claim répété avec la même clé restitue une tentative `running` et ne distingue pas encore le replay d’une seconde activité active; définir un lease/fencing ou une garantie équivalente avant le raccordement.
