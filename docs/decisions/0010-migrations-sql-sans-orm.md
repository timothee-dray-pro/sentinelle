# 0010 — Migrations SQL versionnées avec `pg`, sans ORM

- **Statut :** acceptée
- **Date :** 2026-12-16

## Décision
Les migrations sont des fichiers SQL numérotés dans `db/migrations/`, appliqués par `server/src/db/migrate.ts` qui tient la table `schema_migrations`. Les requêtes utilisent `pg` avec paramètres liés.

## Justification
Cinq tables ne justifient pas Prisma et son moteur binaire, et du SQL explicite rend le schéma lisible et les index visibles en revue.

## Conséquences
Les types TypeScript des lignes sont écrits à la main dans `server/src/repositories/postgres.ts`.
