# 4. Méthode

## 4.1 La cible et le découpage

Nous prévoyons le **taux d'abandon publié par la DGESS** dans les annuaires statistiques du primaire, sur le cycle CP1 à CM1. Le CM2 n'entre pas dans le calcul, car l'annuaire ne publie pas d'abandon pour cette classe. Pour chaque province, année et sexe, les taux des cinq classes sont combinés en une moyenne pondérée par les élèves de chaque classe à la rentrée. Quand les effectifs manquent, nous prenons la moyenne simple (3 lignes sur 135 en 2022, aucune les autres années). Ce taux garde les conventions du producteur : fermetures d'écoles comptées comme abandons, taux négatifs publiés à 0.

**Convention d'année.** `annee` est l'année de début de l'année scolaire : 2024 veut dire 2024/25, l'année pendant laquelle les élèves abandonnent. Le taux de l'année t paraît dans l'annuaire de l'année t+1. Celui de 2024/25 n'est donc pas encore connu : c'est l'année à prévoir.

**Découpage.** Les taux observés n'existent que dans les **45 anciennes provinces** (13 régions) : le modèle apprend et prévoit dans ce découpage. Le pipeline place ensuite les prévisions sur les 47 provinces de 2025 (partie 3.3). Les 4 provinces issues du Soum et de la Tapoa reprennent la prévision et l'intervalle de leur province d'origine et sont marquées « estimées ». Les régions (17 et 13) sont recalculées à partir des provinces, pondérées par les élèves, sans intervalle.

## 4.2 Le protocole : choisir sans regarder le test

![Science des données : exploration, six modèles comparés par backtest, test sur 2023/24, prévision 2024/25 et son intervalle](../schemas/03_science_donnees.png)

| Rôle | Années (début de l'année scolaire) |
|---|---|
| Apprentissage | 2016 à 2022 |
| Backtest de sélection (dans l'apprentissage) | 2020, 2021, 2022 |
| Test, gardé de côté | 2023 (2023/24) |
| Prévision | 2024 (2024/25) |

1. **Sélection par backtest glissant.** Pour chaque année y du backtest, chaque modèle apprend sur les années avant y (au moins deux) et prévoit y. L'erreur absolue moyenne (MAE, en points de pourcentage) sur les trois années désigne le modèle retenu.
2. **Fiabilité sur l'année de test.** Chaque modèle apprend sur 2016 à 2022 et prévoit 2023. Ce score, rapporté en partie 5, ne sert pas à choisir.
3. **Prévision.** Le modèle retenu réapprend sur 2016 à 2023 et prévoit 2024.

Nous rapportons la MAE, la RMSE (qui pénalise les grosses erreurs), le biais (positif quand le modèle surestime), la corrélation de rang de Spearman (l'ordre des provinces est-il retrouvé ?) et le **rappel du top 10** : combien des 10 provinces les plus touchées le modèle place aussi dans ses 10 premières.

## 4.3 Les six modèles comparés

| Modèle | Ce qu'il fait |
|---|---|
| `persistance` | Reprend le dernier taux connu de la province (année t-1) ; sans valeur, la moyenne de la province. |
| `moyenne_province` | Moyenne des taux passés de la province, pour le même sexe. |
| `mediane_province` | Médiane des taux passés de la province, pour le même sexe. |
| `ridge` | Régression linéaire pénalisée sur le sexe et 24 variables ; valeurs manquantes remplacées par la médiane, avec un indicateur de manque. |
| `gbm` | Gradient boosting d'arbres sur les mêmes entrées ; il gère lui-même les valeurs manquantes. |
| `gbm_robuste` | Même gradient boosting, avec une perte en erreur absolue, pour que les années de choc pèsent moins. |

Les 24 variables sont toutes connues à la rentrée de l'année t :

- historique : abandon en t-1 et en t-2 ; en t-1, abandon recalculé depuis les effectifs, redoublement, part des classes dont l'abandon est publié à 0, promotion du CM1, rapport des effectifs entre t et t-1 ;
- offre scolaire : élèves, élèves par maître, élèves par salle, écoles, population de 5 à 14 ans ;
- contexte : déplacés internes, dont enfants, déplacés pour 1 000 enfants de 5 à 14 ans, pauvreté ;
- satellite : 8 composantes (ae_pc1 à ae_pc8) des images de l'année civile t-1.

Les trois premiers modèles servent de références : un modèle plus riche ne vaut la peine que s'il les bat. Toutes les prévisions sont ramenées entre 0 et 100 %.

## 4.4 La médiane l'emporte

Le modèle retenu est **`mediane_province`**, avec une MAE de backtest de 12,73 points, la plus faible des six. Les modèles riches font moins bien (ridge 16,20, gbm 17,81, gbm_robuste 15,30). Trois raisons l'expliquent.

- **Peu de données.** 45 provinces et sept années d'apprentissage ne suffisent pas à un modèle à 24 variables pour apprendre des liens stables.
- **Des chocs.** Des taux de plus de 50 % existent dès 2017/18 (3 provinces). Ils culminent en 2020/21 (5 provinces) et 2021/22 (9 provinces, jusqu'à 100 %), avec les fermetures d'écoles. Les régressions apprennent ces niveaux extrêmes et surestiment ensuite ; la persistance les recopie l'année suivante.
- **La médiane résiste aux extrêmes.** Une ou deux années de choc la déplacent à peine. Elle garde le niveau habituel de la province, qui classe mieux les années suivantes.

Avec des séries courtes et heurtées, une référence robuste est souvent la meilleure prévision. Nous retenons donc la médiane.

## 4.5 L'intervalle de prévision

Chaque prévision a un **intervalle à 80 %**, tiré des erreurs du modèle retenu sur le backtest glissant. Nous prenons les quantiles 10 % et 90 % de l'erreur, mesurée sur l'échelle log(1 + taux), et les appliquons à la prévision : l'intervalle s'élargit avec le taux prévu, et ses bornes restent entre 0 et 100 %.

La règle est fixée une fois (les trois années de backtest les plus récentes) et appliquée deux fois, sans réglage : calibrée sur 2020 à 2022 pour mesurer la couverture sur 2023, puis sur 2021 à 2023 pour la prévision 2024. Choisir la construction qui couvre le mieux l'année de test rendrait la couverture annoncée trop belle, et elle ne dirait plus rien d'une année nouvelle. C'est pourquoi nous avons écarté, pendant la mise au point, une variante calibrée sur la seule dernière année : elle avait été choisie après avoir vu l'année de test. Limite : la même paire de quantiles vaut pour toutes les provinces.

## 4.6 Les classes de risque

L'atlas range chaque prévision selon le taux prévu, arrondi à une décimale comme il est affiché : **faible** sous 5 %, **modéré** de 5 à moins de 10 %, **élevé** de 10 à moins de 20 %, **très élevé** à 20 % et plus. Ces seuils sont des repères de lecture fixés avec le modèle, pas appris sur les données.

## 4.7 Les variables écartées

- **Écoles fermées** (`ecoles_fermees`, `part_ecoles_fermees`) : écartées de tous les modèles. L'INSD les publie par année civile. La table de travail les joint déjà avec l'année civile précédente (t-1), seule connue à la rentrée, mais la date exacte de mesure de ces chiffres n'est pas établie. Le détail figure dans `docs/dictionnaire_donnees.md`.
- **Variables vides au test ou à la prévision** : aucune dans la table utilisée. Une telle variable serait retirée, car le modèle n'en verrait que des valeurs imputées.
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
