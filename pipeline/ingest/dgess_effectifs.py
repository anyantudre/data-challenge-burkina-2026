"""Pupils and repeaters by province, grade and sex, read from the DGESS primary yearbooks (PDF).

Table "Répartition des élèves et des redoublants par niveau d'étude et sexe", sub-table
"Public + Privé": IV.3.3 in the 2017/18-2020/21 yearbooks, III.3.3 from 2021/22 on.
Six pages per yearbook, located by their title, not by page number.

Layout: header CP1..CM2, TOTAL, each split into "Total" and "dont R." (of which repeaters),
so 14 numeric columns. For each region: a region line, then for each province a name line
followed by three rows Garçons / Filles / Total; then "Total Région" with the same three
rows; the table ends with "Total National". Numbers use a space as thousands separator
("6 076"), so words are merged back when the gap between them is a thin space and the
second word has exactly three digits. A full line (14 numbers) is read in order, a
shorter one by x position.

Also read:
  - 2016/17 province rows from the history table IX.3 of the first yearbook (CNS 521), so
    that the 2016/17 -> 2017/18 transition can be recomputed;
  - schools, classrooms, pedagogical groups and teachers ("maîtres chargés de cours") by
    province, statut Total, from table II.1 / I.1, stored on the ENSEMBLE x T rows.

Checks (written to the cleaning log, source `dgess_effectifs`):
  - G + F = T for every count;
  - CP1..CM2 add up to the printed TOTAL column;
  - provinces add up to the printed region total, regions to the national total;
  - national total = `effectif_primaire` of `dgess_region.parquet` (Excel) for the same year.
"""

from __future__ import annotations

import re

import pandas as pd

from pipeline.common.bronze import SILVER
from pipeline.common.clean import CleaningLog, ascii_key, strip_note
from pipeline.ingest.dgess_flux import GRADES, REGIONS, YEARBOOKS, _match_province, _provinces
from pipeline.ingest.dgess_flux_pdf import _open, pdf_path, register_pdfs

OUT = SILVER / "dgess_effectifs.parquet"
TITLE = re.compile(r"(?i)redoublants\s+par\s+niveau\s+d.[ée]tudes?\s+et\s+sexe")
HISTORY_TITLE = re.compile(r"(?i)historique\s+des\s+effectifs\s+et\s+des\s+redoublants\s+par\s+niveau")
SUBTABLE = re.compile(r"(?i)I[IV]+\.\s?3\.\s?3\s+Public\s*\+\s*Priv")
SEX_ROWS = {"Garçons": "G", "Filles": "F", "Total": "T"}
CLASSES = GRADES + ["ENSEMBLE"]
KEY = ["level", "pcode_old", "annee", "classe", "sexe"]
# Spellings of this table that the shared matcher does not know (after accent removal).
LOCAL_ALIASES = {"LESBALE": "BALE"}


def table_pages(doc) -> list[int]:
    out = []
    for i in range(10, min(doc.page_count, 200)):
        t = doc[i].get_text()
        if TITLE.search(t) and SUBTABLE.search(t):
            out.append(i)
    return out


def _lines(words) -> list[list]:
    """Group words into visual lines (y centre within 4 pt), each sorted by x."""
    lines: list[list] = []
    for w in sorted(words, key=lambda w: ((w[1] + w[3]) / 2, w[0])):
        yc = (w[1] + w[3]) / 2
        if lines and abs(lines[-1][0] - yc) < 4:
            lines[-1][1].append(w)
        else:
            lines.append([yc, [w]])
    return [sorted(ws, key=lambda w: w[0]) for _, ws in lines]


def _numbers(line) -> list[tuple[float, int]]:
    """Merge thousands groups and return (x centre, value) for each number of a line."""
    out: list[list] = []  # [x0, x1, text]
    for w in line:
        t = w[4]
        if not t.isdigit():
            continue
        if out and len(t) == 3 and 0 <= w[0] - out[-1][1] < 4.5:
            out[-1][1] = w[2]
            out[-1][2] += t
        else:
            out.append([w[0], w[2], t])
    return [((a + b) / 2, int(t)) for a, b, t in out]


