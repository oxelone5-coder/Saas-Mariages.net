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


## J-03 — Garde d’appartenance tenant + hygiène des dépendances (17/12/2026)
- Branche : `aumatly/2026-12-17-tenant-security`, base `5b4c4562aaeb22100a4a6e1f9c44e6c7d0a1b371`.
- Problème confirmé : plusieurs mutations de `lib/leads/service.ts` utilisaient `lead.id` sans vérifier que ce dossier appartient à `team.id`. Les appels normaux recevaient des objets chargés en amont, mais le service ne garantissait pas lui-même cette frontière. Risque de défense en profondeur inter-tenant, surtout si un appelant fournit un mauvais couple équipe/dossier.
- Correction : `assertLeadInTeam()` côté service; vérification avant génération/envoi; verrou et vérification dans les transactions de mutation; filtres d’équipe sur `leads` et `lead_messages`. Test adversarial ajouté pour `createAiDraft`, `recordSentMessage`, `recordReceivedMessage`, `sendLeadEmail`, `updateLeadStatus`, avec vérification qu’aucun effet externe ou mutation ne survient.
- Dépendances : remises à jour par `npm audit fix` sans `--force`; `postcss` forcé vers la version verrouillée racine corrigée; les outils CSS/drizzle de build/migration déplacés en `devDependencies`. L’override de `tar@8.0.2` a été explicitement annulé, car la version exige Node >=22 alors que README annonce Node 20+.
- Gates sur installation propre : `npm ci` rc=0; `npm test` rc=0 (902 pass, 0 fail, 5 skip sur 907); `npm run typecheck` rc=0; `npm run test:temporal` rc=0 (6/6); `npm run build` rc=0. Test ciblé lead-events : 8/8.
- Audit sécurité restant : `npm audit --omit=dev` rc=1, 4 modérées (toolchain drizzle-kit/@esbuild-kit); audit complet ajoute 1 élevée `tar` dans la chaîne de build, écarté du runtime en classant Tailwind/PostCSS comme dépendances de développement. Pas de mise à jour majeure forcée faute de compatibilité démontrée Node 20.
- [ ] Diff limité au lot; [x] tests/typecheck/build ciblés verts; [x] aucun test affaibli/skip ajouté; [x] scénario inter-équipe ajouté; [x] aucun e-mail réel/paiement/secret; [x] retour arrière décrit (revert du commit, migration inchangée); [x] STATE mis à jour.
- À faire avant commit : relire le diff final avec les documents, vérifier `git diff --check`, commit cohérent; aucun push n’a encore été tenté.


### J-03 — Handoff Git
- Commit local : `3c497ac` sur `aumatly/2026-12-17-tenant-security`; aucun commit sur `main`.
- Push de la branche essayé vers `origin` puis refusé avant toute écriture distante : `fatal: could not read Username for 'https://github.com': terminal prompts disabled`. Le connecteur GitHub n’est pas disponible/authentifié dans cette session. L’intégration distante attend le rétablissement d’accès; aucun contournement de protection ou de contrôle.


