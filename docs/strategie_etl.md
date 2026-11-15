# Stratégie d'ingestion, de transformation et de service (ETL)

Décisions arrêtées le 14 novembre 2026. L'analyse détaillée est dans `advisor_etl.md`, les principes du cours dans `principes_data_engineering.md`.

## 1. Décisions

| # | Sujet | Décision | Raison |
|---|---|---|---|
| 1 | Cible du modèle | **Taux d'abandon DGESS publié**, cycle CP1 à CM1, pondéré par les effectifs de chaque classe. En plus, un **taux recalculé signé** (méthode UNESCO des cohortes reconstituées), utilisé comme contrôle et comme variable | Les taux publiés sont ramenés à 0 dans 20 % des cas : promotion + redoublement + abandon = 100 sur les 885 valeurs vérifiées de 2024/25, la promotion absorbant l'écart. Les effectifs et redoublants par classe et par province (annuaires, tableaux III.3 et VIII.3) permettent de reconstituer les vrais flux |
| 2 | Maille du modèle | **45 anciennes provinces**, affichage en 47 provinces et 17 régions | C'est la maille native de la cible : aucune valeur inventée. Les 4 provinces issues du Soum et de la Tapoa héritent du taux de leur province mère, avec le drapeau « estimé » |
| 3 | Table de travail v0 | **Livrée ce soir** à partir des CSV du Data Pack, notes cachées retirées. Remplacée dimanche par la version tirée des PDF, avec le même schéma | Le data scientist démarre un jour plus tôt |
| 4 | Périmètre | **Tout garder** : AlphaEarth, communes, audio en mooré. Ces extras passent après le chemin critique (cible, carte, dépôts) | Choix de l'équipe : maximiser l'innovation |
| 5 | Modèle de données | **Étoile typée**, `fct_indicator` devient une vue logique sur les faits, matérialisée en table | Schéma lisible et défendable ; l'API et la carte ne changent pas. Matérialisée pour que l'entrepôt reste autonome : une vue DuckDB relirait les Parquet silver à chaque requête |
| 6 | Accès du jury | **Front statique + fichiers JSON** sous une adresse neutre. FastAPI reste pour le local | Aucun serveur à garder en vie pendant l'évaluation |
| 7 | Orchestration | **Makefile** (`make all`, et `make demo` qui repart des données nettoyées livrées). Le DAG Airflow appelle les mêmes étapes | Une seule commande pour le jury, conforme aux principes du cours |
| 8 | Dépôts | **5 zips générés par script** (01 à 05), chacun avec son LISEZ-MOI, plus le PDF, le code et la déclaration d'IA, soit 8 fichiers sur 20 | Limite de 20 fichiers. Préfixe d'équipe à confirmer à la réunion du 15 |

## 2. Couches (EtLT)

| Couche | Contenu | Règle |
|---|---|---|
| **bronze** `data/bronze/<source>/` | Fichiers d'origine et `manifest.json` (URL, licence, SHA-256, date) | Jamais modifiés. Les fichiers déposés à la main (Excel principal, Data Pack) entrent aussi dans le manifeste |
| **silver** `data/silver/*.parquet` | Un Parquet par tableau source, découpage d'origine, format long, chaque ligne avec `source_id` et sa localisation (page, ou feuille!cellule) | Petit « t » en Python : parsing, typage, noms normalisés, retrait des notes cachées, journal de nettoyage. Réécrit en entier à chaque exécution (*truncate and reload*) |
| **gold** `data/warehouse.duckdb` | Étoile dbt, marts, table de features | Grand « T » en SQL, testé par dbt |
| **serving** | JSON de la carte, table de features (Parquet et CSV), zips de dépôt | Généré, jamais écrit à la main |

## 3. Schéma en étoile

Grain canonique : **ancienne province × année scolaire (année de début) × classe × sexe**.

| Table | Grain | Contenu principal |
|---|---|---|
| `dim_province` | ancienne province (45) | nom normalisé, région à 13 et région à 17, `est_scindee` |
| `bridge_province_2025` | ancienne × nouvelle province (47) | poids de répartition (population 5-14 ans WorldPop) ; 1,0 sauf Soum et Tapoa |
| `dim_annee_scolaire` | année | `annee` (début), libellé `2024/25`, `session_cep` |
| `dim_classe`, `dim_sexe`, `dim_indicateur`, `dim_source` | - | CP1 à CM2 ordonnées ; G, F, T ; définition, unité, formule ; manifeste |
| `fct_flux_scolaire` | province × année × classe × sexe | promotion, redoublement, abandon publié, abandon recalculé, `est_ecrete` |
| `fct_effectifs` | province × année × classe × sexe | élèves, redoublants, enseignants, salles, écoles |
| `fct_region_dgess` | région 13 × année × sexe × indicateur | Excel principal et tableaux de bord, dont les causes d'abandon |
| `fct_contexte` | province (ou commune) × année × indicateur | écoles fermées (ESU, INSD), PDI, population, pauvreté, mariage précoce, AlphaEarth |
| `mart_abandon_province` | province × année × sexe | cible du cycle CP1-CM1, survie de cohorte |
| `feat_province_annee` | province × année × sexe | table du data scientist (voir § 5) |
| `fct_indicator` (vue) | unité × année × indicateur | ce que lisent l'API et la carte, y compris les prévisions |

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

**Table `feat_province_annee`**, livrée en `data/gold/feat_province_annee.parquet` et `.csv` :

| Colonne | Description |
|---|---|
| `province_pcode_old`, `province_nom`, `region13_pcode`, `region17_pcode` | identité ; la clé est `province_pcode_old` |
| `annee` | année de début de l'année scolaire de l'annuaire |
| `sexe` | G, F ou T |
| `y_abandon` | cible : taux d'abandon publié du cycle CP1-CM1, pondéré (v0 : moyenne simple des classes, signalée) |
| `y_abandon_recalcule` | taux signé reconstitué (vide en v0) |
| `part_classes_ecretees` | part des classes dont l'abandon publié vaut 0 |
| `abandon_lag1`, `abandon_lag2`, `redoublement`, `redoublement_lag1`, `promotion_cm1` | historique |
| `eleves_par_maitre`, `eleves_par_salle`, `ecoles_fermees`, `pdi`, `pop_5_14`, `pauvrete` | contexte (complété au fil des jours, vide sinon) |
| `split` | `train` (années ≤ 2023), `test` (2024), `predict` (2025) |
| `label_disponible` | booléen |

Règles :
1. Une variable n'est utilisable que si elle est connue à la rentrée de l'année `t` ; les relevés mensuels sont pris au dernier relevé avant le 31 octobre.
2. Le sens exact du taux de l'annuaire N (transition N-1 → N ou N → N+1) sera confirmé dimanche, avant toute modélisation.
3. **Sortie** attendue du data scientist : `data/gold/forecast_province.parquet` (`province_pcode_old`, `annee`, `sexe`, `indicator_id`, `value`, `lo`, `hi`, `model`).
