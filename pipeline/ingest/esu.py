"""School closures and reopenings from the ST-ESU / DGESS monthly emergency-education reports.

Folder 01_Education_MENAPLN_DGESS/ESU_Rapports_mensuels of the Data Pack: 24 monthly reports
(Nov 2021 - Feb 2026) plus one CONASUR IDP dashboard, which is not an ESU report and is skipped.

Where the numbers come from:
- 8 reports have a text layer (2021-22 and Jan/Feb 2026): lines are rebuilt from the PDF itself
  (PyMuPDF line boxes grouped by height), methode = 'texte'.
- 16 reports are scans without a text layer: we use the OCR CSV twin of the Data Pack
  (methode = 'OCR'), after removing the hidden notes. A value is kept only if every cell of the row
  is a well-formed number; digits are never repaired.

What is extracted:
- Table rows (region x province x school level): closed schools, pupils and teachers affected,
  and the same for reopened schools. A row needs its 7 numbers (schools, pupils F/G/T,
  teachers F/H/T) and must satisfy F + G = T and F + H = T to be kept as checked.
- Narrative sentences: national stock of closed / reopened schools and, in 2021-2023 reports,
  the totals per region (all levels together).
- 2026 reports (17 new regions, reopenings only): table 2 "ensemble des structures rouvertes".

Checks (column controle_ok): province sums = region 'Total' row; region totals = national
'TOTAL <level>' row; narrative regions = narrative national. NA when nothing to compare with.
"""

from __future__ import annotations

import csv
import re
from datetime import date
from pathlib import Path

import pandas as pd
import pymupdf

from pipeline.common.bronze import ROOT, SILVER
from pipeline.common.clean import CleaningLog, ascii_key, fuzzy_pattern, register_local, strip_note

PACK = ROOT / "data" / "raw" / "challenge" / "datapack" / "extract" / "DataPack_DCB_2026"
PDF_DIR = PACK / "01_Education_MENAPLN_DGESS" / "ESU_Rapports_mensuels"
CSV_DIR = PACK / "data" / "01_Education_MENAPLN_DGESS" / "ESU_Rapports_mensuels"
MANIFEST = PACK / "00_Documentation_et_Referentiels" / "manifeste_telechargements.csv"
OUT = SILVER / "esu_fermetures.parquet"
LICENCE = "Usage réservé au concours"

