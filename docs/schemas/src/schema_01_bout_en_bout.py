"""Schéma 01, de bout en bout : sources, plateforme de données, modélisation, service, usages, garanties.

Les chiffres viennent du code et des données :
- 6 candidats : pipeline/model/modeles.py (CANDIDATS) ; modèle retenu, années du backtest, du test et
  de la prévision : data/gold/modele_evaluation.json ;
- 17 outils et 5 tours : api/agent/schemas.py (TOOL_ARGS, LIMITS["tool_rounds"]) ;
- classes de risque : api/main.py (RISK_CLASSES) ;
- 31 modèles et 25 tests dbt : `dbt ls --resource-type model|test` ; 378 tests Python :
  `pytest --collect-only tests` ; 153 tests web : `npx vitest list` ;
- 77 fiches audio : data/gold/audio/*.mp3.

Usage : python docs/schemas/src/schema_01_bout_en_bout.py <préfixe> (écrit <préfixe>_shapes.json et
<préfixe>_icons.excalidraw, voir docs/schemas/README.md).
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from xl2 import *  # noqa

reset()
INK, GREY, MUTED = "#343a40", "#868e96", "#495057"
BLUE, PURPLE, ORANGE, GREEN, TEAL = "#1971c2", "#9c36b5", "#d9480f", "#2f9e44", "#0c8599"
FS, FD = 22, 18  # titre et détail des boîtes


def seg(id, pts, color=GREY, sw=2, dashed=True):
    """Trait sans flèche (bus et raccords) : élément `line` d'Excalidraw."""
    x0, y0 = pts[0]
    SHAPES.append({"id": id, "type": "line", "x": x0, "y": y0, "points": [[x - x0, y - y0] for x, y in pts],
                   "strokeColor": color, "strokeWidth": sw, "roughness": 0,
                   "strokeStyle": "dashed" if dashed else "solid"})


def box(id, x, y, w, h, title, detail="", color=INK, bg="#ffffff", top=None, fs=FS, fd=FD):
    """Boîte : titre dans la couleur de l'étape, détail en gris ; `top` fixe le haut du texte."""
    rect(id, x, y, w, h, color, bg, sw=2)
    n = detail.count("\n") + 1 if detail else 0
    th = fs * 1.25 + (n * fd * 1.25 + 8 if detail else 0)
    y0 = top if top is not None else y + (h - th) / 2
    text(id + "-t", x + 16, y0, w - 24, title, fs, color)
    if detail:
        text(id + "-d", x + 16, y0 + fs * 1.25 + 8, w - 24, detail, fd, MUTED)


text("title", 0, 0, 1700, "Architecture de bout en bout", 36, INK)
text("sub", 0, 52, 1700, "EtLT batch · toute la chaîne en une commande (make all) · données hors git", 22, GREY)

# ------------------------------------------------------------------ sources (gauche)
srcs = [("tabler/file-spreadsheet", "DGESS\nExcel principal", GREEN),
        ("tabler/file-type-pdf", "DGESS\nannuaires primaire", "#e03131"),
        ("tabler/building-bank", "INSD annuaires\nrégionaux", BLUE),
        ("tabler/map-2", "HDX COD-AB\nlimites 2025", TEAL),
        ("tabler/users", "HDX COD-PS\npopulation", TEAL),
        ("tabler/map-pin", "WorldPop\n5 à 14 ans", TEAL),
        ("tabler/satellite", "Earth Engine\nAlphaEarth", "#5f3dc4")]
BUS_X = 292
ys = []
for i, (ic, lab, col) in enumerate(srcs):
    y = 140 + i * 92
    ys.append(y + 30)
    rect(f"s{i}", 0, y, 60, 60, col, "#ffffff", sw=2)
    icon(f"si{i}", ic, 9, y + 9, 42, col)
    text(f"sl{i}", 72, y + 6, 210, lab, 19, MUTED)
    seg(f"sh{i}", [(262, y + 30), (BUS_X, y + 30)], GREY, 1)

# Data Pack : trois sources regroupées
DP_Y = 800
rect("dp", 0, DP_Y, 282, 330, "#e8590c", "#fff9f5", dashed=True, sw=2)
icon("dpi", "tabler/file-zip", 14, DP_Y + 12, 34, "#e8590c")
text("dpt", 56, DP_Y + 16, 220, "Data Pack", 21, "#e8590c")
pack = [("tabler/school", "ESU, écoles\nfermées"), ("tabler/arrows-shuffle", "CONASUR\ndéplacés internes"),
        ("tabler/report-analytics", "INSD, pauvreté\nprovinciale")]
