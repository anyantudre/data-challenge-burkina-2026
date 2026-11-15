# Organisation de l'équipe

Deux personnes, quatre rôles :

| Membre | Rôles | Dossiers dont il est responsable |
|---|---|---|
| Membre 1 | Data Engineer, Data Architect | `pipeline/`, `dbt/`, `api/`, `web/`, `depots/`, `infra/` |
| Membre 2 | Data Scientist, Data Analyst | `analysis/`, `modeling/`, textes des fiches, sections d'analyse de la documentation |

`docs/` est partagé : chacun rédige ses sections du rapport final.

## Point de contact entre les deux

Le membre 1 fournit les données propres et le membre 2 renvoie les prévisions, toujours dans le même format. Ce contrat évite de se bloquer l'un l'autre.

- **Entrée du membre 2.** Les tables de travail de la livraison (`data/gold/livraison_vN/`, avec son `LISEZ-MOI.txt`), surtout `feat_province_annee` : une ligne par ancienne province, année scolaire et sexe. Le membre 1 ne change pas une colonne sans prévenir.
- **Sortie du membre 2.** `data/gold/forecast_province.parquet`, avec une ligne par ancienne province, année et sexe :

| colonne | type | description |
|---|---|---|
| province_pcode_old | texte | code HDX de l'une des 45 anciennes provinces, la clé de `feat_province_annee` |
| annee | entier | année de début de l'année scolaire prévue (2024 pour 2024/25) |
| sexe | texte | `T` (ensemble), et `F`, `G` si le modèle les prévoit |
| indicator_id | texte | identifiant du `dim_indicator`, ici `abandon_primaire` |
| value | réel | taux prévu, en % |
| lo, hi | réel | bornes de l'intervalle de prévision |
| model | texte | nom et version du modèle |

**Pourquoi les anciennes provinces.** Les taux observés n'existent que dans le découpage des annuaires (45 provinces, 13 régions). Le modèle apprend et prévoit donc dans ce découpage, sans les lignes recopiées des provinces créées en 2025.

**Passage au découpage 2025 (membre 1).** `make ingest` vérifie le fichier (`pipeline/ingest/forecast.py`), puis dbt place les prévisions sur les 47 provinces de 2025, comme les valeurs observées. Les 43 provinces inchangées gardent leur valeur. Les 4 provinces issues du Soum et de la Tapoa reprennent la prévision et l'intervalle de l'ancienne province et sont marquées estimées. Les 17 régions de 2025 et les 13 anciennes régions sont recalculées à partir des provinces, pondérées par les élèves de l'année prévue, sans intervalle. Les lignes entrent dans `fct_indicator` avec `kind = 'forecast'` ; l'API y ajoute la classe de risque et le rang.

## Plan jour par jour

| Jour | Membre 1 (Engineer, Architect) | Membre 2 (Scientist, Analyst) |
|---|---|---|
| **Sam. 14** | Créer le dépôt GitHub et la CI. Ingérer l'Excel DGESS (retrait des notes cachées, format long, tests). Récupérer le Data Pack et en faire l'inventaire. | Cloner le dépôt et lancer `make build`. Explorer les données DGESS et INSD (notebook). Proposer la définition de la cible : taux d'abandon apparent par cohortes, indicateurs de remplacement par région et province. |
| **Dim. 15** | Intégrer les fichiers utiles du Data Pack. Modèles dbt DGESS et rapprochement avec les régions 2025. Dictionnaire des variables et schéma des données (dépôts Architect). | Construire l'indice de risque (accès, efficacité interne, contexte) et les références simples (persistance, tendance). Protocole de validation : backtest temporel, une région laissée de côté. |
| **Lun. 16** | Script d'export des dépôts au format imposé, avec les `LISEZ-MOI`. Affichage des prévisions et de leur incertitude dans l'API et sur la carte. Export PDF des fiches. | LightGBM avec SHAP, modèle spatio-temporel, intervalles de prévision. Écriture de `forecast_province.parquet` selon le contrat. Mesure de la fiabilité (dépôt Scientist). |
| **Mar. 17** | Fiches audio en mooré. Relance en une commande (`make all`, Docker). Guide de reproduction. | Lecture des résultats, choix des alertes, textes des fiches par région ou province. Graphiques du tableau de bord. |
| **Mer. 18** | Documentation, parties 2, 3 et 7. Derniers dépôts. Contrôle de relance depuis un clone propre. | Documentation, parties 1, 4, 5 et 6. Relecture croisée de tout le rapport. Dépôt final. |

Chaque soir, les deux déposent sur la plateforme ce qui est prêt : les dépôts « au fil du challenge » comptent.

## Règles GitHub

- On ne pousse rien directement sur `main` : tout passe par une pull request relue par l'autre membre. GitHub ne peut pas l'imposer sur un dépôt privé gratuit, c'est donc une règle d'équipe.
- Une branche par tâche : `feat/ingest-dgess`, `feat/indice-risque`, `fix/carte-zoom`, `docs/rapport-methode`.
- La CI lance les tests Python, `dbt build` et `npm run build` sur chaque pull request.
- Ne jamais commiter de données : `data/` et les fichiers fournis par les organisateurs (Excel, PDF, Data Pack) restent hors du dépôt. Le règlement réserve ces données au concours, on les partage par le Drive de l'équipe.
- Aucun nom ni texte caché venant des fichiers de données dans le code ou les livrables.
- Messages de commit en français, courts, au présent : « Ajoute l'ingestion DGESS ».

## Démarrer (membre 2)

```bash
git clone <url-du-depot>
cd decrochage-bf
python -m venv .venv && .venv/Scripts/pip install -r requirements.txt
cd web && npm install && cd ..
# copier les fichiers du challenge dans data/raw/challenge/ (Drive de l'équipe)
make build && make test
make api    # puis, dans un autre terminal :
make web    # http://localhost:3017
```
