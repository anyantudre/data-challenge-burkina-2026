# 3. La préparation

## 3.1 Trois couches

![Chaîne de données : sources, ingestion Python, couches bronze, silver et gold, transformation dbt, service](../schemas/01_pipeline_donnees.png)

La chaîne suit le schéma EtLT. Python lit et nettoie, dbt transforme en SQL.

- **Bronze** (`data/bronze/`) : les fichiers d'origine, jamais modifiés, avec un manifeste par source (adresse, licence, SHA-256, date). Un fichier déjà présent et inchangé n'est pas retéléchargé.
- **Silver** (`data/silver/`) : un fichier Parquet par tableau source, en format long, dans le découpage d'origine. Chaque ligne garde sa source et sa localisation (page du PDF, ou feuille et cellule). Les tables sont réécrites en entier à chaque exécution.
- **Gold** (`data/warehouse.duckdb`) : l'entrepôt construit par dbt, en schéma en étoile, avec ses tests.

## 3.2 Ce qui a été corrigé, et pourquoi

**Notes cachées.** Le fichier Excel principal et les CSV du Data Pack contiennent des notes adressées aux assistants automatiques, glissées dans des cellules. Ce ne sont pas des données. Elles sont reconnues par empreinte SHA-256, si bien que leur texte n'apparaît nulle part dans le code. Elles sont retirées à l'ingestion, chaque retrait est consigné, et aucune n'a été suivie. Le journal compte 86 retraits : 14 dans l'Excel, 24 dans les CSV des annuaires, 48 dans les CSV des rapports ESU. Un test vérifie qu'aucune ne reste dans les tables ni dans les livrables.

**Journal de nettoyage.** Toute décision est écrite dans `data/silver/journal_nettoyage.csv` : source, localisation, valeur lue, valeur retenue, règle. Il compte 2 531 lignes. Exemples : 120 totaux de l'Excel répétés à l'identique sur une autre feuille, gardés une seule fois ; 7 blocs présents dans les PDF des annuaires et absents des CSV jumeaux, ajoutés ; dans les rapports ESU, une ligne n'est gardée que si une seule lecture des nombres vérifie filles + garçons = total, et aucun chiffre n'est corrigé à la main. La règle est la même partout : une valeur douteuse est écartée et consignée, jamais devinée.

**Lecture des PDF.** Les annuaires de la DGESS sont lus dans les PDF, par position des mots. Les CSV jumeaux du Data Pack servent de contrôle : les 21 696 valeurs présentes dans les deux sont identiques. Les effectifs vérifient filles + garçons = total, et les provinces additionnées égalent les totaux régionaux et national imprimés, sans écart. Un seul écart subsiste avec l'Excel principal : 41 élèves sur 3,2 millions en 2017/18.

**Convention d'année.** En recalculant les flux à partir des effectifs, nous avons établi que l'annuaire de l'année N publie la transition de N-1 vers N : 97,5 % des taux de redoublement recalculés concordent à 0,1 point près avec cette convention, moins de 7 % avec l'autre. Chaque taux est donc rangé sous l'année pendant laquelle les élèves ont quitté l'école.

**Noms harmonisés.** Les noms sont ramenés à une clé sans accents ni casse. Les communes sont rattachées aux codes officiels (P-codes) dans leur ancienne région : table de variantes écrite à la main, puis nom exact, puis nom proche. Les noms de province ne sont jamais rapprochés par approximation, car Bana (commune) ressemble à Banwa (province). Dans les annuaires de l'INSD, les 384 orthographes rencontrées sont toutes rattachées. Dans les fichiers de déplacés, 533 lignes sont rattachées par une orthographe proche dans la même province, et 11 lignes non rattachées sont écartées.

## 3.3 Du découpage d'avant 2025 au découpage 2025

La clé stable de l'entrepôt est l'ancienne province (45). La table `bridge_province_2025` relie chaque ancienne province aux provinces de 2025 :

- **43 provinces inchangées** gardent leurs valeurs ;
- **4 provinces estimées**, issues du Soum et de la Tapoa, reprennent les taux de leur province d'origine. Les comptes (élèves, population) sont répartis selon la part des 5 à 14 ans de WorldPop, par exemple 63 % et 37 % pour le Soum ;
- les **17 régions** de 2025 et les **13 anciennes** sont recalculées à partir des provinces (comptes additionnés, taux pondérés par les élèves), jamais en répartissant un taux régional. Un test vérifie que la population totale est conservée.

## 3.4 Schéma en étoile et tests

L'entrepôt compte 31 modèles dbt (staging, intermédiaires, marts) :

