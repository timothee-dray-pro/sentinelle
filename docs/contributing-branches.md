# Protection de branche et flux de contribution

## Règles appliquées à `main`

À configurer dans **Settings → Rules → Rulesets** (ou *Branches → Branch protection rules*) :

| Règle | Réglage |
|---|---|
| Pull request obligatoire avant fusion | activée, **1 approbation** minimum |
| Rejet des approbations obsolètes après un nouveau commit | activé |
| Résolution des conversations avant fusion | activée |
| Vérifications obligatoires | `Python (agent)`, `Python (simulator)`, `Server (Express + TypeScript)`, `Dashboard (React + TypeScript)`, `Detection evaluation (thresholds)`, `Docker build and E2E (Playwright)`, `Secret scan (gitleaks)` |
| Branche à jour avant fusion | activée |
| Historique linéaire | activé (fusion par *squash* ou *rebase*) |
| Push forcé et suppression de `main` | interdits |
| Signalement privé des vulnérabilités | activé (Settings → Code security) |
| Dependabot alerts et security updates | activés |

## Flux

1. Créer une branche depuis `main` : `feat/<sujet>`, `fix/<sujet>`, `docs/<sujet>`, `chore/<sujet>`.
2. Commits au format Conventional Commits (voir `CONTRIBUTING.md`) ; `pre-commit` vérifie ruff, eslint et gitleaks avant chaque commit.
3. Ouvrir une pull request avec le modèle fourni ; la CI complète s'exécute.
4. Revue : au moins une approbation, conversations résolues.
5. Fusion par *squash* avec un titre au format Conventional Commits.

## Publication d'une version

1. Déplacer les entrées de « Non publié » vers une nouvelle section `## [X.Y.Z] - AAAA-MM-JJ` du `CHANGELOG.md`.
2. Mettre à jour les versions des `package.json` et des images dans `docker-compose.yml`.
3. Tag annoté `vX.Y.Z` sur `main`, puis release GitHub dont les notes reprennent la section du CHANGELOG.
