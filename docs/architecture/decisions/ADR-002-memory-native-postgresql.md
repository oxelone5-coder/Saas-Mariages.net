# ADR-002 — Mémoire native PostgreSQL, provenance et graphe métier

- **Statut :** accepté
- **Date :** 2026-12-19
- **Périmètre :** mémoire Aumatly, CRM, agents et consolidation

## Décision

Aumatly conserve PostgreSQL comme source de vérité de la mémoire. Les capacités de mémoire inspirées de MemoryOS, Agent Memory et MindOS sont adaptées dans un service natif : sources et extraits, confiance, versions, validité temporelle, conflits explicites, recherche plein texte française, relations de graphe et journal de récupération. Aucun runtime externe n’est présenté comme intégré.

Une connaissance n’est jamais remplacée silencieusement. Une correction produit une nouvelle version ; une contradiction produit un conflit qui doit être résolu ou écarté explicitement par un utilisateur autorisé. Toutes les lectures et écritures imposent `teamId`.

## Capacités effectivement intégrées

- provenance par source métier et empreinte ;
- lifecycle proposé → confirmé/corrigé → consolidé ;
- versions immuables avec raison et acteur ;
- relations typées entre mémoire et objets CRM ;
- recherche PostgreSQL FTS française avec classement `ts_rank_cd`, fallback textuel et validité temporelle ;
- détection et résolution/dismissal de conflits ;
- journalisation des contextes récupérés sans enregistrer le corps sensible inutile ;
- consolidation déterministe limitée aux doublons stricts.

## Non-intégré et limites assumées

Le code source des projets externes n’est pas copié, notamment lorsque leurs licences GPL/AGPL l’interdisent pour le produit. Les embeddings vectoriels, le rappel sémantique probabiliste et l’orchestration autonome de consolidation ne sont pas prétendus disponibles : ils devront faire l’objet d’une décision séparée, d’un fournisseur et de gates de confidentialité. La mémoire native est donc fonctionnelle et explicable, mais ne se présente pas comme un clone de ces projets.

## Conséquences

Le graphe peut être exploité par le CRM et les agents sans dépendance à un service tiers. Les futures intégrations Temporal doivent appeler les opérations idempotentes du service et conserver `workflowId` dans `memory_consolidation_runs`. Toute nouvelle capacité mémoire doit ajouter sa provenance, son modèle d’autorisation et sa stratégie de reprise.
