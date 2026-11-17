# Fichier principal du challenge (DGESS, Excel)

- **Producteur :** DGESS du ministère en charge de l'éducation de base (MEBAPLN), *Données statistiques préscolaire et primaire 2016-2025*.
- **Publication :** remis aux participants sur l'espace du challenge le 9 novembre 2026 ; données des années scolaires 2015/16 à 2024/25.
- **Licence :** licence non précisée par le producteur ; l'usage est encadré par le règlement du challenge (usage réservé au concours). Le fichier n'est jamais redistribué : les dépôts le citent par son empreinte SHA-256.
- **Fichier :** `DONNEES_STATISTQUES_ PRESCOLAIRE ET PRIMAIRE_2016_2025_DCB.xlsx`, SHA-256 `3b87d432c99a83d935003fa8d89083e2ada851791eb7eb6ddecbdaf8759fe4e8`, vérifié à la lecture.
- **Module :** `pipeline/ingest/dgess_excel.py` (`python -m pipeline.ingest.dgess_excel`).

## Ce qu'on en tire

`data/silver/dgess_region.parquet` : les 13 feuilles du primaire en format long (ancienne région ou national x année x ventilation x indicateur), 10 indicateurs : effectifs (par sexe, statut, milieu, classe), nouveaux inscrits au CP1, TBA, TBS, taux d'achèvement, réussite au CEP, indices de parité, écoles. La feuille du préscolaire est hors du champ du Défi 1. dbt en fait `fct_region_dgess`.

## Contrôles

- Les notes cachées sont retirées de chaque cellule avant lecture et consignées dans `journal_nettoyage.csv` (le texte n'est jamais recopié).
- G + F = T sur les comptes, et somme des 13 régions = national (rapport qualité de l'étape 02).

## Limites

13 anciennes régions seulement, aucun taux d'abandon : la cible du modèle vient des annuaires par province (fiche `dgess_annuaires.md`). Le fichier sert surtout de contrôle des agrégats.
