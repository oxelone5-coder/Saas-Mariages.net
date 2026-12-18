

## Lot L12-5 — Tool Infrastructure
- Ajout de `lib/control/tool-gateway.ts` pour une exécution unifiée des outils avec schémas Zod, allowlist du registre, contrôle d’agent, sandbox et validation des sorties.
- Les écritures restent soumises à `runAgent`, aux politiques d’autonomie et à l’approbation humaine ; aucun outil inconnu ou non découvert ne peut être appelé.
- Test runtime ciblé : 5/5 PASS ; typecheck : PASS.
- Gate complète à terminer avant commit/push.
