# L12-3 — Mission Engine

## Objectif

L12-3 introduit une persistance durable des missions agentiques sans créer un deuxième système de tâches CRM. `work_tasks` reste la vue opérationnelle humaine ; `agent_missions` et ses tables filles portent le graphe d’exécution multi-agents.

## Modèle persistant

- `agent_missions` : objectif, priorité 1–5, état, clé d’idempotence team-scoped, entrée/résultat et fenêtres de reprise.
- `agent_mission_tasks` : nœuds du plan, agent fonctionnel ciblé, état, tentative, disponibilité et lien optionnel vers `work_tasks`.
- `agent_mission_task_dependencies` : arêtes du DAG, avec contrainte d’unicité et team scope.
- `agent_mission_attempts` : point d’extension pour les tentatives idempotentes, leases et reprise après panne.

La migration `0039_low_skrulls.sql` est additive et ne détruit aucune table existante.

## Services et invariants

`lib/missions/service.ts` valide les entrées Zod, refuse les clés dupliquées, les dépendances absentes et les cycles, puis écrit mission, tâches, arêtes et événement `mission.created` dans une même transaction. Les tâches sans prérequis deviennent immédiatement `ready` et émettent `mission.task_ready`.

`refreshMissionReadiness` rend prêtes les tâches dont tous les prérequis sont `succeeded`. `setMissionStatus` est team-scoped, idempotent sur le même état et publie `mission.status_changed`. Tous les événements ne contiennent que des identifiants et des états, jamais de données personnelles.

## Temporal

Le dispatcher Outbox reconnaît les trois événements de mission et démarre de façon idempotente `missionWorkflow` via un pont étroit. Le workflow devra appeler des activités pour lire ou modifier PostgreSQL ; aucun accès base, réseau ou fichier ne doit être ajouté dans le workflow lui-même.

## Vérifications

- `npm run typecheck` : PASS.
- Tests ciblés PGlite : 2/2 PASS (DAG/cycle et présence des tables additives, avec `work_tasks` conservée).

Ce lot ne constitue pas l’achèvement de L12 : délégation multi-agents, Tool Infrastructure, workspaces, graphe, analytics, UI avancée et charge restent à implémenter.
