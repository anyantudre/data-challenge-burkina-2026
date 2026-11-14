"""Promotion, repetition and dropout rates read directly from the DGESS primary yearbooks (PDF).

v1 of `dgess_flux`: same table ("Taux de promotion, redoublement et abandon", numbered II.7
in 2017/18-2020/21, I.7 in 2021/22-2023/24, I.8 in 2024/25), same output schema, but read
from the PDFs with word positions instead of the Data Pack CSV twins.

Page layout (every year): a header row CP1..CM2, then 18 sub-columns G F T. Each province
is a block of three rows "TX Prom" (15 values, CP1..CM1), "TX Red" (18 values, CP1..CM2)
and "TX Aban" (15 values). The province name sits in the left margin, between the Prom and
Aban rows. Region headers sit in the margin outside any block. Each region ends with a
block labelled with the region name (region total) and the table ends with "TOTAL NATIONAL".

Values are assigned to a column by the x position of the number, never by their order,
so a blank cell cannot shift the others.

Every value is compared with the CSV parse (`dgess_flux.parquet`, v0). Disagreements go to
the cleaning log under the source `dgess_flux_pdf`.
"""

from __future__ import annotations

import re
from pathlib import Path

import pandas as pd

from pipeline.common.bronze import SILVER
from pipeline.common.clean import CleaningLog, ascii_key, register_local, strip_note, to_number
from pipeline.ingest.dgess_flux import GRADES, PACK, REGIONS, SEXES, YEARBOOKS, _match_province, _provinces

PDF_DIR = PACK / "01_Education_MENAPLN_DGESS" / "CNS_DGESS" / "Annuaires"
BRONZE_SOURCE = "dgess_annuaires"
LICENCE = "Usage réservé au concours"
CNS_URL = "https://www.cns.bf/publications/telecharger/{num}/"
OUT = SILVER / "dgess_flux_pdf.parquet"
KEY = ["level", "pcode_old", "annee", "classe", "sexe"]
RATES = ["taux_redoublement", "taux_promotion", "taux_abandon"]
KINDS = {"Prom": "prom", "Red": "red", "Aban": "aban"}
NUM = re.compile(r"^-?\d+(,\d+)?$")
NATIONAL = ("NATIONAL", "TOTALNATIONAL", "BURKINAFASO", "ENSEMBLE")


def pdf_path(num: int) -> Path:
    return next(PDF_DIR.glob(f"CNS{num}_*.pdf"))


def register_pdfs() -> dict[int, Path]:
    """Copy the 8 primary yearbooks into bronze (`dgess_annuaires`) and record them in its manifest."""
    out = {}
    for num in YEARBOOKS:
        out[num] = register_local(BRONZE_SOURCE, pdf_path(num), LICENCE, CNS_URL.format(num=num))
    return out


def _open(path: Path):
    import pymupdf

    return pymupdf.open(path)


def table_pages(doc) -> list[int]:
    """0-based indexes of the pages that hold the rate table (pages with 'TX Red' rows)."""
    return [i for i in range(doc.page_count) if "TX Red" in doc[i].get_text()]


def _column_centres(words, first_row_y: float) -> list[float] | None:
    """x centres of the 18 G/F/T sub-columns, read from the header line above the first row."""
    gft = [w for w in words if w[4] in SEXES and w[1] < first_row_y]
    if not gft:
        return None
    y = max(round(w[1]) for w in gft)  # the G/F/T line is the lowest header line
    line = sorted((w for w in gft if abs(w[1] - y) < 3), key=lambda w: w[0])
    if len(line) != 18 or [w[4] for w in line] != SEXES * 6:
        return None
    return [(w[0] + w[2]) / 2 for w in line]


