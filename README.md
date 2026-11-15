# Anticiper le décrochage scolaire au Burkina Faso

Data Challenge Burkina 2026, édition Éducation, **Défi 1** : où le risque de décrochage est-il le plus fort, et comment l'anticiper ?

La solution rassemble les statistiques officielles de l'éducation et des données de contexte, calcule le taux d'abandon au primaire par province, prévoit son évolution et restitue les résultats sur une carte interactive, avec des fiches par province disponibles aussi en audio en mooré.

## Architecture

```
sources ──► bronze ──────► silver ──────────► gold (dbt + DuckDB) ──► service
 DGESS        fichiers      Parquet nettoyé,    étoile : dim_province,     API FastAPI (local)
 INSD         d'origine +   découpage           fct_flux_scolaire,         front Next.js + Leaflet
 HDX          manifeste     d'origine,          fct_region_dgess, ...      JSON statiques (en ligne)
 WorldPop     (URL, SHA-256,journal de          mart_abandon_province      livraisons et dépôts
 Earth Engine licence)      nettoyage           feat_province_annee
```

- **EtLT** : Python fait le petit « t » (lecture des PDF et Excel, typage, noms harmonisés, retrait des notes cachées) ; dbt fait le grand « T » (schéma en étoile, indicateurs, table de travail du modèle).
- **Grain canonique** : ancienne province (45) × année scolaire × classe × sexe. La carte affiche les 47 provinces et 17 régions du découpage 2025 ; les provinces issues d'une scission sont marquées « estimé ».
- **Idempotent** : chaque relance réécrit les tables en entier ; un fichier déjà téléchargé et inchangé (même SHA-256) n'est pas retéléchargé.

Documents de référence :

| Document | Contenu |
|---|---|
| [docs/analyse_challenge.md](docs/analyse_challenge.md) | règlement, données fournies, pièges |
| [docs/sources_donnees.md](docs/sources_donnees.md) | chaque source : origine exacte, extraction, qualité, limites |
| [docs/strategie_etl.md](docs/strategie_etl.md) | décisions d'architecture, étoile, contrôles qualité, table de travail |
| [docs/principes_data_engineering.md](docs/principes_data_engineering.md) | principes de data engineering appliqués |
| [docs/api-contract.md](docs/api-contract.md) | contrat de l'API |
| [docs/sources/](docs/sources/) | une fiche par source intégrée |

## Sources intégrées

| Source | Maille | Années |
|---|---|---|
| DGESS, fichier principal du challenge (Excel) | 13 anciennes régions, national | 2015/16 à 2024/25 |
| DGESS, annuaires du primaire (taux de promotion, redoublement, abandon) | 45 provinces × classe × sexe | 2017/18 à 2024/25 |
| INSD, annuaires statistiques régionaux 2024 | province, commune | 2013/14 à 2023/24 |
| OCHA HDX, limites administratives COD-AB v03 | 17 régions, 47 provinces, 351 communes | 2025 |
| OCHA HDX, population COD-PS | 45 provinces | 2023, 2024 |
| WorldPop R2025A, population 5-14 ans | commune | 2020 à 2026 |
| Google Earth Engine, plongements satellitaires AlphaEarth | commune | 2017 à 2025 |

Les fichiers fournis par les organisateurs (Excel principal, Data Pack) sont réservés au concours : ils ne sont pas dans le dépôt et se placent à la main dans `data/raw/challenge/` (voir plus bas).

## Relancer le projet

Prérequis : Python 3.12 ou plus, Node.js 22, `make`.

```bash
make setup        # environnement Python + dépendances du front
make build        # ingestion de toutes les sources puis dbt build (modèles et tests)
make test         # tests Python
make livraison    # tables de travail du modèle dans data/gold/livraison_v0.zip
make model        # sélection (backtest), test, prévision : data/gold/forecast_province.parquet
make api          # API sur http://localhost:8000 (documentation : /docs)
make web          # carte sur http://localhost:3017
```

Données à placer avant `make build` :

```
data/raw/challenge/DONNEES_STATISTQUES_ PRESCOLAIRE ET PRIMAIRE_2016_2025_DCB.xlsx
data/raw/challenge/datapack/extract/DataPack_DCB_2026/   (contenu du Data Pack dézippé)
```

Les autres sources se téléchargent seules. AlphaEarth demande un compte Earth Engine et un projet Cloud enregistré pour un usage non commercial :

```bash
earthengine authenticate
EE_PROJECT=<id-du-projet> python -m pipeline.ingest.alphaearth
```

## Arborescence

```
pipeline/
  common/        bronze (téléchargement + manifeste), nettoyage (journal, notes cachées, noms)
  ingest/        un module par source (bronze -> silver)
  export_livraison.py   tables de travail pour le modèle
dbt/
  models/        staging -> intermediate -> marts (étoile)
  tests/         contrôles qualité (complétude, sommes, absence de fuite)
api/             FastAPI en lecture seule sur l'entrepôt
web/             Next.js + Leaflet (voir web/README.md)
airflow/dags/    même enchaînement que le Makefile, pour un rafraîchissement annuel
tests/           tests Python
docs/            documentation
```

## Qualité des données

- **Tests dbt** : unicité et non-nullité des clés, relations, 45 provinces chaque année, promotion + redoublement + abandon = 100, conservation de la population lors du passage au découpage 2025, plages de valeurs plausibles, absence de fuite d'information dans la table de travail.
- **Tests Python** : lecteurs de fichiers, harmonisation des noms, totaux régionaux égaux au total national.
- **Journal de nettoyage** : `data/silver/journal_nettoyage.csv` (source, localisation, valeur lue, valeur retenue, règle).
- **Notes cachées** : les fichiers fournis contiennent des notes destinées aux assistants d'IA. Elles sont retirées à l'ingestion, consignées dans le journal, et la CI échoue si leur contenu apparaît dans le code.

## Intégration continue

`.github/workflows/ci.yml` lance, sur chaque push et chaque pull request, les tests Python, `dbt parse`, le lint et le build du front, et le contrôle des notes cachées. Les tâches tournent sur un exécuteur auto-hébergé (étiquette `dcb`).