# report date (end of the month the report describes); 'stock' = cumulative tables,
# 'mois' = tables of the month only (from October 2023 on)
REPORTS = {
    "rapport_esu_au_30-11-2021_2.pdf": (date(2021, 11, 30), "stock"),
    "rapport_esu_au_31-12-2021_vf_1.pdf": (date(2021, 12, 31), "stock"),
    "rapport_esu_janvier_2022.pdf": (date(2022, 1, 31), "stock"),
    "rapport_mensuel_mars_2022_esu.pdf": (date(2022, 3, 31), "stock"),
    "rapport_mensuel_esu_du_mois_davril_2022.pdf": (date(2022, 4, 30), "stock"),
    "rapport_esu_mai_2022.pdf": (date(2022, 5, 31), "stock"),
    "RAPPORT_STATISTIQUE_MENSUEL_ESU_DECEMBRE_2022.pdf": (date(2022, 12, 31), "stock"),
    "RAPPORT_STATISTIQUE_MENSUEL_ESU_JANVIER_2023.pdf": (date(2023, 1, 31), "stock"),
    "RAPPORT_STATISTIQUE_MENSUEL_ESU_FEVRIER_2023.pdf": (date(2023, 2, 28), "stock"),
    "RAPPORT_STATISTIQUE_MENSUEL_ESU_MARS_2023.pdf": (date(2023, 3, 31), "stock"),
    "RAPPORT_STATISTIQUE_MENSUEL_ESU_AVRIL_2023.pdf": (date(2023, 4, 30), "stock"),
    "RAPPORT_STATISTIQUE_MENSUEL_ESU_MAI_2023.pdf": (date(2023, 5, 31), "stock"),
    "RAPPORT_STATISTIQUE_MENSUEL_ESU_OCTOBRE_2023.pdf": (date(2023, 10, 31), "mois"),
    "RAPPORT_STATISTIQUE_MENSUEL_ESU_NOVEMBRE_2023.pdf": (date(2023, 11, 30), "mois"),
    "RAPPORT_STATISTIQUE_MENSUEL_ESU_DECEMBRE_2023.pdf": (date(2023, 12, 31), "mois"),
    "RAPPORT_STATISTIQUE_MENSUEL_ESU_JANVIER_2024.pdf": (date(2024, 1, 31), "mois"),
    "RAPPORT_MENSUEL_ESU_FEVRIER_2024.pdf": (date(2024, 2, 29), "mois"),
    "RAPPORT_STATISTIQUE_MENSUEL_ESU_MARS_2024.pdf": (date(2024, 3, 31), "mois"),
    "RAPPORT_STATISTIQUE_MENSUEL_ESU_AVRIL_2024.pdf": (date(2024, 4, 30), "mois"),
    "RAPPORT_STATISTIQUE_MENSUEL_ESU_MAI_2024.pdf": (date(2024, 5, 31), "mois"),
    "RAPPORT_STATISTIQUE_Mensuel_ESU_Novembre.pdf": (date(2024, 11, 30), "mois"),  # text says novembre 2024
    "RAPPORT_SATISTIQUES_MENSUEL_MAI_2025.pdf": (date(2025, 5, 31), "mois"),
    "Rapport_statistique_mensuel_ESU_Janvier_2026.pdf": (date(2026, 1, 31), "mois"),
    "Rapport_statistique_mensuel_ESU_Février_2026.pdf": (date(2026, 2, 28), "mois"),
}
EXCLUDED = "Tableau_de_bord_général_sur_lenregistrement_des_PDI_au_31_janvier_2022.pdf"

REGIONS = {
    "BOUCLEDUMOUHOUN": "BF46", "CASCADES": "BF47", "CENTRE": "BF13", "CENTREEST": "BF48",
    "CENTRENORD": "BF49", "CENTREOUEST": "BF50", "CENTRESUD": "BF51", "EST": "BF52",
    "HAUTSBASSINS": "BF53", "NORD": "BF54", "PLATEAUCENTRAL": "BF55", "SAHEL": "BF56", "SUDOUEST": "BF57",
}
REGION_LABELS = ["Boucle du Mouhoun", "Plateau-Central", "Hauts-Bassins", "Centre-Ouest", "Centre-Nord",
                 "Centre-Est", "Centre-Sud", "Sud-Ouest", "Cascades", "Centre", "Sahel", "Nord", "Est"]
ALIASES = {"KOURITENGA": "KOURITTENGA", "KOMONDJARI": "KOMANDJARI", "KOMONDJOARI": "KOMANDJARI"}

NUM = r"\d{1,3}(?: \d{3})*"
NUM_CELL = re.compile(r"^\d{1,3}(?: \d{3})*$|^\d+$")
NOISE = re.compile(r"^[\W_]*$")

# 7-column tables: schools, pupils F, G, T, teachers F, H, T
TABLE_IND = {
    "fermes": ("ecoles_fermees", "eleves_affectes_filles", None, "eleves_affectes",
               "enseignants_affectes_femmes", None, "enseignants_affectes"),
    "rouvertes": ("ecoles_rouvertes", "eleves_ecoles_rouvertes_filles", None, "eleves_ecoles_rouvertes",
                  "enseignants_ecoles_rouvertes_femmes", None, "enseignants_ecoles_rouvertes"),
}


def _origins() -> dict[str, str]:
    out = {}
    with MANIFEST.open(encoding="utf-8-sig", newline="") as f:
        for r in csv.DictReader(f, delimiter=";"):
            out[r["fichier"]] = r["url"]
    return out


