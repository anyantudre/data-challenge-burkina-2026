<div class="titre">
<p class="defi">Data Challenge Burkina 2026, Défi 1</p>
<h1 class="nom">Karen-biiga</h1>
<p class="sous-titre">Atlas du risque de décrochage scolaire au Burkina Faso</p>
<p class="question">Où le risque de décrochage est-il le plus fort, et comment l'anticiper ?</p>
<p class="lien">https://atlas-decrochage.onrender.com</p>
</div>


# 1. Le défi

## La question

Défi 1 du Data Challenge Burkina 2026 : « Où le risque de décrochage est-il le plus fort, par région, et comment l'anticiper ? »

Nous y répondons au niveau le plus fin que les données publiques permettent : la province. Une moyenne régionale cache de grands écarts. Dans une même région, une province peut être très touchée et sa voisine beaucoup moins.

## L'enjeu

Au Burkina Faso, les fermetures d'écoles liées à l'insécurité ont fait bondir l'abandon dans certaines provinces. Ces fermetures sont comptées comme abandons dans les annuaires. Les moyens pour agir (visites, appui aux écoles, accueil des élèves déplacés) sont limités. Il faut donc savoir où les envoyer en premier, et le savoir à la rentrée, avant que l'année ne soit perdue.

Or le taux d'abandon d'une année n'est publié qu'un an plus tard, dans l'annuaire suivant de la DGESS. Au moment de décider, on ne connaît que le passé. D'où le besoin d'une prévision, avec son incertitude.

## Ce que nous mesurons

Le taux d'abandon publié par la DGESS (annuaires statistiques du primaire), sur le cycle CP1 à CM1, par province, par année scolaire et par sexe (filles, garçons, ensemble). La partie 4 détaille la cible et la convention d'année.

## Ce que l'équipe livre

1. **Un atlas en ligne.** Une carte des provinces et des régions, dans le découpage d'avant 2025 (13 régions) et dans celui de 2025 (17 régions, 47 provinces). Elle montre les taux observés, la prévision avec son intervalle, le rang de chaque province et sa classe de risque. L'interface existe en français et en mooré (traduction automatique, signalée par un bandeau). Lien : https://atlas-decrochage.onrender.com.
2. **Une prévision par province** pour l'année scolaire 2024/25, la première année dont le taux n'est pas encore publié. Chaque prévision a un intervalle à 80 %. La méthode et sa fiabilité sont décrites en parties 4 et 5.
3. **Des fiches par province**, imprimables, qui résument la situation et la prévision en langage simple, avec une version audio en mooré pour les lecteurs qui ne lisent pas le français.

La partie 6 dit où le risque est le plus fort et comment utiliser ces outils pour l'anticiper.

<!-- SOURCES DES CHIFFRES
- "Défi 1", libellé exact de la question : Document du challenge (PDF des organisateurs, hors dépôt), présentation des défis.
- Fermetures d'écoles qui font bondir l'abandon : data/gold/livraison_v3/LISEZ-MOI.txt, "Points d'attention" (plus de 50 % dans certaines provinces en 2021/22).
- "13 régions" (ancien découpage) : data/gold/livraison_v3/LISEZ-MOI.txt (fct_region_dgess : 13 régions).
- "17 régions, 47 provinces" (découpage 2025) : dbt/models/marts/fct_indicator.sql (passage au découpage 2025) ; docs/sources_donnees.md (HDX COD-AB v03 : 17 régions, 47 provinces).
- "CP1 à CM1" : data/gold/livraison_v3/LISEZ-MOI.txt (y_abandon) ; data/gold/livraison_v3/dim_indicator, ligne abandon_primaire, colonne label.
- "2024/25" année prévue : data/gold/modele_evaluation.json, clé annee_prevision = [2024] ; convention 2024 = 2024/25 : docs/dictionnaire_donnees.md, ligne 5.
- "intervalle à 80 %" : data/gold/modele_evaluation.json, clé intervalle_prevision.niveau = 0.8.
- Taux publié un an plus tard (annuaire t+1) : data/gold/livraison_v3/LISEZ-MOI.txt, "CONVENTION D'ANNÉE".
- Fermetures comptées comme abandons : data/gold/livraison_v3/LISEZ-MOI.txt, "Points d'attention".
- Adresse de l'atlas : render.yaml, CORS_ORIGINS (site statique atlas-decrochage). Interface en mooré par traduction automatique, bandeau : README.md, Fonctionnalités ; web/src/messages/mos/.
- Fiches audio en mooré, bascule 13/17 régions : pipeline/fiches/audio_moore.py ; niveau region13 de l'API (docs/api-contract.md).
-->

# 2. Les données

## 2.1 Sources utilisées

Nous partons des fichiers remis par les organisateurs (fichier principal et Data Pack). Une source extérieure n'est ajoutée que si elle est publique, sous licence ouverte et utile à une question précise. Chaque fichier lu est copié tel quel dans la couche bronze, avec son adresse d'origine, sa licence et son empreinte SHA-256.

