# Dictionnaire des données

Généré par `python -m pipeline.dictionnaire` à partir de l'entrepôt DuckDB et des fichiers silver : la liste des colonnes et leurs types sont lus dans les données. Les descriptions viennent de `dbt/models/schema.yml` quand elles y figurent, sinon du dictionnaire tenu dans le script.

Convention : `annee` = année de début de l'année scolaire (2024 = 2024/25). Clé province : `province_pcode_old` (45 anciennes provinces, P-codes HDX COD-AB).

## Tables

| Couche | Table | Lignes | Colonnes | Grain |
|---|---|---:|---:|---|
| gold (entrepôt) | `dim_annee_scolaire` | 18 | 3 | 1 ligne = 1 année scolaire (2013/14 à 2030/31) |
| gold (entrepôt) | `dim_indicator` | 26 | 6 | 1 ligne = 1 indicateur |
| gold (entrepôt) | `dim_province` | 45 | 7 | 1 ligne = 1 ancienne province (45) |
| gold (entrepôt) | `dim_unit` | 415 | 9 | 1 ligne = 1 unité administrative |
| gold (entrepôt) | `fct_flux_scolaire` | 6480 | 9 | 1 ligne = ancienne province × année scolaire × classe × sexe |
| gold (entrepôt) | `fct_indicator` | 24894 | 9 | 1 ligne = unité administrative × année × indicateur × type de valeur |
| gold (entrepôt) | `fct_region_dgess` | 3870 | 9 | 1 ligne = ancienne région (13) ou national × année × indicateur × sexe × statut × milieu × classe |
| gold (entrepôt) | `feat_alphaearth_commune` | 3159 | 66 | 1 ligne = commune × année |
| gold (entrepôt) | `feat_province_annee` | 1215 | 24 | 1 ligne = ancienne province × année scolaire × sexe (2017 à 2025) |
| gold (entrepôt) | `mart_abandon_province` | 1080 | 8 | 1 ligne = ancienne province × année scolaire × sexe |
| silver | `admin_commune` | 351 | 13 | 1 ligne = 1 commune |
| silver | `admin_province` | 47 | 11 | 1 ligne = 1 province |
| silver | `admin_region` | 17 | 9 | 1 ligne = 1 région |
| silver | `alphaearth_commune` | 3159 | 66 | 1 ligne = commune × année |
| silver | `contexte_province` | 278 | 8 | 1 ligne = niveau × unité × année de référence × indicateur |
| silver | `crosswalk_commune` | 351 | 11 | 1 ligne = 1 commune 2025 |
| silver | `dgess_effectifs` | 9891 | 12 | 1 ligne = niveau (national, région ou province) × unité × année × classe × sexe |
| silver | `dgess_flux` | 8136 | 10 | 1 ligne = niveau (province ou région) × unité × année × classe × sexe |
| silver | `dgess_flux_pdf` | 8262 | 10 | 1 ligne = niveau (national, région ou province) × unité × année × classe × sexe |
| silver | `dgess_region` | 3870 | 9 | 1 ligne = région (13) ou national × année × indicateur × sexe × statut × milieu × classe |
| silver | `insd_education_commune` | 70962 | 13 | 1 ligne = commune × année × indicateur × sexe |
| silver | `insd_education_province` | 17093 | 11 | 1 ligne = ancienne province × année × indicateur × sexe |
| silver | `insd_education_raw` | 112900 | 13 | 1 ligne = entité lue × indicateur × année × sexe |
| silver | `population_province_old` | 3060 | 9 | 1 ligne = ancienne province × année × sexe × tranche d'âge |
| silver | `worldpop_commune` | 9828 | 7 | 1 ligne = commune × année × sexe × tranche d'âge |

## `dim_annee_scolaire` (gold (entrepôt))

Calendrier des années scolaires : année de début, libellé et session du CEP correspondante.

- Grain : 1 ligne = 1 année scolaire (2013/14 à 2030/31)
- Source : construite (convention du projet)
- Lignes : 18

| Colonne | Type | Unité | Description |
|---|---|---|---|
| `annee` | BIGINT | année | Année de début de l'année scolaire (clé) |
| `libelle` | VARCHAR |  | Libellé de l'année scolaire, ex. 2024/25 |
| `session_cep` | BIGINT | année | Année de la session du CEP qui clôt cette année scolaire |

## `dim_indicator` (gold (entrepôt))

Définition, unité et source de chaque indicateur publié dans fct_indicator.

- Grain : 1 ligne = 1 indicateur
- Source : seed dbt (dbt/seeds/dim_indicator.csv)
- Lignes : 26

| Colonne | Type | Unité | Description |
|---|---|---|---|
| `indicator_id` | VARCHAR |  | Identifiant de l'indicateur (voir dim_indicator) |
| `label` | VARCHAR |  | Libellé de l'indicateur |
| `unit` | VARCHAR |  | Unité de l'indicateur |
| `source` | VARCHAR |  | Producteur et publication de la donnée |
| `higher_is_worse` | BOOLEAN | booléen | Vrai si une valeur plus élevée signale une situation plus défavorable (pour la carte) |
| `description` | VARCHAR |  | Définition ou formule de l'indicateur |

