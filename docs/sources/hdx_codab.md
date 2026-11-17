# Limites administratives (HDX COD-AB)

- **Producteur :** OCHA, diffusé sur HDX (Humanitarian Data Exchange), jeu *Burkina Faso - Subnational Administrative Boundaries* (Common Operational Dataset, limites administratives).
- **Publication :** version v03, valide depuis le 1er août 2025 (champs `version` et `valid_on` du fichier).
- **Licence :** CC BY-IGO, telle qu'indiquée sur la page HDX du jeu.
- **Fichier :** `bfa_admin_boundaries.geojson.zip` (URL exacte dans `URL` du module), copié dans `data/bronze/hdx_codab/` avec son entrée `manifest.json` (URL, licence, SHA-256, date). Le Data Pack du challenge contient le même fichier.
- **Module :** `pipeline/ingest/hdx_codab.py` (`python -m pipeline.ingest.hdx_codab`), lancé en premier : les autres sources se rattachent à ses P-codes.

## Ce qu'on en tire

| sortie | contenu |
|---|---|
| `data/silver/admin_region.parquet`, `admin_province.parquet`, `admin_commune.parquet` | 17 régions, 47 provinces et 351 communes du découpage 2025, P-code, nom, surface, géométrie |
| `data/silver/crosswalk_commune.parquet` | table de passage commune vers ancienne province (45) et ancienne région (13), par les anciens P-codes du fichier |
| `data/gold/geo/*.geojson` | limites simplifiées pour la carte (tolérance d'environ 200 à 500 m selon le niveau), plus les 13 anciennes régions |

## Contrôles

- Nombre d'unités par niveau : 17, 47, 351 (tests de l'API sur les GeoJSON servis).
- Chaque commune a un ancien P-code de province ; les 4 provinces issues du Soum et de la Tapoa sont marquées `est_scindee` dans `dim_province`, et leurs valeurs passées sont signalées comme estimées.

## Limites

Le découpage 2025 ne correspond pas aux séries publiées avant lui : la clé stable de l'entrepôt reste l'ancienne province, et les régions 2025 se recalculent à partir des provinces.
