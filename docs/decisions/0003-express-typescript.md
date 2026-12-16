# 0003 — Express 5 + TypeScript pour le serveur

- **Statut :** acceptée
- **Date :** 2026-12-16

## Contexte
Le serveur expose une API REST, un canal WebSocket et exécute le moteur de règles.

## Décision
Express 5 (gestion native des erreurs asynchrones), TypeScript en mode `strict`, Socket.IO pour le temps réel, `pino` pour les journaux JSON.

## Justification
Express est la référence Node.js exigée par le cahier des charges et son écosystème (helmet, rate-limit, sessions) couvre tous les besoins de sécurité sans framework supplémentaire.

## Conséquences
L'injection de dépendances est faite à la main (`createApp(deps)`), ce qui rend chaque route testable avec `supertest`.
