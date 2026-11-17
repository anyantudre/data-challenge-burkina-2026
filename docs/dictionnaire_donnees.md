# Dictionnaire des données

Généré par `python -m pipeline.dictionnaire` à partir de l'entrepôt DuckDB et des fichiers silver : la liste des colonnes et leurs types sont lus dans les données. Les descriptions viennent de `dbt/models/schema.yml` quand elles y figurent, sinon du dictionnaire tenu dans le script.

Convention : `annee` = année de début de l'année scolaire (2024 = 2024/25). Clé province : `province_pcode_old` (45 anciennes provinces, P-codes HDX COD-AB).

## Tables

| Couche | Table | Lignes | Colonnes | Grain |
|---|---|---:|---:|---|
| gold (entrepôt) | `dim_annee_scolaire` | 18 | 3 | 1 ligne = 1 année scolaire (2013/14 à 2030/31) |
| gold (entrepôt) | `dim_indicator` | 42 | 6 | 1 ligne = 1 indicateur |
| gold (entrepôt) | `dim_province` | 45 | 7 | 1 ligne = 1 ancienne province (45) |
| gold (entrepôt) | `dim_unit` | 428 | 9 | 1 ligne = 1 unité administrative |
| gold (entrepôt) | `fct_contexte` | 547 | 8 | 1 ligne = ancienne province × année scolaire × indicateur |
| gold (entrepôt) | `fct_effectifs` | 8484 | 11 | 1 ligne = ancienne province × année scolaire × classe (CP1 à CM2, ENSEMBLE) × sexe |
| gold (entrepôt) | `fct_flux_scolaire` | 6480 | 12 | 1 ligne = ancienne province × année scolaire × classe × sexe |
| gold (entrepôt) | `fct_indicator` | 29514 | 9 | 1 ligne = unité administrative × année × indicateur × type de valeur |
| gold (entrepôt) | `fct_region_dgess` | 3870 | 9 | 1 ligne = ancienne région (13) ou national × année × indicateur × sexe × statut × milieu × classe |
| gold (entrepôt) | `feat_alphaearth_commune` | 3159 | 66 | 1 ligne = commune × année |
| gold (entrepôt) | `feat_province_annee` | 1215 | 38 | 1 ligne = ancienne province × année scolaire (2016 à 2024) × sexe |
| gold (entrepôt) | `mart_abandon_province` | 1080 | 11 | 1 ligne = ancienne province × année scolaire (pendant laquelle les élèves abandonnent) × sexe |
| silver | `admin_commune` | 351 | 13 | 1 ligne = 1 commune |
| silver | `admin_province` | 47 | 11 | 1 ligne = 1 province |
| silver | `admin_region` | 17 | 9 | 1 ligne = 1 région |
| silver | `alphaearth_commune` | 3159 | 66 | 1 ligne = commune × année |
| silver | `alphaearth_province_pca` | 405 | 10 | 1 ligne = ancienne province × année civile de l'image |
| silver | `contexte_province` | 278 | 8 | 1 ligne = niveau × unité × année de référence × indicateur |
| silver | `crosswalk_commune` | 351 | 11 | 1 ligne = 1 commune 2025 |
| silver | `dgess_effectifs` | 10836 | 12 | 1 ligne = niveau (national, région ou province) × unité × année × classe × sexe |
| silver | `dgess_flux` | 8136 | 10 | 1 ligne = niveau (province ou région) × unité × année × classe × sexe |
| silver | `dgess_flux_pdf` | 8262 | 10 | 1 ligne = niveau (national, région ou province) × unité × année × classe × sexe |
| silver | `dgess_flux_recalcule` | 6435 | 9 | 1 ligne = ancienne province × transition (annee_depart → annee) × classe × sexe |
| silver | `dgess_region` | 3870 | 9 | 1 ligne = région (13) ou national × année × indicateur × sexe × statut × milieu × classe |
| silver | `esu_fermetures` | 5519 | 15 | 1 ligne = rapport × niveau × unité × ordre d'enseignement × indicateur |
| silver | `forecast_province` | 135 | 8 | 1 ligne = ancienne province × année prévue × sexe × indicateur |
| silver | `insd_education_commune` | 70962 | 13 | 1 ligne = commune × année × indicateur × sexe |
| silver | `insd_education_province` | 17093 | 11 | 1 ligne = ancienne province × année × indicateur × sexe |
| silver | `insd_education_raw` | 112900 | 13 | 1 ligne = entité lue × indicateur × année × sexe |
| silver | `pdi_commune` | 9987 | 8 | 1 ligne = commune 2025 × date de situation |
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
- Lignes : 42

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

