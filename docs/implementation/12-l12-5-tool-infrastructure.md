# L12-5 — Tool Infrastructure

`lib/control/tool-gateway.ts` fournit la gateway commune des outils agentiques. Chaque outil doit être enregistré dans le registre Aumatly, possède un schéma Zod d’entrée et peut déclarer un schéma de sortie. La gateway refuse les outils inconnus ou non découverts pour l’agent courant, valide les payloads avant exécution et les résultats après exécution.

Les contrôles d’autonomie et d’approbation restent centralisés dans `AgentRuntime.invokeTool`, puis dans `runAgent`. Les outils d’écriture ou à effet externe doivent déclarer `sandboxed: true`; sinon la gateway déclenche un garde-fou bloquant. Les erreurs sont codées (`TOOL_INPUT_INVALID`, `TOOL_OUTPUT_INVALID`, `TOOL_SANDBOX_REQUIRED`, etc.) pour être auditables et exploitables par la supervision.

Le premier raccordement est couvert par le test runtime : approbation humaine conservée, entrée invalide refusée et résultat validé. Cette infrastructure est prête à accueillir les connecteurs métier de L12-5 sans contourner les identités spécialisées des huit agents.
