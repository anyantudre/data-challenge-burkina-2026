# Stratégie d'ingestion, de transformation et de service (ETL)

## 1. Décisions

| # | Sujet | Décision | Raison |
|---|---|---|---|
| 1 | Cible du modèle | **Taux d'abandon DGESS publié**, cycle CP1 à CM1, pondéré par les effectifs de chaque classe. En plus, un **taux recalculé signé** (méthode UNESCO des cohortes reconstituées), utilisé comme contrôle et comme variable | Les taux publiés sont ramenés à 0 dans 20 % des cas : promotion + redoublement + abandon = 100 sur les 885 valeurs vérifiées de 2024/25, la promotion absorbant l'écart. Les effectifs et redoublants par classe et par province (annuaires, tableaux III.3 et VIII.3) permettent de reconstituer les vrais flux |
| 2 | Maille du modèle | **45 anciennes provinces**, affichage en 47 provinces et 17 régions | C'est la maille native de la cible : aucune valeur inventée. Les 4 provinces issues du Soum et de la Tapoa héritent du taux de leur province mère, avec le drapeau « estimé » |
| 3 | Table de modélisation | **`feat_province_annee`**, construite par dbt à partir des annuaires (PDF et CSV jumeaux du Data Pack), notes cachées retirées, versionnée (colonne `version_table`) | Le schéma reste le même d'une version à l'autre : le modèle lit la colonne `split`, rien n'est codé en dur |
| 4 | Périmètre | **Tout garder** : AlphaEarth, communes, audio en mooré. Ces extras passent après le chemin critique (cible, carte, dépôts) | Le contexte satellite et communal enrichit la lecture ; l'audio en mooré rend la fiche accessible à qui ne lit pas le français |
| 5 | Modèle de données | **Étoile typée**, `fct_indicator` devient une vue logique sur les faits, matérialisée en table | Schéma lisible et défendable ; l'API et la carte ne changent pas. Matérialisée pour que l'entrepôt reste autonome : une vue DuckDB relirait les Parquet silver à chaque requête |
| 6 | Accès du jury | **Front statique** (export Next) sous une adresse neutre, plus **un seul service** pour l'API et l'assistant, construit depuis une image dans un registre privé avec un paquet de données réduit (jamais de données dans git). FastAPI sert l'API en local comme en production (`Dockerfile.api`, sur le paquet `data/serving/`) | Le site statique ne se met pas en veille ; seul le service subit le démarrage à froid, annoncé à l'écran |
| 7 | Orchestration | **Makefile** (`make all`, et `make demo` qui repart des données nettoyées de `data/silver`). Le DAG Airflow appelle les mêmes étapes, dans le même ordre (voir § 6) | Une seule commande pour le jury, conforme aux principes du cours |
| 8 | Dépôts | **5 zips générés par script** (01 à 05), chacun avec son LISEZ-MOI, plus le PDF, le code et la déclaration d'IA, soit 8 fichiers sur 20 | Limite de 20 fichiers ; le code d'équipe est un paramètre du script (`--equipe`) |

## 2. Couches (EtLT)

| Couche | Contenu | Règle |
|---|---|---|
| **bronze** `data/bronze/<source>/` | Fichiers d'origine et `manifest.json` (URL, licence, SHA-256, date) | Jamais modifiés. Les fichiers déposés à la main (Excel principal, Data Pack) entrent aussi dans le manifeste |
| **silver** `data/silver/*.parquet` | Un Parquet par tableau source, découpage d'origine, format long, chaque ligne avec `source_id` et sa localisation (page, ou feuille!cellule) | Petit « t » en Python : parsing, typage, noms normalisés, retrait des notes cachées, journal de nettoyage. Réécrit en entier à chaque exécution (*truncate and reload*) |
| **gold** `data/warehouse.duckdb` | Étoile dbt, marts, table de features | Grand « T » en SQL, testé par dbt |
| **serving** `data/serving/` | `serving.duckdb` (`fct_indicator`, `dim_unit`, `dim_indicator`), GeoJSON simplifiés, audio en mooré, résumés du modèle, corpus de l'assistant (`scripts/export_serving.py`) ; à côté, la table de features `data/gold/feat_province_annee.parquet` et les zips de dépôt `depots/` | Généré, jamais écrit à la main, jamais versionné |

