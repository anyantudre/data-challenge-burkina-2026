# Schémas

| Fichier | Contenu |
|---|---|
| `01_pipeline_donnees` | architecture de bout en bout : sources, ingestion, couches bronze / silver / gold, transformation dbt, modélisation (candidats, backtest, prévision et intervalle réécrits dans l'entrepôt), service (API, atlas, assistant, mooré), usages et garanties |
| `02_lignage_donnees` | lignage : comment chaque source devient une table silver, puis un modèle dbt, puis un produit servi |

Chaque schéma existe en `.excalidraw` (modifiable), `.png` et `.svg`.

Régénérer le schéma 01 (canevas Excalidraw lancé, par défaut sur http://127.0.0.1:3000 ; un autre port se
choisit avec `PORT` au lancement et `EXPRESS_SERVER_URL` pour les commandes) :

```bash
python docs/schemas/src/schema_01_bout_en_bout.py /tmp/pipeline
npx -y mcp-excalidraw-server clear --yes
npx -y mcp-excalidraw-server add /tmp/pipeline_shapes.json
npx -y mcp-excalidraw-server import /tmp/pipeline_icons.excalidraw
npx -y mcp-excalidraw-server export --out docs/schemas/01_pipeline_donnees.excalidraw
npx -y mcp-excalidraw-server render docs/schemas/01_pipeline_donnees.excalidraw --out docs/schemas/01_pipeline_donnees.png --scale 2 --padding 30
npx -y mcp-excalidraw-server render docs/schemas/01_pipeline_donnees.excalidraw --out docs/schemas/01_pipeline_donnees.svg --format svg --padding 30
```

Les chiffres du schéma 01 sont écrits dans le script, avec leur origine en tête de fichier : à revoir
quand le code change (candidats du modèle, outils de l'assistant, nombre de tests, fiches audio).

Icônes : Simple Icons (CC0) et Tabler Icons (MIT), voir `src/icons/LICENCES.md`.