Unités administratives : découpage 2025 (17 régions, 47 provinces, 351 communes) et 13 anciennes régions (niveau region13, codes préfixés R13_).

- Grain : 1 ligne = 1 unité administrative
- Source : OCHA/HDX, COD-AB Burkina Faso v03 (2025), CC BY-IGO
- Lignes : 428

| Colonne | Type | Unité | Description |
|---|---|---|---|
| `level` | VARCHAR |  | Niveau administratif : region, province, commune ou region13 (ancienne région) |
| `pcode` | VARCHAR |  | P-code HDX de l'unité administrative |
| `name` | VARCHAR |  | Nom de l'unité administrative |
| `region_pcode` | VARCHAR |  | P-code de la région 2025 parente (vide pour une région) |
| `region_name` | VARCHAR |  | Nom de la région 2025 parente |
| `province_pcode` | VARCHAR |  | P-code de la province 2025 parente (communes seulement) |
| `province_name` | VARCHAR |  | Nom de la province 2025 parente |
| `former_region_name` | VARCHAR |  | Nom de l'ancienne région (13) de rattachement |
| `former_province_name` | VARCHAR |  | Nom de l'ancienne province de rattachement |

## `fct_contexte` (gold (entrepôt))

Contexte connu à la rentrée : écoles primaires fermées, déplacés internes, pauvreté 2019.

- Grain : 1 ligne = ancienne province × année scolaire × indicateur
- Source : INSD, annuaires statistiques régionaux 2024 (chapitre éducation) ; CONASUR / OCHA HDX, situation des personnes déplacées internes par commune (2019 à 2023, Data Pack) ; INSD, profils régionaux de pauvreté
- Lignes : 547

| Colonne | Type | Unité | Description |
|---|---|---|---|
| `province_pcode_old` | VARCHAR |  | P-code HDX de l'ancienne province (45 provinces, découpage avant 2025) ; clé de jointure des séries DGESS |
| `annee` | BIGINT | année | Année de début de l'année scolaire (2024 = 2024/25) ; une session du CEP de l'année Y est rangée en Y-1 |
| `indicator_id` | VARCHAR |  | ecoles_fermees_primaire, pdi_total, pdi_enfants ou incidence_pauvrete |
| `value` | DOUBLE | selon l'indicateur | Valeur de l'indicateur |
| `n_communes` | BIGINT | communes | Nombre de communes agrégées |
| `depuis_region` | BOOLEAN | booléen | Vrai si la valeur vient de la région et non de la province ; toujours faux aujourd'hui (pauvreté : valeurs des provinces seulement) |
| `date_situation` | TIMESTAMP | date | Date de la situation PDI retenue |
| `annee_reference` | BIGINT | année | Année de la mesure : annee pour les séries annuelles, 2019 pour la pauvreté |

## `fct_effectifs` (gold (entrepôt))

Élèves et redoublants par classe ; écoles, salles, groupes pédagogiques et enseignants sur les lignes ENSEMBLE × T.

- Grain : 1 ligne = ancienne province × année scolaire × classe (CP1 à CM2, ENSEMBLE) × sexe
- Source : DGESS/MEBAPLN, annuaires statistiques du primaire 2017/18 à 2024/25 (CNS 521-526, 529, 530)
- Lignes : 8484

