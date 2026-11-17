"""Schéma 03 : science des données, de la table de travail aux dépôts (rôles Data Scientist et Data Analyst).

Faits repris du code : 6 candidats (pipeline/model/modeles.py, CANDIDATS ; ridge et gbm par
scikit-learn) ; modèle retenu mediane_province, backtest 2020/21 à 2022/23, test 2023/24, prévision
2024/25 et intervalle à 80 % (data/gold/modele_evaluation.json) ; exploration dans
notebooks/01_exploration.ipynb ; dépôts 04 analyse et 05 interprétation (pipeline/export_depots.py).

Usage : python docs/schemas/src/schema_03_science_donnees.py <préfixe>
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from xl2 import reset, save, text  # noqa: E402
from noeuds import GREY, INK, edge, frame, link, node  # noqa: E402

reset()
ORANGE, BLUE = "#d9480f", "#1971c2"

text("title", -40, -40, 1500, "Science des données", 36, INK)
text("sub", -40, 12, 1500, "de l'entrepôt à la prévision, puis à l'interprétation", 22, GREY)

# entrepôt (source et destination)
node("gold", 60, 330, ["brand/duckdb"], "Entrepôt", "gold")

# Data Scientist
frame("ds", 160, 200, 1300, 280, "Data Scientist", ORANGE, "#fff4e6")
CY = 330
steps = [("tab", 270, ["tabler/table"], "Table de travail", None),
         ("eda", 480, ["brand/jupyter"], "EDA", "notebook"),
         ("mod", 700, [("brand/scikitlearn", None, 62), "brand/pandas", "brand/numpy"], "Modélisation", "6 candidats"),
         ("bt", 920, ["tabler/calendar-time"], "Backtest", "glissant"),
         ("ret", 1125, [("tabler/check", "#2f9e44")], "Modèle retenu", "mediane_province"),
         ("prev", 1340, [("tabler/chart-dots", ORANGE)], "Prévision", "2024/25, 80 %")]
for sid, cx, ic, lab, sub in steps:
    node(sid, cx, CY, ic, lab, sub, w=220 if sid == "mod" else None, color=ORANGE if sid in ("ret", "prev") else None)
link("g-tab", [edge("gold", "r"), edge("tab", "l")])
for (a, *_), (b, *_) in zip(steps, steps[1:]):
    link(f"e-{a}", [edge(a, "r"), edge(b, "l")])

# retour de la prévision dans l'entrepôt, au-dessus du cadre
px, py = edge("prev", "t")
gx, gy = edge("gold", "t")
link("retour", [(px, py), (px, 150), (gx, 150), (gx, gy)])
text("retour-t", 560, 116, 400, "retour dans l'entrepôt", 20, GREY)

# Data Analyst
frame("da", 160, 560, 760, 450, "Data Analyst", BLUE, "#e7f5ff")
RY = 680
node("ana", 270, RY, ["tabler/presentation-analytics"], "Analyse")
node("int", 480, RY, ["tabler/report-analytics"], "Interprétation")
node("tdb", 760, RY, [("tabler/layout-dashboard", BLUE)], "Tableau de bord", "atlas", color=BLUE)
node("dep", 760, 870, ["tabler/file-zip"], "Dépôts", "04 et 05")
node("dec", 1080, RY, [("tabler/users", "#2f9e44")], "Décideurs", shape="ellipse", color="#2f9e44")

lx, ly = edge("gold", "l")
link("g-ana", [(lx, ly), (lx - 40, ly), (lx - 40, RY), edge("ana", "l")])
link("ana-int", [edge("ana", "r"), edge("int", "l")])
ix, iy = edge("int", "r")
FORK = 620
link("int-tdb", [(ix, iy), edge("tdb", "l")])
link("int-dep", [(FORK, iy), (FORK, 870), edge("dep", "l")])
link("tdb-dec", [edge("tdb", "r"), edge("dec", "l")])

print(save(sys.argv[1]))
