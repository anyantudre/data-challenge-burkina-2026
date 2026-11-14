# Schémas

| Fichier | Contenu |
|---|---|
| `01_pipeline_donnees` | pipeline de bout en bout : sources, ingestion, transformation, service, usages, couches de stockage et fondations transverses |
| `02_lignage_donnees` | lignage : comment chaque source devient une table silver, puis un modèle dbt, puis un produit servi |

Chaque schéma existe en `.excalidraw` (modifiable dans Excalidraw), `.png` et `.svg`.

Pour les régénérer après une modification : `python docs/schemas/src/schema_01_pipeline.py docs/schemas/src <sortie.json>`, puis importer le JSON sur un canevas Excalidraw (`npx -y mcp-excalidraw-server add <sortie.json>`) et exporter.
