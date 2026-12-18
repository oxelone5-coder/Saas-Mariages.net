# Références consultées pour l’audit des agents

Les références ci-dessous décrivent des mécanismes transposables à l’orchestration Aumatly. Elles ne justifient ni la copie de code ni l’introduction de capacités financières hors sujet.

Le paquet `day-trader-skill` sépare onze rôles spécialisés et impose un outil déterministe de risque avant l’agent de courtage. Son contrôle vérifie les limites sur chaque ordre; une décision « PASS » ne vaut pas accord utilisateur. Le courtage exige l’accord explicite pour une action précise et une seconde confirmation de permission. Les sorties sont fingerprintées pour qu’un ordre modifié doive repasser les contrôles. Ce schéma est pertinent comme comparaison de séquencement et d’autorisation, mais ses contrôles de trading ne s’appliquent pas aux mariages ni aux e-mails. [1] [2] [3]

Cortex sépare les originaux des contenus dérivés, interdit aux agents d’éditer les notes source, borne les lots par budget et expose un aperçu des données envoyées au modèle. Ses décisions de classement et de résumé restent à vérifier par la personne; les corrections sont réversibles. La documentation de contribution interdit aussi les données personnelles réelles dans les fixtures, échantillons et captures. Ces principes aident à auditer provenance, approbation, budget et données de test, sans importer l’architecture Obsidian d’un autre produit. [4] [5] [6]

CodeOrb est présenté comme un visualiseur interactif de graphe de code et non comme un runtime d’agents. L’information consultée ne justifie que son rôle de référence pour la visualisation de relations; aucune capacité d’agent n’en est déduite. [7]

Aucun code externe n’a été copié. Les sources sont conservées pour vérifier les principes de conception en regard du code Aumatly; le code et les tests du dépôt restent les preuves d’implémentation.

## Références

[1]: https://github.com/Jakeschincariol/day-trader-skill "Dépôt day-trader-skill et présentation des onze compétences"
[2]: https://raw.githubusercontent.com/Jakeschincariol/day-trader-skill/main/trader-risk/SKILL.md "Contrat de l’agent de contrôle des risques"
[3]: https://raw.githubusercontent.com/Jakeschincariol/day-trader-skill/main/trader-broker/SKILL.md "Contrat de l’agent courtier et approbations"
[4]: https://github.com/A21-devs/cortex "Dépôt Cortex, fonctionnement et confidentialité"
[5]: https://raw.githubusercontent.com/A21-devs/cortex/main/skill/cortex-organise/SKILL.md "Procédure d’organisation contrôlée de Cortex"
[6]: https://raw.githubusercontent.com/A21-devs/cortex/main/CONTRIBUTING.md "Règles de tests, données personnelles et changements de Cortex"
[7]: https://github.com/ethanplusai/codeorb "Dépôt CodeOrb et capacités annoncées"