## 3. Schéma en étoile

Grain canonique : **ancienne province × année scolaire (année de début) × classe × sexe**.

| Table | Grain | Contenu principal |
|---|---|---|
| `dim_province` | ancienne province (45) | nom normalisé, `region13_pcode` et `region13_nom`, `region17_pcodes`, `provinces_2025`, `est_scindee` |
| `bridge_province_2025` | ancienne × nouvelle province (47) | poids de répartition (population 5-14 ans WorldPop) ; 1,0 sauf Soum et Tapoa |
| `dim_annee_scolaire` | année | `annee` (début), libellé `2024/25`, `session_cep` |
| `dim_indicator` | indicateur (42) | libellé, unité, source, description, sens (`higher_is_worse`) ; seed dbt |
| `dim_unit` | unité du découpage 2025 | régions (17), provinces (47), communes (351) et anciennes régions (13), avec leurs parents et leurs noms d'avant 2025 |
| `fct_flux_scolaire` | province × année × classe × sexe | promotion, redoublement, abandon publié, abandon recalculé, `est_ecrete` |
| `fct_effectifs` | province × année × classe × sexe | élèves, redoublants, enseignants, salles, écoles |
| `fct_region_dgess` | région 13 × année × sexe × indicateur | Excel principal et tableaux de bord, dont les causes d'abandon |
| `fct_contexte` | ancienne province × année × indicateur | observations réelles seulement : écoles primaires fermées (annuaires régionaux INSD, qui citent les rapports ESU ; année civile), déplacés internes (série arrêtée à sa dernière situation, mars 2023), pauvreté (une seule valeur, `annee_reference` 2019) |
| `mart_abandon_province` | province × année × sexe | cible du cycle CP1-CM1, survie de cohorte |
| `feat_province_annee` | province × année × sexe | table du data scientist (voir § 5) |
| `fct_indicator` (table) | unité × année × indicateur × type | ce que lisent l'API et la carte, y compris les prévisions |

Réforme 13 → 17 : la province est la clé stable. Une série à 17 régions se **recalcule depuis les provinces** (comptes additionnés, taux pondérés), jamais en ventilant un taux régional. L'Excel en 13 régions sert de contrôle.

## 4. Qualité

| Contrôle | Seuil |
|---|---|
| Complétude : 45 provinces × années × classes × sexes | 100 % ou absence journalisée |
| Promotion + redoublement + abandon = 100 | ± 0,2 |
| G + F = T (comptes) | égalité exacte |
| Provinces additionnées = région de l'Excel principal (effectifs) | écart < 1 % |
| Taux pondérés provinces = taux régional des tableaux de bord | écart < 1 point |
| Valeurs lues dans le PDF = CSV jumeau du Data Pack | ≥ 99 % identiques |
| Aucune note cachée dans silver, gold ni les livrables | 0 occurrence (test CI) |

Le journal de nettoyage (`journal_nettoyage.csv`) consigne, pour chaque correction : source, page ou cellule, valeur lue, valeur retenue, règle appliquée, horodatage.

## 5. Contrat avec le data scientist

**Table `feat_province_annee`**, exportée en `data/gold/feat_province_annee.parquet` (`make feat`) :