for i, (ic, lab) in enumerate(pack):
    y = DP_Y + 66 + i * 86
    rect(f"p{i}", 14, y, 56, 56, "#e8590c", "#ffffff", sw=2)
    icon(f"pi{i}", ic, 22, y + 8, 40, "#e8590c")
    text(f"pl{i}", 80, y + 4, 200, lab, 19, MUTED)
ys.append(DP_Y + 165)
seg("sh-dp", [(282, DP_Y + 165), (BUS_X, DP_Y + 165)], GREY, 1)
seg("bus-in", [(BUS_X, ys[0]), (BUS_X, ys[-1])], GREY, 2)

# ------------------------------------------------------------------ plateforme
PX0, PX1, PY0, PY1 = 312, 1400, 110, 1300
rect("plat", PX0, PY0, PX1 - PX0, PY1 - PY0, INK, "#ffffff", dashed=True, sw=2)
icon("gh", "brand/github", 330, 126, 32)
text("plat-t", 372, 128, 600, "Plateforme de données", 24, INK)

# ligne 1 : ingestion, couches, transformation
rect("etl", 900, 168, 472, 236, PURPLE, "#f8f0fc", dashed=True, sw=2)
text("etl-t", 918, 178, 300, "Transformation", 20, PURPLE)
NY = 290  # haut des nœuds
nodes = [("py", "brand/python", "Ingestion\nPython", 340),
         ("br", "tabler/database", "bronze\nfichiers d'origine", 530),
         ("pq", "brand/apacheparquet", "silver\nParquet", 730),
         ("dbt", "brand/dbt", "dbt sur DuckDB\n31 modèles", 930),
         ("dk", "brand/duckdb", "gold, étoile\nfeat_province_annee", 1150)]
for nid, ic, cap, x in nodes:
    rect(nid, x, NY, 92, 92, "#dee2e6", "#ffffff", sw=1)
    col = "#a0522d" if nid == "br" else None
    icon(nid + "-i", ic, x + 16, NY + 16, 60, col)
    ctext(nid + "-c", x + 46, NY - 56, cap, 19, MUTED)
line_arrow("in", [(BUS_X, NY + 46), (336, NY + 46)], GREY, 2, dashed=True)
for (a, _, _, xa), (b, _, _, xb) in zip(nodes, nodes[1:]):
    line_arrow(f"e-{a}", [(xa + 96, NY + 46), (xb - 4, NY + 46)], GREY, 2, dashed=True)

# ligne 2 : modélisation (rôle data scientist)
MY0, MY1 = 470, 790
rect("mod", 330, MY0, 980, MY1 - MY0, ORANGE, "#fff4e6", dashed=True, sw=2)
text("mod-t", 640, MY0 + 12, 700, "Modélisation · rôle data scientist", 20, ORANGE)
BY0, BH = MY0 + 56, 248
mb = [("m1", 350, 200, "Table de travail", "feat_province_annee\n45 provinces\n× année × sexe\ncible : taux\nd'abandon"),
      ("m2", 576, 262, "6 candidats", "persistance\nmoyenne_province\nmediane_province\nridge, gbm, gbm_robuste\nbacktest glissant\n2020/21 à 2022/23"),
      ("m3", 864, 206, "Modèle retenu", "mediane_province\nMAE backtest 12,7\n\ntest sur 2023/24,\nannée gardée\nde côté"),
      ("m4", 1096, 198, "Prévision 2024/25", "intervalle à 80 %\nquantiles des\nrésidus du backtest\n\nfct_indicator\nkind = forecast")]
for mid, x, w, t, d in mb:
    box(mid, x, BY0, w, BH, t, d, ORANGE, "#ffffff", top=BY0 + 14, fs=21, fd=18)
for (a, xa, wa, *_), (b, xb, *_) in zip(mb, mb[1:]):
    line_arrow(f"e-{a}", [(xa + wa + 2, BY0 + BH / 2), (xb - 3, BY0 + BH / 2)], ORANGE, 2)
# table de travail exportée depuis l'entrepôt ; prévision réécrite dans l'entrepôt
line_arrow("feat", [(976, NY + 96), (976, 440), (450, 440), (450, BY0 - 4)], ORANGE, 2, dashed=True)
line_arrow("back", [(1196, BY0 - 2), (1196, NY + 96)], ORANGE, 2)
text("back-l", 1206, 408, 190, "forecast_province\n.parquet", 17, ORANGE)

