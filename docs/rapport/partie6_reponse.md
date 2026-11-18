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
