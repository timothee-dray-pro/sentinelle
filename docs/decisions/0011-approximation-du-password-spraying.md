# 0011 — Password spraying détecté par comptes distincts

- **Statut :** acceptée
- **Date :** 2026-12-16

## Contexte
Le cahier des charges décrit le spraying comme « même mot de passe essayé sur N utilisateurs ». Aucun journal (sshd, nginx, application) ne contient le mot de passe essayé, et il ne doit jamais y figurer.

## Décision
La règle T1110.003 compte les **comptes distincts** en échec d'authentification depuis une même IP dans la fenêtre (`distinct` sur `user`).

## Justification
Un grand nombre de comptes différents visés par une seule source, avec très peu d'essais par compte, est la signature observable du spraying sans jamais journaliser de secret.

## Conséquences
Un portail partagé (NAT d'entreprise) où beaucoup d'utilisateurs se trompent en même temps peut déclencher la règle ; le seuil (10 comptes / 5 min) en tient compte.