def _norm(s: str) -> str:
    return re.sub(r"[\s\u00a0\u202f]+", " ", str(s)).strip()


# ---------------------------------------------------------------- line loaders

def pdf_lines(path: Path) -> list[tuple[int, int, list[str]]]:
    """Rebuild table lines from the PDF text layer: PyMuPDF lines grouped by vertical centre."""
    out = []
    with pymupdf.open(path) as doc:
        for pno, page in enumerate(doc, start=1):
            spans = []
            for b in page.get_text("dict")["blocks"]:
                for ln in b.get("lines", []):
                    t = _norm("".join(s["text"] for s in ln["spans"]))
                    if t:
                        spans.append(((ln["bbox"][1] + ln["bbox"][3]) / 2, ln["bbox"][0], t))
            spans.sort()
            rows: list[list] = []
            for y, x, t in spans:
                if rows and abs(rows[-1][0] - y) < 3:
                    rows[-1][1].append((x, t))
                else:
                    rows.append([y, [(x, t)]])
            for i, (_, cells) in enumerate(rows, start=1):
                out.append((pno, i, [t for _, t in sorted(cells)]))
    return out


def csv_lines(path: Path, log: CleaningLog) -> list[tuple[int, int, list[str]]]:
    """OCR twin: document;page;ligne;methode;nb_cellules;c1..c13;remarque_collecte."""
    out = []
    with path.open(encoding="utf-8-sig", newline="") as f:
        reader = csv.reader(f, delimiter=";")
        header = next(reader)
        first = header.index("c1")
        for i, rec in enumerate(reader, start=2):
            cells = []
            for j, cell in enumerate(rec):
                v, removed = strip_note(cell)
                if removed:
                    log.add(f"{path.name}:ligne{i}:col{j + 1}", cell, v, "note cachée retirée")
                if j >= first and header[j].startswith("c") and v:
                    cells.append(_norm(v))
            out.append((int(rec[1]), int(rec[2]), cells))
    return out


# ---------------------------------------------------------------- reference names

def _provinces():
    x = pd.read_parquet(SILVER / "crosswalk_commune.parquet")
    p = x[["province_pcode_old", "province_name_old", "region_pcode_old"]].drop_duplicates("province_pcode_old")
    r17 = x[["region_pcode", "region_name"]].drop_duplicates()
    return ([(fuzzy_pattern(n), pc, rc) for pc, n, rc in p.itertuples(index=False)],
            {ascii_key(n): pc for pc, n in r17.itertuples(index=False)})


def _province(label: str, provinces) -> tuple[str, str] | None:
    k = ALIASES.get(ascii_key(label), ascii_key(label))
    hits = [(pc, rc) for pat, pc, rc in provinces if pat.match(k)]
    return hits[0] if len(hits) == 1 else None


def _ordre(text: str) -> str | None:
    k = ascii_key(text)
    if len(k) > 40 or k.startswith("TOTAL"):
        return None
    if "PRESCOL" in k:
        return "prescolaire"
    if "POSTPRIMAIRE" in k or k.endswith("SECONDAIRE"):
        return "post_primaire_secondaire"
    if k == "PRIMAIRE":
        return "primaire"
    if k in ("ENF", "CEBNF", "EDUCATIONNONFORMELLE", "NONFORMEL"):
        return "non_formel"
    return None


def _ordre_total(k: str) -> str | None:
    if not k.startswith("TOTAL"):
        return None
    rest = k[5:]
    if rest.startswith("GENERAL"):
        return "ensemble"
    if rest.startswith(("PRESCOL", "PRIMAIRE", "POSTPRIMAIRE", "SECONDAIRE", "ENF", "CEBNF")):
        return _ordre(rest) or ("prescolaire" if "PRESCOL" in rest else None)
    return None


# ---------------------------------------------------------------- table rows

