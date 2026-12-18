
## G0 exécuté — 2026-12-18 (base f336daf, branche aumatly/transform)
- Contrôle préalable des fichiers/noms de secrets : `.env.example` est le seul fichier d’environnement au niveau racine; aucune valeur n’a été affichée. `POSTGRES_URL`/`DATABASE_URL` et clés fournisseur vérifiées absentes; clé OpenAI proxy sandbox neutralisée via `env -u` pour les commandes.
- `npm ci --no-audit --no-fund` : code 0, 596 paquets en 25 s; avertissements de dépréciation pour `@esbuild-kit/esm-loader@2.6.5` et `@esbuild-kit/core-utils@3.3.2`.
- `npm test` : code 0; TAP rapporte 571 tests, 567 pass, 0 fail, 4 skipped, 0 todo. Sortie complète `/home/ubuntu/terminal_full_output/2026-12-18_09-16-18_217478_412.txt`.
- `npm run typecheck` : code 0 (`tsc --noEmit`), `/tmp/aumatly-g0-typecheck.log`.
- `npm run build` : code 0 (Next 15.5.28); compilation a émis un avertissement Webpack non bloquant sur dépendance dynamique sous `@temporalio/common`, importée par `lib/workflows/client.ts`. Routes compilées, y compris `/dashboard/analyse`, `/automatisations/studio`, `/graphe`, `/memoire`, `/poste`, `/systeme`. Sortie complète `/home/ubuntu/terminal_full_output/2026-12-18_09-20-58_962013_412.txt`.
- Les commandes ont utilisé des environnements sans clés IA/Google/Stripe/e-mail/base et `NEXT_TELEMETRY_DISABLED=1`; aucune route d’évaluation externe n’a été exécutée. Aucune base distante, aucun e-mail, paiement, workflow distant ni déploiement.
- Checklist G0 : [x] installation; [x] tests; [x] typecheck; [x] build; [x] sorties exactes conservées; [x] échecs/avertissements distingués. Le warning Temporal est préexistant à toute modification applicative; investigation de sa conséquence runtime à suivre au besoin.
- Retour arrière : aucun changement applicatif induit; les sorties sont des fichiers temporaires et peuvent être supprimées. Les dépendances sont restaurées depuis `package-lock.json`.
