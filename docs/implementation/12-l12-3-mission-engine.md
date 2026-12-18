# L12-3 — Mission Engine

## État réel

Les migrations additives `0039_low_skrulls.sql` et `0040_slimy_serpent_society.sql` créent les missions, tâches, dépendances, tentatives et handoffs. `lib/missions/service.ts` valide les plans, persiste les missions et publie les événements Outbox.

Le service sait maintenant acquérir une tâche `ready` par compare-and-set, créer une tentative idempotente, terminer une tentative, programmer un nouvel essai borné et débloquer les tâches dont les dépendances ont réussi. Ces écritures et leurs événements Outbox sont transactionnels. Les fonctions de service ne sont pas encore appelées par l’activité Temporal.

`missionWorkflow` appelle `runMissionActivity`. Cette activité bloque explicitement les tâches quand aucun handler métier n’est enregistré. L’exécution des agents via `runAgent` n’est donc pas disponible depuis les missions.

## Contrats et preuves

Les schémas de statuts de `lib/control/contracts.ts` dérivent maintenant des constantes de `lib/db/schema.ts`. Les valeurs obsolètes `waiting` et `queued` sont rejetées; les états `paused`, `blocked`, `pending` et `ready` sont acceptés.

`tests/mission-engine.server.ts` vérifie les DAG, les migrations additives, le blocage sans handler, les frontières d’équipe, une course de claims simultanés, l’idempotence, les tentatives, les reprises différées, les dépendances, les transitions de handoff et l’état final. Les 7 tests ciblés PGlite passent.

## Lacunes restantes

- Brancher un handler métier réellement disponible via le runtime partagé et `runAgent`, sans créer un second moteur d’exécution.
- Appeler les opérations de réservation et de résultat depuis les activités Temporal, avec identifiants d’idempotence stables.
- Définir une propriété exclusive de détention (lease/fencing token ou protocole équivalent) : un claim répété avec la même clé renvoie actuellement la tentative `running`, sans distinguer une reprise après crash d’une activité encore active.
- Ajouter les tests de crash/reprise Temporal et d’annulation, puis couvrir les courses sur le chemin complet.
- Définir le traitement des tâches déjà en cours lors d’une annulation et l’arbitrage de plusieurs résultats concurrents.

`prepareLeadDraft` (`lib/leads/workflow-ops.ts`) est une capacité métier réelle qui passe par `createAiDraft` et `draftWithControl`/`runAgent`. Elle n’est pas enregistrée comme handler de tâche. Sa clé et la persistance du résultat doivent être raccordées au protocole de détention avant usage par une mission.

`npm run typecheck` passe. `npm run gates` termine avec le code 0 : 306 tests applicatifs PASS, 1 ignoré déclaré, 41 tests connecteur PASS, build et migrations PASS; G3, G5, G6, G7 et G8 sont exécutées. L’absence de handler métier signifie que les missions ne sont pas opérationnelles.
