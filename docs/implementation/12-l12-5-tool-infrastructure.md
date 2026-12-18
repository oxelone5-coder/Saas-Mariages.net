# L12-5 — Tool Infrastructure

## État réel

`lib/control/tool-gateway.ts` fournit le registre d’outils, la validation Zod des entrées et sorties et l’appel à `AgentRuntime.invokeTool`. Le durcissement reste local sur `agents/aumatly-l12-mission-temporal-2026-12-18`; aucun commit ni publication.

## Garanties du patch local

- Les outils inconnus ou non découverts sont refusés.
- `canUseTool` applique le plafond d’autonomie fixé pour l’agent.
- Les outils exigeant une approbation nécessitent une réponse positive d’un `approvalVerifier` de confiance. L’identifiant transmis par l’appelant ne suffit pas.
- La preuve d’approbation est demandée pour le run, l’équipe, l’agent, la mission, la tâche, l’outil et le payload exact.
- Toute écriture est bloquée si aucun `ToolIsolationExecutor` n’est fourni. Il n’existe pas d’option pour désactiver ce refus par défaut.
- Le runner et ses budgets, kill switch, idempotence et journaux restent sur le chemin d’exécution.

## Capacités qui restent indisponibles

Le dépôt ne fournit pas encore d’exécuteur d’isolation concret, d’autorité persistée pour vérifier les approbations, ni de callers de production de `AgentRuntime` ou `ToolGateway`. En conséquence, les écritures agentiques ne doivent pas être activées dans l’application.

Le schéma de sortie est validé après le retour du handler. Cela ne peut pas annuler un effet externe déjà effectué. Les outils à effet de bord devront adopter une étape de préparation validée avant commit ou un mécanisme transactionnel équivalent.

## Validation

`npm run typecheck`, les 7 tests de `tests/control-runtime.test.ts` et `npm run gates` passent; la gate complète a terminé code 0 et exécuté G3, G5, G6, G7 et G8. Les tests couvrent le refus sans autorité, le rejet d’un contexte inter-équipe, le chargement mémoire après admission et l’absence d’exécuteur isolé. Ils ne valident pas une isolation réelle.

Le dépôt ne doit pas être publié avant une relecture de branche et une décision explicite de commit/push; aucune publication n’a eu lieu.