def parse_page(page, where: str, log: CleaningLog) -> tuple[list[dict], list[tuple[float, str]]]:
    """Return the blocks of one page and the margin lines found outside any block.

    A block is {"y0", "y1", "prom", "red", "aban", "label"} where each rate list holds 18
    entries (None for a blank cell).
    """
    words = [w for w in page.get_text("words")]
    for k, w in enumerate(words):
        txt, removed = strip_note(w[4])
        if removed:
            log.add(where, w[4], txt, "note cachée retirée")
            words[k] = (*w[:4], txt or "", *w[5:])
    rows = []  # (y0, y1, kind, x_after_label, x_tx)
    for w in words:
        if w[4] != "TX":
            continue
        nxt = [v for v in words if abs(v[1] - w[1]) < 2 and 0 <= v[0] - w[2] < 8 and v[4] in KINDS]
        if nxt:
            rows.append((w[1], w[3], KINDS[nxt[0][4]], nxt[0][2], w[0]))
    rows.sort()
    if not rows:
        return [], []
    cols = _column_centres(words, rows[0][0])
    if cols is None:
        log.add(where, None, None, "en-tête G/F/T introuvable, page ignorée")
        return [], []
    x_tx = min(r[4] for r in rows)
    values = {}
    for y0, y1, kind, xlab, _ in rows:
        cells: list = [None] * 18
        for w in words:
            if abs(w[1] - y0) < 2.5 and w[0] > xlab and NUM.match(w[4]):
                c = (w[0] + w[2]) / 2
                j = min(range(18), key=lambda k: abs(cols[k] - c))
                if cells[j] is not None:
                    log.add(where, w[4], None, f"deux nombres dans la même colonne ({kind}, y={y0:.0f}), page à vérifier")
                cells[j] = to_number(w[4])
        values[(y0, kind)] = cells
    # group rows into Prom/Red/Aban triplets
    blocks = []
    i = 0
    while i < len(rows):
        trip = rows[i:i + 3]
        if [r[2] for r in trip] == ["prom", "red", "aban"]:
            blocks.append({"y0": trip[0][0], "y1": trip[2][1], "prom": values[(trip[0][0], "prom")],
                           "red": values[(trip[1][0], "red")], "aban": values[(trip[2][0], "aban")], "label": []})
            i += 3
        else:
            log.add(where, rows[i][2], None, f"ligne isolée y={rows[i][0]:.0f} (bloc coupé), ignorée")
            i += 1
    # margin words: left of the TX column, below the header
    header_y = rows[0][0] - 60
    margin = sorted((w for w in words if w[0] < x_tx - 1 and w[1] > header_y and w[4] and not NUM.match(w[4])),
                    key=lambda w: (w[1], w[0]))
    outside: list[tuple[float, str]] = []
    for w in margin:
        home = [b for b in blocks if b["y0"] - 3 <= w[1] <= b["y1"]]
        if home:
            home[0]["label"].append(w[4])
        elif outside and abs(outside[-1][0] - w[1]) < 2:
            outside[-1] = (outside[-1][0], outside[-1][1] + " " + w[4])
        else:
            outside.append((w[1], w[4]))
    return blocks, outside


def parse_yearbook(path: Path, year: int, provinces, log: CleaningLog) -> tuple[list[dict], list[int]]:
    doc = _open(path)
    pages = table_pages(doc)
    out: list[dict] = []
    region = None
    for p in pages:
        where_page = f"{path.name}:p{p + 1}"
        blocks, outside = parse_page(doc[p], where_page, log)
        # walk margin headers and blocks in page order to keep the region context
        events = [(y, "head", t) for y, t in outside] + [(b["y0"], "block", b) for b in blocks]
        fragment = ""
        for _, kind, obj in sorted(events, key=lambda e: e[0]):
            if kind == "head":
                k = ascii_key(obj)
                if k in REGIONS:
                    region, fragment = REGIONS[k], ""
                elif ascii_key(fragment + obj) in REGIONS:
                    region, fragment = REGIONS[ascii_key(fragment + obj)], ""
                else:
                    fragment = obj
                continue
            b = obj
            label = " ".join(b["label"]).strip()
            key = ascii_key(label)
            if key in NATIONAL or key.endswith("NATIONAL"):
                level, pcode = "national", "BF"
            elif key in REGIONS:
                level, pcode = "region", REGIONS[key]
            else:
                level, pcode = "province", _match_province(label, region, provinces)
            if pcode is None:
                log.add(where_page, label, None, "libellé de province non reconnu, bloc ignoré")
                continue
            prom, red, aban = b["prom"], b["red"], b["aban"]
            if None in red or None in prom[:15] or None in aban[:15]:
                log.add(where_page, label, None, "bloc incomplet (cellule vide), ignoré")
                continue
            for g, grade in enumerate(GRADES):
                for s, sexe in enumerate(SEXES):
                    k = g * 3 + s
                    out.append({"level": level, "pcode_old": pcode, "annee": year, "classe": grade, "sexe": sexe,
                                "taux_redoublement": red[k],
                                "taux_promotion": prom[k] if g < 5 else None,
                                "taux_abandon": aban[k] if g < 5 else None,
                                "source": where_page})
    return out, [p + 1 for p in pages]