| Colonne | Type | Unité | Description |
|---|---|---|---|
| `province_pcode_old` | VARCHAR |  | P-code HDX de l'ancienne province (45 provinces, découpage avant 2025) ; clé de jointure des séries DGESS |
| `annee` | INTEGER | année | Année de début de l'année scolaire (2024 = 2024/25) ; une session du CEP de l'année Y est rangée en Y-1 |
| `classe` | VARCHAR |  | Classe du primaire : CP1, CP2, CE1, CE2, CM1, CM2 (ENSEMBLE si toutes classes) |
| `sexe` | VARCHAR |  | Sexe : G (garçons), F (filles), T (total) |
| `eleves` | BIGINT | élèves | Élèves inscrits |
| `redoublants` | BIGINT | élèves | Élèves redoublants |
| `ecoles` | BIGINT | écoles | Nombre d'écoles |
| `salles` | BIGINT | salles | Nombre de salles de classe |
| `groupes_pedagogiques` | BIGINT | groupes | Nombre de groupes pédagogiques (classes physiques) |
| `enseignants` | BIGINT | enseignants | Nombre d'enseignants |
| `source` | VARCHAR |  | Localisation de la valeur dans le fichier d'origine (fichier:page:ligne ou feuille!cellule) |

## `fct_flux_scolaire` (gold (entrepôt))

Taux de promotion, de redoublement et d'abandon publiés par la DGESS, par ancienne province, année, classe et sexe.

- Grain : 1 ligne = ancienne province × année scolaire × classe × sexe
- Source : DGESS/MEBAPLN, annuaires statistiques du primaire 2017/18 à 2024/25 (CNS 521-526, 529, 530), tableau des taux de promotion, redoublement et abandon
- Lignes : 6480

