"""Direction C - 'Processus ETL': four columns of large monochrome icons, verbs on the arrows."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from xl2 import *  # noqa

reset()
INK, BLUE, GREY = "#1e1e1e", "#1971c2", "#495057"

rect("frame", 0, 0, 1500, 820, INK, "#ffffff", sw=2, rounded=False)
ctext("title", 750, 24, "Le pipeline de données, en quatre étapes", 32, INK, 1200)


def col_icon(id, ic, cx, y, cap, size=72, color=INK):
    icon(id, ic, cx - size / 2, y, size, color)
    ctext(id + "-c", cx, y + size + 6, cap, 15, GREY, 230)


# 1 sources
cx = 170
col_icon("s1", "tabler/file-spreadsheet", cx, 120, "Fichier principal DGESS\n(Excel)")
col_icon("s2", "tabler/file-type-pdf", cx, 270, "Annuaires DGESS et INSD\n(PDF)")
col_icon("s3", "tabler/world-www", cx, 420, "Portails ouverts\n(HDX, WorldPop)")
col_icon("s4", "tabler/satellite", cx, 570, "Images satellite\n(Earth Engine)")
ctext("s-h", cx, 740, "Sources de données", 18, INK)

# 2 transform
cx = 560
col_icon("t1", "tabler/transform", cx, 300, "Zone de préparation", 110, "#2f9e44")
ctext("t1-d", cx, 450, "lecture des PDF, noms harmonisés,\nnotes cachées retirées,\ndoublons vérifiés", 14, GREY, 300)
ctext("t-h", cx, 740, "Python + dbt", 18, INK)
icon("t-l1", "brand/python", cx - 60, 560, 44)
icon("t-l2", "brand/dbt", cx + 16, 560, 44)

# 3 load
cx = 930
col_icon("l1", "tabler/database", cx, 200, "Entrepôt local\n(DuckDB, schéma en étoile)", 96, BLUE)
col_icon("l2", "tabler/table", cx, 440, "Table du modèle\nprovince × année × sexe", 80, BLUE)
ctext("l-h", cx, 740, "Entrepôt", 18, INK)

# 4 serve
cx = 1310
col_icon("d1", "tabler/map-2", cx, 110, "Carte du risque", 64)
col_icon("d2", "tabler/chart-dots", cx, 250, "Prévision 2024/25", 64)
col_icon("d3", "tabler/volume", cx, 390, "Fiches audio en mooré", 64)
col_icon("d4", "tabler/users", cx, 530, "Décideurs et jury", 64)
ctext("d-h", cx, 740, "Usages", 18, INK)

# verbs on arrows
for i, (x0, x1, verb) in enumerate([(285, 450, "Extraire"), (680, 820, "Charger"), (1050, 1220, "Servir")]):
    line_arrow(f"a{i}", [(x0, 380), (x1, 380)], BLUE, 2)
    ctext(f"v{i}", (x0 + x1) / 2, 345, verb, 20, INK, 200)
ctext("v-t", 560, 255, "Transformer", 20, INK, 200)

print(save(sys.argv[1]))
