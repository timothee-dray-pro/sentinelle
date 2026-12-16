# Mesures de performance

Mesures du 16 décembre 2026 sur un Mac Apple M4 (32 Go), Docker via Colima (4 CPU, 6 Go). Elles se reproduisent avec les commandes indiquées ; les chiffres varient selon la machine.

## Synthèse

| Exigence (cahier des charges, section 9) | Mesure | Statut |
|---|---|---|
| Latence d'une alerte, de l'ingestion à l'affichage en direct < 2 s | **p95 = 0,74 s** de bout en bout (écriture du journal → agent → détection → WebSocket) | ✅ |
| API de consultation des alertes < 200 ms sur 100 000 événements | **p95 ≤ 2,1 ms** (MongoDB, 100 000 événements, 5 000 alertes) | ✅ |
| `docker compose up --build` < 5 minutes | **≈ 1 min** au premier lancement avec les images de base déjà présentes, **23 s** ensuite | ✅ |

## 1. Latence de bout en bout (pile Docker Compose)

```bash
make up
cd server && npm run latency -- --runs 15
```

Le script se connecte comme un analyste, ouvre le flux Socket.IO du tableau de bord (à travers nginx), déclenche un scénario du simulateur et chronomètre jusqu'à la réception de l'`alert:new` correspondant à l'IP de l'attaquant. La mesure couvre donc toute la chaîne réelle : écriture des lignes par le simulateur, lecture par l'agent (`poll_interval` 0,25 s, `flush_interval` 0,5 s), envoi HTTP par lot, normalisation, moteur de règles, corrélation, persistance MongoDB, diffusion WebSocket.

```
runs=15 p50=724 ms p95=736 ms max=736 ms
```

L'essentiel de la latence vient volontairement de l'agent (attente de 0,5 s pour grouper les événements par lot). Le test Playwright « scénario brute force → incident en direct » mesure la même chose depuis le navigateur : l'alerte apparaît environ 1 s après le clic.

## 2. Ingestion → WebSocket (serveur seul)

`npm run bench` (deuxième partie) envoie 30 événements de traversée de chemin à `POST /api/events` et mesure la réception de l'alerte sur un client Socket.IO : **p50 2,3 ms, p95 3,5 ms**. Le serveur ne représente qu'une fraction négligeable de la latence de bout en bout.

## 3. API des alertes sur 100 000 événements

```bash
MONGO_URL=mongodb://127.0.0.1:27017/sentinelle_bench make bench
```

Le script remplit une base MongoDB dédiée (100 000 événements, 5 000 alertes), démarre le serveur réel (Express, sessions, MongoDB) et appelle chaque requête 50 fois avec une session analyste.

| Requête | p50 | p95 | max |
|---|---|---|---|
| `GET /api/alerts?limit=50` (page 1) | 1,5 ms | 2,1 ms | 6,7 ms |
| `GET /api/alerts?severity=high,critical&limit=50` | 1,4 ms | 1,6 ms | 2,2 ms |
| `GET /api/alerts?ip=…&from=…` | 1,0 ms | 1,3 ms | 1,7 ms |
| `GET /api/alerts?page=40&limit=50` | 1,4 ms | 1,8 ms | 3,0 ms |
| `GET /api/alerts/:id` (avec ses événements sources) | 1,3 ms | 1,5 ms | 2,2 ms |

Ces temps reposent sur les index déclarés dans `server/src/repositories/mongo.ts` (et décrits dans `db/mongo/indexes.js`) : `{triggeredAt: -1}`, `{severity: 1, triggeredAt: -1}`, `{ip: 1, triggeredAt: -1}`, `{incidentId: 1}` pour les alertes, `{timestamp: -1}` et `{ip: 1, timestamp: -1}` pour les événements, plus les index TTL de rétention.

## 4. Démarrage

| Étape | Durée |
|---|---|
| `docker compose up --build -d --wait`, images de base présentes, cache de build vide | ≈ 1 min |
| Même commande, cache de build présent | 23 s |
| Démarrage du serveur (migrations, index, seed, chargement des règles) | < 3 s |

Le premier téléchargement des images de base (`node:24-alpine`, `python:3.13-slim`, `postgres:17-alpine`, `mongo:8`, `nginx:1.28-alpine`, ≈ 1,2 Go) dépend de la connexion.
