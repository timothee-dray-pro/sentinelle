# 0013 — argon2id pour les mots de passe, SHA-256 pour les clés d'agent

- **Statut :** acceptée
- **Date :** 2026-12-16

## Décision
- Mots de passe : argon2id (`@node-rs/argon2`, binaire précompilé, paramètres OWASP).
- Clés d'agent : 32 octets aléatoires (`crypto.randomBytes`), format `snt_<préfixe>_<secret>`, seul le SHA-256 est stocké ; elles sont affichées une seule fois et révocables.

## Justification
Un mot de passe humain a peu d'entropie et exige une fonction lente, alors qu'une clé aléatoire de 256 bits est déjà impossible à deviner : un hachage rapide suffit et garde l'ingestion rapide.
