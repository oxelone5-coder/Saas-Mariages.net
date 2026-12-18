# Décisions de l'équipe

Les décisions qui engagent le produit ou le code, avec leur raison, pour que personne ne les défasse par mégarde.
Les décisions du fondateur restent dans `docs/VISION-PRODUIT.md` (partie « Décisions ») ; ici, celles de l'équipe.
Format : date — décision — raison — ce qui la remettrait en cause.

- 2026-11-15 — L'équipe d'agents travaille avec OpenCode et le routeur de modèles d'Aumatly, sans dépendre de
  l'abonnement Claude — demande du fondateur : ne jamais être bloqué, pouvoir continuer indéfiniment — un fournisseur
  gratuit plus fort ou un serveur avec plus de mémoire changerait l'ordre des modèles, pas l'architecture.
- 2026-11-15 — Paperclip reste le bureau de l'équipe (organigramme, tâches, documents, relectures) — il fait déjà ce
  que demande le fondateur (agents qui se confient des tâches et partagent leurs données) — à revoir seulement si
  Paperclip cesse d'être maintenu.
- 2026-11-14 — Les nouveaux codes d'action du Journal vivent dans `lib/automations/` (`AUTOMATION_ON:<id>:<version>`)
  tant que le schéma est gelé — pas de migration possible pendant le travail du fondateur sur les appels — à reprendre
  dans une table dédiée avec le journal des validations complet.
- 2026-12-18 — Une chaîne d’approbation fournie par l’appelant n’autorise aucune action à elle seule. Le runtime la transmet à une autorité de confiance liée au run, à l’équipe, à l’agent, à la mission, à la tâche, à l’outil et au payload; sans autorité, l’action est refusée. Cette décision change si un service d’approbation persistant et audité apporte des garanties équivalentes.
- 2026-12-18 — Toute écriture via la Tool Gateway exige un exécuteur isolé concret; à défaut, l’action est bloquée. Le type d’interface ne prouve pas l’isolation d’une implémentation. Les outils à effets de bord doivent valider leur sortie ou leur plan avant commit. Cette décision pourra évoluer après tests d’isolation et de transaction avec une implémentation de production.
- 2026-12-18 — Une mission sans handler métier enregistré est bloquée explicitement par l’activité Temporal; elle ne produit ni résultat ni succès artificiel. L’idempotence, l’isolation team-scoped et la traçabilité des exécutions restent obligatoires avant d’ajouter un handler.
- 2026-12-18 — Une tentative de tâche est créée dans la transaction qui gagne le compare-and-set `ready → running`; chaque reprise utilise une nouvelle clé team-scoped et un délai borné. Une tâche dépendante devient `ready` et son événement Outbox est publié dans la même transaction que la réussite du prérequis. Cette règle évoluera si un protocole de lease/heartbeat est nécessaire pour les tâches longues.
- 2026-12-18 — Aucun handler ne sera raccordé à `runMissionActivity` avant que le claim distingue une reprise Temporal d’une activité concurrente et permette de récupérer un résultat durable sans rejouer un effet métier. Le résultat de l’activité et son identité de détention doivent être persistés ou protégés par un lease/fencing token. Cette décision évoluera après des tests de panne et de concurrence de bout en bout.
