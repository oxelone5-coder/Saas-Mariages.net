
## G0 exécuté sur la base f336daf — 2026-12-18
- Configuration revérifiée sans exposer de valeurs : aucun fichier `.env` local détecté (seul `.env.example` versionné); `POSTGRES_URL`, `DATABASE_URL`, Temporal, Anthropic, Google client secret, Stripe, Resend et Brevo absents. La variable OpenAI sandbox existait; elle a été retirée du processus des tests/build. Aucun accès fournisseur/base distante.
- `npm ci --no-audit --no-fund` : PASS, code 0, 596 paquets installés en 25 s; deux avertissements de dépréciation `@esbuild-kit/esm-loader` et `@esbuild-kit/core-utils`.
- `npm test` : PASS, code 0; 571 tests, 567 pass, 0 fail, 4 skipped, 0 todo. Sortie complète conservée dans `/home/ubuntu/terminal_full_output/2026-12-18_09-16-18_217478_412.txt`.
- `npm run typecheck` : PASS, `tsc --noEmit`, code 0; sortie `/tmp/aumatly-g0-typecheck.log`.
- `npm run build` : PASS, code 0 sur Next.js 15.5.28; avertissement Webpack non bloquant « Critical dependency: the request of a dependency is an expression » depuis `@temporalio/common/.../data-converter-helpers.js`, importé par Temporal client/workflows. Sortie complète `/home/ubuntu/terminal_full_output/2026-12-18_09-20-58_962013_412.txt`.
- Ces preuves sont G0 de la base actuelle et ne valident pas les corrections à venir. Prochaine étape : reproduire P0 service multi-tenant et risques agents, sans cherry-pick global; les gates complètes seront relancées après les lots applicatifs.
