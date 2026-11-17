# Schémas

| Fichier | Contenu |
|---|---|
| `01_pipeline_donnees` | architecture de la plateforme : sources, ingestion, couches bronze / silver / gold, transformation dbt, service, usages et garanties |
| `02_lignage_donnees` | lignage : comment chaque source devient une table silver, puis un modèle dbt, puis un produit servi |

Chaque schéma existe en `.excalidraw` (modifiable), `.png` et `.svg`.

Régénérer (canevas Excalidraw lancé sur http://127.0.0.1:3000) :

```bash
python docs/schemas/src/direction_b_architecture.py /tmp/pipeline
npx -y mcp-excalidraw-server clear --yes
npx -y mcp-excalidraw-server add /tmp/pipeline_shapes.json
npx -y mcp-excalidraw-server import /tmp/pipeline_icons.excalidraw
npx -y mcp-excalidraw-server export --out docs/schemas/01_pipeline_donnees.excalidraw
```

Icônes : Simple Icons (CC0) et Tabler Icons (MIT), voir `src/icons/LICENCES.md`.
