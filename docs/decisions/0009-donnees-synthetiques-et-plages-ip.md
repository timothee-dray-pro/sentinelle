# 0009 — Données synthétiques et plages IP réservées

- **Statut :** acceptée
- **Date :** 2026-12-16

## Contexte
Aucune donnée réelle ne doit apparaître dans le code, les tests ou la documentation.

## Décision
- Les jeux de données sont produits par `datasets/generate.py` avec une graine fixe (`20261216`).
- Adresses **clientes** : plages de documentation RFC 5737 (`192.0.2.0/24` et `198.51.100.0/24` pour le trafic légitime, `203.0.113.0/24` pour les attaquants).
- Adresses **internes visées** par le scénario d'exfiltration : plages privées RFC 1918 et lien-local (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `169.254.169.254`), car la règle T1090 consiste précisément à les reconnaître ; aucune de ces adresses n'est jamais contactée.
- Domaines `example.com` / `example.org`, utilisateurs fictifs.

## Justification
Des plages réservées garantissent qu'aucune adresse réelle n'est exposée, et la graine fixe rend l'évaluation reproductible en CI.
