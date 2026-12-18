# L12/L13 — Plateforme agentique et postes spécialisés

## État vérifié au 18 décembre 2026

La branche `aumatly/transform-v4` contient un registre de contrats, un runtime commun, la persistance des missions, les handoffs et une gateway d’outils. Les huit identités historiques restent définies dans `lib/control/runner.ts` et passent par `runAgent`. La branche locale `agents/aumatly-l12-mission-temporal-2026-12-18` durcit les frontières d’exécution et ajoute le point d’entrée Temporal fail-closed. Ses changements ne sont pas committés ni publiés.

Le runtime et la gateway ne sont pas raccordés à des handlers métier de production dans les fichiers applicatifs explorés. Le registre décrit des capacités; il ne prouve pas leur exécution. La page d’état du dépôt et le présent audit doivent donc distinguer l’infrastructure déclarée des fonctions activées.

## Agents et infrastructure commune

`AGENT_DEFINITIONS` reste la source de vérité pour les huit rôles et leurs plafonds d’autonomie. `AGENT_REGISTRY` déclare des skills et outils versionnés. `runAgent` conserve le kill switch, les budgets, l’idempotence, la journalisation et les escalades.

Le patch runtime retarde le chargement mémoire jusqu’à l’admission du run. Il lie le contexte à l’équipe, l’agent, la mission et la tâche. Les approbations sont des identifiants opaques vérifiés par une autorité injectée, avec une portée comprenant le run et le payload. Sans autorité configurée, les outils concernés sont refusés.

La gateway exige un `ToolIsolationExecutor` pour toute écriture et échoue fermé en son absence. Le dépôt n’en contient pas d’implémentation de production. La validation de sortie intervient après le handler; les outils à effets de bord devront adopter une étape de préparation avant commit.

## Missions, handoffs et Temporal

Les migrations additives `0039` et `0040` créent la persistance des missions, des tâches, des dépendances et des handoffs. Les services métier écrivent leurs événements dans l’Outbox.

Le dispatcher démarre désormais `missionWorkflow`, exporté depuis `temporal/workflows.ts`, avec l’activité `runMissionActivity`. Sans handler métier enregistré, l’activité bloque la mission et les tâches sans résultat. Le test Temporal couvre cet export et la propagation du résultat; PGlite couvre le refus team-scoped et l’idempotence du blocage. Les handlers agents, l’exécution des tentatives, la concurrence, la reprise, l’annulation et les transitions de handoff restent à implémenter avant d’afficher une mission comme exécutable.

Les schémas de `lib/control/contracts.ts` et les statuts de `lib/db/schema.ts` divergent. Leur alignement fait partie des critères d’acceptation de L12-3/L12-4.

## Interfaces et visualisations

Le dépôt possède des pages CRM telles que `/dashboard/poste`, `/dashboard/graphe`, `/dashboard/analyse`, `/dashboard/automatisations/studio` et `/dashboard/systeme`. L’audit ne relève pas de registre exploitable de huit workspaces spécialisés. Le graphe mémoire est rendu en liste; le studio d’automatisations présente un SVG et une édition JSON. Ces vues ne constituent pas les systèmes interactifs de graphe, de workflow et d’observabilité attendus en L13.

Le benchmark de références réel, les captures d’interfaces et les recommandations de style/motion sont conservés hors dépôt dans `/home/ubuntu/aumatly-audit/VISUAL_REFERENCE_BENCHMARK.md`. La direction adaptée à Aumatly est un shell graphite dense, avec navigation latérale, espace métier central et inspecteur contextuel. Les animations doivent expliquer l’état et le mouvement des données, respecter la préférence de réduction de mouvement et offrir des vues liste/table en complément des graphes.

## Ordre d’implémentation et critères de sortie

1. La gate complète du durcissement runtime/gateway passe (code 0); ajouter une autorité d’approbation persistée et un exécuteur isolé réel avant d’autoriser des écritures.
2. Raccorder les handlers métiers au workflow mission; implémenter et tester les tentatives, transitions, concurrence, pannes, reprises et annulations sur PGlite et Temporal.
3. Créer le registre versionné des huit workspaces avec panneaux, outils, skills, visualisations, états et permissions propres à chaque métier.
4. Construire les deux premiers workspaces complets — Rédaction et Tri — puis étendre les environnements documentaires, préparation, production, assistance et coordination.
5. Construire les graphes interactifs à partir de données réelles, avec accès clavier, réduction de mouvement, performance mesurée et alternatives non-graphiques.
6. Terminer par tests fonctionnels, d’isolation, de permissions, de concurrence, de reprise, de performance, Playwright et accessibilité.

Les métriques doivent provenir de données observées ou d’une méthode de calcul explicite. Les appels externes, les e-mails réels, les paiements, les migrations de production et les déploiements restent hors des validations locales sans autorisation spécifique.