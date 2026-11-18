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
