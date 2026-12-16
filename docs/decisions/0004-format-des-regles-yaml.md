# 0004 — Règles en YAML validées par `zod`

- **Statut :** acceptée
- **Date :** 2026-12-16

## Contexte
Les règles doivent être lisibles par un analyste, versionnées, et modifiables depuis le tableau de bord.

## Décision
Une règle = un fichier YAML dans `server/rules/`. Champs : `id`, `title`, `severity`, `technique`, `condition` (`type` parmi `match`, `threshold`, `distinct`, `sequence`, et un filtre `where`), `threshold`, `window`, `group_by`, `cooldown`. Le schéma `zod` est la source unique de vérité : il valide les fichiers au démarrage, les modifications via l'API (`PUT /api/rules/:id`) et l'éditeur du tableau de bord (`POST /api/rules/validate`).

## Justification
YAML est le format de fait des règles de détection (Sigma, Falco) et `zod` donne des messages d'erreur localisés par champ, réutilisés tels quels dans l'éditeur.

## Conséquences
Le langage de condition est volontairement limité (opérateurs `equals`, `in`, `regex`, `cidr`, `exists`, transformations `lower` et `urldecode`) : pas d'exécution de code arbitraire depuis une règle.
