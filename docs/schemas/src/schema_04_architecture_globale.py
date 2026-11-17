"""Schéma 04 : architecture globale, des sources aux décideurs.

Regroupe le schéma 01 (plateforme de données) et le schéma 03 (science des données). Faits repris
du code : 6 candidats (pipeline/model/modeles.py), prévision 2024/25 réécrite dans l'entrepôt
(pipeline/ingest/forecast.py), API en lecture seule (api/main.py), assistant Claude puis Gemini puis
Groq (render.yaml, AGENT_PROVIDERS), mooré précalculé (pipeline/fiches/audio_moore.py), site
statique + API (render.yaml), 5 dépôts (pipeline/export_depots.py), CI sur runner auto-hébergé
(.github/workflows), DAG annuel (airflow/dags). Tests : 378 Python (pytest --collect-only),
25 dbt (dbt ls --resource-type test), 157 web (npm test), soit 560.

Usage : python docs/schemas/src/schema_04_architecture_globale.py <préfixe>
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from xl2 import ctext, icon, rect, reset, save, text  # noqa: E402
from noeuds import GREY, INK, MUTED, edge, frame, legend, link, node  # noqa: E402

reset()
ORANGE, BLUE, PURPLE, GREEN, VIOLET = "#d9480f", "#1971c2", "#9c36b5", "#2f9e44", "#5f3dc4"

text("title", 0, 0, 1000, "Architecture globale", 36, INK)
text("sub", 0, 50, 1000, "des sources aux décideurs · EtLT batch · make all", 22, GREY)
legend(1010, 62)

# ------------------------------------------------------------------ sources
srcs = [("tabler/file-spreadsheet", "DGESS", GREEN), ("tabler/file-type-pdf", "Annuaires", "#e03131"),
        ("tabler/building-bank", "INSD", BLUE), ("tabler/map-2", "HDX", "#0c8599"),
        ("tabler/map-pin", "WorldPop", "#0c8599"), ("tabler/satellite", "AlphaEarth", VIOLET),
        ("tabler/file-zip", "Data Pack", "#e8590c")]
BUS = 150
for i, (ic, lab, col) in enumerate(srcs):
    cy = 200 + i * 118
    rect(f"s{i}", 26, cy - 34, 68, 68, col, "#ffffff", sw=2)
    icon(f"si{i}", ic, 38, cy - 22, 44, col)
    ctext(f"sl{i}", 60, cy + 40, lab, 19, MUTED)
    link(f"sh{i}", [(94, cy), (BUS, cy)], head=False, sw=1)
link("bus-in", [(BUS, 200), (BUS, 200 + 6 * 118)], head=False)

# ------------------------------------------------------------------ plateforme
rect("plat", 190, 120, 1130, 980, INK, "#ffffff", dashed=True, sw=2)
icon("gh", "brand/github", 208, 134, 30)
text("plat-t", 248, 136, 400, "Plateforme de données", 24, INK)
text("plat-r", 520, 140, 500, "Data Engineer, Data Architect", 20, GREY)

frame("etl", 736, 176, 366, 196, "Transformation", PURPLE, "#f8f0fc")
RA = 274
row = [("py", 270, "brand/python", "Ingestion"), ("br", 440, ("tabler/database", "#a0522d"), "bronze"),
       ("pq", 610, "brand/apacheparquet", "silver"), ("dbt", 800, "brand/dbt", "dbt"),
       ("gold", 1000, "brand/duckdb", "gold")]
for nid, cx, ic, lab in row:
    node(nid, cx, RA, [ic], lab)
link("in", [(BUS, RA), edge("py", "l")])
for (a, *_), (b, *_) in zip(row, row[1:]):
    link(f"e-{a}", [edge(a, "r"), edge(b, "l")])

# Data Scientist, dans la plateforme
frame("ds", 560, 440, 710, 254, "Data Scientist", ORANGE, "#fff4e6")
RB = 566
node("mod", 800, RB, [("brand/scikitlearn", None, 62), "brand/pandas", "brand/numpy"], "Modélisation", "6 candidats", w=230)
node("prev", 1180, RB, [("tabler/chart-dots", ORANGE)], "Prévision", "2024/25", color=ORANGE)
link("mod-prev", [edge("mod", "r"), edge("prev", "l")])
gx, gy, gw, gh = 952, RA - 48, 96, 96
link("feat", [(gx + 6, gy + gh), (gx + 6, 404), (800, 404), edge("mod", "t")])
link("retour", [edge("prev", "t"), (1180, 414), (gx + 90, 414), (gx + 90, gy + gh)])

# service
RC = 880
node("api", 800, RC, ["brand/fastapi"], "API")
link("lecture", [edge("gold", "r"), (1300, RA), (1300, 740), (800, 740), edge("api", "t")], "lecture")
node("ag", 430, 800, [("tabler/robot", VIOLET, 58), ("brand/claude", None, 40), ("brand/googlegemini", None, 40)],
     "Assistant IA", "Claude, Gemini, Groq", color=VIOLET)
node("mos", 430, 980, [("tabler/language", "#e8590c", 58), ("brand/huggingface", None, 50)],
     "Mooré", "traduction, voix", color="#e8590c")
node("web", 1130, RC, ["brand/nextdotjs", "brand/leaflet"], "Atlas", "site statique")
ax, ay = edge("ag", "r")
mx, my = edge("mos", "r")
link("ag-api", [(ax, ay), (650, ay), (650, RC - 16), (752, RC - 16)])
link("mos-api", [(mx, my), (650, my), (650, RC + 16), (752, RC + 16)])
link("api-web", [edge("api", "r"), edge("web", "l")])

# ------------------------------------------------------------------ exploitation et usages (droite)
OB, OX = 1370, 1400


def out(id, cy, ic, col, label, kind):
    node(id, OX + 40, cy, [(ic, col, 44)], None, w=80, color=col or BLUE, shape="ellipse")
    text(id + "-t", OX + 96, cy - 13, 280, label, 21, MUTED)
    link(id + "-c", [(OB, cy), (OX - 2, cy)], kind, sw=1)


text("exp-t", OX, 128, 300, "Exploitation", 21, BLUE)
for k, (ic, col, lab) in enumerate([("tabler/server", BLUE, "Hébergement"), ("brand/githubactions", None, "CI auto-hébergée"),
                                    ("brand/apacheairflow", None, "DAG annuel Airflow")]):
    out(f"x{k}", 210 + k * 110, ic, col, lab, "deploiement")
link("dep-bus", [(OB, 210), (OB, 430)], "deploiement", head=False)
link("dep-in", [(1320, 320), (OB, 320)], "deploiement", head=False)

text("use-t", OX, 540, 300, "Usages", 21, GREEN)
out("dec", 620, "tabler/users", GREEN, "Décideurs", "flux")
frame("da", OX - 6, 690, 366, 216, "Data Analyst", BLUE, "#e7f5ff")
node("ana", 1490, 790, [("tabler/presentation-analytics", BLUE, 44)], "Analyse", w=80, color=BLUE, shape="ellipse")
node("tdb", 1660, 790, [("tabler/layout-dashboard", BLUE, 44)], "Tableau de bord", w=80, color=BLUE, shape="ellipse")
link("da-c", [(OB, 790), (OX - 8, 790)], sw=1)
out("depots", 990, "tabler/file-zip", MUTED, "Dépôts, 5 zips", "flux")
link("use-bus", [(OB, 620), (OB, 990)], head=False)
link("web-out", [edge("web", "r"), (OB, RC)], head=False)

# ------------------------------------------------------------------ garanties
GY = 1140
rect("q", 0, GY, 1770, 110, "#dee2e6", "#f8f9fa")
qual = [("tabler/shield-lock", "notes cachées\nretirées"), ("tabler/file-analytics", "journal de\nnettoyage"),
        ("tabler/test-pipe", "560 tests"), ("tabler/table", "dictionnaire\ndes données"),
        ("tabler/check", "anonymat\nvérifié"), ("tabler/git-branch", "données\nhors git")]
for i, (ic, cap) in enumerate(qual):
    x = 30 + i * 292
    icon(f"qi{i}", ic, x, GY + 31, 48, MUTED)
    n = cap.count("\n") + 1
    text(f"qc{i}", x + 60, GY + 55 - n * 21 * 1.25 / 2, 220, cap, 21, MUTED)

print(save(sys.argv[1]))
