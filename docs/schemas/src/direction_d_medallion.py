"""Direction D - 'Couches medallion': vertical bronze / silver / gold tiers, sources on top, products below."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from xl2 import *  # noqa

reset()
INK, GREY = "#343a40", "#868e96"

text("title", 0, 0, 1300, "Trois couches, de la source au produit", 30, INK)
text("sub", 0, 46, 1300, "Chaque couche est réécrite en entier à chaque relance : le résultat est reproductible", 17, GREY)

# sources row
srcs = [("tabler/file-spreadsheet", "Excel"), ("tabler/file-type-pdf", "PDF"), ("tabler/file-zip", "Data Pack"),
        ("tabler/world-www", "HDX · INSD"), ("tabler/map-2", "WorldPop"), ("tabler/satellite", "Satellite")]
for i, (ic, lab) in enumerate(srcs):
    cx = 120 + i * 160
    ellipse(f"s{i}", cx - 40, 100, 80, 80, "#e8590c", "#fff4e6", sw=2)
    icon(f"si{i}", ic, cx - 24, 116, 48, "#e8590c")
    ctext(f"sl{i}", cx, 186, lab, 14, "#495057", 140)

tiers = [
    ("br", 250, "#a0522d", "#f8ede5", "Bronze", "fichiers d'origine, intacts\nURL, licence, empreinte SHA-256", ["brand/python"], "ingestion"),
    ("sv", 430, "#868e96", "#f1f3f5", "Silver", "tables Parquet nettoyées\njournal de chaque correction", ["brand/apacheparquet", "brand/pandas"], "nettoyage"),
    ("gd", 610, "#c99a06", "#fff9db", "Gold", "schéma en étoile, table du modèle\n52 tests dbt", ["brand/dbt", "brand/duckdb"], "modélisation"),
]
for id, y, col, bg, name, desc, logos, step in tiers:
    rect(id, 60, y, 900, 130, col, bg, sw=3)
    icon(id + "-i", "tabler/database", 90, y + 25, 80, col)
    text(id + "-n", 190, y + 26, 300, name, 26, col)
    text(id + "-d", 190, y + 66, 450, desc, 15, "#495057")
    for k, lg in enumerate(logos):
        icon(f"{id}-l{k}", lg, 820 - k * 64, y + 37, 52)
    line_arrow(id + "-a", [(510, y - 50), (510, y - 4)], GREY, 3)
    text(id + "-s", 524, y - 40, 200, step, 15, GREY)

# products row
line_arrow("p-a", [(510, 744), (510, 790)], GREY, 3)
text("p-s", 524, 754, 200, "service", 15, GREY)
prods = [("tabler/map-2", "Carte du risque", "#1971c2"), ("brand/scikitlearn", "Prévision", None),
         ("tabler/volume", "Audio en mooré", "#e8590c"), ("tabler/file-zip", "Dépôts", "#495057"),
         ("tabler/users", "Décideurs", "#2f9e44")]
for i, (ic, lab, col) in enumerate(prods):
    cx = 130 + i * 190
    rect(f"p{i}", cx - 60, 800, 120, 100, col or "#f08c00", "#ffffff", sw=2)
    icon(f"pi{i}", ic, cx - 26, 812, 52, col)
    ctext(f"pl{i}", cx, 870, lab, 14, "#495057", 150)

# side rail: foundations
rect("rail", 1010, 250, 250, 490, "#dee2e6", "#f8f9fa")
text("rail-t", 1030, 262, 220, "Garanties", 18, INK)
found = [("tabler/shield-lock", "anonymat"), ("brand/githubactions", "CI à chaque push"),
         ("tabler/test-pipe", "131 tests"), ("tabler/table", "dictionnaire"),
         ("brand/apacheairflow", "DAG annuel"), ("tabler/git-branch", "revue de code")]
for i, (ic, lab) in enumerate(found):
    y = 305 + i * 70
    icon(f"fi{i}", ic, 1030, y, 40, None if ic.startswith("brand") else "#495057")
    text(f"fl{i}", 1084, y + 10, 170, lab, 15, "#495057")

print(save(sys.argv[1]))
