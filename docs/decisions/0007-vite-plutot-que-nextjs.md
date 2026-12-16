# 0007 — Vite + React plutôt que Next.js

- **Statut :** acceptée
- **Date :** 2026-12-16

## Contexte
Le tableau de bord est une application authentifiée, sans besoin de référencement ni de rendu serveur.

## Décision
Vite + React + TypeScript + Tailwind CSS, servi en fichiers statiques par nginx qui relaie `/api` et `/socket.io` vers le serveur.

## Justification
Une SPA statique derrière le même domaine que l'API évite CORS et un second serveur Node, et Vite offre un démarrage et des tests (`vitest`) plus rapides que Next.js.

## Conséquences
Le routage est côté client (React Router) ; nginx renvoie `index.html` pour toute route inconnue.
