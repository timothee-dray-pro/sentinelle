# Journal des modifications

Toutes les modifications notables de ce projet sont consignées ici.

Le format suit [Keep a Changelog](https://keepachangelog.com/fr/1.1.0/) et le projet respecte le [versionnement sémantique](https://semver.org/lang/fr/).

## [Non publié]

## [1.0.0] - 2026-12-16

Première version publique.

### Ajouté

- **Agent Python** : suivi de fichiers avec gestion de la rotation et de la troncature, reprise à la dernière position, normalisation des journaux web (format combiné nginx), d'authentification (sshd, sudo, PAM) et applicatifs JSON, envoi par lots avec reprise exponentielle et file bornée, identifiants d'événement déterministes, battement de cœur pour le contrôle de santé.
- **Simulateur Flask** : sept scénarios d'attaque mappés à MITRE ATT&CK (brute force, password spraying, scan de répertoires, injection SQL, traversée de chemin, connexion réussie après échecs, requête vers une ressource interne), trafic légitime réaliste et cas ambigus, vérité terrain stockée à part, API `/scenarios/:id/run`, jeux de données étiquetés reproductibles.
- **Serveur Express + TypeScript** : moteur de règles YAML validées par zod (correspondance, seuil, valeurs distinctes, séquence), fenêtres sur l'heure des événements, cooldown, corrélation des alertes en incidents par IP, score 0-100 détaillé, API REST documentée en OpenAPI 3.1, Socket.IO avec salles par rôle et rejeu après reconnexion.
- **Sécurité** : sessions et rôles lecteur / analyste / administrateur, mots de passe argon2id, clés d'agent hachées en SHA-256 et affichées une seule fois, protection CSRF, limitation de débit, journal d'audit de toutes les modifications.
- **Tableau de bord React + Tailwind** : vue d'ensemble en direct, incidents filtrables avec changement de statut, détail d'alerte avec lien ATT&CK et score détaillé, éditeur de règles avec validation en temps réel, administration des comptes et des clés, lanceur de scénarios, mode sombre, navigation au clavier, contraste AA, affichage dès 360 px.
- **Évaluation** : rejeu des jeux étiquetés par le vrai parseur et le vrai moteur ; détection 97,1 %, fausses alertes 0,7 % (`docs/evaluation.md`, `docs/attack-coverage.md`).
- **Exploitation** : `docker compose up --build` (six services, contrôles de santé, ports sur `127.0.0.1`), journaux JSON, `/health`, `/ready`, `/metrics`, mesures de performance documentées.
- **Qualité** : tests unitaires, de règles, d'intégration (PostgreSQL, MongoDB, WebSocket), de composants et de bout en bout (Playwright + axe), CI GitHub Actions, Dependabot, pre-commit, gitleaks.

[Non publié]: https://github.com/timothee-dray-pro/sentinelle/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/timothee-dray-pro/sentinelle/releases/tag/v1.0.0
