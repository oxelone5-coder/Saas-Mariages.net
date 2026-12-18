# L12-4 — Multi-Agent Orchestration

L12-4 ajoute la collaboration durable entre agents au-dessus du Mission Engine. La table `agent_handoffs` est team-scoped, rattachée à une mission et à une tâche persistantes, et porte l’agent source, l’agent cible, le but, un payload borné et une clé d’idempotence.

`proposeHandoff` vérifie que mission et tâche appartiennent à la même équipe, déduplique les demandes identiques et publie `mission.handoff_proposed` dans la transaction. `changeHandoffStatus` impose les transitions `proposed → accepted/rejected → completed`, protège la mise à jour contre une course concurrente et publie `mission.handoff_changed`.

Le dispatcher réutilise le workflow de mission existant pour les événements de handoff : il n’existe pas de chatbot parallèle ni de scheduler secondaire. Les identités fonctionnelles des huit agents restent celles du registre L12-1 et l’exécution conserve le runtime commun L12-2.

Validation intermédiaire : `npm run typecheck` PASS et migration Drizzle `0040_slimy_serpent_society.sql` générée. Le lot attend encore la gate complète avant son commit définitif.