| Colonne | Type | Unité | Description |
|---|---|---|---|
| `province_pcode_old` | VARCHAR |  | P-code HDX de l'ancienne province (45 provinces, découpage avant 2025) ; clé de jointure des séries DGESS |
| `annee` | INTEGER | année | Année de l'annuaire N (fin de la transition N-1 → N) |
| `annee_debut` | INTEGER | année | Année scolaire de départ de la transition (N-1) |
| `classe` | VARCHAR |  | Classe du primaire : CP1 à CM2 (CM2 : redoublement seulement, pas de promotion ni d'abandon publiés) |
| `sexe` | VARCHAR |  | Sexe : G (garçons), F (filles), T (total) |
| `taux_promotion` | DOUBLE | % | Taux de promotion publié vers la classe supérieure |
| `taux_redoublement` | DOUBLE | % | Taux de redoublement publié |
| `taux_abandon` | DOUBLE | % | Taux d'abandon publié (promotion + redoublement + abandon = 100) ; ramené à 0 quand le calcul par flux est négatif |
| `est_ecrete` | BOOLEAN | booléen | Vrai si le taux d'abandon publié vaut 0 alors que la promotion est connue (valeur probablement écrêtée) |
| `taux_abandon_recalc` | DOUBLE | % | Abandon reconstitué depuis les effectifs (signé) |
| `ratio_effectif` | DOUBLE | ratio | Effectif total de la province en N / en N-1 |
| `source` | VARCHAR |  | Fichier de l'annuaire et localisation (page, ligne) de la valeur |

## `fct_indicator` (gold (entrepôt))

Valeurs des indicateurs par unité administrative 2025 et par année ; lue par l'API et la carte. Les prévisions du modèle y figurent (kind = forecast), par province, région et ancienne région.

- Grain : 1 ligne = unité administrative × année × indicateur × type de valeur
- Source : OCHA/HDX, COD-PS population 2023-2024, CC BY-IGO ; WorldPop R2025A, structures par âge et sexe 100 m, CC BY 4.0 ; INSD, annuaires statistiques régionaux 2024 (chapitre éducation) ; DGESS/MEBAPLN, annuaires statistiques du primaire 2017/18 à 2024/25 (CNS 521-526, 529, 530), tableau des taux de promotion, redoublement et abandon
- Lignes : 29514

| Colonne | Type | Unité | Description |
|---|---|---|---|
| `level` | VARCHAR |  | Niveau administratif : region, province, commune (découpage 2025) ou region13 (ancienne région) |
| `pcode` | VARCHAR |  | P-code HDX de l'unité (découpage 2025), voir dim_unit |
| `year` | BIGINT | année | Année de début de l'année scolaire (indicateurs scolaires) ou année civile (population) |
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

Table de travail du data scientist : cible de l'année t, historique t-1 et t-2, offre scolaire, population, contexte et satellite.

- Grain : 1 ligne = ancienne province × année scolaire (2016 à 2024) × sexe
- Source : DGESS/MEBAPLN, annuaires statistiques du primaire 2017/18 à 2024/25 (CNS 521-526, 529, 530), tableau des taux de promotion, redoublement et abandon ; INSD, annuaires statistiques régionaux 2024 (chapitre éducation) ; CONASUR / OCHA HDX, situation des personnes déplacées internes par commune (2019 à 2023, Data Pack) ; WorldPop R2025A, structures par âge et sexe 100 m, CC BY 4.0 ; Google DeepMind / Earth Engine, Satellite Embedding V1 annuel (AlphaEarth)
- Lignes : 1215

| Colonne | Type | Unité | Description |
|---|---|---|---|
| `province_pcode_old` | VARCHAR |  | Clé : P-code HDX de l'ancienne province (45) |
| `province_nom` | VARCHAR |  | Nom de l'ancienne province |
| `region13_pcode` | VARCHAR |  | P-code de l'ancienne région (13 régions) |
| `region17_pcodes` | VARCHAR |  | Région(s) 2025 de la province (plusieurs pour une province scindée) |
| `est_scindee` | BOOLEAN | booléen | Vrai si la province a été scindée en 2025 (Soum, Tapoa) |
| `annee` | BIGINT | année | Année scolaire t (début) pendant laquelle les élèves abandonnent |
| `sexe` | VARCHAR |  | Sexe : G (garçons), F (filles), T (total) |
| `y_abandon` | DOUBLE | % | Cible : abandon publié du cycle CP1-CM1 pendant l'année t (annuaire t+1), pondéré par les élèves |
| `y_abandon_recalcule` | DOUBLE | % | Même taux reconstitué depuis les effectifs (signé) ; vide si l'effectif de la province varie de plus d'un facteur 2 |
| `abandon_lag1` | DOUBLE | % | Abandon du cycle pendant l'année t-1 |
| `abandon_lag2` | DOUBLE | % | Abandon du cycle pendant l'année t-2 |
| `abandon_recalcule_lag1` | DOUBLE | % | Abandon reconstitué pendant l'année t-1 |
| `redoublement_lag1` | DOUBLE | % | Redoublement du cycle pendant l'année t-1 |
| `part_ecretees_lag1` | DOUBLE | part (0-1) | Part des classes dont l'abandon publié a été ramené à 0 en t-1 |
| `promotion_cm1_lag1` | DOUBLE | % | Taux de promotion du CM1 en t-1 |
| `ratio_effectif_lag1` | DOUBLE | ratio | Effectif de la province en t divisé par celui de t-1 (fermetures ou réouvertures) |
| `eleves` | HUGEINT | élèves | Élèves du primaire à la rentrée de t (du sexe de la ligne) |
| `eleves_par_maitre` | DOUBLE | élèves/enseignant | Élèves par enseignant à la rentrée de t |
| `eleves_par_salle` | DOUBLE | élèves/salle | Élèves par salle de classe à la rentrée de t |
| `ecoles` | BIGINT | écoles | Écoles primaires à la rentrée de t |
| `pop_5_14` | DOUBLE | habitants | Population de 5 à 14 ans de la province pour le sexe de la ligne (COD-PS) |
| `ecoles_fermees` | DOUBLE | écoles | Écoles primaires fermées pour insécurité, année civile t-1 (le chiffre de l'année civile t tombe pendant l'année scolaire t) ; vide = non publié ; écarté des modèles |
| `part_ecoles_fermees` | DOUBLE | % | Écoles fermées / écoles de la province, les deux en t-1 ; écarté des modèles |
| `pdi` | DOUBLE | personnes | Personnes déplacées internes, dernière situation au plus tard le 31 octobre de t |
| `pdi_enfants` | DOUBLE | enfants | Enfants déplacés (définition CONASUR), même date |
| `pdi_pour_1000_enfants_5_14` | DOUBLE | ‰ | Déplacés pour 1 000 enfants de 5 à 14 ans |
| `pauvrete` | DOUBLE | % | Incidence de la pauvreté 2019 (province, sinon région) |
| `ae_pc1` | DOUBLE | sans unité | Composante 1 de l'ACP des embeddings satellite (image de l'année t-1 pour la table de travail) |
| `ae_pc2` | DOUBLE | sans unité | Composante 2 de l'ACP des embeddings satellite (image de l'année t-1 pour la table de travail) |
| `ae_pc3` | DOUBLE | sans unité | Composante 3 de l'ACP des embeddings satellite (image de l'année t-1 pour la table de travail) |
| `ae_pc4` | DOUBLE | sans unité | Composante 4 de l'ACP des embeddings satellite (image de l'année t-1 pour la table de travail) |
| `ae_pc5` | DOUBLE | sans unité | Composante 5 de l'ACP des embeddings satellite (image de l'année t-1 pour la table de travail) |
| `ae_pc6` | DOUBLE | sans unité | Composante 6 de l'ACP des embeddings satellite (image de l'année t-1 pour la table de travail) |
| `ae_pc7` | DOUBLE | sans unité | Composante 7 de l'ACP des embeddings satellite (image de l'année t-1 pour la table de travail) |
| `ae_pc8` | DOUBLE | sans unité | Composante 8 de l'ACP des embeddings satellite (image de l'année t-1 pour la table de travail) |
| `split` | VARCHAR |  | Jeu de données : train (années ≤ 2022), test (2023), predict (2024) |
| `label_disponible` | BOOLEAN | booléen | Vrai si la cible y_abandon est connue |
| `version_table` | VARCHAR |  | Version du contrat de la table (v0, v1...) |