def _splits(tokens: list[str], k: int) -> list[list[float]]:
    """All ways to read `tokens` as k numbers written with a space as thousands separator."""
    if k == 0:
        return [[]] if not tokens else []
    if not tokens:
        return []
    out = []
    head = tokens[0]
    if len(head) > 3:  # '1343': a number without separator, cannot be extended
        return [[float(head)] + rest for rest in _splits(tokens[1:], k - 1)]
    j = 1
    while True:
        value = float("".join(tokens[:j]))
        out += [[value] + rest for rest in _splits(tokens[j:], k - 1)]
        if j < len(tokens) and len(tokens[j]) == 3:
            j += 1
        else:
            break
    return out


def _seven(cells: list[str]) -> tuple[list | None, str | None]:
    """Read the 7 numbers of a table row (schools, F, G, T, F, H, T).

    Cells may hold several numbers ('3 988 4 011 7 999'). The row is split in every way the
    thousands separators allow; it is kept only if exactly one split satisfies F + G = T and
    F + H = T. 'NP' (not provided) cells are kept as missing. No digit is ever changed.
    """
    if any(c.upper() in ("NP", "ND", "-") for c in cells):
        if len(cells) == 7 and all(NUM_CELL.match(c) or c.upper() in ("NP", "ND", "-") for c in cells):
            return [None if not NUM_CELL.match(c) else float(c.replace(" ", "")) for c in cells], None
        return None, "ligne ESU avec 'NP' mal alignée, ignorée"
    tokens = " ".join(cells).split()
    if not all(t.isdigit() for t in tokens):
        return None, "cellule non numérique dans une ligne ESU, ignorée (aucun chiffre corrigé)"
    if len(tokens) < 7:
        return None, "ligne de tableau ESU incomplète (moins de 7 nombres), ignorée"
    cand = _splits(tokens, 7)
    good = {tuple(v) for v in cand if v[1] + v[2] == v[3] and v[4] + v[5] == v[6]}
    if len(good) == 1:
        return list(good.pop()), None
    if not cand:
        return None, "ligne de tableau ESU sans 7 nombres lisibles, ignorée"
    if len(good) > 1:
        return None, "découpage des nombres ambigu (plusieurs lectures cohérentes), ligne ignorée"
    return None, "aucun découpage ne vérifie F + G = T et F + H = T, ligne ignorée"


