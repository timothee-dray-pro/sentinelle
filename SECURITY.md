# Politique de sécurité

Sentinelle est un projet de démonstration conçu pour tourner **en local** (tous les ports sont liés à `127.0.0.1`). Il n'est pas prévu pour être exposé sur Internet ; une mise en production est hors du périmètre du projet.

## Versions suivies

| Version | Correctifs de sécurité |
|---|---|
| 1.x | ✅ |
| < 1.0 | ❌ |

## Signaler une vulnérabilité

Merci de **ne pas ouvrir de ticket public**.

1. Utilisez le signalement privé de GitHub : onglet **Security → Report a vulnerability** du dépôt (<https://github.com/timothee-dray-pro/sentinelle/security/advisories/new>).
2. Décrivez la vulnérabilité, le composant concerné (agent, serveur, tableau de bord, simulateur, images Docker), les étapes de reproduction et l'impact estimé.
3. N'utilisez que des données **synthétiques** : aucune donnée réelle, aucun secret valide.

## Délais

| Étape | Délai |
|---|---|
| Accusé de réception | 7 jours |
| Première évaluation (gravité, périmètre) | 14 jours |
| Correctif ou plan de correction | 30 jours pour une gravité élevée ou critique |

La divulgation publique est coordonnée avec la personne qui signale, après publication du correctif. Les contributions sont créditées dans le `CHANGELOG.md` si elle le souhaite.

## Périmètre

Dans le périmètre : contournement de l'authentification ou des rôles, injection (HTML, NoSQL, SQL, YAML), fuite de clé d'agent ou de mot de passe, exécution de contenu de journal dans le tableau de bord, falsification de requête (CSRF), déni de service applicatif simple (absence de limite).

Hors périmètre : valeurs de démonstration documentées dans `.env.example` (à remplacer avant tout autre usage), attaques nécessitant un accès root à l'hôte, résultats d'outils automatisés sans démonstration d'impact.

## Mesures en place

- Mots de passe hachés avec **argon2id** ; clés d'agent stockées sous forme d'empreinte **SHA-256** et affichées une seule fois (ADR 0013).
- Sessions en cookie `HttpOnly`, `SameSite=Strict`, en-tête anti-CSRF obligatoire sur toute requête modifiante, limitation du nombre de connexions.
- Validation stricte de toutes les entrées avec `zod`, en-têtes de sécurité (CSP sans script en ligne, `frame-ancestors 'none'`), contenu des journaux toujours rendu comme du texte.
- Journal d'audit de toutes les modifications (règles, incidents, comptes, clés).
- CI : `gitleaks`, `pip-audit`, `npm audit`, Dependabot ; dépendances épinglées.
