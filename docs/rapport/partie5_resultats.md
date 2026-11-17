# 5. Résultats

## 5.1 Comparaison des six modèles

Le tableau donne, pour chaque modèle, l'erreur de backtest qui a servi au choix, puis ses scores sur l'année de test 2023 (2023/24), gardée de côté. Les scores de test portent sur l'ensemble filles et garçons, pour les 45 anciennes provinces. Erreurs en points de pourcentage.

| Modèle | MAE backtest (choix) | MAE test | RMSE test | Biais test | Spearman test | Top 10 retrouvé |
|---|---|---|---|---|---|---|
| persistance | 16,54 | 6,60 | 10,14 | -1,50 | -0,05 | 2 sur 10 |
| moyenne_province | 12,93 | 5,82 | 8,39 | +4,70 | 0,44 | 9 sur 10 |
| **mediane_province (retenu)** | **12,73** | **4,12** | **6,79** | **+1,80** | **0,57** | **7 sur 10** |
| ridge | 16,20 | 13,05 | 19,10 | +7,93 | 0,00 | 4 sur 10 |
| gbm | 17,81 | 12,21 | 15,86 | +9,19 | 0,04 | 3 sur 10 |
| gbm_robuste | 15,30 | 9,84 | 13,45 | +7,59 | 0,24 | 3 sur 10 |