def parse_tables(lines, fname, regime, methode, provinces, log) -> list[dict]:
    """Rows of the 7-column closure / reopening tables."""
    out = []
    mode = None
    ordre = None
    last_region = None
    for idx, (page, lno, cells) in enumerate(lines):
        where = f"{fname}:p{page}:l{lno}"
        text = " ".join(cells)
        m = re.match(r"\W*Tableau\s*\d+", text, re.I)
        if m:
            title = ascii_key(" ".join(" ".join(c) for _, _, c in lines[idx: idx + 3]))[:200]
            head = ascii_key(text)
            if "CEBNF" in head or "EDI" in head[:60] or "ACCUEIL" in head or "DELOCALIS" in head:
                mode = None
            elif "FERME" in title[:120]:
                mode = "fermes"
            elif "ROUVERT" in title[:120] or "REOUVERT" in title[:120]:
                mode = "rouvertes"
            else:
                mode = None
            ordre, last_region = None, None
            continue
        if mode is None:
            continue
        cells = [c for c in cells if not NOISE.match(c)]
        if not cells:
            continue
        if any(re.match(r"\W*source", c, re.I) for c in cells[:1]):
            continue
        o = _ordre(text) if len(cells) == 1 else None
        if o:
            ordre = o
            continue
        labels, nums = [], []
        for c in cells:
            if nums or NUM_CELL.match(c) or c.upper() in ("NP", "ND", "-") or re.match(r"^\d", c):
                nums.append(c)
            else:
                labels.append(c)
        if nums and not labels and idx + 1 < len(lines):
            # numbers printed one line above their label ('22 1 348 ...' then 'CASCADES COMOE')
            nxt = [c for c in lines[idx + 1][2] if not NOISE.match(c)]
            if nxt and not any(re.match(r"^\d", c) for c in nxt) and not _ordre(" ".join(nxt)):
                labels = nxt
        if not labels or not nums:
            continue
        vals, why = _seven(nums)
        if vals is None:
            if why and len(" ".join(nums).split()) >= 4:
                log.add(where, text, None, why)
            continue
        label = " ".join(labels)
        k = ascii_key(label)
        if k.endswith("TOTAL") and k != "TOTAL":  # 'MOUHOUN Total': region fragment printed before 'Total'
            k = "TOTAL"
        tot = _ordre_total(k)
        if tot:
            level, pcode, row_ordre = "national", "BF", tot
        elif k.startswith("TOTAL"):
            rest = k[5:]
            pcode = REGIONS.get(rest) or (last_region if rest == "" else None)
            last_region = None  # a bare 'Total' closes the block of the provinces above it
            level, row_ordre = "region", ordre
            if pcode is None:
                log.add(where, label, None, "ligne Total sans région reconnue, ignorée")
                continue
        else:
            hit = _province(labels[-1], provinces) or _province(label, provinces)
            if hit is None:
                # drop leading region words: 'CENTRE-NORD SANMATENGA'
                for rk in sorted(REGIONS, key=len, reverse=True):
                    if k.startswith(rk) and _province(k[len(rk):], provinces):
                        hit = _province(k[len(rk):], provinces)
                        break
            if hit is None:
                log.add(where, label, None, "libellé de province ESU non reconnu, ligne ignorée")
                continue
            level, (pcode, last_region), row_ordre = "province", hit, ordre
        f_ok = None in vals[1:4] or vals[1] + vals[2] == vals[3]
        t_ok = None in vals[4:7] or vals[4] + vals[5] == vals[6]
        if not (f_ok and t_ok):
            log.add(where, text, text, "F + G ≠ T ou F + H ≠ T : valeurs gardées, controle_ok = False")
        suffix = "_mois" if regime == "mois" else ""
        for ind, v in zip(TABLE_IND[mode], vals):
            if ind is None or v is None:
                continue
            out.append({"level": level, "pcode_old": pcode, "ordre_enseignement": row_ordre or "inconnu",
                        "indicator": ind + suffix, "value": v, "source": where, "methode": methode,
                        "origine": "tableau", "interne_ok": bool(f_ok and t_ok), "nom_lu": label})
    return out


def parse_2026_reopened(lines, fname, r17, log) -> list[dict]:
    """2026 'Tableau 2 : ensemble des structures rouvertes' by new region: Préscolaire, Primaire, CEBNF, Total."""
    out, on = [], False
    for page, lno, cells in lines:
        text = " ".join(cells)
        if re.match(r"Tableau\s*\d+", text):
            on = text.startswith("Tableau 2") and "ensemble des structures rouvertes" in text and page > 5
            continue
        if not on or len(cells) != 5:
            continue
        nums = cells[1:]
        if not all(NUM_CELL.match(c) for c in nums):
            continue
        v = [float(c.replace(" ", "")) for c in nums]
        ok = v[0] + v[1] + v[2] == v[3]
        k = ascii_key(cells[0])
        where = f"{fname}:p{page}:l{lno}"
        if k == "TOTAL":
            level, pc = "national", "BF"
        elif k in r17:
            level, pc = "region17", r17[k]
        else:
            log.add(where, cells[0], None, "région 2025 non reconnue, ligne ignorée")
            continue
        for ordre, val in zip(["prescolaire", "primaire", "non_formel", "ensemble"], v):
            out.append({"level": level, "pcode_old": "BF" if level == "national" else None,
                        "pcode_2025": pc if level == "region17" else None,
                        "ordre_enseignement": ordre, "indicator": "ecoles_rouvertes", "value": val,
                        "source": where, "methode": "texte", "origine": "tableau", "interne_ok": ok,
                        "nom_lu": cells[0]})
    return out