## `dim_province` (gold (entrepôt))

Les 45 anciennes provinces, clé stable de toutes les séries DGESS, avec leur région avant et après la réforme de 2025.

- Grain : 1 ligne = 1 ancienne province (45)
- Source : OCHA/HDX, COD-AB Burkina Faso v03 (2025), CC BY-IGO
- Lignes : 45

| Colonne | Type | Unité | Description |
|---|---|---|---|
| `province_pcode_old` | VARCHAR |  | P-code HDX de l'ancienne province (45 provinces, découpage avant 2025) ; clé de jointure des séries DGESS |
| `province_nom` | VARCHAR |  | Nom normalisé de l'ancienne province (nom 2025 si le territoire est inchangé) |
| `region13_pcode` | VARCHAR |  | P-code de l'ancienne région (13 régions) |
| `region13_nom` | VARCHAR |  | Nom de l'ancienne région (13 régions) |
| `region17_pcodes` | VARCHAR |  | P-code(s) de la ou des régions 2025 (17 régions) qui couvrent la province, séparés par des virgules |
| `provinces_2025` | VARCHAR |  | P-code(s) des provinces 2025 issues de l'ancienne province, séparés par des virgules |
| `est_scindee` | BOOLEAN | booléen | Vrai si la province a été scindée par la réforme de 2025 (Soum, Tapoa) ; ses valeurs 2025 sont alors estimées |

## `dim_unit` (gold (entrepôt))

Unités administratives du découpage 2025 (17 régions, 47 provinces, 351 communes) avec leurs parents et leurs anciens noms.

- Grain : 1 ligne = 1 unité administrative
- Source : OCHA/HDX, COD-AB Burkina Faso v03 (2025), CC BY-IGO
- Lignes : 415

| Colonne | Type | Unité | Description |
|---|---|---|---|
| `level` | VARCHAR |  | Niveau administratif : region, province ou commune |
| `pcode` | VARCHAR |  | P-code HDX de l'unité administrative |
| `name` | VARCHAR |  | Nom de l'unité administrative |
| `region_pcode` | VARCHAR |  | P-code de la région 2025 parente (vide pour une région) |
| `region_name` | VARCHAR |  | Nom de la région 2025 parente |
| `province_pcode` | VARCHAR |  | P-code de la province 2025 parente (communes seulement) |
| `province_name` | VARCHAR |  | Nom de la province 2025 parente |
| `former_region_name` | VARCHAR |  | Nom de l'ancienne région (13) de rattachement |
| `former_province_name` | VARCHAR |  | Nom de l'ancienne province de rattachement |

## `fct_flux_scolaire` (gold (entrepôt))

Taux de promotion, de redoublement et d'abandon publiés par la DGESS, par ancienne province, année, classe et sexe.

- Grain : 1 ligne = ancienne province × année scolaire × classe × sexe
- Source : DGESS/MEBAPLN, annuaires statistiques du primaire 2017/18 à 2024/25 (CNS 521-526, 529, 530), tableau des taux de promotion, redoublement et abandon
- Lignes : 6480

