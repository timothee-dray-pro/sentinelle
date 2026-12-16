# Couverture MITRE ATT&CK

> Fichier généré par `make evaluate`. Chaque règle est reliée à une technique ATT&CK, à un scénario du simulateur et au résultat de l'évaluation (`docs/evaluation.md`).

| Règle | Technique ATT&CK | Tactique | Scénario du simulateur | Tests de la règle | Détection |
|---|---|---|---|---|---|
| `brute-force` — Brute force SSH / web | [T1110](https://attack.mitre.org/techniques/T1110/) | Credential Access | `brute-force` | `server/test/rules/brute-force.test.ts` | 9/10 (90,0 %) |
| `password-spraying` — Password spraying | [T1110.003](https://attack.mitre.org/techniques/T1110/003/) | Credential Access | `password-spraying` | `server/test/rules/password-spraying.test.ts` | 10/10 (100,0 %) |
| `directory-scan` — Scan de répertoires | [T1595.003](https://attack.mitre.org/techniques/T1595/003/) | Reconnaissance | `directory-scan` | `server/test/rules/directory-scan.test.ts` | 9/10 (90,0 %) |
| `sql-injection` — Injection SQL dans les paramètres | [T1190](https://attack.mitre.org/techniques/T1190/) | Initial Access | `sql-injection` | `server/test/rules/sql-injection.test.ts` | 10/10 (100,0 %) |
| `path-traversal` — Tentative de traversée de chemin | [T1083](https://attack.mitre.org/techniques/T1083/) | Discovery | `path-traversal` | `server/test/rules/path-traversal.test.ts` | 10/10 (100,0 %) |
| `success-after-failures` — Connexion réussie après échecs multiples | [T1078](https://attack.mitre.org/techniques/T1078/) | Defense Evasion | `success-after-failures` | `server/test/rules/success-after-failures.test.ts` | 10/10 (100,0 %) |
| `internal-request` — Requête sortante vers une ressource interne | [T1090](https://attack.mitre.org/techniques/T1090/) | Command and Control | `exfiltration` | `server/test/rules/internal-request.test.ts` | 10/10 (100,0 %) |

Chaque fichier de test contient au moins un cas qui déclenche, un cas qui ne déclenche pas et un cas limite exactement au seuil.
