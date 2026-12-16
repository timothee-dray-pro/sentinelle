# Rapport d'évaluation de la détection

> Fichier généré par `make evaluate` (`simulator/evaluate.py`). Ne pas modifier à la main.

## Résultat

| Indicateur | Valeur | Seuil | Statut |
|---|---|---|---|
| Taux de détection (scénarios connus, jeu étiqueté) | **97,1 %** (68/70) | ≥ 90,0 % | ✅ atteint |
| Taux de fausses alertes (jeu de contrôle) | **0,7 %** (23/3320 événements légitimes) | ≤ 5,0 % | ✅ atteint |
| Alertes sans aucun événement d'attaque (jeu étiqueté) | 1,3 % (1/78) | — | information |

## Méthode

1. `datasets/generate.py` produit deux jeux **synthétiques** avec la graine fixe `20261216` : journaux nginx, `auth.log` et applicatif JSON, plus un fichier `labels.jsonl` de vérité terrain (une étiquette par ligne, stockée à part des journaux).
2. Chaque journal est normalisé par le **vrai** parseur de l'agent (`python -m sentinelle_agent normalize`).
3. Les événements sont rejoués dans le **vrai** moteur du serveur (`server/src/cli/replay.ts`) : mêmes règles YAML, même corrélation, même cooldown qu'en direct. Les fenêtres utilisent l'horodatage des événements (ADR 0012), le rejeu est donc déterministe.
4. Une instance de scénario est **détectée** si au moins une alerte portant la technique ATT&CK attendue contient au moins un de ses événements. Le **délai de détection** est l'écart entre le premier événement de l'instance et l'événement qui déclenche l'alerte.
5. Le **taux de fausses alertes** est la part des événements légitimes du jeu de contrôle qui se retrouvent dans au moins une alerte.

## Jeux de données

| Jeu | Lignes | Événements | Dont attaques | Alertes | Incidents |
|---|---|---|---|---|---|
| `datasets/labeled` (2 h, 70 attaques) | 4896 | 4896 | 1739 | 78 | 69 |
| `datasets/control` (2 h, trafic légitime) | 3320 | 3320 | 0 | 3 | 3 |

Le jeu de contrôle contient volontairement des comportements légitimes ambigus : utilisateurs qui se trompent plusieurs fois de mot de passe, compte de supervision au mot de passe expiré, bureau derrière un NAT partagé, vérificateur de liens morts, robot d'indexation, recherches contenant des apostrophes (« l'or blanc », « O'Neill ») et URL contenant `--`.

## Détection par technique