# ---------------------------------------------------------------- narrative

def parse_narrative(lines, fname, methode, log=None) -> list[dict]:
    pages = {}
    for page, _, cells in lines:
        pages.setdefault(page, []).append(" ".join(cells))
    text, offsets = "", []
    for p in sorted(pages):
        offsets.append((len(text), p))
        text += " " + " ".join(pages[p])
    text = _norm(text)

    def page_at(pos):
        return max((p for o, p in offsets if o <= pos), default=1)

    def num(s):
        return float(s.replace(" ", ""))

    out = []

    def add(level, pcode, ind, val, pos, ordre="ensemble", ok=True):
        out.append({"level": level, "pcode_old": pcode, "ordre_enseignement": ordre, "indicator": ind,
                    "value": val, "source": f"{fname}:p{page_at(pos)}:texte", "methode": methode,
                    "origine": "texte_narratif", "interne_ok": ok, "nom_lu": None})

    m = None
    for c in re.finditer(rf"fermés (?:est )?pass[ée]+ (?:de|à) ({NUM}) à ({NUM})", text):
        if "CEBNF" not in text[max(0, c.start() - 120): c.start()]:  # non-formal centres, not schools
            m = c
            break
    m = m or re.search(rf"(?:ce jour|date du [^,]{{3,25}}), ({NUM}) structures éducatives sont fermées", text)
    if m:
        add("national", "BF", "ecoles_fermees", num(m.group(m.lastindex)), m.start())
        a = re.compile(rf"affect\w* ({NUM}) élèves,? (?:dont|soit) ({NUM}) filles.{{0,40}}?(?:ainsi(?: que)?|et) ({NUM}) enseignants")
        ma = a.search(text, m.end(), m.end() + 400)
        mc = re.search(rf"cumul des effectifs d.s élèves affectés.{{0,80}}?s.élève à ({NUM}) élèves", text)
        if mc and not (ma and num(ma.group(2)) < num(ma.group(1))):
            add("national", "BF", "eleves_affectes", num(mc.group(1)), mc.start())
        if ma and num(ma.group(2)) < num(ma.group(1)):
            add("national", "BF", "eleves_affectes", num(ma.group(1)), ma.start())
            add("national", "BF", "eleves_affectes_filles", num(ma.group(2)), ma.start())
            add("national", "BF", "enseignants_affectes", num(ma.group(3)), ma.start())
    m = (re.search(rf"({NUM}) structures éducatives sont rouvertes sur l.ensemble du territoire", text)
         or re.search(rf"structures rouvertes sur l.ensemble du territoire national au .{{5,120}}? s.élève à ({NUM})", text))
    if m:
        add("national", "BF", "ecoles_rouvertes", num(m.group(1)), m.start())
    names = "|".join(re.escape(n) for n in REGION_LABELS)
    reg = re.compile(
        rf"(?<![\w-])({names}) ?: ?({NUM}) établissements scolaires fermés,? affectant ({NUM}) élèves dont ({NUM}) "
        rf"filles,? ainsi que ({NUM}) enseignants dont ({NUM}) femmes", re.I)
    for mr in reg.finditer(text):
        pc = REGIONS[ascii_key(mr.group(1))]
        ok = num(mr.group(4)) <= num(mr.group(3)) and num(mr.group(6)) <= num(mr.group(5))
        if not ok and log is not None:
            log.add(f"{fname}:p{page_at(mr.start())}", mr.group(0)[:120], mr.group(0)[:120],
                    "filles > élèves ou femmes > enseignants dans le texte : valeurs gardées, controle_ok = False")
        for ind, g in [("ecoles_fermees", 2), ("eleves_affectes", 3), ("eleves_affectes_filles", 4),
                       ("enseignants_affectes", 5), ("enseignants_affectes_femmes", 6)]:
            add("region", pc, ind, num(mr.group(g)), mr.start(), ok=ok)
    return out


