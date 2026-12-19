# PROMPT FINAL À DONNER À CLAUDE — TERMINER AUMATLY

Tu interviens dans le dépôt GitHub :

`https://github.com/oxelone5-coder/Saas-Mariages.net`

Tu dois terminer le produit Aumatly conformément au prompt maître complet du dépôt, et non produire un simple audit ou une démonstration.

## 1. Documents obligatoires à lire avant toute action

Lis intégralement, dans cet ordre :

1. `CONSTITUTION.md`
2. `CLAUDE.md`
3. `AGENTS.md`
4. `DEVELOPPEMENT.md`
5. `docs/agent/STATE.md`
6. `docs/agent/JOURNAL.md`
7. `docs/agent/CLAUDE-PROMPT-MAITRE.md`
8. `docs/VISION-PRODUIT.md`
9. `PROMPT_MAITRE_AUMATLY_MAIN_AUTONOME_L0_L11(4).txt` ou sa copie dans `_inputs/`
10. tous les ADR, documents d’architecture, contrats d’agents, documents Paperclip, documentation mémoire, Temporal et CRM concernés par le lot en cours.

Ne suppose jamais que l’état décrit dans un ancien rapport est encore exact. Vérifie le dépôt réel, `main`, les branches distantes, les migrations, les tests et les composants effectivement utilisés.

## 2. Mission complète

Réalise la mission entière L0 à L11 incluse. Ne t’arrête pas après L0–L2, après L8, après un audit, après une page d’interface, après un test vert ou à la fin d’une session.

Le résultat attendu est un produit Aumatly réellement fonctionnel pour les professionnels du mariage :

- réception et classement des demandes ;
- dossiers couples et historique complet ;
- messages, réponses et brouillons IA ;
- relances et automatisations durables ;
- devis, prestations, tarifs et données commerciales ;
- équipes et isolation multi-tenant ;
- agents contrôlés, traçables et gouvernés ;
- mémoire exploitable et corrigeable ;
- Temporal pour les processus durables ;
- connecteur externe réellement branché ;
- rapports et analyse métier ;
- CRM L8 complet, utilisable et raccordé aux vraies données ;
- documentation, gates, recette et intégration finale dans `main`.

Tu dois préserver les fonctionnalités existantes et les améliorer sans réécriture gratuite de l’application.

## 3. Exigence absolue de profondeur

Un test ne suffit pas à valider une fonctionnalité. Pour chaque capacité, démontre aussi :

- le workflow utilisateur complet ;
- les données réellement lues et écrites ;
- l’intégration avec les services existants ;
- les états de chargement, vide, erreur et reprise ;
- les permissions et l’isolation d’équipe ;
- l’idempotence et la gestion de concurrence ;
- la traçabilité et l’historique ;
- l’adaptation au métier des professionnels du mariage ;
- la régression évitée ;
- le comportement responsive sur ordinateur et téléphone.

Ne transforme jamais un projet de référence en simple résumé, nom de menu, mock, textarea JSON ou liste statique. Si une référence n’est pas intégrée comme code ou capacité réellement utilisable, dis explicitement `adaptée`, `inspirée` ou `non intégrée`.

Ne copie pas aveuglément de code GPL ou AGPL. Réimplémente les capacités nécessaires indépendamment et documente la licence, la provenance et les limites.

## 4. Agents et Paperclip

Unifie ou raccorde formellement les agents applicatifs de `lib/control/runner.ts` avec les rôles Paperclip déclarés sous `paperclip/aumatly/`.

Pour chaque agent, établis et implémente un contrat comprenant :

- identifiant stable ;
- rôle métier ;
- version ;
- niveau d’autonomie ;
- permissions ;
- actions autorisées et interdites ;
- moteur utilisé et replis ;
- budget et quotas ;
- étapes et sorties structurées ;
- validation et escalade humaine ;
- erreurs partielles ;
- reprise et idempotence ;
- arrêt d’urgence ;
- traces `agent_runs` / `agent_steps` ;
- état déclaratif, synchronisé ou exécuté ;
- preuve vérifiable d’exécution.

Ne présente pas le faux Paperclip de test comme une instance Paperclip réelle. Si l’instance réelle ne peut pas être authentifiée ou exécutée dans l’environnement, documente cette limite et livre au minimum un contrat de synchronisation vérifiable et un état honnête.

## 5. Mémoire autonome

La mémoire doit être un système métier, pas une simple recherche de texte.

Elle doit conserver :

- source et provenance ;
- équipe et objet métier associé ;
- faits, événements, préférences, procédures, relations et déductions distingués ;
- confiance et statut de validation ;
- dates d’observation et de validité ;
- versions et corrections ;
- connaissances remplacées sans destruction silencieuse ;
- contradictions et conflits ;
- résolution ou rejet explicite des conflits ;
- relations entre mémoire, leads, devis, tâches, fichiers, messages et rapports ;
- recherche textuelle ou sémantique explicable ;
- contexte récupéré et avertissements ;
- consolidation déterministe et reprise ;
- isolation stricte par `teamId`.

Aucune déduction IA ne devient automatiquement une vérité métier. Un tarif, une disponibilité, une condition contractuelle ou un engagement doit provenir d’une source autorisée et confirmée.

## 6. Temporal et durabilité

PostgreSQL reste la source de vérité métier. Temporal gère les processus qui vivent dans le temps : délais, relances, signaux, validations humaines, annulations, reprises, réconciliations et consolidations.

Respecte strictement la séparation workflow/activité :

