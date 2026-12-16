# 0005 — Corrélation par IP et fenêtre glissante

- **Statut :** acceptée
- **Date :** 2026-12-16

## Contexte
Une même attaque déclenche souvent plusieurs règles (un spraying déclenche aussi le brute force). L'analyste doit voir une seule entrée.

## Décision
Toute alerte rejoint l'incident **ouvert** de la même IP source si son dernier signal date de moins de `INCIDENT_WINDOW_SECONDS` (15 min par défaut) ; sinon un nouvel incident est créé. Un incident marqué « résolu » ou « faux positif » n'est jamais rouvert. Le score d'incident = score maximal des alertes + 5 points par technique ATT&CK supplémentaire, plafonné à 100.

## Justification
L'IP source est la seule clé présente dans les trois types de journaux, et une fenêtre glissante suit naturellement la durée d'une campagne d'attaque.

## Conséquences
Une attaque distribuée sur plusieurs IP produit plusieurs incidents ; c'est documenté comme limite connue.
