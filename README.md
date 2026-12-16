# Sentinelle

[![CI](https://github.com/timothee-dray-pro/sentinelle/actions/workflows/ci.yml/badge.svg)](https://github.com/timothee-dray-pro/sentinelle/actions/workflows/ci.yml)
[![Licence MIT](https://img.shields.io/badge/licence-MIT-blue)](LICENSE)
[![Version](https://img.shields.io/github/v/tag/timothee-dray-pro/sentinelle?label=version&color=0f766e)](CHANGELOG.md)
[![Couverture](https://img.shields.io/badge/couverture-serveur%2097%25%20%C2%B7%20agent%2095%25%20%C2%B7%20simulateur%2097%25-brightgreen)](#qualité)

**Sentinelle est un système de détection d'intrusion léger.** Il lit les journaux d'un serveur web, de l'authentification et d'une application, repère les attaques connues (force brute, injection SQL, scan…), regroupe les alertes en incidents et les affiche en direct dans un tableau de bord sécurisé.

![Démonstration : un scénario de force brute apparaît en direct dans le tableau de bord](docs/demo/brute-force.gif)

## En bref

| | |
|---|---|
| **Ce que ça fait** | Collecte et normalise des journaux, applique 7 règles de détection reliées à MITRE ATT&CK, corrèle et score les alertes, prévient l'analyste en moins d'une seconde. |
| **Résultats mesurés** | **97,1 %** des attaques simulées détectées, **0,7 %** de fausses alertes sur du trafic légitime ([rapport](docs/evaluation.md)). Alerte affichée **0,74 s** après l'écriture du journal ([mesures](docs/performance.md)). |
| **Technologies** | Python (agent, simulateur Flask), TypeScript (serveur Express, tableau de bord React + Tailwind), MongoDB, PostgreSQL, WebSocket, Docker. |
| **Éthique** | Analyse **passive** uniquement, données **100 % synthétiques**, tout tourne en local. |

## Démarrage en une commande

Prérequis : Docker avec Compose v2.

```bash
docker compose up --build
```

Ouvrez <http://127.0.0.1:8080> et connectez-vous avec un compte de démonstration (valeurs locales définies dans [`.env.example`](.env.example), à changer pour tout autre usage) :

| Rôle | Adresse | Mot de passe | Droits |
|---|---|---|---|
| Administrateur | `admin@example.com` | `Demo-Admin-Password-2026` | tout, dont comptes, clés d'agent et modification des règles |
| Analyste | `analyste@example.com` | `Demo-Analyst-Password-2026` | incidents, règles en lecture, simulateur |
| Lecteur | `lecteur@example.com` | `Demo-Reader-Password-2026` | consultation |

`make up`, `make demo`, `make down` font la même chose avec des raccourcis ; `make help` liste toutes les commandes.

## Démonstration pas à pas

1. **Connectez-vous** comme analyste. La vue d'ensemble affiche « En direct » : le tableau de bord est relié au serveur par WebSocket.
2. Dans un second onglet, ouvrez **Simulateur** et lancez **Brute force SSH / web** (variante `ssh`). Le simulateur écrit une trentaine d'échecs de connexion dans `auth.log`, depuis une adresse de documentation `203.0.113.x`. Rien n'est envoyé sur le réseau.
3. L'**agent** lit ces lignes, les normalise et les transmet au serveur. Revenez au premier onglet : moins d'une seconde plus tard, l'alerte **« Brute force SSH / web »** apparaît en tête du flux, marquée *Nouveau*, et l'incident s'ajoute aux « Incidents à traiter ».
4. Ouvrez l'**incident** : les alertes de la même IP sont regroupées. Passez-le à « En cours » avec un commentaire ; le changement est inscrit au journal d'audit.
5. Ouvrez l'**alerte** : technique [T1110](https://attack.mitre.org/techniques/T1110/) avec lien vers la matrice ATT&CK, score détaillé (sévérité, volume, réputation de l'IP) et lignes de journal à l'origine de l'alerte.
6. Dans le simulateur, saisissez une **adresse d'attaquant** (par exemple `203.0.113.66`), puis lancez **Scan de répertoires** et **Injection SQL** : venant de la même IP, les deux techniques s'additionnent dans un seul incident dont le score augmente.
7. Connecté comme administrateur, ouvrez **Règles → brute-force**, changez le seuil : la validation se fait pendant la frappe ; l'enregistrement crée une nouvelle version, rechargée à chaud.

Pour remplir la pile d'un coup : `make demo` (45 minutes de trafic légitime puis les sept scénarios).

## Captures

| Vue d'ensemble | Mode sombre |
|---|---|
| ![Vue d'ensemble avec compteurs, graphique des événements par minute et flux d'alertes](docs/screenshots/02-vue-ensemble.png) | ![Vue d'ensemble en mode sombre](docs/screenshots/11-vue-ensemble-sombre.png) |
| **Incidents** | **Détail d'une alerte** |
| ![Liste des incidents filtrable](docs/screenshots/03-incidents.png) | ![Détail d'une alerte avec lien MITRE et score](docs/screenshots/05-alerte.png) |
| **Éditeur de règles (validation en temps réel)** | **Administration (clé affichée une seule fois)** |
| ![Éditeur YAML signalant une erreur ligne 7](docs/screenshots/08-editeur-regle-erreur.png) | ![Administration des comptes et des clés d'agent](docs/screenshots/10-administration.png) |

Toutes les captures, dont l'affichage mobile à 360 px : [`docs/screenshots/`](docs/screenshots/).

## Architecture

```mermaid
flowchart LR
    SIM["Simulateur<br/>(Flask)"] -- écrit --> LOGS[("Journaux<br/>web · auth · app")]
    LOGS -- lit --> AGENT["Agent<br/>(Python)"]
    AGENT -- "HTTP par lots<br/>clé d'agent" --> SERVER["Serveur<br/>(Express + TS)<br/>règles · corrélation · score"]
    SERVER --- MONGO[("MongoDB<br/>événements, alertes")]
    SERVER --- PG[("PostgreSQL<br/>comptes, règles, audit")]
    SERVER -- WebSocket --> DASH["Tableau de bord<br/>(React + Tailwind)"]
    DASH -- REST --> SERVER
```

Détails : [`docs/architecture.md`](docs/architecture.md). Décisions argumentées : [`docs/decisions/`](docs/decisions/) (15 ADR). API : [`docs/api/openapi.yaml`](docs/api/openapi.yaml).

## Détection

| Règle | Technique ATT&CK | Détecte | Résultat |
|---|---|---|---|
| `brute-force` | [T1110](https://attack.mitre.org/techniques/T1110/) | ≥ 10 échecs de connexion en 60 s depuis une IP | 9/10 |
| `password-spraying` | [T1110.003](https://attack.mitre.org/techniques/T1110/003/) | ≥ 10 comptes différents essayés en 5 min | 10/10 |
| `directory-scan` | [T1595.003](https://attack.mitre.org/techniques/T1595/003/) | ≥ 20 chemins introuvables (404) distincts en 60 s | 9/10 |
| `sql-injection` | [T1190](https://attack.mitre.org/techniques/T1190/) | motifs d'injection dans l'URL décodée | 10/10 |
| `path-traversal` | [T1083](https://attack.mitre.org/techniques/T1083/) | `../` et ses encodages | 10/10 |
| `success-after-failures` | [T1078](https://attack.mitre.org/techniques/T1078/) | connexion réussie après ≥ 5 échecs | 10/10 |
| `internal-request` | [T1090](https://attack.mitre.org/techniques/T1090/) | requête sortante de l'application vers une adresse interne (SSRF) | 10/10 |

Méthode, jeux de données et analyse de chaque faux positif : [`docs/evaluation.md`](docs/evaluation.md). Tableau règle ↔ technique ↔ scénario ↔ tests : [`docs/attack-coverage.md`](docs/attack-coverage.md).

## Contenu du dépôt

| Dossier | Contenu |
|---|---|
| [`agent/`](agent/) | Agent d'ingestion Python : suivi de fichiers, rotation, normalisation, envoi fiable |
| [`simulator/`](simulator/) | Simulateur d'attaques Flask, vérité terrain, script d'évaluation |
| [`server/`](server/) | API Express + TypeScript, moteur de règles ([`server/rules/`](server/rules/)), temps réel |
| [`dashboard/`](dashboard/) | Tableau de bord React + TypeScript + Tailwind, tests Vitest et Playwright |
| [`db/`](db/) | Migrations PostgreSQL, index MongoDB |
| [`datasets/`](datasets/) | Jeux synthétiques étiquetés, générés avec une graine fixe |
| [`docs/`](docs/) | Architecture, ADR, évaluation, couverture ATT&CK, performances, OpenAPI |

## Qualité

| Partie | Outils | Couverture |
|---|---|---|
| Agent | pytest, ruff, mypy `--strict` | 95 % |
| Simulateur | pytest, ruff, mypy `--strict` | 97 % |
| Serveur | Vitest + supertest (règles, moteur, API, WebSocket, PostgreSQL et MongoDB réels), eslint, `tsc` strict | 97 % des lignes |
| Tableau de bord | Vitest + Testing Library, Playwright (E2E + audit d'accessibilité axe, clair et sombre, 360 px) | 91 % des lignes |

La CI GitHub Actions exécute à chaque push : lint, types, tests, tests de règles, **évaluation avec seuils bloquants**, build Docker et tests de bout en bout, `pip-audit`, `npm audit` et `gitleaks`. Contribuer : [`CONTRIBUTING.md`](CONTRIBUTING.md).

## Sécurité et éthique

- **Analyse passive** : Sentinelle lit des fichiers de journaux. Il ne capture pas le trafic réseau, n'envoie aucune requête vers une cible et ne scanne rien.
- **Simulateur sans effet réseau** : les scénarios écrivent des lignes dans des fichiers locaux ; aucun payload n'est envoyé à une machine.
- **Données synthétiques** : adresses des plages de documentation RFC 5737 (`192.0.2.0/24`, `198.51.100.0/24`, `203.0.113.0/24`), domaines `example.com`, comptes fictifs ; jeux générés avec une graine fixe.
- **Local par défaut** : tous les ports sont liés à `127.0.0.1`. Aucune instance n'est hébergée publiquement.
- Signaler une vulnérabilité : [`SECURITY.md`](SECURITY.md).

## Vie privée et conservation des données

Dans un usage réel, les journaux analysés contiennent des **données personnelles** : adresses IP, identifiants de comptes, chemins consultés, agents utilisateurs. Sentinelle les traite ainsi :

| Donnée | Où | Conservation (configurable) |
|---|---|---|
| Événements normalisés et ligne brute | MongoDB `events` | `EVENT_RETENTION_DAYS`, 30 jours par défaut (index TTL) |
| Alertes et incidents (IP, compte, hôte) | MongoDB `alerts`, `incidents` | `ALERT_RETENTION_DAYS`, 180 jours par défaut |
| Réputation des IP | mémoire du serveur | 24 heures, perdue au redémarrage |
| Comptes du tableau de bord | PostgreSQL `users` | jusqu'à suppression ; mots de passe hachés argon2id |
| Journal d'audit (auteur, action, date) | PostgreSQL `audit_log` | sans expiration automatique |
| Sessions | PostgreSQL `session` | 8 heures |

Seuls les fichiers explicitement listés dans la configuration de l'agent sont lus. Avant tout usage sur des journaux réels : définir une base légale et une durée de conservation adaptées, informer les personnes concernées, restreindre l'accès au tableau de bord et chiffrer les sauvegardes.

## Limites connues

- Sentinelle **ne remplace pas un SIEM ni un IDS professionnel** : sept règles, pas d'analyse comportementale, pas de renseignement sur les menaces, pas de haute disponibilité.
- Les attaques **lentes** passent sous les seuils : la variante lente du brute force (un essai toutes les 20 à 40 s) et celle du scan de répertoires (une requête toutes les 4 à 8 s) ne sont pas détectées, choix assumé pour limiter les fausses alertes ([détails](docs/evaluation.md)).
- Le password spraying est approché par le nombre de comptes distincts (ADR 0011) ; des utilisateurs légitimes derrière un même NAT peuvent s'en approcher.
- Le moteur tourne dans un seul processus ; les fenêtres de détection et la réputation des IP sont en mémoire et repartent de zéro au redémarrage (seuls les incidents récents encore ouverts sont rechargés).
- Évaluation sur des données **synthétiques** : les taux mesurés ne présagent pas des taux sur un trafic réel.
- Les valeurs de [`.env.example`](.env.example) sont des valeurs de démonstration ; une mise en production (TLS, secrets gérés, sauvegardes) est hors du périmètre.

## Licence

[MIT](LICENSE) © 2026 Timothée Dray. Journal des versions : [`CHANGELOG.md`](CHANGELOG.md). Code de conduite : [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md).
