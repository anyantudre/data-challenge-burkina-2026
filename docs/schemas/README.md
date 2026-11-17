# Schémas

| Fichier | Contenu |
|---|---|
| `01_pipeline_donnees` | plateforme de données : sources, ingestion, couches bronze / silver / gold, transformation dbt, service, usages et garanties |
| `02_lignage_donnees` | lignage : comment chaque source devient une table silver, puis un modèle dbt, puis un produit servi |
| `03_science_donnees` | science des données : table de travail, exploration, modélisation (6 candidats, backtest), modèle retenu, prévision 2024/25 réécrite dans l'entrepôt, puis analyse, interprétation, tableau de bord et dépôts |
| `04_architecture_globale` | vue d'ensemble : sources, plateforme avec le bloc Data Scientist, API, atlas, assistant IA, mooré, exploitation, usages et garanties |

Chaque schéma existe en `.excalidraw` (modifiable), `.png` (échelle 2) et `.svg`.

| Schéma | Script |
|---|---|
| 01 | `src/direction_b_architecture.py` |
| 02 | `src/schema_02_lignage.py` |
| 03 | `src/schema_03_science_donnees.py` |
| 04 | `src/schema_04_architecture_globale.py` |

Les schémas 03 et 04 partagent `src/noeuds.py` (nœuds, liens et légende). Les chiffres qu'ils
affichent sont écrits dans les scripts, avec leur origine en tête de fichier : à revoir quand le code
change.

Régénérer un schéma (canevas Excalidraw lancé, par défaut sur http://127.0.0.1:3000 ; un autre port se
choisit avec `PORT` au lancement et `EXPRESS_SERVER_URL` pour les commandes), ici le 04 :

```bash
python docs/schemas/src/schema_04_architecture_globale.py /tmp/s04
npx -y mcp-excalidraw-server clear --yes
npx -y mcp-excalidraw-server add /tmp/s04_shapes.json
npx -y mcp-excalidraw-server import /tmp/s04_icons.excalidraw
npx -y mcp-excalidraw-server export --out docs/schemas/04_architecture_globale.excalidraw
npx -y mcp-excalidraw-server render docs/schemas/04_architecture_globale.excalidraw --out docs/schemas/04_architecture_globale.png --scale 2 --padding 30
npx -y mcp-excalidraw-server render docs/schemas/04_architecture_globale.excalidraw --out docs/schemas/04_architecture_globale.svg --format svg --padding 30
```

Le schéma 01 se rend avec `--padding 10`.

Icônes : Simple Icons (CC0) et Tabler Icons (MIT), voir `src/icons/LICENCES.md`.