| Scénario | Technique | Instances | Détectées | Taux | Délai moyen | Règles déclenchées | Manquées |
|---|---|---|---|---|---|---|---|
| Brute force SSH / web | [T1110](https://attack.mitre.org/techniques/T1110/) | 10 | 9 | 90,0 % | 16,5 s | `brute-force` | `brute-force-10` |
| Password spraying | [T1110.003](https://attack.mitre.org/techniques/T1110/003/) | 10 | 10 | 100,0 % | 64,8 s | `password-spraying` | — |
| Scan de répertoires | [T1595.003](https://attack.mitre.org/techniques/T1595/003/) | 10 | 9 | 90,0 % | 5,1 s | `directory-scan` | `directory-scan-10` |
| Injection SQL | [T1190](https://attack.mitre.org/techniques/T1190/) | 10 | 10 | 100,0 % | 0,0 s | `sql-injection` | — |
| Traversée de chemin | [T1083](https://attack.mitre.org/techniques/T1083/) | 10 | 10 | 100,0 % | 0,0 s | `path-traversal` | — |
| Succès après échecs multiples | [T1078](https://attack.mitre.org/techniques/T1078/) | 10 | 10 | 100,0 % | 26,5 s | `success-after-failures` | — |
| Exfiltration via requête interne (SSRF) | [T1090](https://attack.mitre.org/techniques/T1090/) | 10 | 10 | 100,0 % | 0,5 s | `internal-request` | — |

### Instances manquées

Les instances manquées sont des variantes **lentes**, ajoutées exprès au jeu de données pour mesurer la limite des règles à fenêtre glissante :

- `brute-force-10` : 20 essais espacés de 20 à 40 s : jamais plus de 3 échecs dans la fenêtre de 60 s, alors que le seuil est de 10.
- `directory-scan-10` : une requête toutes les 4 à 8 s : au plus 15 chemins en 404 par minute, sous le seuil de 20.

Les détecter demanderait une seconde règle sur une fenêtre longue (par exemple 50 échecs en 1 h) avec une sévérité plus basse. Ce compromis est documenté dans le README (limites connues).

## Faux positifs analysés un par un

### FP 1 — règle `brute-force` (T1110), IP `192.0.2.27`

- **Événements :** 10 (comportement simulé : `service_retry`), score 60.
- **Cause :** Sonde de supervision dont le mot de passe a expiré et qui réessaie toutes les 4 secondes. Le rythme (12 échecs en moins d'une minute) dépasse le seuil du brute force.
- **Piste d'amélioration :** Liste d'exceptions par compte de service avec une alerte dédiée de sévérité basse « compte technique en échec ».

### FP 2 — règle `success-after-failures` (T1078), IP `192.0.2.66`

- **Événements :** 7 (comportement simulé : `forgetful_user`), score 80.
- **Cause :** Utilisateur légitime qui s'est trompé de mot de passe plusieurs fois avant de réussir. Dans les journaux, c'est exactement la forme d'un compte compromis : la règle ne peut pas trancher sans contexte (MFA, appareil connu, géolocalisation).
- **Piste d'amélioration :** Baisser la sévérité quand l'IP a déjà été vue pour ce compte, ou exiger que le succès suive un changement de compte ciblé.

### FP 3 — règle `success-after-failures` (T1078), IP `192.0.2.249`

- **Événements :** 6 (comportement simulé : `forgetful_user`), score 80.
- **Cause :** Utilisateur légitime qui s'est trompé de mot de passe plusieurs fois avant de réussir. Dans les journaux, c'est exactement la forme d'un compte compromis : la règle ne peut pas trancher sans contexte (MFA, appareil connu, géolocalisation).
- **Piste d'amélioration :** Baisser la sévérité quand l'IP a déjà été vue pour ce compte, ou exiger que le succès suive un changement de compte ciblé.

Sur le jeu étiqueté, les alertes sans événement d'attaque ont les mêmes causes : `forgetful_user`.

### Cas limites qui ne déclenchent pas (et ne doivent pas)

- Recherche « l'or blanc » : contient `'or ` mais pas de comparaison ni de commentaire SQL, la règle `sql-injection` ne déclenche pas.
- URL de blog `/blog/2026/12/retour-sur-l-annee--partie-1` : `--` sans guillemet devant, pas d'alerte.
- Bureau derrière un NAT : 4 comptes en échec depuis la même IP, sous le seuil de 10 comptes du spraying.
- Vérificateur de liens : 15 chemins en 404 en moins d'une minute, sous le seuil de 20 du scan.

## Règles évaluées

| Règle | Technique | Sévérité | Seuil | Fenêtre |
|---|---|---|---|---|
| `brute-force` — Brute force SSH / web | T1110 | high | 10 | 60 s |
| `directory-scan` — Scan de répertoires | T1595.003 | medium | 20 | 60 s |
| `internal-request` — Requête sortante vers une ressource interne | T1090 | critical | 1 | 60 s |
| `password-spraying` — Password spraying | T1110.003 | high | 10 | 300 s |
| `path-traversal` — Tentative de traversée de chemin | T1083 | high | 1 | 60 s |
| `sql-injection` — Injection SQL dans les paramètres | T1190 | high | 1 | 60 s |
| `success-after-failures` — Connexion réussie après échecs multiples | T1078 | critical | 5 | 300 s |
