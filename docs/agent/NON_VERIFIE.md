# Non vérifié localement

Les éléments ci-dessous ne sont pas des échecs de code constatés. Ils nécessitent un service externe, un volume de données réel ou une décision d’exploitation qui n’est pas disponible dans le sandbox.

| Élément | Ce qui est vérifié localement | Ce qui reste à observer |
|---|---|---|
| E-mails fournisseur | Machine à états, idempotence, bail expiré, état incertain et réconciliation PGlite | Réponse réelle de Resend, Brevo ou Gmail et réconciliation d’un vrai fournisseur |
| Temporal distant | Bundling, déterminisme, workflows et tests en environnement contrôlé | Schedules et reprise sur le namespace Temporal de l’installation |
| Google | Contrats et fixtures sans réseau | OAuth, Gmail, Drive, Agenda et quotas d’un compte de test |
| Stripe | Routes et logique d’abonnement testées sans paiement | Webhooks et cycle abonnement en mode Stripe test |
| Charge | Isolation, migrations et recette Playwright locale | Latence et débit sous volume représentatif |
| Secrets | Aucun secret réel dans les tests ; logs nettoyés | Configuration et rotation dans l’environnement d’exécution |

Les gates, tests serveur, tests UI et recette Playwright sont les preuves applicables au périmètre local. Une ligne de ce tableau ne doit pas être convertie en affirmation de fonctionnement externe sans nouvelle exécution observée.