| Colonne | Type | Unité | Description |
|---|---|---|---|
| `province_pcode_old` | VARCHAR |  | P-code HDX de l'ancienne province (45 provinces, découpage avant 2025) ; clé de jointure des séries DGESS |
| `annee` | INTEGER | année | Année de début de l'année scolaire (2024 = 2024/25) ; une session du CEP de l'année Y est rangée en Y-1 |
| `classe` | VARCHAR |  | Classe du primaire : CP1 à CM2 (CM2 : redoublement seulement, pas de promotion ni d'abandon publiés) |
| `sexe` | VARCHAR |  | Sexe : G (garçons), F (filles), T (total) |
| `taux_promotion` | DOUBLE | % | Taux de promotion publié vers la classe supérieure |
| `taux_redoublement` | DOUBLE | % | Taux de redoublement publié |
| `taux_abandon` | DOUBLE | % | Taux d'abandon publié (promotion + redoublement + abandon = 100) ; ramené à 0 quand le calcul par flux est négatif |
| `est_ecrete` | BOOLEAN | booléen | Vrai si le taux d'abandon publié vaut 0 alors que la promotion est connue (valeur probablement écrêtée) |
| `source` | VARCHAR |  | Fichier de l'annuaire et localisation (page, ligne) de la valeur |

## `fct_indicator` (gold (entrepôt))

Valeurs des indicateurs par unité administrative 2025 et par année ; lue par l'API et la carte. Les prévisions y seront ajoutées (kind = forecast).

- Grain : 1 ligne = unité administrative × année × indicateur × type de valeur
- Source : OCHA/HDX, COD-PS population 2023-2024, CC BY-IGO ; WorldPop R2025A, structures par âge et sexe 100 m, CC BY 4.0 ; INSD, annuaires statistiques régionaux 2024 (chapitre éducation) ; DGESS/MEBAPLN, annuaires statistiques du primaire 2017/18 à 2024/25 (CNS 521-526, 529, 530), tableau des taux de promotion, redoublement et abandon
- Lignes : 24894

| Colonne | Type | Unité | Description |
|---|---|---|---|
| `level` | VARCHAR |  | Niveau administratif 2025 : region, province ou commune |
| `pcode` | VARCHAR |  | P-code HDX de l'unité (découpage 2025), voir dim_unit |
| `year` | INTEGER | année | Année de début de l'année scolaire (indicateurs scolaires) ou année civile (population) |
| `indicator_id` | VARCHAR |  | Identifiant de l'indicateur (voir dim_indicator) |
| `value` | DOUBLE | voir dim_indicator | Valeur de l'indicateur, dans l'unité donnée par dim_indicator.unit |
| `lo` | DOUBLE | voir dim_indicator | Borne basse de l'intervalle de prévision (vide pour une valeur observée) |
| `hi` | DOUBLE | voir dim_indicator | Borne haute de l'intervalle de prévision (vide pour une valeur observée) |
| `kind` | VARCHAR |  | observed (valeur observée) ou forecast (prévision du modèle) |
| `is_estimated` | BOOLEAN | booléen | Vrai si la valeur est estimée (province scindée, répartition au prorata) et non lue directement |

## `fct_region_dgess` (gold (entrepôt))

Fichier principal DGESS remis en format long : effectifs, nouveaux inscrits, TBA, TBS, TAP, CEP, indices de parité et écoles.

- Grain : 1 ligne = ancienne région (13) ou national × année × indicateur × sexe × statut × milieu × classe
- Source : DGESS/MEBAPLN, Données statistiques préscolaire et primaire 2016-2025 (fichier principal du challenge)
- Lignes : 3870

| Colonne | Type | Unité | Description |
|---|---|---|---|
| `region_pcode_old` | VARCHAR |  | P-code de l'ancienne région (13) ; « BF » pour le total national |
| `annee` | INTEGER | année | Année de début de l'année scolaire (2024 = 2024/25) ; une session du CEP de l'année Y est rangée en Y-1 |
| `indicator_id` | VARCHAR |  | Indicateur : effectif_primaire, nouveaux_inscrits_cp1, tba_primaire, tbs_primaire, taux_achevement_primaire, taux_reussite_cep, ips_tba/tbs/tap_primaire, ecoles_primaire |
| `sexe` | VARCHAR |  | Sexe : G (garçons), F (filles), T (total) |
| `statut` | VARCHAR |  | Statut de l'école : PUBLIC, PRIVE, ENSEMBLE (TOTAL dans certaines feuilles) |
| `milieu` | VARCHAR |  | Milieu : URBAIN, RURAL ou ENSEMBLE |
| `classe` | VARCHAR |  | Classe (CP1 à CM2) ou ENSEMBLE |
| `value` | DOUBLE | selon l'indicateur | Valeur : effectif (élèves), nombre d'écoles, taux en % ou indice de parité (sans unité) selon indicator_id |
| `source` | VARCHAR |  | Feuille et cellule du fichier principal (ex. Feuil1!D36) |

## `feat_alphaearth_commune` (gold (entrepôt))

Moyenne par commune des 64 dimensions de l'embedding satellite annuel AlphaEarth.

- Grain : 1 ligne = commune × année
- Source : Google DeepMind / Earth Engine, Satellite Embedding V1 annuel (AlphaEarth)
- Lignes : 3159

| Colonne | Type | Unité | Description |
|---|---|---|---|
| `commune_pcode` | VARCHAR |  | P-code HDX de la commune (découpage 2025) |
| `year` | BIGINT | année | Année de l'image satellite |
| `A00` à `A63` | DOUBLE | sans unité | Les 64 dimensions de l'embedding AlphaEarth, moyennes sur la commune |

## `feat_province_annee` (gold (entrepôt))

Table de travail du data scientist : cible, historique et variables de contexte, y compris l'année à prévoir (2025/26).

- Grain : 1 ligne = ancienne province × année scolaire × sexe (2017 à 2025)
- Source : DGESS/MEBAPLN, annuaires statistiques du primaire 2017/18 à 2024/25 (CNS 521-526, 529, 530), tableau des taux de promotion, redoublement et abandon ; OCHA/HDX, COD-PS population 2023-2024, CC BY-IGO
- Lignes : 1215

| Colonne | Type | Unité | Description |
|---|---|---|---|
| `province_pcode_old` | VARCHAR |  | Clé : P-code HDX de l'ancienne province (45) |
| `province_nom` | VARCHAR |  | Nom de l'ancienne province |
| `region13_pcode` | VARCHAR |  | P-code de l'ancienne région (13 régions) |
| `region17_pcodes` | VARCHAR |  | P-code(s) de la ou des régions 2025 (17 régions) qui couvrent la province, séparés par des virgules |
| `est_scindee` | BOOLEAN | booléen | Vrai si la province a été scindée en 2025 (Soum, Tapoa) |
| `annee` | BIGINT | année | Année de début de l'année scolaire (2017 à 2025) |
| `sexe` | VARCHAR |  | Sexe : G (garçons), F (filles), T (total) |
| `y_abandon` | DOUBLE | % | Cible : taux d'abandon publié du cycle CP1-CM1 de l'année ; vide pour 2025 (année à prévoir) |
| `y_abandon_recalcule` | DOUBLE | % | Taux d'abandon signé reconstitué par la méthode des cohortes (vide en v0) |
| `part_classes_ecretees` | DOUBLE | proportion 0-1 | Part des classes de l'année dont l'abandon publié vaut 0 |
| `abandon_lag1` | DOUBLE | % | Taux d'abandon du cycle de l'année t-1 |
| `abandon_lag2` | DOUBLE | % | Taux d'abandon du cycle de l'année t-2 |
| `redoublement_lag1` | DOUBLE | % | Taux de redoublement du cycle de l'année t-1 |
| `part_ecretees_lag1` | DOUBLE | proportion 0-1 | Part des classes écrêtées de l'année t-1 |
| `promotion_cm1_lag1` | DOUBLE | % | Taux de promotion du CM1 de l'année t-1 |
| `pop_5_14` | DOUBLE | habitants | Population de 5 à 14 ans de la province pour le sexe de la ligne (COD-PS) |
| `eleves_par_maitre` | DOUBLE | élèves/enseignant | Élèves par enseignant (vide en v0, à compléter) |
| `eleves_par_salle` | DOUBLE | élèves/salle | Élèves par salle de classe (vide en v0, à compléter) |
| `ecoles_fermees` | DOUBLE | écoles | Écoles fermées pour insécurité au dernier relevé avant la rentrée (vide en v0) |
| `pdi` | DOUBLE | personnes | Personnes déplacées internes (vide en v0) |
| `pauvrete` | DOUBLE | % | Incidence de la pauvreté (vide en v0) |
| `split` | VARCHAR |  | Jeu de données : train (années ≤ 2023), test (2024), predict (2025) |
| `label_disponible` | BOOLEAN | booléen | Vrai si la cible y_abandon est connue |
| `version_table` | VARCHAR |  | Version du contrat de la table (v0, v1...) |

## `mart_abandon_province` (gold (entrepôt))

Taux d'abandon et de redoublement du cycle CP1-CM1 par ancienne province : cible du modèle.

- Grain : 1 ligne = ancienne province × année scolaire × sexe
- Source : DGESS/MEBAPLN, annuaires statistiques du primaire 2017/18 à 2024/25 (CNS 521-526, 529, 530), tableau des taux de promotion, redoublement et abandon
- Lignes : 1080

| Colonne | Type | Unité | Description |
|---|---|---|---|
| `province_pcode_old` | VARCHAR |  | P-code HDX de l'ancienne province (45 provinces, découpage avant 2025) ; clé de jointure des séries DGESS |
| `annee` | INTEGER | année | Année de début de l'année scolaire (2024 = 2024/25) ; une session du CEP de l'année Y est rangée en Y-1 |
| `sexe` | VARCHAR |  | Sexe : G (garçons), F (filles), T (total) |
| `abandon_cycle` | DOUBLE | % | Taux d'abandon du cycle CP1-CM1 : moyenne des taux publiés des 5 classes (v0 non pondérée) |
| `redoublement_cycle` | DOUBLE | % | Taux de redoublement du cycle CP1-CM1 : moyenne des 5 classes |
| `part_classes_ecretees` | DOUBLE | proportion 0-1 | Part des 5 classes dont le taux d'abandon publié vaut 0 (écrêté) |
| `promotion_cm1` | DOUBLE | % | Taux de promotion du CM1 vers le CM2 |
| `methode` | VARCHAR |  | Méthode de calcul du taux du cycle (moyenne_simple_cp1_cm1 en v0) |

## `admin_commune` (silver)

Limites des 351 communes 2025.

- Grain : 1 ligne = 1 commune
- Source : OCHA/HDX, COD-AB Burkina Faso v03 (2025), CC BY-IGO
- Lignes : 351

| Colonne | Type | Unité | Description |
|---|---|---|---|
| `level` | VARCHAR |  | Niveau administratif : region, province ou commune |
| `pcode` | VARCHAR |  | P-code HDX de l'unité administrative |
| `name` | VARCHAR |  | Nom de l'unité administrative |
| `adm1_pcode` | VARCHAR |  | P-code de la région 2025 |
| `adm1_name` | VARCHAR |  | Nom de la région 2025 |
| `adm2_pcode` | VARCHAR |  | P-code de la province 2025 |
| `adm2_name` | VARCHAR |  | Nom de la province 2025 |
| `pcode_old` | VARCHAR |  | P-code de l'unité dans l'ancien découpage |
| `name_old` | "NULL" |  | Ancien nom de l'unité |
| `area_sqkm` | DOUBLE | km² | Surface officielle |
| `valid_on` | TIMESTAMP | date | Date de validité du découpage (HDX) |
| `version` | VARCHAR |  | Version du jeu COD-AB |
| `geometry` | GEOMETRY |  | Géométrie (polygones WGS 84) |

## `admin_province` (silver)

Limites des 47 provinces 2025.

- Grain : 1 ligne = 1 province
- Source : OCHA/HDX, COD-AB Burkina Faso v03 (2025), CC BY-IGO
- Lignes : 47

| Colonne | Type | Unité | Description |
|---|---|---|---|
| `level` | VARCHAR |  | Niveau administratif : region, province ou commune |
| `pcode` | VARCHAR |  | P-code HDX de l'unité administrative |
| `name` | VARCHAR |  | Nom de l'unité administrative |
| `adm1_pcode` | VARCHAR |  | P-code de la région 2025 |
| `adm1_name` | VARCHAR |  | Nom de la région 2025 |
| `pcode_old` | VARCHAR |  | P-code de l'unité dans l'ancien découpage |
| `name_old` | VARCHAR |  | Ancien nom de l'unité |
| `area_sqkm` | DOUBLE | km² | Surface officielle |
| `valid_on` | TIMESTAMP | date | Date de validité du découpage (HDX) |
| `version` | VARCHAR |  | Version du jeu COD-AB |
| `geometry` | GEOMETRY |  | Géométrie (polygones WGS 84) |

## `admin_region` (silver)

Limites des 17 régions 2025.

- Grain : 1 ligne = 1 région
- Source : OCHA/HDX, COD-AB Burkina Faso v03 (2025), CC BY-IGO
- Lignes : 17

| Colonne | Type | Unité | Description |
|---|---|---|---|
| `level` | VARCHAR |  | Niveau administratif : region, province ou commune |
| `pcode` | VARCHAR |  | P-code HDX de l'unité administrative |
| `name` | VARCHAR |  | Nom de l'unité administrative |
| `pcode_old` | VARCHAR |  | P-code de l'unité dans l'ancien découpage |
| `name_old` | VARCHAR |  | Ancien nom de l'unité |
| `area_sqkm` | DOUBLE | km² | Surface officielle |
| `valid_on` | TIMESTAMP | date | Date de validité du découpage (HDX) |
| `version` | VARCHAR |  | Version du jeu COD-AB |
| `geometry` | GEOMETRY |  | Géométrie (polygones WGS 84) |

## `alphaearth_commune` (silver)

Embedding satellite AlphaEarth moyenné par commune.

- Grain : 1 ligne = commune × année
- Source : Google DeepMind / Earth Engine, Satellite Embedding V1 annuel (AlphaEarth)
- Lignes : 3159

| Colonne | Type | Unité | Description |
|---|---|---|---|
| `commune_pcode` | VARCHAR |  | P-code HDX de la commune (découpage 2025) |
| `year` | BIGINT | année | Année de l'image satellite |
| `A00` à `A63` | DOUBLE | sans unité | Les 64 dimensions de l'embedding AlphaEarth, moyennes sur la commune |

## `contexte_province` (silver)

Variables de contexte par province ou région (pauvreté, mariage précoce...) lues dans les profils de pauvreté INSD et l'EDS 2021.

- Grain : 1 ligne = niveau × unité × année de référence × indicateur
- Source : INSD, profils régionaux de pauvreté ; INSD/DHS, EDS 2021 (Data Pack)
- Lignes : 278

| Colonne | Type | Unité | Description |
|---|---|---|---|
| `level` | VARCHAR |  | Niveau : province ou region |
| `pcode_old` | VARCHAR |  | P-code de l'unité dans l'ancien découpage |
| `annee_reference` | BIGINT | année | Année de référence de l'enquête ou du profil |
| `indicator` | VARCHAR |  | Identifiant de l'indicateur |
| `value` | DOUBLE | selon l'indicateur | Valeur de l'indicateur (% pour les incidences et parts) |
| `source` | VARCHAR |  | Localisation de la valeur dans le fichier d'origine (fichier:page:ligne ou feuille!cellule) |
| `libelle_source` | VARCHAR |  | Libellé de l'unité tel qu'imprimé dans la publication |
| `note` | VARCHAR |  | Méthode ou réserve signalée par la publication |

## `crosswalk_commune` (silver)

Table de passage commune 2025 ↔ ancienne commune, ancienne province et ancienne région.

- Grain : 1 ligne = 1 commune 2025
- Source : OCHA/HDX, COD-AB Burkina Faso v03 (2025), CC BY-IGO
- Lignes : 351

| Colonne | Type | Unité | Description |
|---|---|---|---|
| `commune_pcode` | VARCHAR |  | P-code HDX de la commune (découpage 2025) |
| `commune_name` | VARCHAR |  | Nom de la commune 2025 |
| `province_pcode` | VARCHAR |  | P-code de la province 2025 |
| `province_name` | VARCHAR |  | Nom de la province 2025 |
| `region_pcode` | VARCHAR |  | P-code de la région 2025 |
| `region_name` | VARCHAR |  | Nom de la région 2025 |
| `commune_pcode_old` | VARCHAR |  | P-code de la commune dans l'ancien découpage |
| `province_pcode_old` | VARCHAR |  | P-code HDX de l'ancienne province (45 provinces, découpage avant 2025) ; clé de jointure des séries DGESS |
| `province_name_old` | VARCHAR |  | Nom de l'ancienne province |
| `region_pcode_old` | VARCHAR |  | P-code de l'ancienne région (13) ; « BF » pour le total national |
| `region_name_old` | VARCHAR |  | Nom de l'ancienne région (13) |

## `dgess_effectifs` (silver)

Effectifs, redoublants, écoles, salles, groupes pédagogiques et enseignants lus dans les annuaires DGESS (PDF).

- Grain : 1 ligne = niveau (national, région ou province) × unité × année × classe × sexe
- Source : DGESS/MEBAPLN, annuaires statistiques du primaire 2017/18 à 2024/25 (CNS 521-526, 529, 530)
- Lignes : 9891

| Colonne | Type | Unité | Description |
|---|---|---|---|
| `level` | VARCHAR |  | Niveau : national, region ou province |
| `pcode_old` | VARCHAR |  | P-code de l'unité dans l'ancien découpage |
| `annee` | BIGINT | année | Année de début de l'année scolaire (2024 = 2024/25) ; une session du CEP de l'année Y est rangée en Y-1 |
| `classe` | VARCHAR |  | Classe du primaire : CP1, CP2, CE1, CE2, CM1, CM2 (ENSEMBLE si toutes classes) |
| `sexe` | VARCHAR |  | Sexe : G (garçons), F (filles), T (total) |
| `eleves` | BIGINT | élèves | Élèves inscrits |
| `redoublants` | BIGINT | élèves | Élèves redoublants |
| `source` | VARCHAR |  | Localisation de la valeur dans le fichier d'origine (fichier:page:ligne ou feuille!cellule) |
| `ecoles` | BIGINT | écoles | Nombre d'écoles |
| `salles` | BIGINT | salles | Nombre de salles de classe |
| `groupes_pedagogiques` | BIGINT | groupes | Nombre de groupes pédagogiques (classes physiques) |
| `enseignants` | BIGINT | enseignants | Nombre d'enseignants |

## `dgess_flux` (silver)

Taux de promotion, redoublement et abandon lus dans les annuaires DGESS, provinces et totaux régionaux.

- Grain : 1 ligne = niveau (province ou région) × unité × année × classe × sexe
- Source : DGESS/MEBAPLN, annuaires statistiques du primaire 2017/18 à 2024/25 (CNS 521-526, 529, 530), tableau des taux de promotion, redoublement et abandon
- Lignes : 8136

| Colonne | Type | Unité | Description |
|---|---|---|---|
| `level` | VARCHAR |  | Niveau : province ou region (total régional imprimé dans l'annuaire) |
| `pcode_old` | VARCHAR |  | P-code de l'unité dans l'ancien découpage |
| `annee` | BIGINT | année | Année de début de l'année scolaire (2024 = 2024/25) ; une session du CEP de l'année Y est rangée en Y-1 |
| `classe` | VARCHAR |  | Classe du primaire : CP1, CP2, CE1, CE2, CM1, CM2 (ENSEMBLE si toutes classes) |
| `sexe` | VARCHAR |  | Sexe : G (garçons), F (filles), T (total) |
| `taux_redoublement` | DOUBLE | % | Taux de redoublement publié |
| `taux_promotion` | DOUBLE | % | Taux de promotion publié : part des élèves de la classe passés en classe supérieure |
| `taux_abandon` | DOUBLE | % | Taux d'abandon publié ; ramené à 0 par le producteur quand le calcul par flux est négatif |
| `source` | VARCHAR |  | Localisation de la valeur dans le fichier d'origine (fichier:page:ligne ou feuille!cellule) |
| `est_ecrete` | BOOLEAN | booléen | Vrai si le taux d'abandon publié vaut 0 alors que la promotion est connue (valeur probablement écrêtée) |

## `dgess_flux_pdf` (silver)

Mêmes taux que dgess_flux, lus directement dans les PDF des annuaires DGESS (le CSV du Data Pack sert de contrôle), avec le total national.

- Grain : 1 ligne = niveau (national, région ou province) × unité × année × classe × sexe
- Source : DGESS/MEBAPLN, annuaires statistiques du primaire 2017/18 à 2024/25 (CNS 521-526, 529, 530), tableau des taux de promotion, redoublement et abandon
- Lignes : 8262

| Colonne | Type | Unité | Description |
|---|---|---|---|
| `level` | VARCHAR |  | Niveau : national, region ou province |
| `pcode_old` | VARCHAR |  | P-code de l'unité dans l'ancien découpage |
| `annee` | BIGINT | année | Année de début de l'année scolaire (2024 = 2024/25) ; une session du CEP de l'année Y est rangée en Y-1 |
| `classe` | VARCHAR |  | Classe du primaire : CP1, CP2, CE1, CE2, CM1, CM2 (ENSEMBLE si toutes classes) |
| `sexe` | VARCHAR |  | Sexe : G (garçons), F (filles), T (total) |
| `taux_redoublement` | DOUBLE | % | Taux de redoublement publié |
| `taux_promotion` | DOUBLE | % | Taux de promotion publié : part des élèves de la classe passés en classe supérieure |
| `taux_abandon` | DOUBLE | % | Taux d'abandon publié ; ramené à 0 par le producteur quand le calcul par flux est négatif |
| `source` | VARCHAR |  | Localisation de la valeur dans le fichier d'origine (fichier:page:ligne ou feuille!cellule) |
| `est_ecrete` | BOOLEAN | booléen | Vrai si le taux d'abandon publié vaut 0 alors que la promotion est connue (valeur probablement écrêtée) |

## `dgess_region` (silver)

Fichier principal DGESS en format long, notes cachées retirées.

- Grain : 1 ligne = région (13) ou national × année × indicateur × sexe × statut × milieu × classe
- Source : DGESS/MEBAPLN, Données statistiques préscolaire et primaire 2016-2025 (fichier principal du challenge)
- Lignes : 3870

| Colonne | Type | Unité | Description |
|---|---|---|---|
| `region_pcode_old` | VARCHAR |  | P-code de l'ancienne région (13) ; « BF » pour le total national |
| `annee` | BIGINT | année | Année de début de l'année scolaire (2024 = 2024/25) ; une session du CEP de l'année Y est rangée en Y-1 |
| `indicator_id` | VARCHAR |  | Identifiant de l'indicateur (voir dim_indicator) |
| `sexe` | VARCHAR |  | Sexe : G (garçons), F (filles), T (total) |
| `statut` | VARCHAR |  | Statut de l'école : PUBLIC, PRIVE, ENSEMBLE |
| `milieu` | VARCHAR |  | Milieu : URBAIN, RURAL ou ENSEMBLE |
| `classe` | VARCHAR |  | Classe du primaire : CP1, CP2, CE1, CE2, CM1, CM2 (ENSEMBLE si toutes classes) |
| `value` | DOUBLE | selon l'indicateur | Valeur de l'indicateur |
| `source` | VARCHAR |  | Localisation de la valeur dans le fichier d'origine (fichier:page:ligne ou feuille!cellule) |

## `insd_education_commune` (silver)

Indicateurs d'éducation INSD par commune, rattachés aux P-codes.

- Grain : 1 ligne = commune × année × indicateur × sexe
- Source : INSD, annuaires statistiques régionaux 2024 (chapitre éducation)
- Lignes : 70962

| Colonne | Type | Unité | Description |
|---|---|---|---|
| `region_old` | VARCHAR |  | Ancienne région de l'annuaire INSD |
| `province_old` | VARCHAR |  | Ancienne province telle qu'écrite dans l'annuaire INSD |
| `province_pcode_old` | VARCHAR |  | P-code HDX de l'ancienne province (45 provinces, découpage avant 2025) ; clé de jointure des séries DGESS |
| `commune_name_raw` | VARCHAR |  | Nom de la commune tel qu'imprimé dans l'annuaire |
| `commune_pcode` | VARCHAR |  | P-code HDX de la commune (découpage 2025) |
| `year` | INTEGER | année | Année (de début de l'année scolaire pour les indicateurs scolaires, civile pour la population) |
| `year_label` | VARCHAR |  | Libellé d'année tel qu'imprimé (ex. 2022/2023) |
| `indicator` | VARCHAR |  | Identifiant de l'indicateur |
| `sex` | VARCHAR |  | Sexe : M ou G (garçons), F (filles), T (total) |
| `value` | DOUBLE | selon l'indicateur | Valeur de l'indicateur |
| `source_file` | VARCHAR |  | Fichier PDF d'origine |
| `page` | INTEGER |  | Page du PDF d'origine |
| `table_title` | VARCHAR |  | Titre du tableau lu dans le PDF |

## `insd_education_province` (silver)

Indicateurs d'éducation INSD par ancienne province (TBA, TBS, TAP, effectifs...).

- Grain : 1 ligne = ancienne province × année × indicateur × sexe
- Source : INSD, annuaires statistiques régionaux 2024 (chapitre éducation)
- Lignes : 17093

| Colonne | Type | Unité | Description |
|---|---|---|---|
| `region_old` | VARCHAR |  | Ancienne région de l'annuaire INSD |
| `province_old` | VARCHAR |  | Ancienne province telle qu'écrite dans l'annuaire INSD |
| `province_pcode_old` | VARCHAR |  | P-code HDX de l'ancienne province (45 provinces, découpage avant 2025) ; clé de jointure des séries DGESS |
| `year` | INTEGER | année | Année (de début de l'année scolaire pour les indicateurs scolaires, civile pour la population) |
| `year_label` | VARCHAR |  | Libellé d'année tel qu'imprimé (ex. 2022/2023) |
| `indicator` | VARCHAR |  | Identifiant de l'indicateur |
| `sex` | VARCHAR |  | Sexe : M ou G (garçons), F (filles), T (total) |
| `value` | DOUBLE | selon l'indicateur | Valeur de l'indicateur |
| `source_file` | VARCHAR |  | Fichier PDF d'origine |
| `page` | INTEGER |  | Page du PDF d'origine |
| `table_title` | VARCHAR |  | Titre du tableau lu dans le PDF |

## `insd_education_raw` (silver)

Valeurs brutes lues dans le chapitre éducation des annuaires INSD, avant rattachement aux P-codes.

- Grain : 1 ligne = entité lue × indicateur × année × sexe
- Source : INSD, annuaires statistiques régionaux 2024 (chapitre éducation)
- Lignes : 112900

| Colonne | Type | Unité | Description |
|---|---|---|---|
| `region_old` | VARCHAR |  | Ancienne région de l'annuaire INSD |
| `entity_raw` | VARCHAR |  | Libellé de ligne lu dans le tableau (commune, province ou total) |
| `seq` | BIGINT |  | Numéro d'ordre de la ligne dans le tableau |
| `year` | BIGINT | année | Année (de début de l'année scolaire pour les indicateurs scolaires, civile pour la population) |
| `year_label` | VARCHAR |  | Libellé d'année tel qu'imprimé (ex. 2022/2023) |
| `indicator` | VARCHAR |  | Identifiant de l'indicateur |
| `base_indicator` | VARCHAR |  | Indicateur de base avant découpage par sous-catégorie |
| `sex` | VARCHAR |  | Sexe : M ou G (garçons), F (filles), T (total) |
| `value` | DOUBLE | selon l'indicateur | Valeur de l'indicateur |
| `kind` | VARCHAR |  | Type de ligne lue : commune, province, region ou total |
| `source_file` | VARCHAR |  | Fichier PDF d'origine |
| `page` | BIGINT |  | Page du PDF d'origine |
| `table_title` | VARCHAR |  | Titre du tableau lu dans le PDF |

## `population_province_old` (silver)

Population par ancienne province, sexe et tranche d'âge.

- Grain : 1 ligne = ancienne province × année × sexe × tranche d'âge
- Source : OCHA/HDX, COD-PS population 2023-2024, CC BY-IGO
- Lignes : 3060

| Colonne | Type | Unité | Description |
|---|---|---|---|
| `year` | BIGINT | année | Année (de début de l'année scolaire pour les indicateurs scolaires, civile pour la population) |
| `region_pcode_old` | VARCHAR |  | P-code de l'ancienne région (13) ; « BF » pour le total national |
| `region_name_old` | VARCHAR |  | Nom de l'ancienne région (13) |
| `province_pcode_old` | VARCHAR |  | P-code HDX de l'ancienne province (45 provinces, découpage avant 2025) ; clé de jointure des séries DGESS |
| `province_name_old` | VARCHAR |  | Nom de l'ancienne province |
| `population` | BIGINT | habitants | Population |
| `sex` | VARCHAR |  | Sexe : M ou G (garçons), F (filles), T (total) |
| `age_from` | BIGINT | ans | Âge de début de la tranche |
| `age_to` | BIGINT | ans | Âge de fin de la tranche |

## `worldpop_commune` (silver)

Population WorldPop agrégée par commune, sexe et tranche d'âge (5-9 et 10-14 ans).

- Grain : 1 ligne = commune × année × sexe × tranche d'âge
- Source : WorldPop R2025A, structures par âge et sexe 100 m, CC BY 4.0
- Lignes : 9828

| Colonne | Type | Unité | Description |
|---|---|---|---|
| `commune_pcode` | VARCHAR |  | P-code HDX de la commune (découpage 2025) |
| `year` | BIGINT | année | Année (de début de l'année scolaire pour les indicateurs scolaires, civile pour la population) |
| `sex` | VARCHAR |  | Sexe : M ou G (garçons), F (filles), T (total) |
| `age_from` | BIGINT | ans | Âge de début de la tranche |
| `age_to` | BIGINT | ans | Âge de fin de la tranche |
| `population` | DOUBLE | habitants | Population |
| `release` | VARCHAR |  | Version de la publication WorldPop |
