# L12-2 — Agent Runtime commun

## État du lot

`AgentRuntime` existe dans `lib/control/runtime.ts` et appelle toujours `runAgent`. Le travail de cette session durcit ses frontières dans une branche locale dédiée. Le runtime et la gateway ne sont pas encore raccordés à des handlers de production : leurs usages repérés sont les tests.

## Comportements validés

- Les skills et outils déclarés sont découverts par agent. Les outils sont bornés par l’autonomie maximale codée pour l’agent.
- Le runtime prépare le contexte mémoire uniquement après que `runAgent` a admis et créé une exécution. Une admission refusée ne déclenche donc pas le chargeur mémoire.
- Le `RunContext` porte maintenant l’équipe, l’agent, la mission et la tâche. `invokeTool` refuse un contexte dont ces identités diffèrent de celles du run.
- Une approbation est un identifiant opaque, pas le nom d’un outil. L’exécution exige un `approvalVerifier` fourni par une autorité de confiance. La requête de vérification inclut l’identifiant du run, l’équipe, l’agent, la mission, la tâche, l’outil et le payload.
- En l’absence de vérificateur configuré, un outil qui exige une approbation est refusé.
- Les plafonds, le kill switch, l’idempotence, les budgets et les traces restent ceux de `runAgent`.

## Limites de sécurité

Le dépôt ne fournit pas encore d’implémentation de production pour `approvalVerifier` ni pour `ToolIsolationExecutor`. Par défaut, la gateway bloque toute écriture si aucun exécuteur isolé n’est fourni. Le contrat d’interface ne prouve pas à lui seul qu’un intégrateur isole réellement l’opération.

La validation du schéma de sortie reste postérieure à l’exécution du handler. Un outil à effet de bord doit donc ajouter une préparation transactionnelle et valider le résultat avant son commit. Aucun outil agentique métier n’est actuellement raccordé à la gateway.

## Fichiers et validations

- `lib/control/runtime.ts` : découverte, contexte, invocation et délégation à `runAgent`.
- `lib/control/runner.ts` : identité du run exposée au callback.
- `lib/control/contracts.ts` : registre et borne d’autonomie.
- `lib/control/tool-gateway.ts` : validation Zod et isolation fail-closed des écritures.
- `tests/control-runtime.test.ts` : mémoire après admission, contexte inter-équipe, approbation non usurpable sans autorité et refus sans isolation.

Les changements passent `npm run typecheck`, les 7 tests runtime ciblés et `npm run gates` (code 0; G3, G5, G6, G7 et G8 exécutées). Les tests unitaires ne démontrent pas l’isolation d’un exécuteur réel.

## Suite requise

Raccorder les outils métier spécialisés à une autorité d’approbation persistée et à un exécuteur isolé effectif. Avant toute opération externe, introduire une étape de préparation ou un commit transactionnel. Ne pas annoncer ces capacités comme disponibles avant leurs tests d’intégration et de permission.