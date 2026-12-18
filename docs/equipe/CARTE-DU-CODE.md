# Carte du code

Où vit quoi, pour trouver le bon fichier sans tout relire. Tenue par l'Architecte et la Mémoire de l'équipe ; à
corriger dès qu'un module bouge. Le détail des conventions est dans `CLAUDE.md` et `DEVELOPPEMENT.md`.

| Sujet | Où regarder |
| --- | --- |
| Pages de l'espace prestataire | `app/(app)/dashboard/` (une page par dossier ; Paramètres dans `parametres/`) |
| Hub des workspaces d’agents | `app/(app)/dashboard/agents/` ; descriptions et destinations métier dans `lib/agents/workspaces.ts` ; activité depuis `agent_runs` |
| Composants d'interface | `components/app/` (métier), `components/ui/` (primitives ; `button`, `badge`, `dropdown-menu` sont celles du fondateur) |
| Demandes, réponses, relances | `lib/leads/` (`service.ts` : arrivée d'une demande, envoi, relances) |
| Automatisations et Journal | `lib/automations/` (catalogue, avertissements versionnés, service), `app/(app)/dashboard/activite/` |
| Boîtes Gmail et tri | `lib/mailbox/` (une boîte à la fois, curseur et verrou par boîte) |
| IA du produit | `lib/control/runner.ts` (`runAgent`, seul point d'appel), `lib/control/guardrails.ts`, `lib/ai/` |
| Appels et transferts (Android) | `lib/calls/`, `app/api/appels/`, `android/` |
| Base de données | `lib/db/schema.ts`, migrations versionnées dans `lib/db/migrations/` (`npm run db:generate`) |
| Lanceur du Mac | `scripts/demarrer.mjs` (moteur PostgreSQL, Temporal, connecteur, équipe d'agents) |
| Équipe d'agents | `paperclip/aumatly/` (organigramme, consignes, compétences), `paperclip/routeur.json`, `scripts/agents/` |
| Tests | `tests/*.test.ts` (node), `tests/*.server.ts` (base réelle PGlite), `tests/*.test.tsx` (interface), `e2e/` (Playwright) |