# ligne 3 : service
SY0, SY1 = 850, 1270
GOLD_R = 1150 + 92
line_arrow("gold-api", [(GOLD_R + 2, NY + 46), (1388, NY + 46), (1388, 822), (465, 822), (465, SY0 - 3)], GREY, 2, dashed=True)
text("ro", 560, 794, 600, "lecture seule", 18, GREY)
box("api", 340, SY0, 250, SY1 - SY0, "API FastAPI",
    "lit l'entrepôt\nen lecture seule\n\nclasses de risque\nseuils 5, 10, 20 %\n\nrang prévu\n\nrésidus du backtest\n(/model)",
    "#0b7285", "#ffffff", top=SY0 + 86)
icon("api-i", "brand/fastapi", 352, SY0 + 16, 56)
box("ag", 626, SY0, 384, 196, "Assistant",
    "boucle d'outils : 17 outils, 5 tours\nClaude, puis Gemini, puis Groq,\nsinon mode guidé sans modèle\nchaque nombre vérifié sur les outils\ncorpus de documentation", "#5f3dc4", "#ffffff")
box("mos", 626, SY0 + 236, 384, SY1 - SY0 - 236, "Mooré, livré précalculé",
    "modèle de traduction du projet :\ninterface et textes des fiches\nvoix de synthèse : 77 fiches audio", "#e8590c", "#ffffff")
box("web", 1046, SY0, 330, SY1 - SY0, "Atlas Next.js",
    "export statique\n\ncarte du risque\nclassement, rang probable\noutils Décider\nfiches imprimables\npage Méthode\nassistant intégré",
    INK, "#ffffff", top=SY0 + 86)
icon("web-i1", "brand/nextdotjs", 1062, SY0 + 20, 44)
icon("web-i2", "brand/leaflet", 1118, SY0 + 20, 44)
for k, (y, x0, x1) in enumerate([(SY0 + 98, 594, 622), (SY0 + 216, 594, 1042), (SY0 + 330, 594, 622),
                                (SY0 + 98, 1014, 1042), (SY0 + 330, 1014, 1042)]):
    line_arrow(f"sv{k}", [(x0, y), (x1, y)], GREY, 2, dashed=True)

# ------------------------------------------------------------------ usages (droite)
outs = [("tabler/users", "Décideurs", GREEN),
        ("tabler/server", "Hébergement\nsite statique + API", BLUE),
        ("tabler/file-zip", "Dépôts du\nchallenge, 5 zips", MUTED),
        ("tabler/package", "Livraisons au\ndata scientist", ORANGE),
        ("brand/githubactions", "CI sur runner\nauto-hébergé", None),
        ("brand/apacheairflow", "DAG annuel\nAirflow", None)]
OX, OBUS = 1450, 1424
oy = [150 + i * 196 for i in range(len(outs))]
seg("out", [(1376 + 4, SY0 + 216), (OBUS, SY0 + 216)], GREY, 2)
seg("bus-out", [(OBUS, oy[0] + 38), (OBUS, oy[-1] + 38)], GREY, 2)
for i, (ic, cap, col) in enumerate(outs):
    y = oy[i]
    ellipse(f"c{i}", OX, y, 76, 76, col or "#1971c2", "#ffffff", sw=2)
    icon(f"ci{i}", ic, OX + 17, y + 17, 42, col)
    line_arrow(f"ca{i}", [(OBUS, y + 38), (OX - 4, y + 38)], GREY, 1, dashed=True)
    n = cap.count("\n") + 1
    text(f"cc{i}", OX + 90, y + 38 - n * 20 * 1.25 / 2, 220, cap, 20, MUTED)

# ------------------------------------------------------------------ garanties
GY = 1340
rect("q", 0, GY, 1720, 120, "#dee2e6", "#f8f9fa")
qual = [("tabler/shield-lock", "notes cachées\nretirées, vérifiées"), ("tabler/file-analytics", "journal de\nnettoyage"),
        ("tabler/test-pipe", "378 tests Python\n25 dbt, 153 web"), ("tabler/table", "dictionnaire\ndes données"),
        ("tabler/check", "contrôle\nd'anonymat"), ("tabler/git-branch", "aucune donnée\ndans git")]
for i, (ic, cap) in enumerate(qual):
    x = 24 + i * 284
    icon(f"qi{i}", ic, x, GY + 34, 50, MUTED)
    text(f"qc{i}", x + 62, GY + 35, 210, cap, 19, MUTED)

print(save(sys.argv[1]))
