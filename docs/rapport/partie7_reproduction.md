# 7. La reproduction

**Atlas en ligne :** https://atlas-decrochage.onrender.com

**Prérequis.** Python 3.12 ou plus, Node.js 22 et `make`, sous Windows, Linux ou macOS. Les variables d'environnement sont décrites dans `.env.example`. Seules les clés de l'assistant et le projet Earth Engine en demandent.

**Données à placer à la main.** Les fichiers des organisateurs ne sont pas dans le dépôt : l'Excel principal dans `data/raw/challenge/`, et le Data Pack dézippé dans `data/raw/challenge/datapack/extract/`. Les autres sources se téléchargent seules.

**Ordre des commandes.**

```bash
make setup        # environnement Python et dépendances du front
make alphaearth   # copie neuve seulement : remplit le cache satellite (compte Earth Engine)
make all          # toute la chaîne, des sources à la prévision servie
make test         # 386 tests Python ; make test-web pour le front
make api          # API sur http://localhost:8000
make web          # atlas sur http://localhost:3017
```

`make all` enchaîne : `ingest` (sources vers silver), `features` (composantes satellite), `forecast` (prévision existante vers silver, vide sur une copie neuve), `transform` (`dbt build` et ses tests), `model` (sélection, test 2023/24, prévision 2024/25), de nouveau `forecast` puis `transform-forecast` (la nouvelle prévision entre dans l'entrepôt), enfin `residus` (quantiles d'erreur, vérifiés contre l'intervalle de la prévision). Sur une copie neuve, `make alphaearth` doit passer avant : sinon l'étape `features` s'arrête et nomme les années manquantes.

`make demo` refait les étapes `forecast` à `residus` à partir des données nettoyées de `data/silver`, sans téléchargement ni lecture des PDF. Chaque relance réécrit les tables en entier : deux exécutions donnent le même entrepôt. Un DAG Airflow (`airflow/dags/`) reprend le même ordre pour une mise à jour annuelle.

**Partie mooré.** La traduction et la voix des fiches (`make audio-mt`, `make audio-tts`, `make ui-mos`) demandent un GPU et des modèles non publiés pendant la revue anonyme. Leurs résultats sont fournis : les textes de l'interface en mooré dans le dépôt, les audios dans le paquet de service.

**Service et hébergement.** `make serve-bundle` construit `data/serving/` : un entrepôt réduit à trois tables, les limites simplifiées, les audios, les résumés du modèle et le corpus de l'assistant, avec un contrôle d'absence de notes cachées et de noms. `Dockerfile.api` en fait l'image de l'API, poussée dans un registre privé seulement. `render.yaml` décrit l'hébergement : un site statique (l'export du front Next.js, sans données) et un service pour l'API et l'assistant. Après une période sans visite, le service peut mettre jusqu'à une minute à se réveiller, ce que l'atlas annonce à l'écran.

**Archive du code.**

```bash
git archive --format=zip -o code.zip HEAD^{tree}
```

Archiver l'arbre plutôt que le commit laisse l'identifiant du commit hors de l'archive. Seuls les fichiers suivis par git y entrent : ni `data/`, ni `.env`.

<!-- SOURCES DES CHIFFRES
- Adresse de l'atlas : render.yaml, CORS_ORIGINS = https://atlas-decrochage.onrender.com (service statique atlas-decrochage).
- Prérequis, .env.example, données à placer, commandes : README.md, Relancer le projet ; Makefile, cibles setup, alphaearth, all, demo, test, test-web, api (port 8000), web (port 3017).
- Ordre de make all : Makefile (all = ingest, features, demo ; demo = forecast, transform, model, forecast, transform-forecast, residus).
- features qui s'arrête en nommant les années : README.md, Relancer le projet ; pipeline/common/alphaearth_cache.py.
- 386 tests : python -m pytest --collect-only -q tests.
- Réécriture complète : docs/strategie_etl.md, section 2 (truncate and reload). DAG : README.md, Arborescence (airflow/dags/) ; docs/strategie_etl.md, décision 7.
- Partie mooré non reproductible pendant la revue : README.md, Relancer le projet.
- Paquet de service (3 tables, GeoJSON, audio, modèle, corpus, contrôle notes et noms) : scripts/export_serving.py (docstring, TABLES). Image privée : Dockerfile.api (en-tête). Site statique et service : render.yaml. Démarrage à froid annoncé : docs/strategie_etl.md, décision 6 ; « jusqu'à une minute » : web/src/messages/fr/*.json, clé reveil.titre.
- git archive : README.md, Livrer le code.
-->
