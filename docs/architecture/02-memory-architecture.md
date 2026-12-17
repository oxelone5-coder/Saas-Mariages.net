# Architecture mémoire native PostgreSQL

## Statut

Implémentation initiale livrée dans `lib/memory/service.ts`. PostgreSQL reste la source de vérité ; aucun index vectoriel ou service externe n’est requis.

## Garanties livrées

- Toutes les opérations applicatives prennent `teamId` et filtrent explicitement l’équipe.
- Chaque connaissance possède une source métier et une première version immuable.
- Une correction utilisateur augmente `revision` et ajoute une version `corrected` ; l’ancienne valeur n’est pas écrasée dans l’historique.
- Les connaissances issues d’une déduction restent `proposed` et ne sont pas automatiquement considérées comme confirmées.
- La recherche est textuelle, structurée, limitée à l’équipe et reconstruisible.
- Les récupérations écrivent uniquement des identifiants, scores et avertissements dans `memory_retrieval_events`.
- Les contradictions de même `conceptKey` sont enregistrées sans choisir silencieusement une valeur.

## Limites restantes

La consolidation automatique Temporal, la recherche plein texte PostgreSQL avec classement lexical avancé, les API protégées, l’interface de correction et les tests d’intégration multi-tenant complets restent à livrer dans les lots L6/L7. Les embeddings ne doivent être ajoutés qu’après benchmark réaliste.
