# Contribuer à Sentinelle

Merci de votre intérêt ! Ce guide décrit l'environnement, les tests et les conventions.

## Principes du projet

- **Analyse passive uniquement** : Sentinelle lit des journaux. Aucune capture réseau, aucune requête vers une cible, aucun scan.
- **Données synthétiques uniquement** : IP des plages de documentation RFC 5737 (`192.0.2.0/24`, `198.51.100.0/24`, `203.0.113.0/24`), domaines `example.com`/`example.org`, comptes fictifs. Jamais de journal réel, même anonymisé.
- **Code en anglais** (identifiants, commentaires, messages de log), **documentation et interface en français**.

## Environnement

Prérequis : Python 3.13+, Node.js 24, Docker avec Compose v2, `make`.

```bash
make install              # .venv Python + npm ci (server, dashboard)
pip install pre-commit && pre-commit install
make up                   # pile complète sur http://127.0.0.1:8080
make demo                 # trafic légitime + les sept scénarios d'attaque
```

Développement du tableau de bord avec rechargement à chaud : `make up`, puis `cd dashboard && npm run dev` (Vite sur `http://127.0.0.1:5173`, l'API et le simulateur sont relayés vers la pile Docker).

## Tests

| Commande | Contenu |
|---|---|
| `make lint` | ruff, mypy `--strict`, eslint (`strictTypeChecked`), `tsc` strict |
| `make test` | pytest (agent, simulateur), Vitest (serveur : règles, moteur, API, WebSocket ; tableau de bord : Testing Library), couverture |
| `make evaluate` | rejoue les jeux étiquetés et échoue sous les seuils (détection ≥ 90 %, fausses alertes ≤ 5 %) |
| `make e2e` | Playwright contre la pile Docker (dont « scénario brute force → incident en direct ») |

Les tests d'intégration du serveur avec PostgreSQL et MongoDB s'activent avec `TEST_DATABASE_URL` et `TEST_MONGO_URL`.

### Modifier ou ajouter une règle

1. Éditez `server/rules/<id>.yaml` (format : ADR 0004).
2. Ajoutez ou complétez `server/test/rules/<id>.test.ts` : **un cas qui déclenche, un cas qui ne déclenche pas, un cas limite**.
3. Ajoutez au besoin un scénario au simulateur et regénérez les jeux : `python datasets/generate.py`.
4. `make evaluate` puis commitez `docs/evaluation.md`, `docs/evaluation.json` et `docs/attack-coverage.md`.

## Conventions de commit

[Conventional Commits](https://www.conventionalcommits.org/fr/) : `type(portée): description`, en anglais et à l'impératif.

Types : `feat`, `fix`, `docs`, `test`, `refactor`, `perf`, `build`, `ci`, `chore`. Portées : `agent`, `simulator`, `server`, `dashboard`, `db`, `docker`, `rules`, `docs`.

```
feat(rules): detect credential stuffing across hosts
fix(agent): resume after copytruncate rotation
```

## Branches et pull requests

Voir [`docs/contributing-branches.md`](docs/contributing-branches.md) : `main` protégée, une branche par changement, revue et CI verte obligatoires. Mettez à jour la section « Non publié » du `CHANGELOG.md`.

## Versions

[SemVer](https://semver.org/lang/fr/). Les notes de version reprennent la section correspondante du `CHANGELOG.md` (format [Keep a Changelog](https://keepachangelog.com/fr/1.1.0/)) ; chaque version est un tag `vX.Y.Z`.