## J-04 — L6 mémoire native, première tranche (17/12/2026)
- Le schéma/migration 0038 contenait déjà les tables, mais aucun service mémoire actif dans `main`. Les modules de `origin/transform` étaient incompatibles avec les colonnes actuelles; ils n’ont pas été fusionnés.
- Services ajoutés : écriture atomique avec provenance/versions, recherche `tsvector` français + ILIKE tenant-scoped, validité temporelle, gestion de conflits sans choix automatique, résolution explicitement humaine avec historique, contexte IA borné et journal de récupération sans texte de message.
- Routes API portail : lecture/écriture de propositions mémoire et liste/résolution des conflits; auth d’équipe, contrôle d’origine, Zod et flag mémoire. Liens vers `lead` et `sourceId` vérifiés sur le même team.
- Intégration `createAiDraft` contrôlée par `memory.retrieval_in_draft`; les connaissances récupérées sont balisées comme données et non comme consignes. Aucun appel IA/e-mail externe ajouté.
- Test PGlite `tests/memory.server.ts` et ajout au script canonique : isolation inter-équipe, source étrangère refusée, proposition non consultable, conflit non confirmé, résolution humaine versionnée.
- Gates : `npm test` exit 0; `npm run typecheck` exit 0; `npm run test:temporal` 6/6; `npm run build` exit 0; test ciblé mémoire et test combiné mémoire/demandes exit 0; `git diff --check` propre avant la mise à jour documentaire.
- Interface `/dashboard/memoire` ajoutée à la navigation : affichage des connaissances, propositions et conflits; actions serveur d’arbitrage tenant-scoped. API PATCH confirme/rejette une proposition; POST accepte `supersedesId` pour une correction versionnée hors conflit.
- **Portée incomplète** : consolidation, UI graphe, tests dédiés des routes/actions, propositions IA et budget tokens restent à implémenter; les lots L7–L11 restent ouverts.
- GitHub : accès d’écriture actif; PR #1 ouverte vers `main` sur `oxelone5-coder/Saas-Mariages.net`. Commit `67101d8` (interface/actions mémoire) poussé sur `aumatly/2026-12-17-tenant-security`; arbre de travail propre après publication.
- Checklist 20.4 : tests verts et scénario adversarial ajoutés; aucun changement de schéma; pas de données de production, e-mail réel, paiement ou déploiement.

## J-05 — Consolidation mémoire déterministe (17/12/2026)
- `consolidateMemory(teamId, trigger)` traite jusqu’à 500 entrées courantes non supprimées, confirmées ou proposées. Il détecte uniquement les doublons de texte exactement normalisés partageant le même concept et le même sujet; priorité de revue : confirmé, confiance, importance, identifiant.
- Chaque groupe produit un `memory_consolidation_runs.report` tenant-scoped, avec identifiants, entrée préférée et `requiresHumanReview: true`. Le traitement n’altère, ne fusionne et ne supprime aucune mémoire; les exécutions répétées restent sans effets métier. Un échec est marqué `failed` avec erreur générique, sans stocker le texte de mémoire.
- Tests ajoutés dans `tests/memory.server.ts` : rapport et groupe attendus, préférence à la connaissance confirmée, aucune fusion automatique, répétabilité et isolation d’équipe.
- Gates : test ciblé `npx tsx --conditions=react-server --test tests/memory.server.ts` 1/1; `npm run typecheck` exit 0; `npm test` exit 0 (node 563/567 pass, 4 skip; Vitest 299/300, 1 skip; connecteur 41/41, zéro échec); `npm run build` exit 0; `git diff --check` propre avant édition de ce journal.
- Pas de changement de schéma ni d’appel réseau réel. Retour arrière : revert du commit de ce lot; les données métier ne sont pas modifiées par l’algorithme.
- **L6 reste partiel** : le service n’est pas encore déclenché par Temporal; le rapport est visible mais les propositions de doublon ne disposent pas encore d’action de résolution. Graphe, budget tokens explicite, propositions IA et tests de routes/actions restent à faire. L7–L11 demeurent ouverts.

## J-06 — Revue manuelle des rapports de consolidation (17/12/2026)
- La page `/dashboard/memoire` affiche les cinq derniers runs tenant-scoped et les groupes proposés; elle ne montre aucun contenu provenant d’une autre équipe et n’applique aucun changement métier.
- `startMemoryConsolidation` revalide l’équipe via `requireTeam`, exige `memory.enabled` et `memory.consolidation`, lance le service en mode `manual`, puis invalide le cache de page avec `revalidatePath`.
- Gates : test mémoire ciblé 1/1; `npm run typecheck` exit 0; `npm test` exit 0 (node 563/567 pass, 4 skip; Vitest 299/300, 1 skip; connecteur 41/41); `npm run build` exit 0; `git diff --check` propre avant ce journal.
- Limites assumées : le rapport expose titres/identifiants et priorité de revue, sans bouton de fusion/rejet; pas encore d’orchestration Temporal ni de test d’action serveur isolé. Retour arrière : revert du commit UI; les rapports persistés ne modifient aucune entrée mémoire.
