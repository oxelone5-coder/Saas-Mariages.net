# L12-4 — Multi-Agent Orchestration

## État réel

La table `agent_handoffs` et `lib/missions/handoffs.ts` implémentent les transferts persistés entre agents. Les opérations vérifient l’équipe, la mission et la tâche. Elles appliquent une clé d’idempotence, imposent des transitions bornées et publient leurs événements dans l’Outbox transactionnelle.

Le dispatcher démarre maintenant le workflow `missionWorkflow`, qui appelle `runMissionActivity`. Les données de handoff restent persistées, mais aucun handler ne relie encore les tâches ni les handoffs au runtime commun ou aux capacités métiers des huit agents. En l’absence de handler, l’activité bloque explicitement les tâches.

## Critères restants

L’implémentation doit enregistrer un workflow déterministe et des activités idempotentes. Elle doit traiter l’acceptation, le rejet, la complétion, les erreurs et les annulations, sans marquer une tâche réussie sans résultat réel. L’isolation inter-équipes, la concurrence et la reprise doivent être couvertes par des tests PGlite et Temporal.

## Preuves

La migration additive `0040_slimy_serpent_society.sql` et les transitions de handoff sont présentes. Un test Temporal vérifie maintenant l’exécution de `missionWorkflow`; la gate complète termine avec code 0. Les tests d’acceptation/rejet/complétion du handoff, reprise, annulation, arbitrage et exécution métier restent à ajouter.