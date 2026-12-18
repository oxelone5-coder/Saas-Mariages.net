# L12-3 — Mission Engine

## État réel

Les tables de mission et de tâches existent dans les migrations additives `0039_low_skrulls.sql` et `0040_slimy_serpent_society.sql`. `lib/missions/service.ts` valide le graphe, crée la mission, les tâches et dépendances dans une transaction, et publie des événements Outbox. `lib/missions/handoffs.ts` persiste les transferts entre agents.

`missionWorkflow` est maintenant exporté par `temporal/workflows.ts`; `temporal/activities.ts` expose `runMissionActivity`, et le worker charge ces activités. L’activité `blockMissionWithoutTaskHandlers` vérifie l’équipe puis persiste `blocked` sur la mission et ses tâches pending/ready, car aucun handler métier de production n’est enregistré. Elle ne produit pas de résultat ni de tentative d’agent. L’orchestration démarre; l’exécution agentique reste indisponible.

## Modèle persistant

- `agent_missions` : objectif, priorité, statut, clé d’idempotence team-scoped, entrée/résultat et fenêtres de reprise.
- `agent_mission_tasks` : agent cible, état, tentative, disponibilité, sortie, erreur et lien optionnel vers `work_tasks`.
- `agent_mission_task_dependencies` : arêtes du DAG.
- `agent_mission_attempts` : table disponible pour les tentatives persistées.
- `agent_handoffs` : délégations persistées avec statuts contrôlés.

## Lacunes à traiter avant de déclarer L12-3/L12-4 opérationnels

- Le workflow Temporal déterministe est exporté et le test Temporal le démarre directement; le chemin Outbox appelle ce workflow par identifiant stable.
- Implémenter des activités PostgreSQL idempotentes pour réserver les tâches, enregistrer les tentatives et appliquer les transitions.
- Relier les activités à des handlers réels des huit agents. Une tâche sans handler doit rester explicitement bloquée; elle ne doit jamais être marquée réussie artificiellement.
- Aligner les statuts entre `lib/control/contracts.ts` et `lib/db/schema.ts`.
- Encadrer les transitions de mission, les erreurs, l’annulation, les reprises et la readiness par des transactions testées sous concurrence.
- Ajouter des tests PGlite d’isolation et d’idempotence, ainsi que des tests Temporal de démarrage, reprise et annulation.

## Preuves disponibles

`tests/mission-engine.server.ts` contient 3 tests PGlite, dont le blocage fail-closed, l’isolation team-scoped et la répétition idempotente. Le nouveau test Temporal vérifie l’export, l’appel de l’activité et la propagation du résultat. La gate complète `npm run gates` sur la branche a terminé avec le code 0; 7 tests Temporal passent. Ces tests ne prouvent pas l’exécution des agents, les reprises ou les annulations.