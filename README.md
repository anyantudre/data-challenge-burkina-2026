# Décrochage scolaire au Burkina Faso : carte prédictive par province

Plateforme qui rassemble les données publiques sur l'éducation, estime le risque d'évolution du décrochage par province et par commune, et restitue les résultats sur une carte et en audio en mooré.

## Architecture

```
sources publiques ──► bronze ──► silver ──► dbt (DuckDB) ──► gold ──► API FastAPI ──► Next.js + Leaflet
 (HDX, INSD, ...)     brut +     Parquet     staging,          entrepôt    /geo, /indicators,   carte, curseur
                      manifeste  normalisé   passage 2025,     + GeoJSON   /units               d'années, fiches
                                             tests             simplifié
```

- **bronze** (`data/bronze/<source>/`) : fichiers tels que publiés, jamais modifiés, avec un `manifest.json` (URL, licence, empreinte SHA-256, date).
- **silver** (`data/silver/`) : tables nettoyées en Parquet, dans le découpage d'origine.
- **gold** : entrepôt `data/warehouse.duckdb` construit par dbt (schéma en étoile `dim_unit`, `dim_indicator`, `fct_indicator`) et GeoJSON simplifiés pour la carte.

## Découpage territorial

Les limites viennent de HDX COD-AB v03 (17 régions, 47 provinces, 351 communes, valides depuis le 1er août 2025). Chaque unité garde ses anciens codes, ce qui donne la table de passage avec les statistiques publiées dans l'ancien découpage (13 régions, 45 provinces).

Les statistiques par ancienne province sont réparties entre les communes au prorata de la surface, puis additionnées dans le nouveau découpage. Seules les provinces issues d'une scission (Soum, Tapoa) dépendent de cette répartition ; elles portent `is_estimated = true`. Un test dbt vérifie que la population totale est conservée.

## Sources intégrées

| Source | Contenu | Licence |
|---|---|---|
| HDX COD-AB v03 | limites administratives 2025 et anciens codes | CC BY-IGO |
| HDX COD-PS 2023-2024 | population par sexe et tranche d'âge, 45 anciennes provinces | CC BY-IGO |

## Lancer en local

```bash
make setup      # environnement Python + dépendances du front
make build      # ingestion + dbt build (modèles et tests)
make test       # tests de l'API
make api        # http://localhost:8000/docs
make web        # http://localhost:3000
```

Le contrat de l'API est décrit dans [docs/api-contract.md](docs/api-contract.md).
