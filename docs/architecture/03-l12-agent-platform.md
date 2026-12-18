# L12 — Plateforme agentique commune

## Statut

Proposition d’architecture et premier lot implémenté sur `aumatly/transform-v4`. Ce lot est additif, sans migration, et ne remplace pas le runner existant.

## Audit synthétique des huit agents

Les huit agents sont déjà exécutés par le même `runAgent`, avec les mêmes garanties de profil, plafond d’autonomie, budget, idempotence, journalisation, escalade et arrêt d’urgence. Le registre L12 est donc dérivé de `AGENT_DEFINITIONS` afin d’éviter une seconde source de vérité.

| Agent | Plafond | Capacité principale | Limite constatée avant L12 |
|---|---:|---|---|
| `redaction` | L2 | propositions de réponses et relances | pas de contrat central de mission/handoff |
| `tri` | L1 | classement d’e-mails | skills et outils implicites |
| `tri-drive` | L1 | proposition de classement Drive | absence de plan durable commun |
| `compte_rendu` | L0 | documents prestataire | sortie non normalisée au niveau plateforme |
| `mise_en_place` | L0 | fiche d’activité | pas de registry versionné |
| `production` | L0 | recettes et préparations | handoff non contractualisé |
| `assistance` | L0 | réponses issues du centre d’aide | provenance non exprimée dans un contrat commun |
| `assistant` | L0 | conversation portail en lecture seule | interface de mission non partagée |

## Architecture cible

- **Registry** : `AGENT_DEFINITIONS` reste la source de vérité du rôle, du plafond d’autonomie et de la version de prompt. `AGENT_REGISTRY` ajoute les skills et outils déclaratifs dérivés.
- **Skills** : contrats versionnés, capacités explicites (`read`, `propose`, `write`, `external`) et indication de réversibilité. Aucun skill ne contourne `runAgent`.
- **Tool gateway** : les outils sont nommés, versionnés et déclarent s’ils sont en lecture seule ou soumis à validation humaine. L’accès est vérifié avant l’exécution; l’implémentation métier reste dans les services existants.
- **Missions / tâches / handoffs** : contrats Zod team-scoped, idempotency-key obligatoire pour une mission, dépendances explicites et validation des références. Le plan est un objet transportable; sa persistance viendra après benchmark et revue du schéma.
- **Permissions / budgets** : la limite effective reste `min(profil, AGENT_DEFINITIONS)`. Les budgets et kill switches restent dans `ControlStore` et ne sont pas recopiés dans le registry.
- **PostgreSQL** : source de vérité métier. Une future migration pourra ajouter missions/tâches/handoffs et leurs événements Outbox, sans stocker l’état durable dans Temporal.
- **Temporal** : orchestrateur durable des workflows. Les workflows recevront des snapshots et appelleront des activités; ils ne liront ni PostgreSQL, ni réseau, ni système de fichiers directement.
- **UI / observabilité** : la console système existante pourra afficher registry, missions, handoffs, latences, coûts et escalades. Les futures métriques distingueront faits, calculs, heuristiques, simulations et recommandations.

## Contrats livrés dans L12-1

`lib/control/contracts.ts` fournit :

- `AGENT_REGISTRY`, dérivé sans doublon des huit définitions existantes;
- schémas de skills et outils versionnés;
- schémas de mission, tâche, handoff et plan;
- contrôle team-scoped des plans et dépendances;
- vérification déclarative `canUseTool`.

Aucune nouvelle table, aucun scheduler métier secondaire et aucun appel externe n’est introduit dans ce lot. Les missions ne sont donc pas encore persistées : cette décision évite de figer un schéma avant les tests de charge, d’idempotence et de reconnexion.

## Tests et critères de sortie

Le lot doit valider : huit entrées exactement, cohérence avec `AGENT_DEFINITIONS`, rejet des identifiants mal formés, rejet des fuites inter-équipes, rejet des dépendances inconnues ou cycliques immédiates, et contrôle des outils nécessitant une validation humaine.

Benchmarks dédiés : non applicables à ce lot pur; les benchmarks L12 suivants mesureront p50/p95 de validation et de création, taille des plans, débit et mémoire. Aucun chiffre de performance de référence externe n’est repris comme benchmark Aumatly.

## Risques résiduels

La persistance, l’Outbox, les activités Temporal, l’API et l’interface de suivi restent à implémenter. `canUseTool` ne remplace pas les permissions métier ni la validation humaine réelle; il constitue seulement un premier contrat déclaratif. Les cycles de dépendances multi-nœuds seront contrôlés dans le service de planification avant persistance.
