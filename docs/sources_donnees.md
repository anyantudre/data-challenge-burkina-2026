# Sources de données de la solution (Défi 1)

Mise à jour le 14 novembre 2026. Règle suivie : on prend d'abord ce que les organisateurs fournissent (données principales et Data Pack). On ajoute une source extérieure seulement si elle est publique, sous licence ouverte et utile à une question précise, et toujours en citant producteur, publication et année, comme le demande le règlement.

## Légende

- **Origine.** `Principal` : fichier remis sur la plateforme. `Data Pack` : fichier du Drive officiel du challenge. `Externe` : source publique ajoutée par nous.
- **Risque.** Probabilité que les organisateurs s'y opposent. Aucun : fourni par eux. Très faible : source officielle burkinabè ou onusienne, recommandée par le règlement. Faible : source internationale ouverte, non mentionnée par le règlement.
- **État.** `Intégrée` : déjà dans l'entrepôt et testée. `À intégrer` : prévue, pas encore faite.

## 1. Sources retenues

| # | Source exacte | Origine | Extraction | Qualité et utilité | Limites | Risque | État |
|---|---|---|---|---|---|---|---|
| 1 | **DGESS / MEBAPLN**, *Données statistiques préscolaire et primaire 2016-2025* (fichier `DONNEES_STATISTQUES_ PRESCOLAIRE ET PRIMAIRE_2016_2025_DCB.xlsx`, publié sur la plateforme le 9 nov. 2026, SHA-256 `3b87d432…fe4e8`, vérifié) | Principal | Lecture openpyxl des 14 feuilles, remise en format long (région × année × sexe × indicateur), retrait des 16 notes cachées, vérification des totaux | **Haute.** Les 13 régions additionnées égalent le total national, et G + F = T partout. Série officielle de 10 ans (2015/16 à 2024/25) : effectifs, nouveaux inscrits CP1, TBA, TBS, TAP, CEP, IPS, écoles. Base imposée, et seule source qui couvre 2024/25 pour tous les indicateurs | 13 anciennes régions seulement. Aucun taux d'abandon. Effectifs par classe au niveau national seulement. Formats d'année hétérogènes | Aucun | À intégrer |
| 2 | **DGESS / MEBAPLN**, *Annuaires statistiques de l'enseignement primaire* 2017/18 à 2024/25, CNS 521 à 526, 529 et 530 (cns.bf/publications/telecharger/521 à 530) | Data Pack | PDF lus avec pdfplumber : tableau I.8 « Taux de promotion, redoublement et abandon », blocs région puis provinces. Le CSV du Data Pack sert de contrôle croisé, après retrait des notes cachées | **Cœur du défi.** Taux de promotion, de redoublement et d'abandon par **province (45)**, classe (CP1 à CM2) et sexe, sur 8 années. Ce sont la **cible** du modèle et la base de la carte. Les annuaires donnent aussi effectifs, enseignants et salles de classe par province | Le taux d'abandon est calculé par flux : beaucoup de 0,0 (valeurs négatives probablement ramenées à zéro). La mise en page de 2017/18 diffère (46 lignes contre 58). Il manque 2015/16 et 2016/17 | Aucun | À intégrer |
| 3 | **DGESS / MEBAPLN**, *Tableaux de bord statistiques de l'enseignement primaire* 2015/16 à 2023/24, CNS 567 à 574 et 565 | Data Pack | pdfplumber sur les pages d'indicateurs, avec contrôle croisé par le CSV | **Haute.** Taux d'abandon, de redoublement et d'achèvement **par région** sur 9 ans. Causes d'abandon par région (orpaillage, mariages, grossesses). Sert à valider l'agrégation des annuaires et à expliquer les résultats | Région seulement. Les causes ne couvrent qu'une partie des abandons (14 646 cas en 2022/23) | Aucun | À intégrer |
| 4 | **ST-ESU / MEBAPLN**, *Rapports statistiques mensuels de l'éducation en situation d'urgence*, 25 rapports de nov. 2021 à fév. 2026 (via ReliefWeb) | Data Pack | pdfplumber pour les PDF texte. Pour les 16 PDF scannés, CSV OCR du Data Pack, chaque chiffre étant contrôlé sur le PDF. Sortie : écoles fermées, élèves et enseignants affectés, par région, province et mois | **Utile pour anticiper.** Seule série récente et mensuelle sur l'insécurité scolaire, par province. Un rapport de janvier et février 2026 donne un signal pour 2025/26 | Mois manquants. 16 rapports sur 25 en OCR, à vérifier. Un fichier du dossier porte sur les PDI et non sur l'école (signalé par le guide) | Aucun | À intégrer |
| 5 | **INSD**, *Annuaires statistiques régionaux 2024*, 13 régions (insd.bf, mai 2026) | Data Pack (10) + Externe (3 : Centre-Est, Centre-Nord, Est) | pdfplumber, 13 PDF, chapitre éducation. 384 orthographes de communes sur 384 rattachées à un P-code. 65 valeurs contrôlées à la main, toutes exactes | **Haute.** Seule source **par commune** : effectifs par sexe, enseignants, écoles fermées pour insécurité (2020-2024), CEP. Par province : TBA, TBS, TAP (2013/14 à 2023/24). Les 10 fichiers du Data Pack sont identiques octet pour octet aux nôtres | Aucun taux d'abandon. Erreurs dans les tableaux imprimés (lignes dupliquées, totaux faux) : environ 3 100 valeurs écartées plutôt que devinées | Aucun pour 10 fichiers ; très faible pour les 3 autres (site officiel INSD, que le règlement cite) | Intégrée |
| 6 | **OCHA / HDX**, *Burkina Faso - Subnational Administrative Boundaries* (COD-AB v03, valide depuis le 1er août 2025, licence CC BY-IGO) | Data Pack (identique à notre téléchargement HDX) | GeoJSON vers GeoParquet, GeoJSON simplifié pour la carte, table de passage commune ↔ ancien P-code | **Indispensable.** 17 régions, 47 provinces, 351 communes, avec les anciens codes : c'est la clé qui relie toutes les sources et répond à la consigne « relier anciennes et nouvelles régions » | 4 provinces issues d'une scission (Soum, Tapoa) : leurs valeurs passées sont estimées et signalées | Aucun | Intégrée |
| 7 | **INSD**, *RGPH 2019, vol. 4 : Projections démographiques 2020-2035* | Data Pack | pdfplumber sur les tableaux par région, sexe et âge | **Utile.** Dénominateur officiel (population d'âge scolaire) jusqu'en 2035, donc aussi pour la prévision | Région seulement. Projections faites avant les déplacements massifs | Aucun | À intégrer |
| 8 | **CONASUR / OCHA HDX**, *Situation des personnes déplacées internes*, 20 fichiers de janv. 2020 à mai 2025 | Data Pack | Excel lus directement, P-codes présents. On garde le nombre de PDI et d'enfants PDI par commune et par date | **Utile.** Contexte sécuritaire par commune ; les communes d'accueil subissent une pression sur l'école | Dernière situation : mai 2025. Colonnes différentes d'un fichier à l'autre | Aucun | À intégrer |
| 9 | **INSD**, *Profils régionaux de pauvreté* (10 régions) et *EHCVM 2021, rapport général* | Data Pack | pdfplumber sur les tableaux d'incidence de la pauvreté par province et milieu | **Moyenne.** Variable de contexte (pauvreté) par province, une seule date | 10 régions sur 13. Une seule année | Aucun | À intégrer |
| 10 | **INSD / DHS**, *EDS 2021, rapport final* (FR378) | Data Pack | Lecture ciblée des tableaux régionaux (mariage avant 18 ans, niveau d'instruction des femmes) | **Moyenne.** Explique l'abandon des filles (mariage précoce), en lien avec les causes citées par la DGESS | Région seulement, une seule année | Aucun | À intégrer |
| 11 | **OCHA / HDX**, *COD-PS, population par sexe et âge 2023-2024* (CC BY-IGO) | Externe | CSV ; répartition des 45 anciennes provinces vers les 351 communes au prorata de la surface ; un test vérifie que la population totale est conservée | **Bonne.** Population d'âge scolaire par **province**, ce que les projections INSD (n° 7) ne donnent pas | Deux années seulement. Ancien découpage | Très faible (même producteur que le n° 6) | Intégrée |
| 12 | **WorldPop**, *R2025A Global2 age/sex structures, 100 m* (Université de Southampton, CC BY 4.0, DOI 10.5258/SOTON/WP00841) | Externe | Rasters 5-9 et 10-14 ans par sexe ; somme par commune pondérée par la part de chaque cellule (exactextract), 2020-2026 | **Bonne.** Seul dénominateur **par commune**, et pour 2025-2026. Écart avec COD-PS de 1,5 % au plus au niveau national | Modèle statistique, pas un recensement. Ne voit sans doute pas les déplacements depuis 2022 | Faible | Intégrée |

## 2. Sources optionnelles

On ne les garde que si elles améliorent mesurablement la prévision sur 2024/25.

| # | Source exacte | Origine | Extraction | Utilité attendue | Limites | Risque | État |
|---|---|---|---|---|---|---|---|
| 13 | **Google DeepMind / Earth Engine**, *Satellite Embedding V1 annuel* (`GOOGLE/SATELLITE_EMBEDDING/V1/ANNUAL`, AlphaEarth) | Externe | Moyenne des 64 bandes par commune, à 100 m, 2017-2025 ; résumé par ACP calculée sur les années d'entraînement seulement | Caractère innovant : décrit l'environnement de chaque commune (bâti, végétation, sites miniers) même là où les statistiques manquent | Variables abstraites, difficiles à expliquer. Compte Earth Engine requis pour relancer | Faible | Intégrée (variables seulement) |
| 14 | **OpenStreetMap / HOT**, *Burkina Faso Education Facilities* (ODbL) | Data Pack | GeoParquet du Data Pack | Distance à l'école, en complément | Recensement collaboratif incomplet ; le guide déconseille d'y voir des « zones blanches » sans vérifier | Aucun | En réserve |
| 15 | **Banque mondiale / UNESCO**, *Education indicators for Burkina Faso* (`education_bfa.csv`, HDX) | Data Pack | CSV propre | Cohérence nationale sur 1970-2025 | National seulement | Aucun | En réserve |

## 3. Sources écartées

| Source | Pourquoi |
|---|---|
| ACLED (incidents sécuritaires) | La licence de novembre 2026 restreint l'usage pour l'IA et le ML et interdit la redistribution. Les rapports ESU (n° 4) et les écoles fermées INSD (n° 5) couvrent le besoin avec des sources officielles |
| CSV du dossier `data/` du Data Pack, comme source principale | Ils contiennent 521 notes cachées et des tableaux à remettre en forme. On lit les PDF et Excel d'origine et on n'utilise les CSV qu'en contrôle croisé |
| Microdonnées RGPH, EHCVM, EDS | Licence nominative INSD et DHS, absentes du Data Pack |
| VIIRS, surface de friction MAP, Meta RWI | Peu d'apport par rapport aux sources officielles ; à revoir seulement s'il reste du temps |
| Annuaires préscolaire et non formel, ONG, post-primaire, supérieur | Hors du champ du Défi 1 (primaire) |

## 4. Ce que chaque source apporte au Défi 1

| Question du défi | Sources |
|---|---|
| Où le risque est-il le plus fort (carte, indice par province) ? | 2 (abandon par province), 1 et 3 (région), 5 (commune), 6 (carte) |
| Comment l'anticiper (prévision 2025/26) ? | 2 (cible 2017-2025), 4 (écoles fermées jusqu'en 2026), 8 (PDI), 7, 11 et 12 (dénominateurs), 13 en option |
| Pourquoi (explication des facteurs) ? | 3 (causes : orpaillage, mariages, grossesses), 9 (pauvreté), 10 (mariage précoce), 5 (ratio élèves/maître) |
