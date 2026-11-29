<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/logo-sombre.svg">
  <img src="docs/img/logo.svg" alt="Karen-biiga" width="360">
</picture>

**Atlas du risque de décrochage scolaire au Burkina Faso : où les élèves du primaire quittent l'école, et où cela risque d'arriver l'an prochain.**

![Next.js](https://img.shields.io/badge/Next.js-15-000000?logo=nextdotjs&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-0.162-009688?logo=fastapi&logoColor=white)
![DuckDB](https://img.shields.io/badge/DuckDB-2.0-FFF000?logo=duckdb&logoColor=black)
![dbt](https://img.shields.io/badge/dbt-1.12-FF694B?logo=dbt&logoColor=white)
![Python](https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white)
[![Licence : MIT](https://img.shields.io/badge/Licence-MIT-blue.svg)](LICENSE)

</div>

Data Challenge Burkina 2026, édition Éducation, **Défi 1** : où le risque de décrochage est-il le plus fort, et comment l'anticiper ?

La solution rassemble les statistiques officielles de l'éducation et des données de contexte, calcule le taux d'abandon au primaire par province, prévoit son évolution et restitue les résultats sur une carte interactive, avec des fiches par province disponibles aussi en audio en mooré. Chaque chiffre affiché vient de l'entrepôt de données, avec sa source ; une valeur douteuse est signalée plutôt que cachée.

**Atlas en ligne : https://atlas-decrochage.onrender.com** (hébergement gratuit : le premier chargement peut prendre une minute).

## Équipe

Karen-biiga a été conçu par l'équipe **TeamCPO**, **1er prix du Défi 1** du Data Challenge Burkina 2026 :

- **Azania Ragnag-Ne-Wende YANOGO**
- **Wendyellé Abubakrh Alban NYANTUDRE**

## Démo

https://github.com/user-attachments/assets/2151e0d2-8aba-426c-98f0-4b3aba7c0c70

La vidéo (1 min 37 s, sans son) parcourt la carte et ses années, la prévision 2024/25, l'onglet Décider, une question à l'assistant, l'interface en mooré et la fiche imprimable d'une province. Toutes les images viennent des données réelles servies par l'API ([docs/demo/demo.mp4](docs/demo/demo.mp4)).

## Fonctionnalités

- **Atlas** : carte du taux d'abandon au primaire (CP1 à CM1) et des autres indicateurs (42 au total), par province (47), région (17 du découpage 2025, ou 13 d'avant 2025) ou commune (351). Un curseur parcourt les années 2016/17 à 2023/24 et peut les jouer à la suite. Le classement des provinces les plus touchées est à côté de la carte.
- **Prévision 2024/25** : pour chaque province, un taux prévu, un intervalle à 80 % tiré des erreurs passées du modèle, les classes de risque possibles et un rang probable (par exemple « entre 1er et 32e sur 47 »). Le modèle retenu, la médiane des taux passés de la province, a été choisi parmi six candidats par backtest, puis testé sur 2023/24 : 41 provinces sur 45 dans leur fourchette, 7 des 10 plus touchées retrouvées.
- **Marques d'honnêteté** : « estimée » pour les provinces créées en 2025, qui reprennent le taux de leur ancienne province ; « valeur signalée » (hachures) pour un taux publié à 0 ou exceptionnel, masqué et non classé ; « prévision instable » quand au moins deux années passées de la province ont été signalées.
- **Décider** : filtrer les provinces, comparer une sélection, matrice taux × volume (taux prévu contre nombre d'abandons attendus), simulation d'un ciblage, et liste imprimable des provinces à risque.
- **Assistant** : il répond en français à partir des données de l'atlas, montre ses étapes (outils appelés, durée, résultat), met la carte en surbrillance et cite ses sources. Tout nombre de la réponse doit venir d'un résultat d'outil ; les nombres vérifiés portent une coche. Modèles de langage : Claude, puis Gemini et Groq en secours ; sans eux, un mode guidé répond depuis l'entrepôt.
- **Fiches** : une fiche A4 par province et par région, à imprimer ou enregistrer en PDF (chiffres clés, prévision, contexte, courbes, sources), avec un résumé audio en mooré (traduction automatique et voix de synthèse, signalées comme telles).
- **Interface en français ou en mooré** : l'interface est entièrement traduite en mooré par notre modèle de traduction automatique, signalée par un bandeau. Certains textes restent en français (environ 220 chaînes sur 1 301, quand les contrôles du modèle rejettent la traduction). **Mode clair ou sombre**, barre de commande (Ctrl K) pour aller à une province, et mise en page adaptée au téléphone.

## Architecture globale

[![Architecture globale : des sources aux décideurs](docs/schemas/04_architecture_globale.png)](docs/schemas/04_architecture_globale.png)

Deux schémas détaillent chaque partie : la [plateforme de données](docs/schemas/01_pipeline_donnees.png) (ingestion, couches bronze, silver et gold, transformation dbt) et la [science des données](docs/schemas/03_science_donnees.png) (exploration, modélisation, prévision, analyse). Les sources modifiables sont dans [docs/schemas/](docs/schemas/).

- **EtLT** : Python fait le petit « t » (lecture des PDF et Excel, typage, noms harmonisés, retrait des notes cachées) ; dbt fait le grand « T » (schéma en étoile, indicateurs, table de travail du modèle).
- **Grain canonique** : ancienne province (45) × année scolaire × classe × sexe. La carte affiche les 47 provinces et 17 régions du découpage 2025 ; les provinces issues d'une scission sont marquées « estimé ».
- **Idempotent** : chaque relance réécrit les tables en entier ; un fichier déjà téléchargé et inchangé (même SHA-256) n'est pas retéléchargé.
- **Service** : l'API FastAPI lit l'entrepôt en lecture seule et sert la carte, les fiches, le modèle et l'assistant (`api/agent/`) ; le front Next.js (`web/`) se lance avec un serveur ou s'exporte en site statique.

Documents de référence :

| Document | Contenu |
|---|---|
| [docs/sources_donnees.md](docs/sources_donnees.md) | chaque source : origine exacte, extraction, qualité, limites |
| [docs/strategie_etl.md](docs/strategie_etl.md) | décisions d'architecture, étoile, contrôles qualité, table de travail |
| [docs/api-contract.md](docs/api-contract.md) | contrat de l'API |
| [docs/sources/](docs/sources/) | une fiche par source intégrée : producteur, publication, licence, extraction, contrôles |

## Captures

| Accueil | Accueil, mode sombre |
|---|---|
| ![Carte des provinces, taux d'abandon observé en 2023/24](docs/img/accueil-clair.png) | ![Même vue en mode sombre](docs/img/accueil-sombre.png) |
| **Prévision 2024/25 et volet de la province** | **Décider : matrice taux × volume** |
| ![Prévision 2024/25, le Yagha sélectionné avec son intervalle et son rang probable](docs/img/prevision-province.png) | ![Matrice taux prévu contre abandons attendus](docs/img/decider-matrice.png) |
| **Assistant** | **Fiche imprimable** |
| ![Réponse de l'assistant avec ses étapes et la carte en surbrillance](docs/img/assistant.png) | ![Fiche A4 de la province du Yagha](docs/img/fiche-province.png) |
| **Méthode** | **Interface en mooré** |
| ![Page Méthode, chaîne de traitement dessinée](docs/img/methode.png) | ![Atlas avec l'interface traduite en mooré et son bandeau](docs/img/interface-moore.png) |
| **Méthode en mooré** | **Sur un téléphone** |
| ![Page Méthode traduite en mooré, avec le bandeau de traduction automatique](docs/img/methode-moore.png) | <img src="docs/img/mobile-clair.png" alt="Atlas sur un téléphone, mode clair" width="48%"> <img src="docs/img/mobile-sombre.png" alt="Atlas sur un téléphone, mode sombre" width="48%"> |

## Sources intégrées

| Source | Maille | Années |
|---|---|---|
| DGESS, fichier principal du challenge (Excel) | 13 anciennes régions, national | 2015/16 à 2024/25 |
| DGESS, annuaires du primaire (taux de promotion, redoublement, abandon) | 45 provinces × classe × sexe | annuaires 2017/18 à 2024/25, soit les abandons de 2016/17 à 2023/24 |
| INSD, annuaires statistiques régionaux 2024 | province, commune | 2013/14 à 2023/24 |
| OCHA HDX, limites administratives COD-AB v03 | 17 régions, 47 provinces, 351 communes | 2025 |
| OCHA HDX, population COD-PS | 45 provinces | 2023, 2024 |
| WorldPop R2025A, population 5-14 ans | commune | 2020 à 2026 |
| Google Earth Engine, plongements satellitaires AlphaEarth | commune | 2017 à 2025 |
| CONASUR via OCHA HDX, personnes déplacées internes, via le Data Pack | commune (servies par province) | janv. 2019 à mars 2023 |
| INSD, profils régionaux de pauvreté, via le Data Pack | province | 2019 |

Lus mais non utilisés dans l'entrepôt : les rapports mensuels ESU (les écoles fermées viennent des annuaires de l'INSD, qui les citent) et les tableaux de l'EDS 2021.

Convention d'année : l'annuaire de la DGESS d'une année scolaire publie les abandons de l'année précédente (un abandon ne se constate qu'à la rentrée suivante). L'atlas range chaque taux sous l'année pendant laquelle les élèves ont quitté l'école : annuaires 2017/18 à 2024/25, données 2016/17 à 2023/24, comme sur la page Méthode.

Les fichiers fournis par les organisateurs (Excel principal, Data Pack) sont réservés au concours : ils ne sont pas dans le dépôt et se placent à la main dans `data/raw/challenge/` (voir plus bas).

## Relancer le projet

Prérequis : Python 3.12 ou plus, Node.js 22, `make` (Windows, Linux ou macOS : le Makefile choisit
`.venv/Scripts` ou `.venv/bin`). Les variables d'environnement sont décrites dans `.env.example` :
copiez-le en `.env` et remplissez seulement ce qui sert.

La partie mooré (`make audio-mt`, `make audio-tts`, `make ui-mos`) demande nos modèles mooré affinés, qui ne sont pas publiés (`MOORE_MT_REPO`, `MOORE_TTS_DIR` et `HF_TOKEN`). Ses résultats sont fournis précalculés : les chaînes d'interface en mooré sont dans le dépôt (`web/src/messages/mos/`) ; les textes et les audios des fiches voyagent dans le paquet de service de l'API (`make serve-bundle`), pas dans git.

Sur une copie neuve, `make all` lit AlphaEarth dans le cache `data/bronze/alphaearth/`, qui n'est pas dans git : lancez d'abord `make alphaearth` (compte Earth Engine, voir plus bas), sinon l'étape `features` s'arrête en nommant les années manquantes.

```bash
make setup        # environnement Python + dépendances du front
make alphaearth   # copie neuve seulement : remplit le cache AlphaEarth (compte Earth Engine)
make all          # toute la chaîne : sources, silver, entrepôt, modèle, prévision servie
make test         # tests Python
make api          # API sur http://localhost:8000 (documentation : /docs)
make web          # carte sur http://localhost:3017
```

`make all` enchaîne, dans cet ordre :

| Étape | Cible | Ce qu'elle fait |
|---|---|---|
| 1 | `ingest` | sources vers silver (lecture des PDF et Excel, retrait des notes cachées, journal) |
| 2 | `features` | AlphaEarth depuis le cache bronze, puis ACP apprise sur les années d'entraînement |
| 3 | `forecast` | prévision déjà présente vers silver (table vide sur une copie neuve) |
| 4 | `transform` | `dbt build` : étoile, table de travail, tests |
| 5 | `model` | export de `feat_province_annee` dans data/gold, sélection par backtest, test 2023/24, prévision 2024/25 |
| 6 | `forecast` puis `transform-forecast` | la nouvelle prévision entre dans l'entrepôt (seuls les modèles qui la lisent sont reconstruits) |
| 7 | `residus` | quantiles des résidus du backtest, vérifiés contre l'intervalle de la prévision (data/gold/residus_backtest.json) |

`make demo` fait les étapes 3 à 7 à partir des données nettoyées de `data/silver` (sans téléchargement ni lecture des PDF) : il suppose que `data/silver` existe déjà, après un `make ingest` et un `make features`. Autres cibles :

```bash
make build        # étapes 1 à 4 seulement
make livraison    # tables de travail du modèle dans data/gold/livraison_v0.zip
make fiches       # textes des fiches audio (data/gold/audio/*.json)
make corpus       # corpus de documentation de l'assistant (à lancer avant make serve-bundle)
make audio-mt     # traduction mooré des fiches (GPU local, MOORE_PY)
make audio-tts    # voix de synthèse mooré (GPU local, TTS_PY)
make ui-mos       # chaînes d'interface en mooré (traduction automatique)
make serve-bundle # paquet de service de l'API hébergée (jamais dans git ; s'arrête sans le corpus)
make test-web     # tests vitest du front
```

Données à placer avant `make all` :

```
data/raw/challenge/DONNEES_STATISTQUES_ PRESCOLAIRE ET PRIMAIRE_2016_2025_DCB.xlsx
data/raw/challenge/datapack/extract/DataPack_DCB_2026/   (contenu du Data Pack dézippé)
```

Les autres sources se téléchargent seules. AlphaEarth est lu dans le cache `data/bronze/alphaearth/` ; pour le remplir ou le rafraîchir, il faut un compte Earth Engine et un projet Cloud enregistré pour un usage non commercial :

```bash
earthengine authenticate
EE_PROJECT=<id-du-projet> make alphaearth
```

## Arborescence

```
pipeline/
  common/        bronze (téléchargement + manifeste), nettoyage (journal, noms), empreintes des notes cachées
  ingest/        un module par source (bronze -> silver)
  model/         modèle d'abandon : contrat, candidats, backtest, prévision, résidus
  assistant/     corpus de documentation de l'assistant
  fiches/        textes des fiches audio, traduction et voix mooré des fiches (audio_moore.py, GPU local)
  moore/         traduction automatique mooré (modèle, service local), chaînes d'interface
  export_livraison.py   tables de travail pour le modèle
dbt/
  models/        staging -> intermediate -> marts (étoile)
  tests/         contrôles qualité (complétude, sommes, absence de fuite)
api/             FastAPI en lecture seule sur l'entrepôt
  agent/         assistant : boucle d'outils, garde-fous, mode guidé, routes /agent
scripts/         paquet de service et son contrôle d'anonymat (export_serving.py), contrôle du contrat de l'assistant
Dockerfile.api   image de l'API hébergée (registre privé seulement)
render.yaml      hébergement : site statique et API, noms neutres
web/             Next.js + Leaflet (voir web/README.md)
airflow/dags/    même enchaînement que le Makefile, pour un rafraîchissement annuel
tests/           tests Python
docs/            documentation
```

## Qualité des données

- **Tests dbt** : unicité et non-nullité des clés, relations, 45 provinces chaque année, promotion + redoublement + abandon = 100, conservation de la population lors du passage au découpage 2025, plages de valeurs plausibles, absence de fuite d'information dans la table de travail.
- **Tests Python** : lecteurs de fichiers, harmonisation des noms, totaux régionaux égaux au total national.
- **Journal de nettoyage** : `data/silver/journal_nettoyage.csv` (source, localisation, valeur lue, valeur retenue, règle).
- **Notes cachées** : les fichiers fournis contiennent des notes destinées aux assistants d'IA. Elles sont reconnues par empreinte SHA-256 (le texte n'est écrit nulle part dans le code), retirées à l'ingestion et consignées dans le journal ; `tests/test_anonymat.py` vérifie qu'aucune n'apparaît dans les fichiers du dépôt.

## Intégration continue

`.github/workflows/ci.yml` lance, sur chaque push et chaque pull request, les tests Python, `dbt parse`, le contrôle des notes cachées, le lint, les tests vitest et le build du front.

## Licence

Le code est sous licence MIT (voir [LICENSE](LICENSE)). Elle ne couvre pas les données : les fichiers fournis par les organisateurs sont réservés au concours et ne sont pas dans le dépôt, et chaque autre source garde sa propre licence (voir [docs/sources/](docs/sources/)).
