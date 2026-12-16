# Base de données

| Élément | Emplacement | Appliqué par |
|---|---|---|
| Migrations PostgreSQL | `db/migrations/NNN_nom.sql` | `server/src/db/migrate.ts` au démarrage du serveur (`npm run migrate` à la main) |
| Seeds | `server/src/db/seed.ts` | au démarrage : comptes de démonstration, clé d'agent initiale, règles YAML absentes de la base |
| Index MongoDB | `db/mongo/indexes.js` | Mongoose au démarrage (`syncIndexes`), ou `mongosh "$MONGO_URL" db/mongo/indexes.js` |

## Pourquoi les seeds sont en TypeScript

Les mots de passe sont hachés avec argon2id : un fichier SQL de seed contiendrait un hachage figé et donc un mot de passe connu de tous. Le seed lit les mots de passe dans les variables d'environnement (`ADMIN_PASSWORD`, etc.) et ne crée un compte que s'il n'existe pas.

## Règles

Les fichiers `server/rules/*.yaml` sont la référence. Au démarrage, une règle absente de la table `rules` y est insérée ; une règle déjà présente n'est jamais écrasée (une modification faite depuis le tableau de bord est conservée). La colonne `version` est incrémentée à chaque modification et chaque changement est tracé dans `audit_log`.

## Rétention

- `events` : index TTL sur `receivedAt` (`EVENT_RETENTION_DAYS`, 30 jours par défaut).
- `alerts` : index TTL sur `createdAt` (`ALERT_RETENTION_DAYS`, 180 jours par défaut).
- Les incidents sont conservés (ils ne contiennent que des identifiants et des agrégats).
