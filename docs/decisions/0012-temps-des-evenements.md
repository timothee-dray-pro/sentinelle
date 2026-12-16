# 0012 — Fenêtres calculées sur l'horodatage des événements

- **Statut :** acceptée
- **Date :** 2026-12-16

## Décision
Les fenêtres de règles, le cooldown et la corrélation utilisent le champ `timestamp` des événements, pas l'horloge du serveur.

## Justification
Le même moteur produit ainsi des résultats identiques en direct et en rejeu (`npm run replay`), ce qui rend l'évaluation déterministe.

## Conséquences
Les événements d'un lot sont triés par horodatage avant traitement ; un événement très en retard (hors fenêtre) est stocké mais ne fait plus progresser les fenêtres déjà dépassées.
