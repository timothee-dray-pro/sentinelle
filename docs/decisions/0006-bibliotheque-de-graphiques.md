# 0006 — Recharts pour les graphiques

- **Statut :** acceptée
- **Date :** 2026-12-16

## Contexte
La vue d'ensemble affiche les événements par minute et la répartition par sévérité.

## Décision
Recharts.

## Justification
Recharts est déclaratif (composants React), rend du SVG accessible et thémable avec des variables CSS, ce qui suffit à deux graphiques sans le poids de D3 ou d'ECharts.

## Conséquences
Les très gros volumes (> 10 000 points) ne sont pas visés ; les données sont agrégées côté serveur.
