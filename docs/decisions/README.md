# Décisions d'architecture (ADR)

Chaque décision structurante est consignée ici au format court : contexte, décision, justification en une phrase, conséquences.

| N° | Décision | Statut |
|---|---|---|
| [0001](0001-consigner-les-decisions.md) | Consigner les décisions au format ADR | Acceptée |
| [0002](0002-mongodb-et-postgresql.md) | MongoDB pour les événements, PostgreSQL pour la configuration | Acceptée |
| [0003](0003-express-typescript.md) | Express 5 + TypeScript pour le serveur | Acceptée |
| [0004](0004-format-des-regles-yaml.md) | Règles en YAML validées par `zod` | Acceptée |
| [0005](0005-strategie-de-correlation.md) | Corrélation par IP et fenêtre glissante | Acceptée |
| [0006](0006-bibliotheque-de-graphiques.md) | Recharts pour les graphiques | Acceptée |
| [0007](0007-vite-plutot-que-nextjs.md) | Vite + React plutôt que Next.js | Acceptée |
| [0008](0008-licence-mit.md) | Licence MIT | Acceptée |
| [0009](0009-donnees-synthetiques-et-plages-ip.md) | Données synthétiques et plages IP réservées | Acceptée |
| [0010](0010-migrations-sql-sans-orm.md) | Migrations SQL versionnées avec `pg`, sans ORM | Acceptée |
| [0011](0011-approximation-du-password-spraying.md) | Password spraying détecté par comptes distincts | Acceptée |
| [0012](0012-temps-des-evenements.md) | Fenêtres calculées sur l'horodatage des événements | Acceptée |
| [0013](0013-hachage-des-secrets.md) | argon2id pour les mots de passe, SHA-256 pour les clés d'agent | Acceptée |
| [0014](0014-integration-owasp-lab-passive.md) | Intégration `owasp-lab` passive et désactivée par défaut | Acceptée |
| [0015](0015-depots-en-memoire-pour-les-tests.md) | Dépôts abstraits avec implémentation en mémoire | Acceptée |