## `mart_abandon_province` (gold (entrepôt))

Abandon et redoublement du cycle CP1-CM1 pendant l'année t, pondérés par les élèves de chaque classe : cible du modèle.

- Grain : 1 ligne = ancienne province × année scolaire (pendant laquelle les élèves abandonnent) × sexe
- Source : DGESS/MEBAPLN, annuaires statistiques du primaire 2017/18 à 2024/25 (CNS 521-526, 529, 530), tableau des taux de promotion, redoublement et abandon
- Lignes : 1080

| Colonne | Type | Unité | Description |
|---|---|---|---|
| `province_pcode_old` | VARCHAR |  | P-code HDX de l'ancienne province (45 provinces, découpage avant 2025) ; clé de jointure des séries DGESS |
| `annee` | INTEGER | année | Année de début de l'année scolaire (2024 = 2024/25) ; une session du CEP de l'année Y est rangée en Y-1 |
| `sexe` | VARCHAR |  | Sexe : G (garçons), F (filles), T (total) |
| `abandon_cycle` | DOUBLE | % | Abandon CP1-CM1 pondéré par les élèves de chaque classe |
| `abandon_cycle_simple` | DOUBLE | % | Abandon CP1-CM1, moyenne simple des classes |
| `redoublement_cycle` | DOUBLE | % | Taux de redoublement du cycle CP1-CM1 : moyenne des 5 classes |
| `abandon_cycle_recalcule` | DOUBLE | % | Abandon reconstitué pondéré (vide si l'effectif varie de plus d'un facteur 2) |
| `part_classes_ecretees` | DOUBLE | proportion 0-1 | Part des 5 classes dont le taux d'abandon publié vaut 0 (écrêté) |
| `promotion_cm1` | DOUBLE | % | Taux de promotion du CM1 vers le CM2 |
| `ratio_effectif` | DOUBLE | ratio | Variation d'effectif de la province sur la transition |
| `methode` | VARCHAR |  | pondere_effectifs ou moyenne_simple (effectifs manquants) |

## `admin_commune` (silver)

Limites des 351 communes 2025.

