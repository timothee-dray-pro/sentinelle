# 0015 — Dépôts abstraits avec implémentation en mémoire

- **Statut :** acceptée
- **Date :** 2026-12-16

## Décision
L'accès aux données passe par des interfaces (`EventRepository`, `AlertRepository`, `IncidentRepository`, `UserRepository`, `RuleRepository`, `AgentKeyRepository`, `AuditRepository`). Chaque interface a une implémentation MongoDB ou PostgreSQL et une implémentation en mémoire.

## Justification
Les tests d'API et de temps réel tournent en quelques secondes sans base, tandis que les tests d'intégration (activés par `DATABASE_URL` et `MONGO_URL`, toujours en CI) vérifient les implémentations réelles.
