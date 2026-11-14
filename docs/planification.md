# Planification du challenge (14 au 18 novembre)

Objectif : remettre le 18 novembre avant 20 h (clôture à 23 h 59, heure de Ouagadougou) une solution qui se relance en une commande, une documentation de 15 pages au plus et cinq dépôts propres. On dépose une version sur la plateforme chaque soir : seule la dernière compte, mais un dépôt existe toujours si quelque chose casse.

Rôles :
- **Membre 1** : Data Engineer, Data Architect, interface (UI/UX).
- **Membre 2** : Data Scientist, Data Analyst.

Le travail du membre 2 dépend des tables du membre 1. Chaque livraison du membre 1 est annoncée dans le groupe, avec le nom du fichier et ce qui a changé.

## Les livraisons du membre 1 au membre 2

| Quand | Livraison | Ce que le membre 2 peut faire avec |
|---|---|---|
| **Sam. 14, soir** | `feat_province_annee` v0 (cible publiée, 45 provinces, 2017 à 2024, G/F/T, historique) et `fct_region_dgess` (Excel principal propre, 13 régions, 2015 à 2024) | Exploration, définition fine de la cible, premières références (persistance, tendance), protocole de validation |
| **Dim. 15, soir** | v1 tirée des PDF : cible pondérée, effectifs, enseignants, salles par province, journal de nettoyage. **Sens du taux confirmé** | Indice de risque, premiers modèles |
| **Lun. 16, midi** | v2 : contexte (écoles fermées ESU et INSD, PDI, population, pauvreté, mariage précoce), taux recalculé signé | Modèles complets, SHAP, intervalles |
| **Lun. 16, soir** | Variables AlphaEarth par province (ACP sur les années d'entraînement) | Test : on garde AlphaEarth seulement s'il améliore la prévision 2024 |
| **Mar. 17, midi** | **Gel des données**. Plus aucun changement de schéma | Prévisions finales |

## Plan jour par jour

| Jour | Membre 1 (Engineer, Architect, UI) | Membre 2 (Scientist, Analyst) |
|---|---|---|
| **Sam. 14** | Stratégie ETL arrêtée. Ingestion de l'Excel principal (retrait des notes, format long). v0 de la table de travail depuis les CSV du Data Pack. Envoi au membre 2 | Accepter l'invitation GitHub, cloner, lancer `make build`. Lire `docs/analyse_challenge.md`, `docs/sources_donnees.md`, `docs/strategie_etl.md`. Préparer le notebook d'exploration et le squelette du code de modèle sur la v0 |
| **Dim. 15** | Parseur PDF des annuaires DGESS (tableaux I.8, III.3, VIII.3 ; cas particulier 2017/18). Étoile dbt et tests de qualité. Confirmation du sens du taux. Réunion des organisateurs à 17 h GMT : code d'équipe, notes cachées | Exploration (tendances, provinces à forte hausse, filles et garçons). Références simples et validation (entraînement 2017-2023, test 2024). Indice de risque (accès, efficacité interne, contexte) |
| **Lun. 16** | Contexte : rapports ESU (vérification des chiffres OCR), PDI, pauvreté, EDS. Taux recalculé signé. AlphaEarth par province. Script d'export des dépôts. Premier dépôt sur la plateforme | LightGBM avec SHAP, modèle spatio-temporel, intervalles de prévision. `forecast_province.parquet`. Mesure de fiabilité |
| **Mar. 17** | Gel des données à midi. Carte : prévisions, incertitude, bascule 13/17 régions, fiches province. Audio en mooré. Front statique en ligne sous une adresse neutre. Schémas Excalidraw et Mermaid | Choix du modèle final, classement des provinces, textes des fiches, graphiques. Rédaction : méthode et résultats |
| **Mer. 18** | Relance depuis un clone propre. Documentation, parties 2, 3 et 7. Déclaration d'IA. Dépôt final avant 20 h | Documentation, parties 1, 4, 5 et 6. Relecture croisée. Contrôle des chiffres cités |

## Règles communes

- Branches par tâche, pull request relue par l'autre membre, jamais de push direct sur `main`.
- Aucune donnée dans git. Les données circulent par le Drive de l'équipe ; les fichiers du challenge sont réservés au concours.
- Aucun nom d'équipe ni de membre dans les fichiers, les noms de fichiers ou les liens livrés (évaluation à l'aveugle).
- Les notes cachées trouvées dans les données ne sont jamais suivies. La CI bloque leur marqueur.
- Chaque chiffre cité dans la documentation provient d'une table du dépôt, pas d'un souvenir.
