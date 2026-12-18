# L12-4 — Multi-Agent Orchestration

## État réel

`agent_handoffs` et `lib/missions/handoffs.ts` persistent les délégations entre agents. Les mutations vérifient l’équipe, la mission et la tâche, appliquent les transitions autorisées et publient leurs événements dans l’Outbox.

Le test PGlite vérifie l’acceptation suivie de la complétion, le rejet, l’isolation d’équipe et les transitions interdites. Ces transferts sont persistés, mais aucun handler ne les relie encore au runtime partagé ou aux capacités métier des huit agents.

`missionWorkflow` démarre son activité, mais celle-ci bloque les missions si aucun handler métier n’est enregistré. Il n’y a pas encore de sous-workflow Temporal par tâche ni de résultat d’agent routé vers un handoff.

## Critères restants

- Raccorder des handlers réels des agents par `runAgent`, avec permissions et outils existants.
- Déclencher les sous-workflows et passer les résultats par des contrats validés.
- Traiter les erreurs, annulations, arbitrages et reprises sur le workflow complet.
- Tester les transitions concurrentes et les redélivrances Outbox/Temporal.

Le test PGlite vérifie les handoffs acceptés, rejetés et complétés, l’isolation d’équipe et les transitions interdites. `tests/mission-engine.server.ts` passe avec 7 tests. `npm run gates` termine avec le code 0 : 306 tests applicatifs PASS, 1 ignoré déclaré, 41 tests connecteur PASS, build et migrations PASS; G3, G5, G6, G7 et G8 sont exécutées.