![Comparaison des six modèles : erreur de backtest et erreur sur l'année de test 2023](figures/fig_modeles.png)

**Lecture.**
- Le modèle choisi sur le backtest est aussi le meilleur sur le test pour l'erreur (MAE, RMSE) et pour l'ordre des provinces (Spearman). Seule la persistance a un biais plus faible en valeur absolue. Le choix fait sans regarder le test se confirme donc sur le test.
- La moyenne de la province retrouve un peu mieux le top 10 (9 sur 10 contre 7 sur 10), mais elle surestime plus (+4,70 points) et se trompe davantage en moyenne.
- La persistance a un biais faible mais ne classe pas les provinces (Spearman proche de 0) : recopier l'année précédente reporte les chocs.
- Les trois régressions surestiment nettement (biais de +7,59 à +9,19 points) et ne retrouvent presque pas l'ordre des provinces. La partie 4.5 explique pourquoi.
- L'erreur de test est bien plus faible que l'erreur de backtest pour tous les modèles. Les années du backtest (2020 à 2022) comptent les chocs de fermetures d'écoles ; 2023 est plus calme.

**Filles et garçons, modèle retenu.** Filles : MAE 3,96, RMSE 6,42, biais +1,23, Spearman 0,55, top 10 retrouvé 8 sur 10. Garçons : MAE 4,32, RMSE 7,07, biais +2,31, Spearman 0,57, top 10 retrouvé 6 sur 10.

**Grandes provinces.** Pondérée par le nombre d'élèves, l'erreur du modèle retenu tombe à 2,23 points (ensemble) : il se trompe moins là où il y a le plus d'élèves.

## 5.2 Erreur par province sur l'année de test

Sur 2023, avec le modèle retenu (ensemble) :
- la moitié des provinces ont une erreur de moins de 1,97 point ;
- 23 provinces sur 45 sont à moins de 2 points, 33 à moins de 5 points ;
- le modèle surestime dans 28 provinces sur 45.

Les plus grosses erreurs :

| Province | Observé 2023 | Prévu | Écart |
|---|---|---|---|
| Yagha | 22,84 | 47,14 | +24,30 |
| Kossin | 2,96 | 23,36 | +20,40 |
| Koulpélogo | 5,35 | 20,28 | +14,93 |
| Bam | 3,82 | 18,21 | +14,39 |
| Tapoa | 32,89 | 21,98 | -10,91 |
| Loroum | 34,34 | 23,79 | -10,55 |
| Kénédougou | 16,41 | 6,35 | -10,06 |

Deux schémas ressortent. Quand une province sort d'une crise (Kossin, Bam, Koulpélogo), la médiane garde la trace des années de choc et surestime. Quand une crise s'aggrave (Tapoa, Loroum), la médiane réagit lentement et sous-estime. Sur le top 10 observé en 2023, trois provinces manquent dans le top 10 prévu : Komandjari, Oudalan et Kénédougou.

![Erreur par province sur l'année de test 2023, modèle retenu](figures/fig_erreur_province.png)

## 5.3 L'intervalle sur l'année de test

L'intervalle à 80 %, calibré sur 2020 à 2022, contient la valeur réelle de 2023 dans **91,1 %** des cas (45 provinces, filles, garçons et ensemble). Il est donc un peu prudent : il couvre plus que les 80 % annoncés. Sa largeur médiane est de 33,0 points. Calibré sur 2021 à 2023 pour la prévision 2024, il devient plus étroit : largeur médiane de 25,6 points.

## 5.4 Classement prévu pour 2024/25

Les 10 anciennes provinces au taux d'abandon prévu le plus élevé (ensemble filles et garçons) :

| Rang | Province (avant 2025) | Région (13) | Taux prévu | Intervalle à 80 % | Classe |
|---|---|---|---|---|---|
| 1 | Yagha | Sahel | 37,48 % | 8,74 à 100,00 | très élevé |
| 2 | Loroum | Nord | 27,89 % | 6,31 à 79,38 | très élevé |
| 3 | Tapoa* | Est | 27,25 % | 6,15 à 77,60 | très élevé |
| 4 | Soum* | Sahel | 23,11 % | 5,10 à 66,08 | très élevé |
| 5 | Séno | Sahel | 21,02 % | 4,57 à 60,28 | très élevé |
| 6 | Namentenga | Centre-Nord | 18,88 % | 4,03 à 54,31 | élevé |
| 7 | Oudalan | Sahel | 17,74 % | 3,74 à 51,16 | élevé |
| 8 | Koulpélogo | Centre-Est | 16,84 % | 3,51 à 48,62 | élevé |
| 9 | Kossin | Boucle du Mouhoun | 16,31 % | 3,38 à 47,18 | élevé |
| 10 | Kompienga | Est | 15,93 % | 3,28 à 46,11 | élevé |

\* Province scindée en deux en 2025 : les deux nouvelles provinces reprennent cette prévision.

![Classement prévu des provinces pour 2024/25, avec intervalles à 80 %](figures/fig_classement_2024.png)

Sur les 45 anciennes provinces : 5 en risque très élevé, 13 élevé, 27 modéré, aucune faible. Dans le découpage 2025, les scissions du Soum et de la Tapoa portent à 7 le nombre de provinces en risque très élevé. Le taux prévu médian est de 8,75 %. Le classement des filles et celui des garçons placent tous deux la Yagha en tête.

## 5.5 Limites

- **Intervalles larges** : environ 25 points pour une province médiane, jusqu'à 100 % pour la Yagha. Le rang est plus fiable que le taux exact. La même paire de quantiles vaut pour toutes les provinces.
- **Réaction lente** : la médiane ne voit ni une crise qui commence, ni une sortie de crise. Kossin, Koulpélogo et Bam, surestimées en 2023, restent dans les 15 premières en 2024.
- **Une seule année de test** (2023, 45 provinces) : une autre année pourrait changer l'ordre des modèles.
- **Taux publiés** : le modèle prévoit ce que la DGESS publiera (fermetures comptées comme abandons, taux négatifs ramenés à 0), sans lire l'insécurité. Il ne peut pas anticiper un choc nouveau.

<!-- SOURCES DES CHIFFRES
Tous les scores proviennent de data/gold/modele_evaluation.json (arrondis à 2 décimales).
- MAE backtest : clé selection_mae_backtest (persistance 16.540, moyenne_province 12.927, mediane_province 12.734, ridge 16.201, gbm 17.814, gbm_robuste 15.303).
- Scores de test, ligne sexe = "T" de test.<modele> : mae, rmse, biais, spearman, rappel_top10 (x 10 pour "N sur 10"), n = 45.
  persistance : 6.601, 10.145, -1.503, -0.0499, 0.2 ; moyenne_province : 5.816, 8.386, 4.705, 0.444, 0.9 ; mediane_province : 4.120, 6.788, 1.797, 0.565, 0.7 ; ridge : 13.054, 19.099, 7.930, 0.0034, 0.4 ; gbm : 12.206, 15.858, 9.187, 0.042, 0.3 ; gbm_robuste : 9.839, 13.453, 7.592, 0.241, 0.3.
- Filles et garçons : test.mediane_province, lignes sexe = "F" (mae 3.960, rmse 6.422, biais 1.225, spearman 0.548, rappel_top10 0.8) et sexe = "G" (mae 4.324, rmse 7.067, biais 2.315, spearman 0.570, rappel_top10 0.6).
- 2,23 points pondéré : test.mediane_province, ligne T, clé mae_pondere = 2.227 (pondération par la colonne eleves, pipeline/model/evaluation.py, metriques).
- Année de test 2023, backtest 2020 à 2022 : clés annee_test, annees_backtest.
- Section 5.2 : data/gold/predictions_test.parquet, filtre model = "mediane_province", sexe = "T", annee = 2023 ; colonnes y_abandon (observé), yhat (prévu), écart = yhat - y_abandon ; noms des provinces : data/gold/livraison_v3/dim_province, colonne province_nom (jointure sur province_pcode_old). Erreur absolue médiane 1.97 ; 23 provinces avec |écart| < 2 ; 33 avec |écart| < 5 ; 28 avec écart > 0 ; MAE recalculée 4.120 = modele_evaluation.json. Top 10 observé 2023 contre top 10 de yhat : 7 en commun, absents Komandjari, Oudalan, Kénédougou.
- Section 5.3 : clé intervalle.couverture_test = 0.9111 (calculée sur les 135 lignes F, G, T ; recontrôlée avec predictions_test.parquet et intervalle.q_lo/q_hi), intervalle.largeur_mediane_test = 32.96, intervalle.annees_calibration = [2020, 2021, 2022] ; intervalle_prevision.largeur_mediane = 25.60, intervalle_prevision.annees_calibration = [2021, 2022, 2023] ; intervalle.niveau = 0.8.
- Section 5.4 : data/gold/forecast_province.parquet, filtre sexe = "T", annee = 2024, trié par value décroissante ; colonnes value, lo, hi ; noms, région et scission : data/gold/livraison_v3/dim_province, colonnes province_nom, region13_nom, est_scindee, provinces_2025 (Tapoa : BF6001,BF6002 ; Soum : BF5901,BF5902). Codes : Yagha BF5604, Loroum BF5401, Tapoa BF5205, Soum BF5603, Séno BF5602, Namentenga BF4902, Oudalan BF5601, Koulpélogo BF4802, Kossin BF4603, Kompienga BF5204.
- Classes : règle de api/main.py (_round1 puis RISK_CLASSES) appliquée à forecast_province.parquet, sexe = "T" : 0 faible (Nayala 4,99 affiché 5,0), 27 modéré, 13 élevé (dont Zondoma 9,95 affiché 10,0), 5 très élevé ; en 2025, 7 très élevé en comptant les 2 provinces de provinces_2025 pour Tapoa et Soum. Calcul fait par le rédacteur, à recontrôler contre l'API (/indicators).
- Taux prévu médian 8,75 : médiane de value, forecast_province.parquet, sexe = "T".
- Yagha en tête pour F (40,05) et G (35,47) : forecast_province.parquet, sexe = "F" et "G".
- "environ 25 points" : intervalle_prevision.largeur_mediane = 25.60 ; borne haute 100 de la Yagha : forecast_province.parquet, hi = 100.0 (BF5604, T).
- Kossin, Koulpélogo, Bam dans les 15 premières en 2024 : forecast_province.parquet, sexe = "T", rangs 9, 8 et 13.
-->