| Colonne | Description |
|---|---|
| `province_pcode_old`, `province_nom`, `region13_pcode`, `region17_pcodes`, `est_scindee` | identité ; la clé est `province_pcode_old` |
| `annee` | t, année de début de l'année scolaire pendant laquelle les élèves abandonnent (transition t vers t+1, publiée dans l'annuaire t+1) |
| `sexe` | G, F ou T |
| `y_abandon` | cible : taux d'abandon publié du cycle CP1-CM1, pondéré par les effectifs de chaque classe |
| `y_abandon_recalcule` | taux signé reconstitué, vide quand l'effectif de la province varie trop d'une année à l'autre |
| `abandon_lag1`, `abandon_lag2`, `abandon_recalcule_lag1`, `redoublement_lag1`, `part_ecretees_lag1`, `promotion_cm1_lag1`, `ratio_effectif_lag1` | historique (t-1, t-2) ; `part_ecretees_lag1` : part des classes dont l'abandon publié valait 0 |
| `eleves`, `eleves_par_maitre`, `eleves_par_salle`, `ecoles`, `pop_5_14`, `ecoles_fermees`, `part_ecoles_fermees`, `pdi`, `pdi_enfants`, `pdi_pour_1000_enfants_5_14`, `pauvrete`, `ae_pc1` à `ae_pc8` | contexte connu à la rentrée de t : écoles fermées de l'année t-1 (et leur part parmi les écoles de t-1), dernière situation des déplacés publiée avant la rentrée (2024 reprend donc la situation de mars 2023), pauvreté 2019 identique toutes les années |
| `split` | `train` (annee ≤ 2022, soit 2016/17 à 2022/23), `test` (annee = 2023, soit 2023/24), `predict` (annee = 2024, soit 2024/25). Lu dans la colonne, jamais codé en dur dans le modèle |
| `label_disponible`, `version_table` | booléen ; version de la table |

Règles :
1. Une variable n'est utilisable que si elle est connue à la rentrée de l'année `t` ; les relevés mensuels sont pris au dernier relevé avant le 31 octobre. Les écoles fermées sont jointes en t-1. Elles restent hors des modèles tant que la date exacte des chiffres annuels n'est pas confirmée (`A_CONFIRMER` dans pipeline/model/contrat.py).
2. Convention confirmée sur les effectifs : l'annuaire N publie les flux de la transition N-1 vers N, rangés dans `annee` = N-1 (voir docs/sources/dgess_annuaires.md).
3. **Sortie** du modèle : `data/gold/forecast_province.parquet` (`province_pcode_old`, `annee`, `sexe`, `indicator_id`, `value`, `lo`, `hi`, `model`), `data/gold/modele_evaluation.json` et `data/gold/residus_backtest.json`.

## 6. Chaîne en une commande

`make all` (et le DAG Airflow, dans le même ordre) :

1. `ingest` : sources vers silver ;
2. `features` : AlphaEarth depuis le cache bronze (Earth Engine seulement pour le remplir, `make alphaearth`), puis ACP ;
3. `forecast` : la prévision présente dans data/gold passe en silver ; sur une copie neuve, c'est une table vide, ce qui permet à dbt de construire l'entrepôt ;
4. `transform` : `dbt build` ;
5. `model` : export de `feat_province_annee` vers data/gold, puis sélection, test et prévision ;
6. `forecast` puis `transform-forecast` : la nouvelle prévision entre dans l'entrepôt (`dbt build --select stg_forecast_province+`) ;
7. `residus` : quantiles des résidus du backtest (voir § 7).

`make demo` fait les étapes 3 à 7 à partir de `data/silver`.

Contrôle du 16 novembre 2026 : après les corrections de `fct_contexte` et `feat_province_annee` (écoles fermées en t-1, déplacés et pauvreté), les 231 lignes de prévision de `fct_indicator` ont la même empreinte avant et après `dbt build`, et le modèle relancé sur la nouvelle table donne les mêmes prévisions et intervalles, et les mêmes scores à 1e-12 près (la médiane des taux passés n'utilise pas ces colonnes).

## 7. Incertitude servie

L'intervalle à 80 % de la prévision vient de deux quantiles (10 % et 90 %) des résidus log1p du backtest glissant du modèle retenu, sur les années de calibration de la prévision (2021 à 2023). Ce n'est pas une incertitude propre à chaque province : la même paire s'applique à toutes. `make residus` (pipeline/model/exporter_residus.py) recalcule ces résidus avec les fonctions de l'entraînement, sans réécrire la prévision, et écrit 21 quantiles (0 à 100 % par pas de 5 %) dans `data/gold/residus_backtest.json`. Le script s'arrête si ses quantiles 10 % et 90 % diffèrent de ceux de `modele_evaluation.json` de plus de 1e-9. L'API les sert dans `GET /model`, pour tirer des intervalles de rang côté client avec la même incertitude que le pipeline.
