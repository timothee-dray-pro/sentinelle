# 0002 — MongoDB pour les événements, PostgreSQL pour la configuration

- **Statut :** acceptée
- **Date :** 2026-12-16

## Contexte
Les événements de journaux sont nombreux, hétérogènes (champ `meta` libre) et à durée de vie limitée. Les utilisateurs, règles, clés d'agent et le journal d'audit sont peu volumineux, relationnels et exigent de l'intégrité.

## Décision
- **MongoDB (Mongoose)** : collections `events`, `alerts`, `incidents`, avec index TTL pour la rétention.
- **PostgreSQL (`pg`)** : tables `users`, `rules`, `agent_keys`, `audit_log`, `session`, `settings`.

## Justification
Chaque base est utilisée pour ce qu'elle fait de mieux : écriture massive de documents souples d'un côté, contraintes et transactions de l'autre.

## Conséquences
Deux bases à opérer ; la cohérence entre elles se limite à des identifiants (`incidentId`, `ruleId`), sans transaction distribuée.
