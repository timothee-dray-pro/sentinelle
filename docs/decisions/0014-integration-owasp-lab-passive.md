# 0014 — Intégration `owasp-lab` passive et désactivée par défaut

- **Statut :** acceptée
- **Date :** 2026-12-16

## Décision
L'intégration avec `owasp-lab` se limite à **lire** ses journaux : il suffit d'ajouter son fichier de journal comme source dans `agent/agent.example.yaml` (bloc commenté). `sentinelle` n'envoie jamais de requête vers le lab.

## Justification
Rejouer une attaque contre le lab ferait sortir le projet de son périmètre passif (section 7 du cahier des charges), alors que lire ses journaux suffit à tester la détection sur un trafic réel de laboratoire.