# ---------------------------------------------------------------- checks

def check(df: pd.DataFrame, log: CleaningLog) -> pd.DataFrame:
    """controle_ok: True when every available comparison holds, False if one fails, NA if none."""
    df = df.copy()
    status: dict[int, list[bool]] = {i: [] for i in df.index}
    tab = df[df.origine == "tableau"]
    for (date_, ind, ordre), g in tab.groupby(["date_rapport", "indicator", "ordre_enseignement"]):
        prov, regs, nat = g[g.level == "province"], g[g.level.isin(["region", "region17"])], g[g.level == "national"]
        for _, r in regs.iterrows():
            ps = prov[prov.region_pcode_old == r.pcode_old]
            if len(ps):
                ok = abs(ps.value.sum() - r.value) < 0.5
                for i in list(ps.index) + [r.name]:
                    status[i].append(ok)
                if not ok:
                    log.add(r.source, f"{ind} {ordre} provinces={ps.value.sum():.0f}", f"total={r.value:.0f}",
                            "somme des provinces ≠ total région")
        if len(nat) == 1 and len(regs):
            ok = abs(regs.value.sum() - nat.value.iloc[0]) < 0.5
            for i in list(regs.index) + list(nat.index):
                status[i].append(ok)
            if not ok:
                log.add(nat.source.iloc[0], f"{ind} {ordre} régions={regs.value.sum():.0f}",
                        f"national={nat.value.iloc[0]:.0f}", "somme des régions ≠ total national")
        elif len(nat) == 1 and len(prov) and not len(regs):
            ok = abs(prov.value.sum() - nat.value.iloc[0]) < 0.5
            for i in list(prov.index) + list(nat.index):
                status[i].append(ok)
    nar = df[df.origine == "texte_narratif"]
    tab_nat = tab[(tab.level == "national") & (tab.ordre_enseignement == "ensemble")]
    for (date_, ind), g in nar.groupby(["date_rapport", "indicator"]):
        regs, nat = g[g.level == "region"], g[g.level == "national"]
        if len(regs) and len(nat) == 1:
            ok = abs(regs.value.sum() - nat.value.iloc[0]) < 0.5
            # regions affected = regions present in the closure table of the same report
            n_tab = tab[(tab.date_rapport == date_) & (tab.level == "region") & (tab.indicator == ind)].pcode_old.nunique()
            if ok or len(regs) >= max(n_tab, 8):
                for i in list(regs.index) + list(nat.index):
                    status[i].append(ok)
                if not ok:
                    log.add(nat.source.iloc[0], f"{ind} régions (texte)={regs.value.sum():.0f}",
                            f"national (texte)={nat.value.iloc[0]:.0f}", "somme des régions du texte ≠ national du texte")
        t = tab_nat[(tab_nat.date_rapport == date_) & (tab_nat.indicator == ind)]
        if len(nat) == 1 and len(t) == 1:
            ok = abs(t.value.iloc[0] - nat.value.iloc[0]) < 0.5
            for i in list(nat.index) + list(t.index):
                status[i].append(ok)
            if not ok:
                log.add(nat.source.iloc[0], f"{ind} texte={nat.value.iloc[0]:.0f}", f"tableau={t.value.iloc[0]:.0f}",
                        "total national du texte ≠ TOTAL GENERAL du tableau")
    for i, r in df.iterrows():
        if not r.interne_ok:
            status[i].append(False)
    df["controle_ok"] = pd.array([None if not s else all(s) for s in (status[i] for i in df.index)],
                                 dtype="boolean")
    return df


# ---------------------------------------------------------------- run