- Grain : 1 ligne = 1 commune
- Source : OCHA/HDX, COD-AB Burkina Faso v03 (2025), CC BY-IGO
- Lignes : 351

| Colonne | Type | Unité | Description |
|---|---|---|---|
| `level` | VARCHAR |  | Niveau administratif : region, province, commune ou region13 (ancienne région) |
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
| `level` | VARCHAR |  | Niveau administratif : region, province, commune ou region13 (ancienne région) |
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
| `level` | VARCHAR |  | Niveau administratif : region, province, commune ou region13 (ancienne région) |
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

## `alphaearth_province_pca` (silver)

Embeddings satellite résumés par ancienne province : 8 composantes d'une ACP apprise sur les années d'entraînement seulement.

- Grain : 1 ligne = ancienne province × année civile de l'image
- Source : Google DeepMind / Earth Engine, Satellite Embedding V1 annuel (AlphaEarth)
- Lignes : 405

| Colonne | Type | Unité | Description |
|---|---|---|---|
| `province_pcode_old` | VARCHAR |  | P-code HDX de l'ancienne province (45 provinces, découpage avant 2025) ; clé de jointure des séries DGESS |
| `annee` | BIGINT | année | Année civile de l'image satellite |
| `ae_pc1` | DOUBLE | sans unité | Composante 1 de l'ACP des embeddings satellite |
| `ae_pc2` | DOUBLE | sans unité | Composante 2 de l'ACP des embeddings satellite |
| `ae_pc3` | DOUBLE | sans unité | Composante 3 de l'ACP des embeddings satellite |
| `ae_pc4` | DOUBLE | sans unité | Composante 4 de l'ACP des embeddings satellite |
| `ae_pc5` | DOUBLE | sans unité | Composante 5 de l'ACP des embeddings satellite |
| `ae_pc6` | DOUBLE | sans unité | Composante 6 de l'ACP des embeddings satellite |
| `ae_pc7` | DOUBLE | sans unité | Composante 7 de l'ACP des embeddings satellite |
| `ae_pc8` | DOUBLE | sans unité | Composante 8 de l'ACP des embeddings satellite |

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
- Lignes : 10836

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

## `dgess_flux_recalcule` (silver)

Taux de promotion, redoublement et abandon reconstitués à partir des effectifs et redoublants (méthode UNESCO), non écrêtés.

- Grain : 1 ligne = ancienne province × transition (annee_depart → annee) × classe × sexe
- Source : DGESS/MEBAPLN, annuaires statistiques du primaire 2017/18 à 2024/25 (CNS 521-526, 529, 530)
- Lignes : 6435