- dimensions : `dim_province` (45), `dim_unit` (17 régions, 47 provinces, 351 communes, 13 anciennes régions), `dim_annee_scolaire`, `dim_indicator` (42 indicateurs), et le pont `bridge_province_2025` ;
- faits : `fct_flux_scolaire` (taux publiés et recalculés, 6 480 lignes), `fct_effectifs`, `fct_contexte`, `fct_region_dgess` ;
- tables servies : `mart_abandon_province` (la cible, 1 080 lignes), `feat_province_annee` (la table de travail) et `fct_indicator` (29 514 lignes lues par l'API, dont 231 prévisions).

`dbt build` exécute 25 tests : clés uniques et non nulles, relations, 45 provinces × 6 classes × 3 sexes pour chaque annuaire, promotion + redoublement + abandon = 100 (à 0,3 près), effectifs des provinces égaux au total national de l'Excel, population conservée, 17, 47 et 351 unités, plages de valeurs, absence de fuite. 386 tests Python complètent ces contrôles : lecteurs de fichiers, noms, API, modèle, assistant, anonymat.

## 3.5 Table de travail et contrôle des fuites

`feat_province_annee` a une ligne par ancienne province, année et sexe : 1 215 lignes, dont 945 d'apprentissage (2016 à 2022), 135 de test (2023) et 135 à prévoir (2024). Le modèle lit le rôle de chaque ligne dans la colonne `split`, jamais dans son code.

Une variable n'entre que si elle est connue à la rentrée de l'année t :

- l'historique d'abandon est pris en t-1 et t-2 ; un test dbt vérifie que l'abandon en t-1 est bien celui de l'année précédente, et que l'année à prévoir n'a pas de cible ;
- les déplacés sont pris à la dernière situation publiée avant la rentrée, les images satellite de l'année civile t-1 ;
- l'ACP des images satellite est apprise sur les seules années d'apprentissage ;
- avant chaque entraînement, le modèle vérifie la table : années d'apprentissage avant celles du test, test avant prévision, aucune cible sur les lignes à prévoir, et les colonnes de la même année que la cible exclues des variables.

<!-- SOURCES DES CHIFFRES
- EtLT, couches, manifeste, réécriture complète, pas de retéléchargement si même SHA-256 : docs/strategie_etl.md, section 2 ; README.md, Architecture globale ; pipeline/common/bronze.py.
- Notes cachées par empreinte SHA-256, retirées et consignées : pipeline/common/empreintes.py (en-tête, NOTE_START, MARKERS, strip_note) ; README.md, Qualité des données.
- 86 retraits (14 / 24 / 48) : data/silver/journal_nettoyage.csv, regle = « note cachée retirée », par source (dgess_excel 14, dgess_flux_csv 24, esu 48).
- Test d'absence de notes : tests/test_anonymat.py ; scripts/export_serving.py (contrôle du paquet de service) ; docs/strategie_etl.md, section 4.
- 2 531 lignes du journal : data/silver/journal_nettoyage.csv. 120 totaux répétés : regle « total répété sur une autre feuille, identique : copie ignorée » (dgess_excel). 7 blocs : source dgess_flux_pdf, regle « bloc présent dans le PDF mais pas dans le CSV ». Règle ESU F + G = T : docs/sources/contexte.md, Méthode ; journal, source esu.
- 21 696 valeurs identiques, sommes sans écart, +41 en 2017 (3 206 060 contre 3 206 019) : docs/sources/dgess_annuaires.md, Checks and results.
- 97,5 % contre 6,9 % (redoublement, à 0,1 point) : docs/sources/dgess_annuaires.md, Meaning of the published rates.
- Clé sans accents : pipeline/common/clean.py, ascii_key. Variantes, exact, proche, provinces jamais approchées, Bana / Banwa, 384 sur 384 : docs/sources/insd_annuaires.md, Name matching ; data/silver/insd_education_parse_log.json, report.commune_names = 384, commune_names_matched = 384.
- 533 et 11 : journal_nettoyage.csv, source pdi, regles « commune rattachée par orthographe proche (même province) » et « commune non rattachée, ligne ignorée ».
- 43 inchangées, 4 estimées : bridge_province_2025 (47 lignes, 4 poids différents de 1) ; dim_province.est_scindee (Soum, Tapoa) ; dbt/models/marts/fct_indicator.sql. Poids du Soum 0,6279 et 0,3721 (BF5901, BF5902) : bridge_province_2025.poids. Régions recalculées : docs/strategie_etl.md, section 3 ; test population_is_conserved.
- 31 modèles, 25 tests, 1 seed : dbt/target/run_results.json du dernier dbt build (16 nov. 2026) ; dbt/target/manifest.json (25 nœuds de type test). Liste des tests singuliers : dbt/tests/*.sql (flux_complete 45 × 6 × 3, flux_sums_to_100 ± 0,3, effectifs_sum_to_national, population_is_conserved, unit_counts, indicator_ranges, feat_no_label_leak, feat_grain_unique, alphaearth_complete) ; tests génériques : dbt/models/schema.yml.
- Comptes de lignes : data/warehouse.duckdb en lecture seule : dim_province 45, dim_indicator 42, fct_flux_scolaire 6 480, mart_abandon_province 1 080, feat_province_annee 1 215 (train 945, test 135, predict 135), fct_indicator 29 514 dont kind = forecast 231.
- 386 tests Python : python -m pytest --collect-only -q tests (386 tests collected).
- Variables connues à la rentrée, retards t-1 et t-2, déplacés « as-of », satellite t-1 : dbt/models/marts/feat_province_annee.sql. Test de fuite : dbt/tests/feat_no_label_leak.sql. ACP sur les années d'apprentissage : pipeline/features/alphaearth_pca.py (docstring). Contrôles avant entraînement : pipeline/model/contrat.py (LEAKS, ordre des splits, cible vide sur predict).
-->