def _dedupe(df: pd.DataFrame, log: CleaningLog) -> pd.DataFrame:
    dup = df[df.duplicated(KEY, keep=False)]
    if len(dup):
        agree = dup.groupby(KEY)[RATES].nunique(dropna=False).max(axis=1) == 1
        bad = agree[~agree].index
        for k in bad:
            log.add(str(k), None, None, "bloc imprimé deux fois avec des valeurs différentes, retiré")
        df = df.set_index(KEY).drop(index=bad, errors="ignore").reset_index()
        df = df.drop_duplicates(KEY, keep="first")
    return df


def cross_check(pdf: pd.DataFrame, csv: pd.DataFrame, log: CleaningLog) -> dict:
    """Compare every rate with the CSV parse; log each disagreement."""
    m = pdf.merge(csv, on=KEY, how="outer", suffixes=("_pdf", "_csv"), indicator=True)
    only_pdf = m[m._merge == "left_only"]
    only_csv = m[m._merge == "right_only"]
    both = m[m._merge == "both"]
    n = agree = 0
    for r in RATES:
        a, b = both[f"{r}_pdf"], both[f"{r}_csv"]
        mask = a.notna() | b.notna()
        same = ((a - b).abs() < 1e-9) | (a.isna() & b.isna())
        n += int(mask.sum())
        agree += int((same & mask).sum())
        for _, row in both[mask & ~same].iterrows():
            log.add(f"{row['source_pdf']}|{row['pcode_old']}|{row['classe']}|{row['sexe']}|{r}",
                    f"pdf={row[f'{r}_pdf']} csv={row[f'{r}_csv']}", row[f"{r}_pdf"],
                    "PDF et CSV jumeau différents, valeur du PDF retenue")
    for _, row in only_csv.drop_duplicates(["pcode_old", "annee"]).iterrows():
        log.add(f"{row['pcode_old']}|{row['annee']}", None, None, "bloc présent dans le CSV mais pas dans le PDF")
    for _, row in only_pdf.drop_duplicates(["pcode_old", "annee"]).iterrows():
        log.add(f"{row['source_pdf']}|{row['pcode_old']}", None, None, "bloc présent dans le PDF mais pas dans le CSV")
    return {"values_compared": n, "values_identical": agree, "agreement": round(agree / n, 5) if n else None,
            "keys_only_pdf": int(len(only_pdf)), "keys_only_csv": int(len(only_csv))}


def run() -> dict:
    register_pdfs()
    provinces = _provinces()
    log = CleaningLog("dgess_flux_pdf")
    rows, pages = [], {}
    for num, year in YEARBOOKS.items():
        r, pg = parse_yearbook(pdf_path(num), year, provinces, log)
        rows += r
        pages[year] = pg
    df = _dedupe(pd.DataFrame(rows), log)
    df["est_ecrete"] = (df["taux_abandon"] == 0) & df["taux_promotion"].notna()
    df = df.sort_values(KEY).reset_index(drop=True)
    SILVER.mkdir(parents=True, exist_ok=True)
    df.to_parquet(OUT, index=False)
    check = {}
    csv_path = SILVER / "dgess_flux.parquet"
    if csv_path.exists():
        check = cross_check(df, pd.read_parquet(csv_path), log)
        check["reference"] = "pdf" if (check["agreement"] or 0) >= 0.99 else "csv"
    n_log = log.write()
    prov = df[df.level == "province"]
    c = df[df.taux_promotion.notna()]
    return {
        "rows": len(df),
        "pages": pages,
        "province_years": prov.groupby("annee")["pcode_old"].nunique().to_dict(),
        "region_years": df[df.level == "region"].groupby("annee")["pcode_old"].nunique().to_dict(),
        "national_years": sorted(df[df.level == "national"].annee.unique().tolist()),
        "sum_not_100": int(((c[RATES].sum(axis=1) - 100).abs() > 0.3).sum()),
        "cross_check": check,
        "log_rows": n_log,
    }


if __name__ == "__main__":
    print(run())
