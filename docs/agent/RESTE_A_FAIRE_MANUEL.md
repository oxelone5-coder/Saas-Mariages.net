# Reste à faire manuellement avant production

Ce fichier ne remplace pas les gates automatisées. Il distingue ce qui nécessite un accès à des services réels de ce qui est déjà validé localement.

## Vérifications externes

- Renseigner les secrets de production dans l’environnement d’exécution : base PostgreSQL, authentification, fournisseur e-mail, Google et Temporal selon les connexions activées.
- Exécuter une synchronisation Gmail réelle sur une boîte de test dédiée et vérifier qu’un même message entrant ne crée pas deux demandes.
- Exécuter un envoi e-mail réel vers une adresse de test, puis simuler une réponse fournisseur incertaine et vérifier la décision depuis `/dashboard/systeme`.
- Vérifier les schedules Temporal dans le namespace de test avec un workflow et une activité observables.
- Vérifier les callbacks Stripe en mode test et la cohérence abonnement, limites et portail client.
- Tester les connecteurs Google, Telegram, Discord et webhooks avec des comptes et canaux de test réels.
- Vérifier les sauvegardes, la restauration et la rotation des secrets selon la politique d’exploitation.
- Vérifier les performances avec un volume représentatif par équipe. Les tests locaux prouvent l’isolation et les contrats, pas la capacité d’un environnement de production.

## Interdits

- Aucun déploiement de production n’est effectué par cette transformation.
- Aucun secret réel, paiement réel ou message client réel n’est utilisé par les tests locaux.
- Aucun résultat externe non observé ne doit être présenté comme validé.
