# L12-2 — Agent Runtime commun

## Statut

Implémentation livrée sur `aumatly/transform-v4`. Le runtime ne remplace pas `runAgent` : il l’enveloppe pour fournir un environnement commun aux huit agents tout en conservant leur identité, leur liste de skills et leurs outils autorisés.

## Fonctionnalités

- découverte des skills et outils déclarés pour un agent précis ;
- chargement d’un contexte team-scoped avec mission, tâche, objectif, entrée et mémoire ;
- injection d’un chargeur mémoire compatible avec `buildMemoryContext`, sans accès DB imposé au runtime ;
- exécution réelle de handlers de skills injectés ;
- exécution réelle de handlers d’outils injectés ;
- refus d’un outil absent, interdit, ou nécessitant une validation humaine non fournie ;
- passage obligatoire par `runAgent` pour budgets, idempotence, garde-fous, escalades et traces ;
- conservation de l’agent d’origine : `redaction`, `production`, `assistant`, etc. ne partagent pas automatiquement les skills spécialisés.

## Architecture

`AgentRuntime` est volontairement sans dépendance serveur. Les services Aumatly fournissent les implémentations concrètes : mémoire, outils portail, connecteurs et approbations. Cette séparation permet de tester le chargement et les permissions sans réseau, fournisseur ou PostgreSQL.

Le runtime ne prend aucune décision d’autonomie supérieure au runner. La découverte accepte un plafond pour filtrer les outils; l’exécution revalide l’autonomie effective et l’approbation humaine. Les outils futurs devront appeler leurs services team-scoped et publier leurs mutations via les services métier/Outbox existants.

## Fichiers

- `lib/control/runtime.ts` : runtime commun, contexte, discovery, invocation et exécution via `runAgent`.
- `tests/control-runtime.test.ts` : discovery par agent, mémoire team-scoped, refus d’approbation et versionnement des skills.
- `docs/implementation/12-l12-2-agent-runtime.md` : décision et limites.

## Limites assumées

La persistance des missions et tâches n’est pas encore introduite : elle appartient à L12-3. Le runtime ne crée pas de scheduler, ne lance pas de processus isolé et ne contourne pas la gateway d’outils. Les handlers métier réels seront raccordés dans L12-5 après définition des permissions, sandbox et validations humaines.