| Source | Producteur, publication | Années | Maille | Licence indiquée | Usage dans la solution |
|---|---|---|---|---|---|
| Fichier principal du challenge (Excel) | DGESS (MEBAPLN), *Données statistiques préscolaire et primaire 2016-2025*, remis le 9 nov. 2026 | 2015/16 à 2024/25 | 13 anciennes régions, national | non précisée ; usage réservé au concours | contrôle des totaux régionaux, indicateurs régionaux de l'atlas |
| Annuaires statistiques du primaire (PDF, Data Pack) | DGESS (MEBAPLN), CNS 521 à 526, 529 et 530 | annuaires 2017/18 à 2024/25, soit les abandons de 2016/17 à 2023/24 | 45 provinces × classe × sexe | usage réservé au concours | **cible du modèle** (taux d'abandon), effectifs, enseignants, salles, écoles |
| Annuaires statistiques régionaux 2024 (PDF) | INSD, directions régionales, mai 2026 | 2013/14 à 2023/24 | commune, province | non précisée par le producteur | indicateurs par commune et par province de l'atlas (effectifs, TBS, achèvement, CEP) |
| Limites administratives COD-AB v03 | OCHA, via HDX, valide depuis le 1er août 2025 | 2025 | 17 régions, 47 provinces, 351 communes | CC BY-IGO | carte, passage entre ancien et nouveau découpage |
| Population COD-PS | OCHA, via HDX | 2023, 2024 | 45 anciennes provinces × sexe × âge | CC BY-IGO | population de 5 à 14 ans par province |
| Structures par âge et sexe R2025A, 100 m | WorldPop, Université de Southampton | 2020 à 2026 | commune | CC BY 4.0 | population de 5 à 14 ans par commune, poids de répartition vers 2025 |
| Plongements satellitaires annuels (AlphaEarth) | Google et Google DeepMind, catalogue Earth Engine | 2017 à 2025 | commune | CC BY 4.0 | 8 variables du modèle (composantes principales) |
| Personnes déplacées internes (Data Pack) | CONASUR, via HDX | 46 situations, janv. 2019 à mars 2023 | commune, servie par province | usage réservé au concours | variable de contexte |
| Profils régionaux de pauvreté (Data Pack) | INSD | 2019 | 34 provinces | usage réservé au concours | variable de contexte |

Deux sources sont lues et nettoyées sans entrer dans l'entrepôt : les rapports mensuels de l'éducation en situation d'urgence (ST-ESU, nov. 2021 à févr. 2026) et l'EDS 2021. Les écoles fermées viennent des annuaires de l'INSD, qui citent ces rapports. ACLED a été écarté pour sa licence, qui restreint l'usage en apprentissage automatique et interdit la redistribution.

La fiche de chaque source (`docs/sources/`) donne l'adresse exacte, le mode d'extraction et les contrôles.

## 2.2 Limites

- **Huit années observées.** Les taux d'abandon par province couvrent 2016/17 à 2023/24. L'abandon d'une année n'est publié que dans l'annuaire de l'année suivante : aucune valeur n'existe encore pour 2024/25, l'année que nous prévoyons.
- **Deux découpages.** Toutes les séries publiées sont dans l'ancien découpage (45 provinces, 13 régions). La carte suit celui de 2025 (47 provinces, 17 régions). Les Soum et Tapoa ont été scindés en deux : leurs quatre nouvelles provinces n'ont pas de série propre et reprennent la valeur de la province d'origine, avec la mention « estimée ».
- **Le taux publié suit la convention du producteur.** Quand le calcul par flux donne un taux négatif, la DGESS publie 0. C'est le cas de 764 valeurs sur 5 400 (classes CP1 à CM1, 14 %). Les fermetures d'écoles pour insécurité sont comptées comme abandons. Nous gardons ces conventions et calculons à côté un taux recalculé, signé, pour contrôle.
- **Valeurs non retenues par les contrôles de cohérence.** Dans les annuaires de l'INSD, environ 3 100 valeurs figurent deux fois avec des chiffres différents, souvent à cause d'une année d'en-tête répétée. Nous les laissons de côté plutôt que de choisir. Sur 8 901 comparaisons entre la somme des communes et le total imprimé de la province, 552 dépassent 2 % d'écart : elles sont listées dans le journal de lecture, sans correction.
- **Contexte incomplet.** Les déplacés s'arrêtent à la situation de mars 2023, la pauvreté n'a qu'une date (2019) et couvre 34 provinces sur 45. Les écoles fermées sont publiées par année civile, sans date de mesure confirmée : elles restent hors des modèles (partie 4.8).
- **Populations estimées.** COD-PS et WorldPop sont des projections et des modèles, pas des recensements. Les deux concordent à 1,5 % près au niveau national pour les 5 à 14 ans, mais ne voient sans doute pas les déplacements récents.

<!-- SOURCES DES CHIFFRES
- Règle de choix des sources, sources lues non utilisées, ACLED écarté : docs/sources_donnees.md, sections 1 et 3.
- Bronze, adresse, licence, SHA-256 : pipeline/common/bronze.py et pipeline/common/clean.py (register_local, champ licence et sha256 du manifest.json) ; docs/strategie_etl.md, section 2.
- Fichier principal, 9 nov. 2026, 2015/16 à 2024/25, 13 régions, licence non précisée : docs/sources/dgess_excel.md ; data/warehouse.duckdb, fct_region_dgess, annee min 2015 max 2024.
- Annuaires CNS 521 à 530, années 2017/18 à 2024/25, licence usage réservé au concours : docs/sources/dgess_annuaires.md (en-tête et tableau CNS). Abandons 2016/17 à 2023/24 : mart_abandon_province, annee min 2016 max 2023, 1 080 lignes = 45 × 8 × 3.
- INSD, mai 2026, 2013/14 à 2023/24, licence non précisée : docs/sources/insd_annuaires.md ; README.md, tableau Sources intégrées.
- COD-AB v03, 1er août 2025, CC BY-IGO, 17 / 47 / 351 : docs/sources/hdx_codab.md ; dim_unit (region 17, province 47, commune 351, region13 13).
- COD-PS 2023 et 2024, CC BY-IGO : docs/sources/hdx_codps.md.
- WorldPop R2025A, 2020 à 2026, CC BY 4.0 : docs/sources/worldpop.md ; poids du pont : bridge_province_2025 (47 lignes, 4 poids différents de 1).
- AlphaEarth, Google et Google DeepMind, CC BY 4.0, 2017 à 2025 : docs/sources/alphaearth.md ; 8 composantes : pipeline/model/contrat.py, FEATURES["satellite"].
- PDI : data/silver/pdi_commune.parquet, date_situation min 2019-01-27, max 2023-03-31, 46 dates distinctes ; licence « Usage réservé au concours » : docs/sources/contexte.md (register_local).
- Pauvreté : fct_contexte, indicator_id = incidence_pauvrete, 34 provinces, annee 2019.
- 764 valeurs publiées à 0 sur 5 400 : fct_flux_scolaire, classe <> 'CM2', taux_abandon = 0 (requête en lecture seule sur data/warehouse.duckdb).
- Taux recalculé signé : docs/strategie_etl.md, décision 1 ; pipeline/ingest/dgess_flux_recalcule.py.
- Environ 3 100 valeurs en double non concordantes, 552 sur 8 901 contrôles à 2 % : docs/sources/insd_annuaires.md, Quality rules ; data/silver/insd_education_parse_log.json, report.sum_checks = 8901, sum_checks_failed = 552.
- Déplacés jusqu'en mars 2023, pauvreté 2019 : docs/strategie_etl.md, section 3 (fct_contexte).
- Écart WorldPop / COD-PS de 1,5 % au plus : docs/sources_donnees.md, source 12 ; docs/sources/worldpop.md (ratios 1.002 et 0.987).
-->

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

# 4. Méthode

## 4.1 La cible

Nous prévoyons le **taux d'abandon publié par la DGESS** dans les annuaires statistiques du primaire, sur le **cycle CP1 à CM1**. Le CM2 n'entre pas dans le calcul : l'annuaire ne publie pas d'abandon pour cette classe. Pour chaque province, année et sexe, les taux des cinq classes sont combinés en une moyenne pondérée par les élèves de chaque classe à la rentrée. Quand les effectifs manquent, on prend la moyenne simple (3 lignes sur 135 en 2022, aucune les autres années).

**Convention d'année.** `annee` est l'année de début de l'année scolaire : 2024 veut dire 2024/25. C'est l'année **pendant** laquelle les élèves abandonnent. Le taux de l'année t est publié dans l'annuaire de l'année t+1. Le taux de 2024/25 n'est donc pas encore connu : c'est l'année à prévoir.

Deux particularités du taux publié, à garder en tête :
- les fermetures d'écoles pour insécurité sont comptées comme abandons ;
- un taux qui serait négatif (plus d'élèves entrés que sortis) est publié à 0.

## 4.2 Le découpage géographique

Les taux observés n'existent que dans le découpage des annuaires : **45 anciennes provinces**, 13 régions. Le modèle apprend et prévoit donc dans ce découpage.

Le pipeline place ensuite les prévisions sur les **47 provinces de 2025** :
- les 43 provinces inchangées gardent leur valeur ;
- les 4 provinces issues du Soum et de la Tapoa reprennent la prévision et l'intervalle de la province d'origine, et sont marquées « estimées » ;
- les 17 régions de 2025 et les 13 anciennes régions sont recalculées à partir des provinces, pondérées par les élèves, sans intervalle.

## 4.3 Le protocole : choisir sans regarder le test

![Science des données : exploration, six modèles comparés par backtest, test sur 2023/24, prévision 2024/25 et son intervalle](../schemas/03_science_donnees.png)

La table de travail est découpée dans le temps :

| Rôle | Années (début de l'année scolaire) |
|---|---|
| Apprentissage | 2016 à 2022 |
| Backtest de sélection (dans l'apprentissage) | 2020, 2021, 2022 |
| Test, gardé de côté | 2023 (2023/24) |
| Prévision | 2024 (2024/25) |

1. **Sélection par backtest glissant.** Pour chaque année y du backtest, chaque modèle apprend sur les années avant y et prévoit y. On garde au moins deux années pour apprendre. L'erreur absolue moyenne (MAE, en points de pourcentage) sur les trois années désigne le modèle retenu.
2. **Fiabilité sur l'année de test.** Chaque modèle apprend sur 2016 à 2022 et prévoit 2023. Ce score est rapporté en partie 5. Il ne sert pas à choisir.
3. **Prévision.** Le modèle retenu réapprend sur 2016 à 2023 et prévoit 2024.

Mesures rapportées : MAE, RMSE (pénalise les grosses erreurs), biais (positif quand le modèle surestime), corrélation de rang de Spearman (l'ordre des provinces est-il retrouvé ?) et **rappel du top 10** (combien des 10 provinces les plus touchées le modèle place aussi dans ses 10 premières).

## 4.4 Les six modèles comparés

| Modèle | Ce qu'il fait |
|---|---|
| `persistance` | Reprend le dernier taux connu de la province (année t-1). Sans valeur, prend la moyenne de la province. |
| `moyenne_province` | Moyenne des taux passés de la province, pour le même sexe. |
| `mediane_province` | Médiane des taux passés de la province, pour le même sexe. |
| `ridge` | Régression linéaire pénalisée. Entrées : le sexe et 24 variables (liste ci-dessous). Valeurs manquantes remplacées par la médiane, avec un indicateur de manque. |
| `gbm` | Gradient boosting d'arbres sur les mêmes entrées ; il gère lui-même les valeurs manquantes. |
| `gbm_robuste` | Même gradient boosting, avec une perte en erreur absolue : les années de choc pèsent moins dans l'apprentissage. |

Les 24 variables, toutes connues à la rentrée de l'année t :
- historique : abandon en t-1 et en t-2 ; en t-1, abandon recalculé depuis les effectifs, redoublement, part des classes dont l'abandon est publié à 0, promotion du CM1, rapport des effectifs entre t et t-1 ;
- offre scolaire : élèves, élèves par maître, élèves par salle, écoles, population de 5 à 14 ans ;
- contexte : déplacés internes, dont enfants, déplacés pour 1 000 enfants de 5 à 14 ans, pauvreté ;
- satellite : 8 composantes (ae_pc1 à ae_pc8) des images de l'année civile t-1.

Les trois premiers modèles sont des références : un modèle plus riche ne vaut la peine que s'il les bat. Les prévisions sont ramenées entre 0 et 100 %.

## 4.5 Résultat assumé : la médiane l'emporte

Le modèle retenu est **`mediane_province`** : MAE de backtest de 12,73 points, la plus faible des six. Les modèles riches font moins bien (ridge 16,20, gbm 17,81, gbm_robuste 15,30). Nous l'expliquons ainsi :

- **Peu de données.** 45 provinces et sept années d'apprentissage. C'est trop peu pour qu'un modèle à 24 variables apprenne des liens stables.
- **Des chocs.** Des taux de plus de 50 % existent dès 2017/18 (3 provinces). Ils culminent en 2020/21 (5 provinces) et 2021/22 (9 provinces, jusqu'à 100 %), avec les fermetures d'écoles. Les régressions apprennent ces niveaux extrêmes et surestiment ensuite. La persistance les recopie l'année suivante.
- **La médiane résiste aux extrêmes.** Une ou deux années de choc ne la déplacent presque pas. Elle garde le niveau habituel de la province, qui classe mieux les années suivantes.

Avec des séries courtes et heurtées, une référence robuste est souvent la meilleure prévision. Nous l'assumons.

## 4.6 L'intervalle de prévision

Chaque prévision a un **intervalle à 80 %**, tiré des erreurs du modèle retenu sur le backtest glissant. On prend les quantiles 10 % et 90 % de l'erreur, mesurée sur l'échelle log(1 + taux), puis on les applique à la prévision. L'intervalle s'élargit ainsi avec le taux prévu. Les bornes restent entre 0 et 100 %.

La règle est fixée une fois : les trois années de backtest les plus récentes. Elle est appliquée deux fois, sans réglage :
- pour juger l'intervalle sur le test, on calibre sur 2020 à 2022, puis on mesure la couverture sur 2023 ;
- pour la prévision 2024, on applique la même règle au moment de prévoir, donc sur 2021 à 2023.

Pourquoi cette discipline ? Si l'on essayait plusieurs façons de construire l'intervalle et qu'on gardait celle qui couvre le mieux l'année de test, la couverture annoncée serait trop belle : elle aurait été choisie pour réussir ce test précis. Elle ne dirait plus rien d'une année nouvelle. C'est pourquoi, lors de la mise au point, une variante calibrée sur la seule dernière année a été écartée : elle avait été choisie après avoir vu l'année de test. L'intervalle retenu est calibré en glissant sur les années de backtest.

Limite : la même paire de quantiles vaut pour toutes les provinces.

## 4.7 Les classes de risque

L'atlas range chaque prévision selon le taux prévu, arrondi à une décimale comme il est affiché : **faible** sous 5 %, **modéré** de 5 à moins de 10 %, **élevé** de 10 à moins de 20 %, **très élevé** à 20 % et plus. Ces seuils sont des repères de lecture fixés avec le modèle, pas appris sur les données.

## 4.8 Les variables écartées

- **Écoles fermées** (`ecoles_fermees`, `part_ecoles_fermees`) : écartées de tous les modèles. L'INSD les publie par année civile. La table de travail les joint déjà avec l'année civile précédente (t-1), seule connue à la rentrée, mais la date exacte de mesure de ces chiffres n'est pas confirmée : la variable reste donc hors des modèles. Le détail est dans le dictionnaire de données (`docs/dictionnaire_donnees.md`, table `feat_province_annee`, ligne `ecoles_fermees`).
- **Variables vides au test ou à la prévision** : aucune dans la table utilisée. Une variable vide au moment de prévoir serait retirée : le modèle ne verrait que des valeurs imputées.
- **Modèle retenu** : `mediane_province` ne lit aucune variable de contexte, seulement l'historique d'abandon de la province.

<!-- SOURCES DES CHIFFRES
- Cible CP1 à CM1, pondérée par les élèves : data/gold/livraison_v3/LISEZ-MOI.txt (y_abandon) ; data/gold/livraison_v3/dim_indicator, ligne abandon_primaire, colonne description ; docs/dictionnaire_donnees.md, feat_province_annee, colonne y_abandon.
- CM2 sans abandon publié : docs/dictionnaire_donnees.md, fct_flux_scolaire, colonne classe.
- "3 lignes sur 135 en 2022" en moyenne simple : data/gold/livraison_v3/mart_abandon_province, colonne methode = moyenne_simple, comptée par annee (2022 : 3 ; autres années : 0 ; 135 lignes par année).
- Convention annee = année de début, 2024 = 2024/25 : docs/dictionnaire_donnees.md, ligne 5 ; pipeline/model/contrat.py (colonne annee du contrat) ; année pendant laquelle les élèves abandonnent, publiée en t+1 : data/gold/livraison_v3/LISEZ-MOI.txt et pipeline/model/contrat.py (docstring).
- Taux qui serait négatif publié à 0, fermetures comptées comme abandons : data/gold/livraison_v3/LISEZ-MOI.txt, "Points d'attention" ; docs/dictionnaire_donnees.md, fct_flux_scolaire, colonne taux_abandon.
- 45 anciennes provinces, 13 régions : data/gold/livraison_v3/LISEZ-MOI.txt ; data/gold/livraison_v3/dim_province (45 lignes).
- 47 provinces 2025, 43 inchangées, 4 issues du Soum et de la Tapoa, 17 et 13 régions pondérées par les élèves sans intervalle : dbt/models/marts/fct_indicator.sql (passage au découpage 2025).
- Apprentissage 2016 à 2022, test 2023, prévision 2024 : data/gold/livraison_v3/feat_province_annee, colonne split (min/max de annee par split) ; data/gold/livraison_v3/LISEZ-MOI.txt ; modele_evaluation.json, clés annee_test = [2023], annee_prevision = [2024].
- Backtest 2020, 2021, 2022 : data/gold/modele_evaluation.json, clé annees_backtest.
- "au moins deux années pour apprendre" : pipeline/model/entrainement.py, fonction _origines.
- Définitions des mesures, rappel du top 10 : pipeline/model/evaluation.py (metriques, rappel_top_k).
- Six modèles, repli sur la moyenne, perte absolue, bornage 0 à 100 % : pipeline/model/modeles.py (CANDIDATS, _clip).
- "24 variables" et leur liste : pipeline/model/contrat.py, FEATURES et available_features() appliqué aux lignes split = train de data/gold/livraison_v3/feat_province_annee.parquet : abandon_lag1, abandon_lag2, abandon_recalcule_lag1, redoublement_lag1, part_ecretees_lag1, promotion_cm1_lag1, ratio_effectif_lag1 ; eleves, eleves_par_maitre, eleves_par_salle, ecoles, pop_5_14 ; pdi, pdi_enfants, pdi_pour_1000_enfants_5_14, pauvrete ; ae_pc1 à ae_pc8. Libellés : docs/dictionnaire_donnees.md, table feat_province_annee.
- Sexe en entrée (one-hot G, F, T), imputation médiane avec indicateur pour ridge, valeurs manquantes natives pour gbm : pipeline/model/modeles.py, classe Regression.
- Satellite de l'année civile t-1 : data/gold/livraison_v3/LISEZ-MOI.txt (Satellite) ; docs/dictionnaire_donnees.md (ae_pc1 à ae_pc8).
- "8 composantes d'images satellite" : pipeline/model/contrat.py, FEATURES["satellite"] ; LISEZ-MOI.txt (ae_pc1 à ae_pc8).
- Modèle retenu mediane_province : modele_evaluation.json, clé modele_retenu.
- MAE de backtest 12,73 / 16,20 / 17,81 / 15,30 : modele_evaluation.json, clé selection_mae_backtest (mediane_province 12.734, ridge 16.201, gbm 17.814, gbm_robuste 15.303).
- "sept années d'apprentissage" : split train = 2016 à 2022 (feat_province_annee, colonne split).
- Taux de plus de 50 % : data/gold/livraison_v3/feat_province_annee, colonne y_abandon, sexe = "T", nombre de provinces avec y_abandon > 50 par annee : 2017 : 3 ; 2020 : 5 ; 2021 : 9 (aussi 1 en 2018 et 1 en 2019) ; maximum de 2021 = 100.0 (Komandjari). Lien avec les fermetures : LISEZ-MOI.txt, "Points d'attention" ; pipeline/model/modeles.py, docstring de MedianeProvince.
- Intervalle 80 %, quantiles 10 % et 90 %, échelle log1p, bornes 0 à 100 : modele_evaluation.json, clés intervalle.niveau = 0.8, intervalle.echelle = "log1p" ; pipeline/model/entrainement.py (_quantiles_residus, _bornes).
- Calibration 2020 à 2022 pour le test, 2021 à 2023 pour la prévision : modele_evaluation.json, clés intervalle.annees_calibration et intervalle_prevision.annees_calibration.
- Variante calibrée sur la seule dernière année, écartée lors de la mise au point (PR n°1) : fait communiqué par l'équipe, phrase sans chiffre.
- "trois années de backtest les plus récentes" : pipeline/model/entrainement.py, run(n_backtest=3) et _origines.
- Seuils 5 / 10 / 20, arrondi à une décimale : api/main.py, RISK_CLASSES, RISK_TOP, _round1, _risk.
- Variables écartées : modele_evaluation.json, clé variables_ecartees (vides_au_test_ou_a_la_prevision = [], date_a_confirmer = [ecoles_fermees, part_ecoles_fermees]) ; pipeline/model/contrat.py, A_CONFIRMER.
- Modèle retenu sans variable : modele_evaluation.json, clé variables = [].
-->

# 5. Résultats

Taux à une décimale, arrondis comme dans l'atlas ; erreurs des modèles à deux décimales, en points de pourcentage.

La solution est un atlas en ligne (https://atlas-decrochage.onrender.com) servi par une API qui lit l'entrepôt en lecture seule. La partie 5.4 en montre les écrans.

![Architecture globale : des sources à l'entrepôt, au modèle, à l'API et à l'atlas](../schemas/04_architecture_globale.png)

## 5.1 Comparaison des six modèles

La MAE de backtest, qui a servi au choix, porte sur les filles, les garçons et l'ensemble, pour 2020/21 à 2022/23. Les colonnes de test portent sur l'ensemble seul, pour l'année 2023/24 gardée de côté (45 anciennes provinces).

| Modèle | MAE backtest | MAE test | RMSE test | Biais test | Spearman test | Top 10 retrouvé |
|---|---|---|---|---|---|---|
| persistance | 16,54 | 6,60 | 10,14 | -1,50 | -0,05 | 2 sur 10 |
| moyenne_province | 12,93 | 5,82 | 8,39 | +4,70 | 0,44 | 9 sur 10 |
| **mediane_province (retenu)** | **12,73** | **4,12** | **6,79** | **+1,80** | **0,57** | **7 sur 10** |
| ridge | 16,20 | 13,05 | 19,10 | +7,93 | 0,00 | 4 sur 10 |
| gbm | 17,81 | 12,21 | 15,86 | +9,19 | 0,04 | 3 sur 10 |
| gbm_robuste | 15,30 | 9,84 | 13,45 | +7,59 | 0,24 | 3 sur 10 |

![Erreur de backtest et erreur sur l'année de test 2023/24 des six modèles](figures/fig_modeles.png)

- Le modèle choisi sans regarder le test est aussi le meilleur sur le test, pour l'erreur (MAE, RMSE) et pour l'ordre des provinces (Spearman).
- La moyenne de la province retrouve un peu mieux le top 10 (9 sur 10), mais elle surestime davantage (+4,70 points).
- La persistance ne classe pas les provinces (Spearman proche de 0) : elle reporte les chocs d'une année sur l'autre.
- Les trois régressions surestiment nettement (+7,59 à +9,19 points) et ne retrouvent presque pas l'ordre (partie 4.5).
- Tous les modèles se trompent moins sur 2023/24 que sur le backtest, dont les années comptent les chocs de fermetures d'écoles.

Pour le modèle retenu, l'erreur est proche chez les filles (MAE 3,96, top 10 retrouvé 8 sur 10) et chez les garçons (MAE 4,32, 6 sur 10). Pondérée par les élèves, elle tombe à 2,23 points : le modèle se trompe moins dans les grandes provinces.

## 5.2 Erreur par province sur l'année de test

Avec le modèle retenu (ensemble), la moitié des provinces ont une erreur de moins de 2 points, et 33 sur 45 de moins de 5 points. Le modèle surestime dans 28 provinces.

**La Yagha porte la plus grosse erreur** : 47,1 % prévus pour 22,8 % observés, soit +24,3 points. Sa médiane de 2016/17 à 2022/23 est tirée vers le haut par trois années au-dessus de 50 % (53,7 % en 2018/19, 71,0 % en 2019/20, 62,1 % en 2021/22). En 2023/24, le taux redescend : c'est une sortie de crise que la médiane ne voit pas.

Le même schéma vaut pour Kossin (+20,4 points), Koulpélogo (+14,9) et Bam (+14,4). À l'inverse, quand une crise s'aggrave, la médiane réagit lentement et sous-estime : Tapoa (-10,9), Loroum (-10,6), Kénédougou (-10,1). Sur le top 10 observé, trois provinces manquent dans le top 10 prévu : Komandjari, Oudalan et Kénédougou.

![Les 15 plus grosses erreurs absolues par province sur l'année de test 2023/24, modèle retenu](figures/fig_erreur_province.png)

L'intervalle à 80 %, calibré sur 2020/21 à 2022/23, contient la valeur réelle de 2023/24 dans 91,1 % des cas (filles, garçons et ensemble) : il est un peu prudent. Sa largeur médiane passe de 33,0 points sur le test à 25,6 points pour la prévision, calibrée sur 2021/22 à 2023/24.

## 5.3 Classement prévu pour 2024/25

| Rang | Province (avant 2025) | Région (13) | Taux prévu | Intervalle à 80 % | Classe |
|---|---|---|---|---|---|
| 1 | Yagha | Sahel | 37,5 % | 8,7 à 100,0 | très élevé |
| 2 | Loroum | Nord | 27,9 % | 6,3 à 79,4 | très élevé |
| 3 | Tapoa* | Est | 27,3 % | 6,2 à 77,6 | très élevé |
| 4 | Soum* | Sahel | 23,1 % | 5,1 à 66,1 | très élevé |
| 5 | Séno | Sahel | 21,0 % | 4,6 à 60,3 | très élevé |
| 6 | Namentenga | Centre-Nord | 18,9 % | 4,0 à 54,3 | élevé |
| 7 | Oudalan | Sahel | 17,7 % | 3,7 à 51,2 | élevé |
| 8 | Koulpélogo | Centre-Est | 16,8 % | 3,5 à 48,6 | élevé |
| 9 | Kossin | Boucle du Mouhoun | 16,3 % | 3,4 à 47,2 | élevé |
| 10 | Kompienga | Est | 15,9 % | 3,3 à 46,1 | élevé |

\* Scindée en deux en 2025 : les deux nouvelles provinces reprennent cette prévision.

![Les 15 premières anciennes provinces du classement prévu pour 2024/25, avec intervalles à 80 %](figures/fig_classement_2024.png)

Sur les 45 anciennes provinces : 5 en risque très élevé, 13 élevé, 27 modéré, aucune faible (Kadiogo, 5,1 %, et Zondoma, 10,0 %, sont aux limites). Dans le découpage 2025, 7 provinces sont en risque très élevé. Le taux prévu médian est de 8,8 %. La Yagha est en tête chez les filles (40,1 %) comme chez les garçons (35,5 %).

## 5.4 L'atlas en images

| | |
|---|---|
| ![Prévision 2024/25](../img/prevision-province.png) | ![Décider : matrice taux et volume](../img/decider-matrice.png) |
| **Prévision 2024/25.** La Yagha sélectionnée : taux prévu, intervalle à 80 %, classe de risque et rang probable. | **Décider.** Taux prévu contre nombre d'abandons attendus, pour choisir où agir en premier. |
| ![Assistant](../img/assistant.png) | ![Interface en mooré](../img/interface-moore.png) |
| **Assistant.** La réponse montre ses étapes, cite ses sources et met la carte en surbrillance. | **Mooré.** L'interface traduite automatiquement, avec son bandeau d'avertissement. |

Dans l'atlas, le rang se lit sur le taux affiché, arrondi à une décimale : deux provinces au même taux affiché partagent leur rang, comme les deux provinces issues de la Tapoa (3e ex aequo sur 47).

## 5.5 Limites

- **Intervalles larges** : environ 25 points pour une province médiane, jusqu'à 100 % pour la Yagha. Le rang est plus fiable que le taux. La même incertitude vaut pour toutes les provinces.
- **Réaction lente** : Kossin, Koulpélogo et Bam, surestimées en 2023/24, restent dans les 15 premières en 2024/25.
- **Une seule année de test** : une autre année pourrait changer l'ordre des modèles.
- **Taux publiés, sans contexte** : le modèle prévoit ce que la DGESS publiera et ne lit pas l'insécurité. Il ne peut pas anticiper un choc nouveau.

<!-- SOURCES DES CHIFFRES
- Atlas et API en lecture seule : README.md, Architecture globale ; render.yaml. Captures : docs/img/ (images des données réelles servies par l'API, README.md, Démo).
- Rang sur le taux arrondi, ex aequo : api/main.py, _ranks (_round1) ; API locale GET /units/BF6001 et /units/BF6002 : fiche.rank = 3, tie = true, n = 47.
Arrondi des taux : règle _round1 de api/main.py (une décimale, demi supérieur), appliquée aux valeurs des parquets.
Scores : data/gold/modele_evaluation.json (arrondis à 2 décimales).
- MAE backtest : clé selection_mae_backtest (persistance 16.540, moyenne_province 12.927, mediane_province 12.734, ridge 16.201, gbm 17.814, gbm_robuste 15.303). Porte sur F, G et T : pipeline/model/entrainement.py, run(), metriques(bt[TARGET], bt["yhat"]) sur toutes les lignes du backtest. Années 2020 à 2022 : clé annees_backtest.
- Scores de test, ligne sexe = "T" de test.<modele> : mae, rmse, biais, spearman, rappel_top10 (x 10), n = 45. persistance : 6.601, 10.145, -1.503, -0.0499, 0.2 ; moyenne_province : 5.816, 8.386, 4.705, 0.444, 0.9 ; mediane_province : 4.120, 6.788, 1.797, 0.565, 0.7 ; ridge : 13.054, 19.099, 7.930, 0.0034, 0.4 ; gbm : 12.206, 15.858, 9.187, 0.042, 0.3 ; gbm_robuste : 9.839, 13.453, 7.592, 0.241, 0.3. Année de test : clé annee_test = [2023].
- Filles : test.mediane_province, sexe = "F", mae 3.960, rappel_top10 0.8 ; garçons : sexe = "G", mae 4.324, rappel_top10 0.6.
- 2,23 pondéré : test.mediane_province, ligne T, mae_pondere = 2.227 (poids : colonne eleves, pipeline/model/evaluation.py).
- 5.2 : data/gold/predictions_test.parquet, model = "mediane_province", sexe = "T", annee = 2023 ; écart = yhat - y_abandon ; noms : data/gold/livraison_v3/dim_province, province_nom. Erreur absolue médiane 1.97 ; 33 provinces avec |écart| < 5 ; 28 avec écart > 0. Yagha : y_abandon 22.84, yhat 47.14, écart 24.30 ; Kossin 20.40 ; Koulpélogo 14.93 ; Bam 14.39 ; Tapoa -10.91 ; Loroum -10.55 ; Kénédougou -10.06. Top 10 observé contre top 10 prévu : absents Komandjari, Oudalan, Kénédougou.
- Historique de la Yagha : data/gold/livraison_v3/feat_province_annee, province_nom = "Yagha", sexe = "T", y_abandon : 2016 20.45 ; 2017 47.14 ; 2018 53.66 ; 2019 71.04 ; 2020 27.82 ; 2021 62.08 ; 2022 0.00 ; 2023 22.84. Médiane de 2016 à 2022 = 47.14 = yhat de predictions_test.
- Intervalle : modele_evaluation.json, intervalle.couverture_test = 0.9111 (135 lignes F, G, T), intervalle.largeur_mediane_test = 32.96, intervalle.annees_calibration = [2020, 2021, 2022] ; intervalle_prevision.largeur_mediane = 25.60, intervalle_prevision.annees_calibration = [2021, 2022, 2023] ; niveau = 0.8.
- 5.3 : data/gold/forecast_province.parquet, sexe = "T", annee = 2024, trié par value ; colonnes value, lo, hi (arrondies par _round1) ; noms, régions, scissions : dim_province, colonnes province_nom, region13_nom, est_scindee, provinces_2025. Valeurs brutes : Yagha 37.48 / 8.74 / 100.00 ; Loroum 27.89 / 6.31 / 79.38 ; Tapoa 27.25 / 6.15 / 77.60 ; Soum 23.11 / 5.10 / 66.08 ; Séno 21.02 / 4.57 / 60.28 ; Namentenga 18.88 / 4.03 / 54.31 ; Oudalan 17.74 / 3.74 / 51.16 ; Koulpélogo 16.84 / 3.51 / 48.62 ; Kossin 16.31 / 3.38 / 47.18 ; Kompienga 15.93 / 3.28 / 46.11.
- Classes : api/main.py (_round1 puis RISK_CLASSES) sur forecast_province.parquet, sexe = "T" : 0 faible, 27 modéré, 13 élevé, 5 très élevé ; Kadiogo 5.05 affiché 5,1 ; Zondoma 9.95 affiché 10,0 ; Nayala 4.99 affiché 5,0. Découpage 2025 : 7 très élevé (Tapoa et Soum comptent 2 provinces chacune, dim_province.provinces_2025). Confirmé par le rapport de vérification v1.
- Médiane 8,8 : médiane de value (8.75), forecast_province.parquet, sexe = "T".
- Yagha F 40.05 et G 35.47 : forecast_province.parquet, sexe = "F" et "G".
- "environ 25 points" : intervalle_prevision.largeur_mediane = 25.60 ; borne haute 100 de la Yagha : forecast_province.parquet, hi = 100.0.
- Kossin, Koulpélogo, Bam dans les 15 premières : forecast_province.parquet, sexe = "T", rangs 9, 8, 13.
-->

# 6. Réponse au défi

## Où le risque est-il le plus fort ?

Pour l'année scolaire 2024/25, le risque d'abandon au primaire est le plus fort **au nord et à l'est du pays**.

- **Le Sahel en premier.** Ses quatre anciennes provinces sont toutes dans les 7 premières : Yagha (1re, 37,5 % prévu), Soum (4e), Séno (5e) et Oudalan (7e).
- **Le Nord et l'Est ensuite.** Le Loroum (2e, 27,9 %) et la Tapoa (3e, 27,3 %) suivent la Yagha. La Kompienga (10e) complète la présence de l'Est dans le top 10.
- **Des foyers ailleurs.** Namentenga (Centre-Nord), Koulpélogo (Centre-Est) et Kossin (Boucle du Mouhoun) sont aussi dans les 10 premières.

Dans le découpage 2025, 7 provinces sont en risque très élevé (20 % et plus) : la Yagha, le Loroum, le Séno, et les deux provinces issues de chacune des anciennes provinces du Soum et de la Tapoa. Ces deux dernières reprennent la prévision de leur province d'origine, faute de données propres.

Les filles et les garçons suivent la même géographie : la Yagha est en tête pour les deux.

Le taux publié compte les fermetures d'écoles pour insécurité comme abandons. Dans ces provinces, un taux élevé peut donc signaler aussi bien des enfants qui quittent l'école que des écoles qui ne peuvent plus ouvrir. Les annuaires ne séparent pas ces deux causes : la part des fermetures dans chaque taux n'est pas connue.

## Comment l'anticiper avec l'outil

Le taux d'une année n'est publié qu'un an après. L'outil donne une estimation dès la rentrée :

1. **Repérer.** La carte classe chaque province et chaque région (13 ou 17) par taux prévu, avec une classe de risque : faible, modéré, élevé, très élevé.
2. **Lire l'incertitude.** Chaque prévision a un intervalle à 80 %, et l'atlas montre un intervalle de rang. Une prévision fondée sur une série qui compte au moins deux années atypiques est signalée comme instable. Le rang est plus sûr que le taux exact : sur l'année de test, le modèle a retrouvé 7 des 10 provinces les plus touchées.
3. **Expliquer.** La fiche de chaque province résume en langage simple la situation et la prévision. Elle s'imprime, et une version audio en mooré la rend accessible sans lecture.
4. **Mettre à jour.** Chaque nouvel annuaire DGESS s'ajoute à l'historique. La chaîne se relance et la prévision suivante se calcule de la même façon.

Carte en ligne : https://atlas-decrochage.onrender.com

## À qui il sert

- **Les services centraux et déconcentrés de l'éducation** (DGESS, directions régionales et provinciales) : choisir où envoyer en priorité les visites et les appuis à la rentrée.
- **Les partenaires** (ONG, agences, programmes d'urgence éducative) : cibler leurs zones d'intervention avec un critère commun et transparent.
- **Les communautés et les responsables locaux** : comprendre la situation de leur province grâce aux fiches et à l'audio en mooré.

## Limites

- Le modèle retenu suit le **niveau habituel** de chaque province. Il ne prévoit pas un choc nouveau et réagit lentement à une amélioration. Kossin, Koulpélogo et Bam, très surestimées en 2023, restent haut dans le classement 2024 : leur rang est à confirmer avec les acteurs locaux.
- Les intervalles sont **larges** (environ 25 points pour une province médiane). Ils disent l'incertitude générale, pas celle de chaque province.
- Les scores de fiabilité reposent sur **une seule année de test**.
- Le modèle prévoit le **taux publié**, avec ses conventions (fermetures comptées comme abandons, taux qui seraient négatifs publiés à 0).

## Suites

- **Ajouter les écoles fermées** dès que la date de publication des chiffres INSD est confirmée, en prenant l'année civile précédant la rentrée. C'est le signal le plus direct d'un choc à venir.
- **Suivre les rapports mensuels** sur les écoles fermées et rouvertes, pour mettre à jour la prévision en cours d'année.
- **Rejuger les modèles** avec chaque nouvel annuaire : avec plus d'années, un modèle qui lit le contexte pourrait battre la médiane.
- **Recueillir l'avis du terrain** sur les provinces où prévision et observation divergent le plus.

<!-- SOURCES DES CHIFFRES
- Année 2024/25 : data/gold/modele_evaluation.json, clé annee_prevision = [2024] ; convention : docs/dictionnaire_donnees.md, ligne 5.
- Rangs, taux prévus arrondis à une décimale par la règle _round1 de api/main.py (Yagha 37.48 donne 37,5 ; Loroum 27.89 donne 27,9 ; Tapoa 27.25 donne 27,3), positions Soum 4e, Séno 5e, Oudalan 7e, Kompienga 10e, Namentenga 6e, Koulpélogo 8e, Kossin 9e : data/gold/forecast_province.parquet, sexe = "T", annee = 2024, colonne value triée ; noms et régions : data/gold/livraison_v3/dim_province, colonnes province_nom, region13_nom.
- "quatre anciennes provinces du Sahel" : dim_province, region13_nom = "Sahel" (Oudalan, Séno, Soum, Yagha : 4 lignes).
- 7 provinces 2025 en très élevé : règle api/main.py (_round1, RISK_CLASSES) appliquée à forecast_province.parquet sexe = "T", provinces_2025 de dim_province (Tapoa et Soum comptent 2 chacune). Confirmé par l'API locale : GET /units/{pcode}, fiche.risk_class = très élevé pour Yagha, Loroum, Séno, Gobnangou, Dyamongou, Djelgodji, Karo-Peli (Gobnangou et Dyamongou ex aequo au rang 3, tie = true).
- Reprise de la prévision par les provinces issues du Soum et de la Tapoa : dbt/models/marts/fct_indicator.sql (passage au découpage 2025).
- Yagha en tête pour F et G : forecast_province.parquet, sexe = "F" (40,05) et "G" (35,47).
- Les annuaires ne séparent pas fermetures et départs d'élèves : docs/sources/dgess_annuaires.md (tableau des taux : promotion, redoublement, abandon seulement).
- Fermetures comptées comme abandons, taux qui seraient négatifs publiés à 0 : data/gold/livraison_v3/LISEZ-MOI.txt, "Points d'attention".
- Seuils des classes : api/main.py, RISK_CLASSES.
- Adresse de l'atlas : render.yaml, CORS_ORIGINS.
- Intervalle à 80 % : modele_evaluation.json, intervalle_prevision.niveau = 0.8.
- Intervalle de rang, prévision instable (au moins deux années atypiques) : web/src/app/methode/ModelSection.tsx, dernier paragraphe de la section Incertitude.
- "7 des 10" : modele_evaluation.json, test.mediane_province, ligne sexe = "T", rappel_top10 = 0.7.
- "environ 25 points" : modele_evaluation.json, intervalle_prevision.largeur_mediane = 25.60.
- Kossin, Koulpélogo, Bam surestimées en 2023 : data/gold/predictions_test.parquet, model = "mediane_province", sexe = "T" (écarts +20,40, +14,93, +14,39) ; rangs 2024 (9, 8, 13) : forecast_province.parquet.
- Une seule année de test : modele_evaluation.json, clé annee_test = [2023].
- Écoles fermées, année civile précédente : modele_evaluation.json, variables_ecartees.date_a_confirmer ; pipeline/model/contrat.py, A_CONFIRMER ; docs/dictionnaire_donnees.md, colonne ecoles_fermees.
- Rapports mensuels ESU sur les écoles fermées et rouvertes : docs/sources/contexte.md.
-->

# 7. La reproduction

**Atlas en ligne :** https://atlas-decrochage.onrender.com

**Prérequis.** Python 3.12 ou plus, Node.js 22 et `make`, sous Windows, Linux ou macOS. Les variables d'environnement sont décrites dans `.env.example`. Seules les clés de l'assistant et le projet Earth Engine en demandent.

**Données à placer à la main.** Les fichiers des organisateurs ne sont pas dans le dépôt : l'Excel principal dans `data/raw/challenge/`, et le Data Pack dézippé dans `data/raw/challenge/datapack/extract/`. Les autres sources se téléchargent seules.

**Ordre des commandes.**

```bash
make setup        # environnement Python et dépendances du front
make alphaearth   # copie neuve seulement : remplit le cache satellite (compte Earth Engine)
make all          # toute la chaîne, des sources à la prévision servie
make test         # 386 tests Python ; make test-web pour le front
make api          # API sur http://localhost:8000
make web          # atlas sur http://localhost:3017
```

`make all` enchaîne : `ingest` (sources vers silver), `features` (composantes satellite), `forecast` (prévision existante vers silver, vide sur une copie neuve), `transform` (`dbt build` et ses tests), `model` (sélection, test 2023/24, prévision 2024/25), de nouveau `forecast` puis `transform-forecast` (la nouvelle prévision entre dans l'entrepôt), enfin `residus` (quantiles d'erreur, vérifiés contre l'intervalle de la prévision). Sur une copie neuve, `make alphaearth` doit passer avant : sinon l'étape `features` s'arrête et nomme les années manquantes.

`make demo` refait les étapes `forecast` à `residus` à partir des données nettoyées de `data/silver`, sans téléchargement ni lecture des PDF. Chaque relance réécrit les tables en entier : deux exécutions donnent le même entrepôt. Un DAG Airflow (`airflow/dags/`) reprend le même ordre pour une mise à jour annuelle.

**Partie mooré.** La traduction et la voix des fiches (`make audio-mt`, `make audio-tts`, `make ui-mos`) demandent un GPU et des modèles non publiés pendant la revue anonyme. Leurs résultats sont fournis : les textes de l'interface en mooré dans le dépôt, les audios dans le paquet de service.

**Service et hébergement.** `make serve-bundle` construit `data/serving/` : un entrepôt réduit à trois tables, les limites simplifiées, les audios, les résumés du modèle et le corpus de l'assistant, avec un contrôle d'absence de notes cachées et de noms. `Dockerfile.api` en fait l'image de l'API, poussée dans un registre privé seulement. `render.yaml` décrit l'hébergement : un site statique (l'export du front Next.js, sans données) et un service pour l'API et l'assistant. Après une période sans visite, le service peut mettre jusqu'à une minute à se réveiller, ce que l'atlas annonce à l'écran.

**Archive du code.**

```bash
git archive --format=zip -o code.zip HEAD^{tree}
```

Archiver l'arbre plutôt que le commit laisse l'identifiant du commit hors de l'archive. Seuls les fichiers suivis par git y entrent : ni `data/`, ni `.env`.

<!-- SOURCES DES CHIFFRES
- Adresse de l'atlas : render.yaml, CORS_ORIGINS = https://atlas-decrochage.onrender.com (service statique atlas-decrochage).
- Prérequis, .env.example, données à placer, commandes : README.md, Relancer le projet ; Makefile, cibles setup, alphaearth, all, demo, test, test-web, api (port 8000), web (port 3017).
- Ordre de make all : Makefile (all = ingest, features, demo ; demo = forecast, transform, model, forecast, transform-forecast, residus).
- features qui s'arrête en nommant les années : README.md, Relancer le projet ; pipeline/common/alphaearth_cache.py.
- 386 tests : python -m pytest --collect-only -q tests.
- Réécriture complète : docs/strategie_etl.md, section 2 (truncate and reload). DAG : README.md, Arborescence (airflow/dags/) ; docs/strategie_etl.md, décision 7.
- Partie mooré non reproductible pendant la revue : README.md, Relancer le projet.
- Paquet de service (3 tables, GeoJSON, audio, modèle, corpus, contrôle notes et noms) : scripts/export_serving.py (docstring, TABLES). Image privée : Dockerfile.api (en-tête). Site statique et service : render.yaml. Démarrage à froid annoncé : docs/strategie_etl.md, décision 6 ; « jusqu'à une minute » : web/src/messages/fr/*.json, clé reveil.titre.
- git archive : README.md, Livrer le code.
-->
