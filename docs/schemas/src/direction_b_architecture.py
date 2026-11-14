"""Pipeline diagram, direction B 'Architecture': tool logos as nodes inside the platform boundary."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from xl2 import *  # noqa

reset()
INK, GREY, BLUE = "#343a40", "#868e96", "#1971c2"

text("title", 0, 0, 1700, "Architecture de la plateforme", 30, INK)
text("sub", 0, 46, 1700, "EtLT batch · relance en une commande · données hors git", 17, GREY)

# --- sources (left) -> collector -> ingestion
srcs = [("tabler/file-spreadsheet", "Excel DGESS", "#2f9e44"), ("tabler/file-type-pdf", "Annuaires PDF", "#e03131"),
        ("tabler/file-zip", "Data Pack", "#e8590c"), ("tabler/world-www", "HDX · INSD", BLUE),
        ("tabler/map-2", "WorldPop", "#0c8599"), ("tabler/satellite", "Earth Engine", "#5f3dc4")]
YS = [130 + i * 82 for i in range(6)]
for i, (ic, lab, col) in enumerate(srcs):
    y = YS[i]
    rect(f"s{i}", 30, y, 62, 62, col, "#ffffff", sw=2)
    icon(f"si{i}", ic, 39, y + 9, 44, col)
    ctext(f"sl{i}", 61, y + 64, lab, 12, "#495057")
    line_arrow(f"sh{i}", [(96, y + 31), (160, y + 31)], GREY, 1, dashed=True, head=False)
line_arrow("bus-in", [(160, YS[0] + 31), (160, YS[-1] + 31)], GREY, 2, dashed=True, head=False)
MID = 316
line_arrow("in", [(160, MID), (240, MID)], GREY, 2, dashed=True)

# --- platform boundary
rect("plat", 210, 100, 1140, 500, INK, "#ffffff", dashed=True, sw=2)
icon("gh", "brand/github", 226, 114, 30)
text("plat-t", 264, 117, 600, "Plateforme · make build", 18, INK)
icon("ci", "brand/githubactions", 1300, 114, 30)
text("ci-t", 1180, 119, 110, "CI locale", 15, GREY)

rect("etl", 480, 200, 560, 230, "#9c36b5", "#f8f0fc", dashed=True)
text("etl-t", 500, 212, 300, "Transformation", 16, "#9c36b5")

nodes = [("py", "brand/python", "Ingestion\nPython", 244),
         ("br", "tabler/database", "bronze\nfichiers bruts", 384),
         ("pq", "brand/apacheparquet", "silver\nParquet", 520),
         ("dbt", "brand/dbt", "modèles\ndbt", 670),
         ("dk", "brand/duckdb", "gold\nDuckDB", 820),
         ("api", "brand/fastapi", "API\nFastAPI", 1090),
         ("js", "tabler/file-text", "JSON\nstatiques", 1228)]
for nid, ic, cap, x in nodes:
    rect(nid, x, MID - 46, 92, 92, "#dee2e6", "#ffffff", sw=1)
    col = "#a0522d" if nid == "br" else ("#495057" if ic.startswith("tabler") else None)
    icon(nid + "-i", ic, x + 16, MID - 30, 60, col)
    ctext(nid + "-c", x + 46, MID + 54, cap, 14, "#495057")
for a, b in zip(["py", "br", "pq", "dbt", "dk", "api"], ["br", "pq", "dbt", "dk", "api", "js"]):
    arrow(f"e-{a}", a, b, GREY, 2, dashed=True)

# quality strip
rect("q", 262, 470, 1060, 104, "#dee2e6", "#f8f9fa")
qual = [("tabler/shield-lock", "notes cachées\nretirées"), ("tabler/file-analytics", "journal de\nnettoyage"),
        ("tabler/test-pipe", "131 tests\ndbt + Python"), ("tabler/table", "dictionnaire\ndes variables"),
        ("brand/apacheairflow", "DAG annuel\nAirflow")]
for i, (ic, cap) in enumerate(qual):
    x = 296 + i * 208
    icon(f"qi{i}", ic, x, 498, 44, None if ic.startswith("brand") else "#495057")
    text(f"qc{i}", x + 54, 499, 150, cap, 14, "#495057")

# --- consumers (right): collector -> circles
cons = [("tabler/map-2", "Carte du risque", BLUE, ["brand/nextdotjs", "brand/leaflet"]),
        ("brand/scikitlearn", "Prévision", None, []),
        ("tabler/volume", "Audio en mooré", "#e8590c", []),
        ("tabler/file-zip", "Dépôts", "#495057", []),
        ("tabler/users", "Décideurs", "#2f9e44", [])]
CY = [118 + i * 96 for i in range(5)]
line_arrow("out", [(1324, MID), (1400, MID)], GREY, 2, dashed=True, head=False)
line_arrow("bus-out", [(1400, CY[0] + 39), (1400, CY[-1] + 39)], GREY, 2, dashed=True, head=False)
for i, (ic, cap, col, logos) in enumerate(cons):
    y = CY[i]
    ellipse(f"c{i}", 1440, y, 78, 78, col or "#f08c00", "#ffffff", sw=2)
    icon(f"ci{i}", ic, 1457, y + 17, 44, col)
    line_arrow(f"ca{i}", [(1400, y + 39), (1436, y + 39)], GREY, 1, dashed=True)
    text(f"cc{i}", 1530, y + (16 if logos else 28), 180, cap, 16, "#495057")
    for k, lg in enumerate(logos):
        icon(f"cl{i}{k}", lg, 1530 + k * 32, y + 44, 24)

print(save(sys.argv[1]))
