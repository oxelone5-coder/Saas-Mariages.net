# Stratégie de tests

Les contrôles locaux sans secrets réels sont :

```bash
npm ci --no-audit --no-fund
npm run typecheck
npm test
npm run build
npm run gates
```

Les tests doivent utiliser PGlite ou une base PostgreSQL jetable, des fournisseurs simulés et `TEMPORAL_DISABLED=true` lorsqu’un serveur Temporal n’est pas nécessaire. Les scénarios de panne, d’isolation et d’idempotence doivent être ajoutés à la suite avant la clôture L10/L11. Une gate rouge ne doit jamais être masquée par un skip ou une modification artificielle du test.