| Colonne | Type | Unité | Description |
|---|---|---|---|
| `pcode_old` | VARCHAR |  | P-code de l'unité dans l'ancien découpage |
| `annee` | BIGINT | année | Année de fin de la transition (même convention que l'annuaire) |
| `annee_depart` | BIGINT | année | Année de départ de la transition |
| `classe` | VARCHAR |  | Classe du primaire : CP1, CP2, CE1, CE2, CM1, CM2 (ENSEMBLE si toutes classes) |
| `sexe` | VARCHAR |  | Sexe : G (garçons), F (filles), T (total) |
| `taux_promotion_recalc` | DOUBLE | % | Promotion reconstituée |
| `taux_redoublement_recalc` | DOUBLE | % | Redoublement reconstitué |
| `taux_abandon_recalc` | DOUBLE | % | Abandon reconstitué, signé |
| `ratio_effectif` | DOUBLE | ratio | Effectif total de la province à l'arrivée / au départ |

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

## `esu_fermetures` (silver)

Écoles fermées et rouvertes, élèves et enseignants affectés, lus dans les rapports mensuels ESU (texte ou OCR contrôlé).

- Grain : 1 ligne = rapport × niveau × unité × ordre d'enseignement × indicateur
- Source : ST-ESU / MEBAPLN, rapports statistiques mensuels de l'éducation en situation d'urgence (nov. 2021 à fév. 2026, Data Pack)
- Lignes : 5519

| Colonne | Type | Unité | Description |
|---|---|---|---|
| `date_rapport` | TIMESTAMP | date | Date de situation du rapport |
| `annee_scolaire` | BIGINT | année | Année scolaire (début) du rapport |
| `regime` | VARCHAR |  | stock (situation cumulée) ou mois (variation du mois) |
| `level` | VARCHAR |  | national, region, province ou region17 (rapports 2026) |
| `pcode_old` | VARCHAR |  | P-code de l'unité dans l'ancien découpage |
| `pcode_2025` | VARCHAR |  | P-code 2025 (rapports 2026) |
| `region_pcode_old` | VARCHAR |  | Ancienne région de la ligne |
| `ordre_enseignement` | VARCHAR |  | Préscolaire, primaire, post-primaire, secondaire ou total |
| `indicator` | VARCHAR |  | ecoles_fermees, eleves_affectes, enseignants_affectes, ecoles_rouvertes... |
| `value` | DOUBLE | selon l'indicateur | Valeur imprimée |
| `source` | VARCHAR |  | Localisation de la valeur dans le fichier d'origine (fichier:page:ligne ou feuille!cellule) |
| `methode` | VARCHAR |  | texte (PDF lisible) ou OCR (CSV du Data Pack, contrôlé) |
| `origine` | VARCHAR |  | tableau ou phrase du rapport |
| `controle_ok` | BOOLEAN | booléen | Vrai si les sommes (provinces, régions, national, F+G=T) concordent ; vide si rien à comparer |
| `nom_lu` | VARCHAR |  | Libellé tel qu'imprimé |

## `forecast_province` (silver)

Copie en silver de la prévision du modèle (data/gold/forecast_province.parquet), lue par dbt pour fct_indicator.

- Grain : 1 ligne = ancienne province × année prévue × sexe × indicateur
- Source : Modèle de prévision du projet (pipeline/model/entrainement.py)
- Lignes : 135

| Colonne | Type | Unité | Description |
|---|---|---|---|
| `province_pcode_old` | VARCHAR |  | P-code HDX de l'ancienne province (45 provinces, découpage avant 2025) ; clé de jointure des séries DGESS |
| `annee` | BIGINT | année | Année de début de l'année scolaire (2024 = 2024/25) ; une session du CEP de l'année Y est rangée en Y-1 |
| `sexe` | VARCHAR |  | Sexe : G (garçons), F (filles), T (total) |
| `indicator_id` | VARCHAR |  | Identifiant de l'indicateur (voir dim_indicator) |
| `value` | DOUBLE | % | Taux d'abandon prévu |
| `lo` | DOUBLE | % | Borne basse de l'intervalle de prévision à 80 % |
| `hi` | DOUBLE | % | Borne haute de l'intervalle de prévision à 80 % |
| `model` | VARCHAR |  | Nom du modèle retenu |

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

## `pdi_commune` (silver)

Personnes déplacées internes et enfants déplacés par commune d'accueil et date de situation.

- Grain : 1 ligne = commune 2025 × date de situation
- Source : CONASUR / OCHA HDX, situation des personnes déplacées internes par commune (2019 à 2023, Data Pack)
- Lignes : 9987

| Colonne | Type | Unité | Description |
|---|---|---|---|
| `commune_pcode` | VARCHAR |  | P-code de la commune 2025 |
| `commune_pcode_old` | VARCHAR |  | P-code de la commune dans l'ancien découpage |
| `date_situation` | TIMESTAMP | date | Date de la situation CONASUR |
| `pdi_total` | DOUBLE | personnes | Personnes déplacées internes accueillies |
| `pdi_enfants` | DOUBLE | enfants | Enfants déplacés (colonne CONASUR « Total Enfants ») |
| `source` | VARCHAR |  | Localisation de la valeur dans le fichier d'origine (fichier:page:ligne ou feuille!cellule) |
| `source_enfants` | VARCHAR |  | Fichier d'où vient le nombre d'enfants s'il diffère de la source principale |
| `enfants_definition` | VARCHAR |  | Définition des enfants selon CONASUR |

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
