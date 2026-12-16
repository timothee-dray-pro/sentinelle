# Architecture

## Vue d'ensemble

```mermaid
flowchart LR
    subgraph Sources["Sources de journaux (fichiers locaux)"]
        SIM["Simulateur Flask<br/>7 scénarios + trafic légitime"]
        LOGS[("access.log · auth.log · app.log")]
        SIM -- "écrit des lignes synthétiques" --> LOGS
    end
    AGENT["Agent Python<br/>suivi + rotation, normalisation,<br/>lots + reprise"]
    LOGS -- "lecture seule" --> AGENT
    subgraph Server["Serveur Express + TypeScript"]
        API["POST /api/events<br/>(clé d'agent)"]
        ENGINE["Moteur de règles YAML<br/>seuils · séquences · cooldown"]
        CORR["Corrélation par IP<br/>scoring 0-100"]
        HUB["Hub temps réel<br/>Socket.IO + rejeu"]
        API --> ENGINE --> CORR --> HUB
    end
    AGENT -- "HTTP JSON par lots" --> API
    MONGO[("MongoDB<br/>événements · alertes · incidents")]
    PG[("PostgreSQL<br/>comptes · règles · clés · audit · sessions")]
    CORR --> MONGO
    Server --- PG
    NGINX["nginx<br/>tableau de bord React"]
    HUB -- "WebSocket" --> NGINX
    NGINX -- "REST /api" --> Server
    NGINX -- "/api/simulator (rôle analyste)" --> SIM
    USER(("Analyste")) --> NGINX
```

Six conteneurs (`docker-compose.yml`) : `postgres`, `mongo`, `server`, `simulator`, `agent`, `dashboard`. Seuls le tableau de bord (8080), l'API (4000) et le simulateur (5001) sont publiés, et uniquement sur `127.0.0.1`. Le simulateur et l'agent partagent un volume de journaux : le simulateur y écrit, l'agent le monte en lecture seule.

## Composants

| Composant | Rôle | Choix principaux |
|---|---|---|
| `agent/` | Suit les fichiers déclarés, gère rotation et troncature, normalise chaque ligne en `{timestamp, source, host, ip, user, action, status, path, raw}`, envoie par lots avec reprise exponentielle et file bornée, mémorise sa position. | Python 3.13, pydantic, httpx. Aucune capture réseau. |
| `simulator/` | Écrit des journaux d'attaque et de trafic légitime ; vérité terrain stockée à part ; produit les jeux étiquetés et le rapport d'évaluation. | Flask, graine fixe, IP RFC 5737. Aucune requête réseau sortante. |
| `server/` | Ingestion authentifiée par clé, moteur de règles, corrélation en incidents, scoring, API REST, temps réel, authentification et rôles, audit. | Express 5, zod, Mongoose, `pg`, Socket.IO, argon2id, pino, prom-client. |
| `dashboard/` | Cinq pages : vue d'ensemble, incidents, détail d'alerte, règles, connexion et administration (plus le lanceur de scénarios). | Vite, React 19, Tailwind CSS 4, TanStack Query, Recharts. |
| `db/` | Migrations SQL versionnées, index MongoDB documentés. | SQL brut, sans ORM (ADR 0010). |

## Flux d'une alerte

1. Le simulateur ajoute des lignes à `auth.log` (par exemple 25 échecs SSH depuis `203.0.113.59`).
2. L'agent lit les nouvelles lignes, les normalise et les envoie par lot à `POST /api/events` avec sa clé `Authorization: Bearer snt_…`. Les identifiants d'événement sont déterministes (hôte, fichier, inode, position) : un renvoi après coupure ne crée pas de doublon.
3. Le serveur valide le lot, écarte les doublons, enregistre les événements dans MongoDB, puis les passe au moteur **dans l'ordre** (une seule file de traitement).
4. Chaque règle évalue sa condition (`match`, `threshold`, `distinct`, `sequence`) dans une fenêtre glissante calculée sur l'horodatage des événements (ADR 0012), groupée par IP, compte ou hôte.
5. Une règle qui se déclenche produit une alerte ; pendant son `cooldown`, les déclenchements suivants incrémentent la même alerte au lieu d'en créer de nouvelles.
6. L'alerte est rattachée à l'incident ouvert de la même IP dans la fenêtre de corrélation (15 min par défaut) ou en crée un (ADR 0005). Le score de l'incident vaut le meilleur score de ses alertes, plus 5 points par technique supplémentaire.
7. Le hub publie `incident:new`, `alert:new`, `alert:update`, `incident:update` ; le tableau de bord les reçoit et met à jour ses vues.

## Score d'une alerte (0-100)

| Composante | Calcul |
|---|---|
| Sévérité de la règle | faible 20, moyenne 40, élevée 60, critique 80 |
| Volume | `min(15, round(5 × log2(déclenchements)))` |
| Réputation de l'IP | `min(20, 2 × alertes vues sur 24 h + 5 × (règles distinctes − 1))` |

Le total est plafonné à 100 ; un incident est **critique** au-delà de `CRITICAL_THRESHOLD` (80 par défaut).

## Temps réel

- Socket.IO partage la session HTTP : seule une personne connectée peut ouvrir le flux.
- Salles par rôle : `feed` (tous), `config` (analyste et admin, modifications de règles), `admin`.
- Chaque message porte un numéro `seq` croissant. Le client renvoie son dernier `seq` à la reconnexion ; le serveur rejoue les messages manqués depuis un tampon de 1 000 messages, ou demande une resynchronisation complète si l'écart est trop grand.

## Modèle de données

**PostgreSQL** (`db/migrations/001_init.sql`) : `users` (rôle `reader`/`analyst`/`admin`, empreinte argon2id), `rules` (définition JSON validée, source YAML, version), `agent_keys` (préfixe public, empreinte SHA-256, révocation), `audit_log`, `session`.

**MongoDB** : `events` (TTL `EVENT_RETENTION_DAYS`), `alerts` et `incidents` (TTL `ALERT_RETENTION_DAYS`), avec les index décrits dans `docs/performance.md`.

## Sécurité applicative

| Menace | Mesure |
|---|---|
| Vol de mot de passe en base | argon2id (m = 19 MiB, t = 2), comparaison à temps constant, hachage factice si le compte n'existe pas |
| Vol de clé d'agent en base | seule l'empreinte SHA-256 est stockée ; la clé complète n'est montrée qu'une fois ; révocation immédiate |
| Force brute sur la connexion | limitation par IP (`LOGIN_RATE_LIMIT`), message d'erreur identique pour compte inconnu et mauvais mot de passe |
| CSRF | cookie `SameSite=Strict` et en-tête `X-Requested-With: sentinelle` exigé sur toute requête modifiante, y compris vers le simulateur (vérifié par nginx) |
| XSS via le contenu des journaux | rendu React systématiquement textuel, CSP `script-src 'self'` sans script en ligne |
| Élévation de privilèges | rôle relu en base à chaque requête ; un compte désactivé perd immédiatement l'accès |
| Ingestion abusive | clé obligatoire, lots de 500 événements maximum, corps limité à 2 Mo, limitation de débit |
| Accès au simulateur | publié sur `127.0.0.1` seulement ; via le tableau de bord, `auth_request` nginx exige le rôle analyste |

## Observabilité

Chaque service écrit des journaux JSON (niveau, service, identifiant de requête, horodatage). Le serveur et le simulateur exposent `GET /health` (processus vivant), `GET /ready` (dépendances joignables) et `GET /metrics` (Prometheus : événements reçus, alertes émises par règle et sévérité, latence d'ingestion, requêtes et erreurs par route).
