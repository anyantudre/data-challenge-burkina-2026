import sys
sys.path.insert(0, sys.argv[1])
from xl import *

SRC = ("#c92a2a", "#fff5f5")
SIL = ("#5c636a", "#f1f3f5")
STG = ("#862e9c", "#f8f0fc")
STAR = ("#946c00", "#fff9db")
OUT = ("#1864ab", "#e7f5ff")

X = [0, 340, 700, 1030, 1380]
W = [300, 320, 290, 310, 330]


def y(i):
    return 150 + i * 100


def cell(id, col, row, text, colors, dashed=False, h=72):
    s, b = colors
    rect(id, X[col], y(row), W[col], h, s, b, dashed=dashed, sw=1)
    lines = text.split("\n")
    fs = 15
    th = fs * 1.25 + (len(lines) - 1) * 13 * 1.25 + (4 if len(lines) > 1 else 0)
    y0 = y(row) + (h - th) / 2
    txt(id + "-t", X[col] + 12, y0, W[col] - 20, lines[0], fs, s)
    if len(lines) > 1:
        txt(id + "-d", X[col] + 12, y0 + fs * 1.25 + 4, W[col] - 20, "\n".join(lines[1:]), 13, "#495057")


txt("title", 0, 0, 1700, "Lignage des données : comment chaque source devient une table", 28)
txt("sub", 0, 44, 1700, "Python nettoie (petit t), dbt modélise (grand T). Clé commune : P-codes HDX, ancienne province × année scolaire.", 16, "#868e96")
heads = ["Fichier source", "silver · Parquet (Python)", "staging + intermediate (dbt)", "étoile · dimensions et faits", "marts et produits servis"]
cols = [SRC, SIL, STG, STAR, OUT]
for i, h in enumerate(heads):
    s, b = cols[i]
    rect(f"h{i}", X[i], 90, W[i], 40, s, b, sw=2)
    txt(f"h{i}-t", X[i] + 12, 100, W[i] - 20, h, 16, s)

rows = [
    ("DGESS · fichier principal\nExcel 14 feuilles, 2015-2024", "dgess_region\nformat long, 14 notes retirées", "stg_dgess_region", "fct_region_dgess\n13 régions + national × 10 ans", False),
    ("DGESS · annuaires, tableau I.8\nPDF 2017/18 à 2024/25", "dgess_flux_pdf\n= CSV du Data Pack à 100 %", "stg_dgess_flux\nannuaire N : flux N-1 → N", "fct_flux_scolaire\npublié + recalculé signé", False),
    ("DGESS · annuaires, III.3 et I.1\neffectifs, redoublants, enseignants", "dgess_effectifs\nflux_recalcule (UNESCO)", "stg_dgess_effectifs\nstg_dgess_flux_recalcule", "fct_effectifs\nprovince × année × classe × sexe", False),
    ("OCHA HDX · COD-AB v03\nlimites 2025 + anciens codes", "admin_* · crosswalk_commune\n351 communes, ancien ↔ nouveau", "stg_admin_commune\nstg_admin_area", "dim_province (45) · dim_unit\nrégion 13 et 17, scission", False),
    ("OCHA HDX · COD-PS\n45 anciennes provinces", "population_province_old\nsexe × âge, 2023-2024", "int_commune_weight\nint_population_school_age", "", False),
    ("WorldPop R2025A\nrasters 100 m", "worldpop_commune\n351 communes × 7 ans", "int_pop_province_old\nint_worldpop_school_age", "", False),
    ("INSD · annuaires régionaux 2024\n13 PDF", "insd_education_commune\n384/384 communes rattachées", "stg_insd_*\nint_insd_indicators", "", False),
    ("Earth Engine · AlphaEarth\n64 bandes annuelles", "alphaearth_commune\n351 communes × 9 ans", "", "feat_alphaearth_commune\nvariables du modèle", False),
    ("Data Pack · ESU, PDI,\npauvreté, EDS 2021", "esu_fermetures · pdi_commune\ncontexte_province", "", "fct_contexte\nécoles fermées, PDI, pauvreté", False),
]
for r, (a, b, c, d, dashed) in enumerate(rows):
    cell(f"a{r}", 0, r, a, SRC)
    cell(f"b{r}", 1, r, b, SIL, dashed=dashed)
    arrow(f"a{r}", f"b{r}", "#868e96")
    last = f"b{r}"
    if c:
        cell(f"c{r}", 2, r, c, STG, dashed=dashed)
        arrow(last, f"c{r}", "#868e96")
        last = f"c{r}"
    if d:
        cell(f"d{r}", 3, r, d, STAR, dashed=dashed)
        arrow(last, f"d{r}", "#868e96")
        last = f"d{r}"
    rows[r] = (a, b, c, d, dashed, last)

# products
cell("p-mart", 4, 1, "mart_abandon_province\ncible : abandon CP1-CM1 par sexe", OUT)
rect("p-feat", X[4], y(2), W[4], 172, OUT[0], OUT[1], sw=2)
txt("p-feat-t", X[4] + 12, y(2) + 14, W[4] - 20, "feat_province_annee", 16, OUT[0])
txt("p-feat-d", X[4] + 12, y(2) + 40, W[4] - 20,
    "1 ligne = province × année scolaire × sexe\ncible pondérée et recalculée, t-1, t-2\nélèves par maître, population, contexte\ntrain ≤ 2022 · test 2023 · prédiction 2024", 13, "#495057")
rect("p-ind", X[4], y(4) + 30, W[4], 242, OUT[0], OUT[1], sw=2)
txt("p-ind-t", X[4] + 12, y(4) + 44, W[4] - 20, "fct_indicator", 16, OUT[0])
txt("p-ind-d", X[4] + 12, y(4) + 70, W[4] - 20,
    "1 ligne = unité × année × indicateur\nobservé ou prévision (lo, hi)\nlu par l'API et la carte\n47 provinces · 17 régions · 351 communes\ndrapeau « estimé » pour les scissions", 13, "#495057")
cell("p-ae", 4, 7, "variables satellitaires\nACP sur les années d'entraînement", OUT, dashed=True)

arrow("d1", "p-mart", "#1864ab")
arrow("p-mart", "p-feat", "#1864ab")
arrow("d3", "p-feat", "#1864ab")
arrow("d2", "p-feat", "#1864ab")
# fct_contexte -> feat: routed up the corridor between the last two columns
_x0, _y0 = X[3] + W[3], y(8) + 36
E.append({"id": "ctx-feat", "type": "arrow", "x": _x0, "y": _y0,
          "points": [[0, 0], [18, 0], [18, y(3) + 40 - _y0], [36, y(3) + 40 - _y0]],
          "strokeColor": "#1864ab", "strokeWidth": 2, "roughness": 0, "strokeStyle": "solid"})
arrow("c4", "p-ind", "#1864ab")
arrow("c5", "p-ind", "#1864ab")
arrow("c6", "p-ind", "#1864ab")
arrow("d7", "p-ae", "#1864ab", dashed=True)

txt("leg", 0, y(9) + 10, 1700,
    "Contour plein : intégré et testé (52 tests dbt, 79 tests Python).   Contour pointillé : en cours ou prévu.   "
    "Chaque table silver garde la trace de sa source (fichier, page ou cellule) ; chaque correction est consignée dans journal_nettoyage.csv.",
    14, "#868e96")
print(save(sys.argv[2]))
