

## État après correction de la gate G1 — 2026-12-18
- Cause : `planBackward` pouvait choisir une fenêtre de créneaux traversant la nuit pour une durée courte ; l’écart calendaire dépassait alors la durée de travail demandée.
- Correction : option `preferContinuous` dans le planificateur ; les créations et modifications explicites de durée l’activent, sans modifier le placement multi-journées historique utilisé pour les tâches longues ou la réorganisation.
- Couverture : test dédié de 180 minutes ; 8/8 tests du planificateur PASS ; typecheck PASS.
- Suite officielle : 298 tests applicatifs PASS, 1 ignoré volontairement, 41 tests connecteur PASS, aucun échec.
- Gate complète à relancer avant commit et intégration dans `main`.
