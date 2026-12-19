# ADR-006 — Visualisations CRM et adaptation des références

- **Statut :** accepté
- **Date :** 2026-12-19
- **Périmètre :** Poste CRM, graphe, analyse et studio d’automatisations

## Décision

Aumatly adapte les capacités utiles des références Tradoor, EdgeDepth, FlowSurface, Orderflow Station, Cortex et CodeOrb sans copier leur code ni leurs marques. Les références servent de critères de profondeur d’interaction : vues multi-panneaux, relations navigables, densité d’information, états explicites, simulation et traçabilité. Les modules Aumatly restent branchés sur les données réelles des mariages, leads, tâches, documents, mémoire et automatisations.

## Qualification actuelle

L’architecture et certains contrats métier sont adaptés ; les projets externes eux-mêmes ne sont pas intégrés comme dépendances. Les éléments encore à livrer séparément sont le canvas graphe 2D avec layout et sélection persistée, le workspace CRM à panneaux redimensionnables, l’analyse temporelle avancée et l’éditeur visuel drag-and-drop. Une page HTML qui ressemble à une référence ne sera pas qualifiée d’intégration complète sans ces comportements utilisables et leur raccordement aux actions réelles.

## Garde-fous

Les visualisations ne doivent pas inventer de données ni confondre corrélation et causalité. Les visualiseurs P-vs-NP, s’ils sont ajoutés, seront explicitement pédagogiques et ne pourront jamais prétendre démontrer P=NP ou P≠NP. Les licences GPL/AGPL sont traitées par réimplémentation indépendante et documentation de provenance.

## Critère de sortie

Chaque vue devra démontrer son contrat de données, ses états de chargement/erreur/vide, son autorisation team-scoped, sa navigation vers l’objet métier, son comportement multi-utilisateur pertinent et une recette fonctionnelle. Les tests sont des garde-fous ; l’acceptation finale exige une revue de capacité et une vérification visuelle des workflows.
