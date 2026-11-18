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