def _columns(line) -> list[float] | None:
    """14 column centres from a 'Total dont R. Total dont R. ...' header line."""
    cols = []
    for k, w in enumerate(line):
        if w[4] == "Total" and k + 1 < len(line) and line[k + 1][4] == "dont":
            cols.append((w[0] + w[2]) / 2)
        elif w[4] == "dont" and k + 1 < len(line) and line[k + 1][4].startswith("R"):
            cols.append((w[0] + line[k + 1][2]) / 2)
    return cols if len(cols) == 14 else None


def history_pages(doc) -> list[int]:
    return [i for i in range(doc.page_count // 2, doc.page_count) if HISTORY_TITLE.search(doc[i].get_text())]


def parse_yearbook(num: int, year: int, provinces, log: CleaningLog,
                   history: bool = False) -> tuple[list[dict], list[int]]:
    """Parse III.3.3/IV.3.3 of one yearbook, or with `history` its VIII.3/IX.3 table, where a
    line '2016/2017' before each block of rows gives the school year of the block."""
    path = pdf_path(num)
    doc = _open(path)
    pages = history_pages(doc) if history else table_pages(doc)
    out = []
    cur = None if history else year
    region = None
    entity = None  # (level, pcode)
    for p in pages:
        where = f"{path.name}:p{p + 1}"
        words = []
        for w in doc[p].get_text("words"):
            txt, removed = strip_note(w[4])
            if removed:
                log.add(where, w[4], txt, "note cachée retirée")
            if txt:
                words.append((*w[:4], txt))
        text = " ".join(w[4] for w in words)
        m = re.search(r"Ann[ée]e\s+[Ss]colaire\s+(\d{4})", text)
        if m and int(m.group(1)) != year and not history:
            log.add(where, m.group(0), year, "année de la page différente de l'annuaire")
        cols = None
        for line in _lines(words):
            first = line[0][4]
            ym = re.fullmatch(r"(\d{4})/(\d{4})", first) if history and len(line) == 1 else None
            if ym:
                cur = int(ym.group(1))
                continue
            hdr = _columns(line)
            if hdr:
                cols = hdr
                continue
            if first in SEX_ROWS and cols and _numbers(line):
                if entity is None or cur is None:
                    log.add(where, " ".join(w[4] for w in line)[:80], None, "ligne sans province, ignorée")
                    continue
                nums = _numbers(line)
                cells: list = [None] * 14
                if len(nums) == 14:  # full line: order is enough (checked by G+F=T and the TOTAL column)
                    nums = [(cols[j], v) for j, (_, v) in enumerate(nums)]
                for xc, v in nums:
                    j = min(range(14), key=lambda k: abs(cols[k] - xc))
                    if cells[j] is not None:
                        log.add(where, v, None, f"deux nombres dans la même colonne ({entity[1]} {first})")
                    cells[j] = v
                if None in cells:
                    log.add(where, " ".join(w[4] for w in line)[:120], None,
                            f"ligne incomplète ({entity[1]} {first}), cellules vides laissées vides")
                level, pcode = entity
                for g, classe in enumerate(CLASSES):
                    out.append({"level": level, "pcode_old": pcode, "annee": cur, "classe": classe,
                                "sexe": SEX_ROWS[first], "eleves": cells[2 * g], "redoublants": cells[2 * g + 1],
                                "source": where})
                continue
            if any(w[4][0].isdigit() for w in line):
                continue  # page number, years
            label = " ".join(w[4] for w in line if not w[4][0].isdigit())
            key = ascii_key(label)
            if key in ("CP1CP2CE1CE2CM1CM2TOTAL",) or key.startswith(("BFMEN", "BFMEBA", "III", "IV", "IX", "VIII", "ANNEE", "SEXE")):
                continue
            if key == "TOTALREGION":
                entity = ("region", region) if region else None
            elif key in ("TOTALNATIONAL", "BURKINAFASO", "ENSEMBLE"):
                entity = ("national", "BF")
            elif key in REGIONS:
                region, entity = REGIONS[key], None
            else:
                pc = _match_province(LOCAL_ALIASES.get(key, label), region, provinces)
                if pc is None:
                    log.add(where, label, None, "libellé non reconnu")
                entity = ("province", pc) if pc else None
    return out, [p + 1 for p in pages]


# ---------------------------------------------------------------------------
# Schools, classrooms, pedagogical groups and teachers by province
# Table "Nombre d'écoles, de salles de classe, d'élèves, de groupes pédagogiques et de
# maîtres par statut" (II.1 in 2017/18-2020/21, I.1 from 2021/22). One line per province x
# statut (Public, Privé, Total) with 5 counts and the pupil/teacher ratio.
STRUCT_TITLE = re.compile(r"(?i)groupes\s+p.dagogiques\s+et\s+de\s+ma.tres?")
STRUCT_COLS = ["ecoles", "salles", "groupes_pedagogiques", "enseignants", "eleves_statut"]
STATUTS = {"Public": "PUBLIC", "Privé": "PRIVE", "Prive": "PRIVE", "Total": "ENSEMBLE"}


def struct_pages(doc) -> list[int]:
    return [i for i in range(10, min(doc.page_count, 70)) if STRUCT_TITLE.search(doc[i].get_text())]


def parse_structures(num: int, year: int, provinces, log: CleaningLog) -> list[dict]:
    path = pdf_path(num)
    doc = _open(path)
    out = []
    region = None
    entity = None
    for p in struct_pages(doc):
        where = f"{path.name}:p{p + 1}"
        words = [(*w[:4], strip_note(w[4])[0]) for w in doc[p].get_text("words")]
        words = [w for w in words if w[4]]
        lines = _lines(words)
        k = 0
        while k < len(lines):
            line = lines[k]
            texts = [w[4] for w in line]
            st_idx = next((i for i, t in enumerate(texts) if t in STATUTS
                           and not (i + 1 < len(texts) and ascii_key(texts[i + 1]) in ("REGION", "NATIONAL"))), None)
            label_words = [t for t in (texts[:st_idx] if st_idx is not None else texts) if not t[0].isdigit()]
            label = " ".join(label_words)
            key = re.sub(r"STATUTNOMBRE.*$", "", ascii_key(label))  # 'Total National' printed on the header line
            if key.startswith(("BFMEN", "BFMEBA", "ANNEE", "II", "I1", "PROVINCES", "DECOLES", "CLASSE", "COURS",
                               "STATUT", "LESPRINCIPAUX")) or "NOMBRE" in key or "PRINCIPAUXCHIFFRES" in key:
                k += 1
                continue
            if key:
                if key == "TOTALREGION":
                    entity = ("region", region)
                elif key == "TOTALNATIONAL":
                    entity = ("national", "BF")
                elif key in REGIONS and st_idx is None:
                    region, entity = REGIONS[key], None
                else:
                    pc = _match_province(LOCAL_ALIASES.get(key, label), region, provinces)
                    if pc is None:
                        log.add(where, label, None, "libellé non reconnu (tableau des structures)")
                    entity = ("province", pc) if pc else None
            if st_idx is None:
                k += 1
                continue
            nums = _numbers(line[st_idx + 1:])
            if not nums and k + 1 < len(lines):  # 'Total' alone, numbers printed just below
                k += 1
                nums = _numbers(lines[k])
            k += 1
            statut = STATUTS[texts[st_idx]]
            if entity is None:
                continue
            if len(nums) != 5:
                log.add(where, " ".join(texts)[:120], None, f"{len(nums)} nombres au lieu de 5, ligne ignorée")
                continue
            rec = {"level": entity[0], "pcode_old": entity[1], "annee": year, "statut": statut, "source": where}
            rec.update(dict(zip(STRUCT_COLS, (v for _, v in nums))))
            out.append(rec)
    return out


def checks(df: pd.DataFrame, log: CleaningLog) -> dict:
    res = {}
    w = df.pivot_table(index=["level", "pcode_old", "annee", "classe"], columns="sexe",
                       values=["eleves", "redoublants"], aggfunc="first")
    bad = 0
    for v in ("eleves", "redoublants"):
        diff = (w[(v, "G")] + w[(v, "F")] - w[(v, "T")]).dropna()
        for k, d in diff[diff != 0].items():
            log.add(f"{k}|{v}", d, None, "G + F différent de T")
        bad += int((diff != 0).sum())
    res["gft_mismatch"] = bad
    g = df[df.classe != "ENSEMBLE"].groupby(["level", "pcode_old", "annee", "sexe"])[["eleves", "redoublants"]].sum(min_count=6)
    t = df[df.classe == "ENSEMBLE"].set_index(["level", "pcode_old", "annee", "sexe"])[["eleves", "redoublants"]]
    d = (g - t).dropna()
    res["grades_vs_total_mismatch"] = int((d != 0).any(axis=1).sum())
    for k, r in d[(d != 0).any(axis=1)].iterrows():
        log.add(str(k), r.to_dict(), None, "somme des classes différente du TOTAL imprimé")
    # provinces -> region -> national
    x = pd.read_parquet(SILVER / "crosswalk_commune.parquet")
    p2r = x.drop_duplicates("province_pcode_old").set_index("province_pcode_old")["region_pcode_old"]
    prov = df[df.level == "province"].assign(region=lambda d: d.pcode_old.map(p2r))
    s = prov.groupby(["region", "annee", "classe", "sexe"])[["eleves", "redoublants"]].sum()
    r = df[df.level == "region"].set_index(["pcode_old", "annee", "classe", "sexe"])[["eleves", "redoublants"]]
    r.index.names = s.index.names
    d = (s - r).dropna()
    res["province_vs_region_mismatch"] = int((d != 0).any(axis=1).sum())
    for k, row in d[(d != 0).any(axis=1)].iterrows():
        log.add(str(k), row.to_dict(), None, "somme des provinces différente du total région imprimé")
    s = r.groupby(["annee", "classe", "sexe"]).sum()
    n = df[df.level == "national"].set_index(["annee", "classe", "sexe"])[["eleves", "redoublants"]]
    d = (s - n).dropna()
    res["region_vs_national_mismatch"] = int((d != 0).any(axis=1).sum())
    for k, row in d[(d != 0).any(axis=1)].iterrows():
        log.add(str(k), row.to_dict(), None, "somme des régions différente du total national imprimé")
    sp = prov.groupby(["annee", "classe", "sexe"])[["eleves", "redoublants"]].sum()
    d = (sp - n).dropna()
    res["province_vs_national_mismatch"] = int((d != 0).any(axis=1).sum())
    # national vs Excel (dgess_region)
    reg = SILVER / "dgess_region.parquet"
    if reg.exists():
        e = pd.read_parquet(reg)
        e = e[(e.indicator_id == "effectif_primaire") & (e.region_pcode_old == "BF") & (e.sexe == "T")
              & (e.statut == "ENSEMBLE") & (e.milieu == "ENSEMBLE") & (e.classe == "ENSEMBLE")].set_index("annee").value
        nat = df[(df.level == "national") & (df.classe == "ENSEMBLE") & (df.sexe == "T")].set_index("annee").eleves
        cmp = pd.DataFrame({"annuaire": nat, "excel": e}).dropna()
        cmp["ecart"] = cmp.annuaire - cmp.excel
        ps = df[(df.level == "province") & (df.classe == "ENSEMBLE") & (df.sexe == "T")].groupby("annee").eleves.sum()
        cmp2 = pd.DataFrame({"provinces": ps, "excel": e}).dropna()
        res["provinces_sum_vs_excel"] = {int(a): int(r.provinces - r.excel) for a, r in cmp2.iterrows()}
        res["national_vs_excel"] = {int(a): {"annuaire": int(r.annuaire), "excel": int(r.excel), "ecart": int(r.ecart)}
                                    for a, r in cmp.iterrows()}
        for a, row in cmp[cmp.ecart != 0].iterrows():
            log.add(f"national|{a}", row.annuaire, row.excel, "total national de l'annuaire différent de l'Excel DGESS")
    return res


def run() -> dict:
    register_pdfs()
    provinces = _provinces()
    log = CleaningLog("dgess_effectifs")
    rows, pages = [], {}
    for num, year in YEARBOOKS.items():
        r, pg = parse_yearbook(num, year, provinces, log)
        rows += r
        pages[year] = pg
    # 2016/17 from the history table of the first yearbook (IX.3 of CNS 521), provinces only:
    # it lets the 2016->2017 transition be recomputed. Rows with a blank cell are dropped.
    first_num, first_year = next(iter(YEARBOOKS.items()))
    hist_log = CleaningLog("dgess_effectifs")
    hist, _ = parse_yearbook(first_num, first_year, provinces, hist_log, history=True)
    hist = pd.DataFrame(hist)
    hist = hist[(hist.annee == first_year - 1) & (hist.level == "province")]
    bad = hist[hist[["eleves", "redoublants"]].isna().any(axis=1)].pcode_old.unique()
    for pc in bad:
        log.add(f"{first_year - 1}|{pc}", None, None, "historique : ligne incomplète, province retirée pour cette année")
    hist = hist[~hist.pcode_old.isin(bad)]
    log.rows += [r for r in hist_log.rows if str(first_year - 1) in r["localisation"]]
    df = pd.DataFrame(rows + hist.to_dict("records"))
    dup = df.duplicated(KEY, keep=False)
    if dup.any():
        for k in df[dup].drop_duplicates(KEY)[KEY].itertuples(index=False):
            log.add(str(tuple(k)), None, None, "ligne imprimée deux fois, première gardée")
        df = df.drop_duplicates(KEY, keep="first")
    df["eleves"] = df["eleves"].astype("Int64")
    df["redoublants"] = df["redoublants"].astype("Int64")
    df = df.sort_values(KEY).reset_index(drop=True)
    res = checks(df, log)
    # provinces absent from the table (no school surveyed that year)
    x = pd.read_parquet(SILVER / "crosswalk_commune.parquet")
    all_prov = set(x.province_pcode_old.unique())
    absent = {}
    for year in [first_year - 1, *YEARBOOKS.values()]:
        seen = set(df[(df.level == "province") & (df.annee == year)].pcode_old)
        for pc in sorted(all_prov - seen):
            log.add(f"{year}|{pc}", None, None, "province absente du tableau des effectifs (non imprimée)")
            absent.setdefault(year, []).append(pc)
    res["provinces_absent"] = absent
    # schools, classrooms, teachers (statut Total) on the ENSEMBLE x T rows
    st = pd.DataFrame([r for num, year in YEARBOOKS.items() for r in parse_structures(num, year, provinces, log)])
    st = st[st.statut == "ENSEMBLE"].drop_duplicates(["level", "pcode_old", "annee"])
    st_key = ["level", "pcode_old", "annee"]
    chk = df[(df.classe == "ENSEMBLE") & (df.sexe == "T")].merge(st, on=st_key, how="outer", indicator=True)
    both = chk[chk._merge == "both"]
    bad = both[both.eleves != both.eleves_statut]
    for _, r in bad.iterrows():
        log.add(f"{r.source_y}|{r.pcode_old}", r.eleves_statut, r.eleves, "élèves du tableau des structures différents de III.3")
    res["structures_rows"] = int(len(st))
    res["structures_eleves_mismatch"] = int(len(bad))
    res["structures_only"] = int((chk._merge == "right_only").sum())
    cnt = ["ecoles", "salles", "groupes_pedagogiques", "enseignants"]
    nat_st = st[st.level == "national"].set_index("annee")[cnt]
    for lv in ("province", "region"):
        d = st[st.level == lv].groupby("annee")[cnt].sum() - nat_st
        res[f"structures_{lv}_vs_national_mismatch"] = int((d != 0).any(axis=1).sum())
        for a, r in d[(d != 0).any(axis=1)].iterrows():
            log.add(f"{a}|{lv}", r.to_dict(), None, "structures : somme différente du total national imprimé")
    extra = ["ecoles", "salles", "groupes_pedagogiques", "enseignants"]
    df = df.merge(st[st_key + extra].assign(classe="ENSEMBLE", sexe="T"), on=st_key + ["classe", "sexe"], how="left")
    for c in extra:
        df[c] = df[c].astype("Int64")
    SILVER.mkdir(parents=True, exist_ok=True)
    df.to_parquet(OUT, index=False)
    prov = df[df.level == "province"]
    res.update({
        "rows": len(df),
        "pages": pages,
        "province_years": prov.groupby("annee")["pcode_old"].nunique().to_dict(),
        "region_years": df[df.level == "region"].groupby("annee")["pcode_old"].nunique().to_dict(),
        "missing_values": int(df[["eleves", "redoublants"]].isna().sum().sum()),
        "log_rows": log.write(),
    })
    return res


if __name__ == "__main__":
    print(run())