def run() -> dict:
    provinces, r17 = _provinces()
    prov_region = {pc: rc for _, pc, rc in provinces}
    origins = _origins()
    log = CleaningLog("esu")
    rows, coverage = [], []
    for fname, (d, regime) in REPORTS.items():
        pdf = PDF_DIR / fname
        with pymupdf.open(pdf) as doc:
            has_text = sum(len(p.get_text().strip()) > 50 for p in doc) > len(doc) / 2
        register_local("esu", pdf, LICENCE, origins.get(fname, "Data Pack DCB 2026"))
        if has_text:
            lines, methode = pdf_lines(pdf), "texte"
        else:
            twin = CSV_DIR / (pdf.stem + ".csv")
            register_local("esu", twin, LICENCE, "Data Pack DCB 2026, CSV jumeau OCR de " + fname)
            lines, methode = csv_lines(twin, log), "OCR"
        rec = parse_narrative(lines, fname, methode, log)
        if d.year >= 2026:  # 17 new regions, different columns (G before F): own parser
            rec += parse_2026_reopened(lines, fname, r17, log)
        else:
            rec += parse_tables(lines, fname, regime, methode, provinces, log)
        for r in rec:
            r["date_rapport"] = pd.Timestamp(d)
            r["regime"] = regime
        rows += rec
        coverage.append({"fichier": fname, "date": d.isoformat(), "methode": methode, "lignes": len(rec)})
    log.add(EXCLUDED, None, None, "fichier PDI (CONASUR), pas un rapport ESU : exclu")
    df = pd.DataFrame(rows)
    if "pcode_2025" not in df:
        df["pcode_2025"] = None
    df["region_pcode_old"] = df.pcode_old.map(prov_region).where(df.level == "province", None)
    key = ["date_rapport", "level", "pcode_old", "pcode_2025", "ordre_enseignement", "indicator", "origine"]
    dup = df[df.duplicated(key, keep=False)]
    if len(dup):
        conflict = dup.groupby(key, dropna=False).value.nunique() > 1
        for k in conflict[conflict].index:
            log.add(str(k), None, None, "ligne ESU lue deux fois avec des valeurs différentes, retirée")
        bad = set(conflict[conflict].index)
        df = df[[tuple(r) not in bad for r in df[key].itertuples(index=False)]]
        df = df.drop_duplicates(key, keep="first").reset_index(drop=True)
    df = check(df.reset_index(drop=True), log)
    df["annee_scolaire"] = df.date_rapport.dt.year - (df.date_rapport.dt.month < 9).astype(int)
    cols = ["date_rapport", "annee_scolaire", "regime", "level", "pcode_old", "pcode_2025", "region_pcode_old",
            "ordre_enseignement", "indicator", "value", "source", "methode", "origine", "controle_ok", "nom_lu"]
    df = df[cols].sort_values(["date_rapport", "origine", "indicator", "level", "pcode_old"]).reset_index(drop=True)
    SILVER.mkdir(parents=True, exist_ok=True)
    df.to_parquet(OUT, index=False)
    n_log = log.write()
    cov = pd.DataFrame(coverage).set_index("fichier")
    g = df.groupby("source").size()
    per = df.assign(f=df.source.str.split(":").str[0]).groupby("f")
    cov["province_rows"] = per.apply(lambda x: int((x.level == "province").sum()))
    cov["region_rows"] = per.apply(lambda x: int(x.level.isin(["region", "region17"]).sum()))
    cov["national_rows"] = per.apply(lambda x: int((x.level == "national").sum()))
    cov["controle_false"] = per.apply(lambda x: int((x.controle_ok == False).sum()))  # noqa: E712
    cov = cov.fillna(0)
    return {"rows": len(df), "sources": int(g.size), "log_rows": n_log,
            "controle": {str(k): int(v) for k, v in df.controle_ok.value_counts(dropna=False).items()},
            "coverage": cov.reset_index().to_dict("records")}


if __name__ == "__main__":
    import json

    print(json.dumps(run(), indent=1, default=str, ensure_ascii=False))