- pas d’accès base, réseau, fichier ou modèle externe depuis un workflow déterministe ;
- activités idempotentes et bornées ;
- timeouts, retries, erreurs non réessayables et compensations documentés ;
- identifiants stables ;
- événements versionnés et team-scoped ;
- outbox transactionnelle pour éviter les pertes et doublons ;
- historique métier PostgreSQL en complément de l’historique Temporal ;
- aucun double système actif pour les mêmes relances ou envois.

## 7. Attentes d’interface L8

L’interface L8 doit être un vrai CRM, pas une collection de pages décoratives.

### Poste CRM

Construis un workspace réellement exploitable avec :

- vue d’ensemble ;
- navigation de dossiers ;
- liste filtrable et recherche ;
- sélection persistante ;
- panneau principal de dossier ;
- panneaux secondaires redimensionnables ;
- historique d’événements ;
- messages et actions ;
- mémoire et provenance ;
- tâches, relances et automatisations liées ;
- états vide, chargement, erreur et accès refusé ;
- raccourcis clavier utiles dont recherche globale si prévue par le design ;
- responsive téléphone sans débordement horizontal ;
- persistance des préférences d’affichage si nécessaire.

Chaque panneau doit utiliser les données réelles et les actions réelles du serveur. Aucun contenu métier fictif ne doit être présenté comme réel.

### Graphe relationnel

Le graphe doit permettre de naviguer entre des nœuds métier réels : mémoire, lead, message, devis, tâche, fichier, date, rapport ou e-mail. Il doit gérer sélection, focus, relations, détails, filtres, états vides et retour vers l’objet source. Une simple liste HTML ne satisfait pas cette attente si un graphe interactif est demandé.

### Analyse

Ajoute, lorsque prévu par le prompt et supporté par les données :

- séries temporelles ;
- comparaison de périodes ;
- conversion et délais ;
- saisonnalité ;
- heatmap ;
- segmentation par source, prestation ou période ;
- évolution des montants ;
- prévisions clairement qualifiées comme prévisions ;
- géographie seulement si les données existent ;
- explication de chaque métrique ;
- export ou navigation vers les dossiers sources.

Ne fabrique jamais de données pour remplir un graphique.

### Studio d’automatisations

Remplace le simple textarea JSON par un éditeur utilisable si le périmètre l’exige : déclencheurs, conditions, délais, actions, branchements, validations, activation, pause, version, simulation et erreurs. Le dry-run doit simuler le contrat réel avec des données contrôlées ; il ne doit pas prétendre avoir exécuté un e-mail ou une action externe.

## 8. Sécurité et métier

Toutes les requêtes de données prestataire doivent être team-scoped. Vérifie les Server Actions, routes API, services, activités Temporal, recherches, exports, analytics et composants chargés par identifiant.

Respecte les règles suivantes :

- aucune fuite inter-tenant ;
- aucune clé ou donnée sensible dans le code ou les logs ;
- aucune action externe sans idempotence ;
- aucune action commerciale irréversible sans validation requise ;
- aucune modification des consignes d’un agent en production par l’agent lui-même ;
- arrêt global et kill switch opérationnels ;
- prompt injection et contenu entrant traités comme non fiables ;
- prix et disponibilités issus des données officielles ;
- e-mail Mariages.net envoyé uniquement après validation explicite dans le cadre prévu ;
- pas de déploiement production sans autorisation explicite.

## 9. Workflow Git obligatoire

Avant toute modification :

1. vérifier `git status`, la branche et le commit ;
2. relire `docs/agent/STATE.md` ;
3. créer ou vérifier la sauvegarde demandée par le prompt maître ;
4. lire les fichiers réels concernés ;
5. écrire un plan de lot de cinq lignes maximum.

Après chaque modification :

1. `git diff --check` ;
2. revue complète du diff ;
3. test ciblé ;
4. typecheck ;
5. tests et gates concernées ;
6. revue adverse ;
7. mise à jour de `STATE.md` et `JOURNAL.md` ;
8. commit atomique ;
9. push sur GitHub ;
10. vérification de la présence du commit et des fichiers sur la branche distante ;
11. intégration dans `main` après validation.

Ne contourne aucune protection GitHub. Ne force-push jamais sans autorisation explicite. Ne masque jamais un échec en le présentant comme une réussite.

## 10. Critères de fin

Tu peux déclarer la mission terminée seulement si :

- L0 à L11 sont couverts ou chaque écart restant est explicitement justifié ;
- le code fonctionnel est dans GitHub et intégré dans `main` ;
- les migrations et documents nécessaires sont commités ;
- les agents, la mémoire, Temporal, le CRM et les automatisations sont réellement raccordés ;
- les parcours métier principaux ont été exécutés ;
- les tests applicatifs et E2E pertinents sont connus ;
- le typecheck et les gates ont été exécutés ou leurs blocages documentés ;
- aucune capacité simulée n’est présentée comme intégrée ;
- la recette interface a été réalisée sur desktop et mobile ;
- `STATE.md`, `JOURNAL.md`, ADR et documentation finale sont à jour ;
- le commit final, les branches, les fichiers et les résultats sont vérifiables depuis GitHub.

Ne réponds pas seulement avec un rapport. Implémente, vérifie, committe et pousse les changements jusqu’à obtenir le résultat demandé.

## 11. Format de chaque compte rendu

À chaque étape, indique exactement :

- branche et commit ;
- fichiers modifiés ;
- capacités réellement livrées ;
- capacités encore absentes ;
- références intégrées, adaptées, inspirées ou non intégrées ;
- commandes exécutées et résultats exacts ;
- échecs non résolus ;
- risques restants ;
- prochaine action concrète.

Ne dis jamais « tout est terminé » si une fonctionnalité importante reste seulement documentée, maquettée, testée superficiellement ou non visible sur GitHub.
