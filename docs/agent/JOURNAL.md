

## Lot correctif planning — durée courte et gate G1
- La gate complète après `3e0242c` a détecté une régression réelle dans `tests/production-edit.server.ts` : 180 minutes produisaient un créneau de 15 heures calendaires (`54 000 000 ms`) en agrégeant le soir et le lendemain matin.
- Correction : le planificateur expose `preferContinuous`; les créations et modifications explicites de durée privilégient un créneau continu dans une même journée, tandis que le contrat historique multi-journées reste inchangé pour les placements génériques et les tâches longues.
- Couverture ajoutée dans `tests/production-schedule.test.ts` ; test ciblé : 8/8 PASS ; typecheck : PASS.
- Suite officielle `npm test` après correction : 298 tests applicatifs PASS, 1 ignoré volontairement, puis 41 tests connecteur PASS, 0 échec.
- Aucun fournisseur externe, e-mail réel, paiement ou déploiement déclenché.
- Prochaine étape : `npm run gates` complet, puis commit/push et intégration contrôlée dans `main` si toutes les gates restent vertes.
