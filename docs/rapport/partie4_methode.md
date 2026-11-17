# 4. Méthode

## 4.1 La cible

Nous prévoyons le **taux d'abandon publié par la DGESS** dans les annuaires statistiques du primaire, sur le **cycle CP1 à CM1**. Le CM2 n'entre pas dans le calcul : l'annuaire ne publie pas d'abandon pour cette classe. Pour chaque province, année et sexe, les taux des cinq classes sont combinés en une moyenne pondérée par les élèves de chaque classe à la rentrée. Quand les effectifs manquent, on prend la moyenne simple (3 lignes sur 135 en 2022, aucune les autres années).

**Convention d'année.** `annee` est l'année de début de l'année scolaire : 2024 veut dire 2024/25. C'est l'année **pendant** laquelle les élèves abandonnent. Le taux de l'année t est publié dans l'annuaire de l'année t+1. Le taux de 2024/25 n'est donc pas encore connu : c'est l'année à prévoir.

Deux particularités du taux publié, à garder en tête :
- les fermetures d'écoles pour insécurité sont comptées comme abandons ;
- un taux négatif (plus d'élèves entrés que sortis) est ramené à 0 par la DGESS.

## 4.2 Le découpage géographique

Les taux observés n'existent que dans le découpage des annuaires : **45 anciennes provinces**, 13 régions. Le modèle apprend et prévoit donc dans ce découpage.

Le pipeline place ensuite les prévisions sur les **47 provinces de 2025** :
- les 43 provinces inchangées gardent leur valeur ;
- les 4 provinces issues du Soum et de la Tapoa reprennent la prévision et l'intervalle de la province d'origine, et sont marquées « estimées » ;
- les 17 régions de 2025 et les 13 anciennes régions sont recalculées à partir des provinces, pondérées par les élèves, sans intervalle.

## 4.3 Le protocole : choisir sans regarder le test

La table de travail est découpée dans le temps :

| Rôle | Années (début de l'année scolaire) |
|---|---|
| Apprentissage | 2016 à 2022 |
| Backtest de sélection (dans l'apprentissage) | 2020, 2021, 2022 |
| Test, gardé de côté | 2023 (2023/24) |
| Prévision | 2024 (2024/25) |

1. **Sélection par backtest glissant.** Pour chaque année y du backtest, chaque modèle apprend sur les années avant y et prévoit y. On garde au moins deux années pour apprendre. L'erreur absolue moyenne (MAE, en points de pourcentage) sur les trois années désigne le modèle retenu. Seules les années d'apprentissage servent à ce choix.
2. **Fiabilité sur l'année de test.** Chaque modèle apprend sur 2016 à 2022 et prévoit 2023. Ce score est rapporté en partie 5. Il ne sert pas à choisir.
3. **Prévision.** Le modèle retenu réapprend sur 2016 à 2023 et prévoit 2024.

Mesures rapportées : MAE, RMSE (pénalise les grosses erreurs), biais (positif quand le modèle surestime), corrélation de rang de Spearman (l'ordre des provinces est-il retrouvé ?) et **rappel du top 10** (combien des 10 provinces les plus touchées le modèle place aussi dans ses 10 premières). Le classement compte autant que l'erreur : un décideur s'en sert pour choisir où agir.

## 4.4 Les six modèles comparés

| Modèle | Ce qu'il fait |
|---|---|
| `persistance` | Reprend le dernier taux connu de la province (année t-1). Sans valeur, prend la moyenne de la province. |
| `moyenne_province` | Moyenne des taux passés de la province, pour le même sexe. |
| `mediane_province` | Médiane des taux passés de la province, pour le même sexe. |
| `ridge` | Régression linéaire pénalisée sur 24 variables : historique de la province (abandon en t-1 et t-2, redoublement, promotion du CM1, variation des effectifs), offre scolaire (élèves, élèves par maître et par salle, écoles), population de 5 à 14 ans, déplacés internes, pauvreté et 8 composantes d'images satellite. |
| `gbm` | Gradient boosting d'arbres sur les mêmes variables. |
| `gbm_robuste` | Même gradient boosting, avec une perte en erreur absolue : les années de choc pèsent moins dans l'apprentissage. |

Les trois premiers sont des références simples. Un modèle plus riche ne vaut la peine que s'il les bat. Toutes les prévisions sont ramenées entre 0 et 100 %.

## 4.5 Résultat assumé : la médiane l'emporte

Le modèle retenu est **`mediane_province`** : MAE de backtest de 12,73 points, la plus faible des six. Les modèles riches font moins bien (ridge 16,20, gbm 17,81, gbm_robuste 15,30). Nous l'expliquons ainsi :

- **Peu de données.** 45 provinces et sept années d'apprentissage. C'est trop peu pour qu'un modèle à 24 variables apprenne des liens stables.
- **Des chocs.** Les fermetures d'écoles de 2020 et 2021 ont porté certaines provinces au-delà de 50 % d'abandon pendant un an ou deux. Les régressions apprennent ces niveaux extrêmes et surestiment ensuite. La persistance les recopie l'année suivante.
- **La médiane résiste aux extrêmes.** Une ou deux années de choc ne la déplacent presque pas. Elle garde le niveau habituel de la province, qui classe mieux les années suivantes.

Ce n'est pas un échec de modélisation. Avec des séries courtes et heurtées, une référence robuste est souvent la meilleure prévision. Nous préférons la retenir que forcer un modèle plus complexe qui se trompe davantage.

## 4.6 L'intervalle de prévision

Chaque prévision a un **intervalle à 80 %**, tiré des erreurs du modèle retenu sur le backtest glissant. On prend les quantiles 10 % et 90 % de l'erreur, mesurée sur l'échelle log(1 + taux), puis on les applique à la prévision. Sur cette échelle, l'intervalle est plus étroit pour une province à faible abandon et plus large pour une province très touchée. Les bornes restent entre 0 et 100 %.

La règle est fixée une fois : les trois années de backtest les plus récentes. Elle est appliquée deux fois, sans réglage :
- pour juger l'intervalle sur le test, on calibre sur 2020 à 2022, puis on mesure la couverture sur 2023 ;
- pour la prévision 2024, on applique la même règle au moment de prévoir, donc sur 2021 à 2023.

Pourquoi cette discipline ? Si l'on essayait plusieurs façons de construire l'intervalle et qu'on gardait celle qui couvre le mieux l'année de test, la couverture annoncée serait trop belle : elle aurait été choisie pour réussir ce test précis. Elle ne dirait plus rien de la couverture sur une année nouvelle. [À VÉRIFIER : aucune trace d'une variante d'intervalle écartée pour cette raison n'a été trouvée dans le code, la doc ou le notebook ; compléter si l'équipe en a rejeté une.]

Limite : la même paire de quantiles s'applique à toutes les provinces. L'intervalle dit l'ampleur générale de l'incertitude, pas quelles provinces sont plus incertaines que d'autres.

## 4.7 Les classes de risque

L'atlas range chaque prévision dans une classe, selon le taux prévu arrondi à une décimale (comme il est affiché) :

| Classe | Taux d'abandon prévu |
|---|---|
| faible | moins de 5 % |
| modéré | de 5 à moins de 10 % |
| élevé | de 10 à moins de 20 % |
| très élevé | 20 % et plus |

Ces seuils sont des repères de lecture fixés avec le modèle. Ils ne sont pas appris sur les données.

## 4.8 Les variables écartées

- **Écoles fermées** (`ecoles_fermees`, `part_ecoles_fermees`) : écartées de tous les modèles. L'INSD les publie par année civile, et le chiffre d'une année civile n'est pas connu à la rentrée : il faudrait prendre l'année précédente. Le détail est dans le dictionnaire de données (`docs/dictionnaire_donnees.md`, table `feat_province_annee`) et sur la page Méthode du site.
- **Variables vides au test ou à la prévision** : aucune dans la table utilisée. La règle reste en place : une variable remplie à l'apprentissage mais vide au moment de prévoir est retirée, car le modèle ne verrait que des valeurs imputées.
- **Modèle retenu** : `mediane_province` ne lit aucune variable de contexte, seulement l'historique d'abandon de la province.

<!-- SOURCES DES CHIFFRES
- Cible CP1 à CM1, pondérée par les élèves : data/gold/livraison_v3/LISEZ-MOI.txt (y_abandon) ; data/gold/livraison_v3/dim_indicator, ligne abandon_primaire, colonne description ; docs/dictionnaire_donnees.md, feat_province_annee, colonne y_abandon.
- CM2 sans abandon publié : docs/dictionnaire_donnees.md, fct_flux_scolaire, colonne classe.
- "3 lignes sur 135 en 2022" en moyenne simple : data/gold/livraison_v3/mart_abandon_province, colonne methode = moyenne_simple, comptée par annee (2022 : 3 ; autres années : 0 ; 135 lignes par année).
- Convention annee = année de début, 2024 = 2024/25 : docs/dictionnaire_donnees.md, ligne 5 ; docs/organisation_equipe.md (colonne annee du contrat) ; année pendant laquelle les élèves abandonnent, publiée en t+1 : data/gold/livraison_v3/LISEZ-MOI.txt et pipeline/model/contrat.py (docstring).
- Taux négatif ramené à 0, fermetures comptées comme abandons : data/gold/livraison_v3/LISEZ-MOI.txt, "Points d'attention" ; docs/dictionnaire_donnees.md, fct_flux_scolaire, colonne taux_abandon.
- 45 anciennes provinces, 13 régions : data/gold/livraison_v3/LISEZ-MOI.txt ; data/gold/livraison_v3/dim_province (45 lignes).
- 47 provinces 2025, 43 inchangées, 4 issues du Soum et de la Tapoa, 17 et 13 régions pondérées par les élèves sans intervalle : docs/organisation_equipe.md, "Passage au découpage 2025".
- Apprentissage 2016 à 2022, test 2023, prévision 2024 : data/gold/livraison_v3/feat_province_annee, colonne split (min/max de annee par split) ; data/gold/livraison_v3/LISEZ-MOI.txt ; modele_evaluation.json, clés annee_test = [2023], annee_prevision = [2024].
- Backtest 2020, 2021, 2022 : data/gold/modele_evaluation.json, clé annees_backtest.
- "au moins deux années pour apprendre" : pipeline/model/entrainement.py, fonction _origines.
- Définitions des mesures, rappel du top 10 : pipeline/model/evaluation.py (metriques, rappel_top_k).
- Six modèles, repli sur la moyenne, perte absolue, bornage 0 à 100 % : pipeline/model/modeles.py (CANDIDATS, _clip).
- "24 variables" de ridge et gbm : pipeline/model/contrat.py, available_features() appliqué aux lignes split = train de data/gold/livraison_v3/feat_province_annee.parquet (24 colonnes : 7 historique, 5 offre dont pop_5_14, 4 contexte, 8 satellite ae_pc1 à ae_pc8).
- "8 composantes d'images satellite" : pipeline/model/contrat.py, FEATURES["satellite"] ; LISEZ-MOI.txt (ae_pc1 à ae_pc8).
- Modèle retenu mediane_province : modele_evaluation.json, clé modele_retenu.
- MAE de backtest 12,73 / 16,20 / 17,81 / 15,30 : modele_evaluation.json, clé selection_mae_backtest (mediane_province 12.734, ridge 16.201, gbm 17.814, gbm_robuste 15.303).
- "sept années d'apprentissage" : split train = 2016 à 2022 (feat_province_annee, colonne split).
- "au-delà de 50 %" pendant un choc : data/gold/livraison_v3/LISEZ-MOI.txt, "Points d'attention" (2021/22) ; chocs 2020-2021 : pipeline/model/modeles.py, docstring de MedianeProvince.
- Intervalle 80 %, quantiles 10 % et 90 %, échelle log1p, bornes 0 à 100 : modele_evaluation.json, clés intervalle.niveau = 0.8, intervalle.echelle = "log1p" ; pipeline/model/entrainement.py (_quantiles_residus, _bornes).
- Calibration 2020 à 2022 pour le test, 2021 à 2023 pour la prévision : modele_evaluation.json, clés intervalle.annees_calibration et intervalle_prevision.annees_calibration.
- "trois années de backtest les plus récentes" : pipeline/model/entrainement.py, run(n_backtest=3) et _origines.
- Seuils 5 / 10 / 20, arrondi à une décimale : api/main.py, RISK_CLASSES, RISK_TOP, _round1, _risk ; web/src/app/methode/page.tsx (lignes 311-313).
- Variables écartées : modele_evaluation.json, clé variables_ecartees (vides_au_test_ou_a_la_prevision = [], date_a_confirmer = [ecoles_fermees, part_ecoles_fermees]) ; pipeline/model/contrat.py, A_CONFIRMER.
- Modèle retenu sans variable : modele_evaluation.json, clé variables = [].
-->
