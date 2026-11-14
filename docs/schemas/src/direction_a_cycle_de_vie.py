"""Direction A - 'Cycle de vie': stage cards with big icons, storage band, foundations (course style)."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from xl2 import *  # noqa

reset()
RED, GREEN, PURPLE, BLUE, YELLOW, GREY = "#e8590c", "#2f9e44", "#9c36b5", "#1971c2", "#f08c00", "#868e96"

text("title", 0, 0, 1500, "Du fichier brut à la décision", 30, "#1971c2")
text("sub", 0, 46, 1500, "Pipeline de données du Défi 1 · anticipation du décrochage scolaire", 17, GREY)

# 1. Sources
rect("src", 0, 180, 270, 330, RED, "#fff4e6", sw=2)
text("src-t", 20, 196, 230, "Sources", 20, RED)
srcs = [("tabler/file-spreadsheet", "Excel DGESS"), ("tabler/file-type-pdf", "Annuaires PDF"),
        ("tabler/box-multiple", "Data Pack"), ("tabler/world-www", "HDX · INSD"),
        ("tabler/map-2", "WorldPop"), ("tabler/satellite", "Satellite")]
for i, (ic, lab) in enumerate(srcs):
    cx, cy = 20 + (i % 2) * 125, 240 + (i // 2) * 88
    icon(f"si{i}", ic, cx + 34, cy, 46, RED)
    ctext(f"sl{i}", cx + 57, cy + 50, lab, 13, "#495057", 120)

# platform panel
rect("panel", 320, 110, 1000, 470, "#dee2e6", "#f1f3f5", rounded=True)


def stage(id, x, color, bg, ic, title, logos):
    rect(id, x, 130, 300, 150, color, bg, sw=3)
    icon(id + "-i", ic, x + 20, 150, 64, color)
    text(id + "-t", x + 100, 166, 190, title, 22, color)
    for k, lg in enumerate(logos):
        icon(f"{id}-l{k}", lg, x + 100 + k * 46, 218, 34)


stage("ing", 340, GREEN, "#ebfbee", "tabler/database-export", "Ingestion", ["brand/python", "brand/pandas"])
stage("tr", 670, PURPLE, "#f8f0fc", "tabler/transform", "Transformation", ["brand/dbt", "brand/duckdb"])
stage("sv", 1000, BLUE, "#e7f5ff", "tabler/api", "Service", ["brand/fastapi", "brand/nextdotjs", "brand/leaflet"])
line_arrow("a1", [(642, 205), (668, 205)], GREY, 4)
line_arrow("a2", [(972, 205), (998, 205)], GREY, 4)

# storage band
rect("st", 340, 310, 960, 250, GREY, "#ffffff", sw=2)
text("st-t", 360, 324, 300, "Stockage", 20, "#495057")
tiers = [("bronze", "#a0522d", "fichiers d'origine\n+ manifeste SHA-256", "tabler/files"),
         ("silver", "#868e96", "Parquet nettoyé\njournal de nettoyage", "brand/apacheparquet"),
         ("gold", "#e0a800", "entrepôt en étoile\n52 tests dbt", "brand/duckdb")]
for i, (name, col, desc, logo) in enumerate(tiers):
    x = 380 + i * 310
    icon(f"t{i}", "tabler/database", x, 370, 84, col)
    text(f"t{i}-n", x + 100, 372, 180, name, 22, col)
    text(f"t{i}-d", x + 100, 404, 190, desc, 14, "#495057")
    icon(f"t{i}-l", logo, x + 100, 455, 30, None if logo.startswith("brand") else col)
    if i < 2:
        line_arrow(f"ta{i}", [(x + 245, 412), (x + 300, 412)], GREY, 2)

# big flow arrows
line_arrow("in", [(274, 345), (318, 345)], GREY, 6)
line_arrow("out", [(1322, 345), (1366, 345)], GREY, 6)

# 5. Usages
rect("us", 1370, 150, 300, 390, YELLOW, "#fff9db", sw=2)
text("us-t", 1390, 166, 260, "Usages", 20, YELLOW)
uses = [("tabler/map-2", "Carte du risque"), ("brand/scikitlearn", "Prévision 2024/25"),
        ("tabler/volume", "Fiches audio en mooré"), ("tabler/users", "Décideurs")]
for i, (ic, lab) in enumerate(uses):
    y = 210 + i * 80
    icon(f"ui{i}", ic, 1395, y, 48, None if ic.startswith("brand") else YELLOW)
    text(f"ul{i}", 1460, y + 13, 200, lab, 16, "#495057")

# foundations
line_arrow("rule", [(0, 615), (1670, 615)], "#1971c2", 2, head=False)
found = [("tabler/shield-lock", "Anonymat"), ("tabler/table", "Dictionnaire"),
         ("brand/githubactions", "CI et tests"), ("tabler/topology-star-3", "Architecture"),
         ("brand/apacheairflow", "Orchestration"), ("tabler/git-branch", "Git et revue")]
for i, (ic, lab) in enumerate(found):
    x = 20 + i * 278
    rect(f"f{i}", x, 640, 250, 64, "#adb5bd", "#ffffff", sw=2)
    icon(f"fi{i}", ic, x + 16, 652, 40, None if ic.startswith("brand") else "#495057")
    text(f"fl{i}", x + 68, 662, 170, lab, 17, "#495057")

print(save(sys.argv[1]))
