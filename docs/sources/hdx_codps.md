# Population par sexe et âge (HDX COD-PS)

- **Producteur :** OCHA, diffusé sur HDX, jeu *Burkina Faso - Subnational Population Statistics* (Common Operational Dataset, statistiques de population).
- **Publication :** fichiers 2023 (`bfa_admpop_adm2_2023_5yr.csv`) et 2024 (`bfa_admpop_adm2_2024.csv`), population projetée par ancienne province, sexe et tranche d'âge de 5 ans.
- **Licence :** CC BY-IGO, telle qu'indiquée sur la page HDX du jeu.
- **Fichiers :** URL exactes dans `FILES` du module, copiés dans `data/bronze/hdx_codps/` avec leur entrée `manifest.json`.
- **Module :** `pipeline/ingest/hdx_codps.py` (`python -m pipeline.ingest.hdx_codps`).

## Ce qu'on en tire

`data/silver/population_province_old.parquet` : format long, 45 anciennes provinces x 2 années x sexe x tranche d'âge (3 060 lignes). dbt en tire la population de 5 à 14 ans par province (`pop_5_14`), la part des filles et la densité, et la répartit vers le découpage 2025 ; un test dbt (`population_is_conserved`) vérifie que le total est conservé.

## Contrôles

- WorldPop (fiche `worldpop.md`) est additionné sur les communes et comparé à COD-PS : l'écart national est d'environ 1,5 %.

## Limites

Deux années seulement, à l'ancien découpage (13 régions, 45 provinces). Ce sont des projections, pas un recensement.
