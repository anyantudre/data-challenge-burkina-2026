"""Promotion, repetition and dropout rates by province, grade and sex (DGESS primary yearbooks).

Table "Taux de promotion, redoublement et abandon" of the yearbooks CNS 521-526, 529, 530
(school years 2017/18 to 2024/25). Each province is printed as three lines:
    TX Prom ; 15 values      (CP1..CM1 x G/F/T)
    <NAME> ; TX Red ; 18 values (CP1..CM2 x G/F/T)
    TX Aban ; 15 values
followed, for each region, by the same block for the region total.

v0 reads the CSV twins of the Data Pack (data/), after removing the hidden notes.
v1 will read the PDFs directly and use the CSVs only as a cross-check.
"""

from __future__ import annotations

import csv
import re
from pathlib import Path

import pandas as pd

from pipeline.common.bronze import ROOT, SILVER
from pipeline.common.clean import CleaningLog, ascii_key, fuzzy_pattern, strip_note, to_number

PACK = ROOT / "data" / "raw" / "challenge" / "datapack" / "extract" / "DataPack_DCB_2026"
CSV_DIR = PACK / "data" / "01_Education_MENAPLN_DGESS" / "CNS_DGESS" / "Annuaires"
YEARBOOKS = {521: 2017, 522: 2018, 523: 2019, 524: 2020, 525: 2021, 526: 2022, 529: 2023, 530: 2024}
GRADES = ["CP1", "CP2", "CE1", "CE2", "CM1", "CM2"]
SEXES = ["G", "F", "T"]

REGIONS = {
    "BOUCLEDUMOUHOUN": "BF46", "CASCADES": "BF47", "CENTRE": "BF13", "CENTREEST": "BF48",
    "CENTRENORD": "BF49", "CENTREOUEST": "BF50", "CENTRESUD": "BF51", "EST": "BF52",
    "HAUTSBASSINS": "BF53", "NORD": "BF54", "PLATEAUCENTRAL": "BF55", "SAHEL": "BF56", "SUDOUEST": "BF57",
}
# Spellings seen in the yearbooks that differ from the HDX reference (after accent removal).
ALIASES = {"KOURITENGA": "KOURITTENGA", "KOMONDJARI": "KOMANDJARI"}


def _provinces() -> list[tuple[re.Pattern, str, str]]:
    x = pd.read_parquet(SILVER / "crosswalk_commune.parquet")
    p = x[["province_pcode_old", "province_name_old", "region_pcode_old"]].drop_duplicates("province_pcode_old")
    return [(fuzzy_pattern(n), pc, rc) for pc, n, rc in p.itertuples(index=False)]


def _match_province(label: str, region_pcode: str | None, provinces) -> str | None:
    key = ALIASES.get(ascii_key(label), ascii_key(label))
    hits = [pc for pat, pc, rc in provinces if pat.match(key)]
    if len(hits) > 1 and region_pcode:
        hits = [pc for pat, pc, rc in provinces if pat.match(key) and rc == region_pcode]
    return hits[0] if len(hits) == 1 else None


def _read_csv(path: Path, log: CleaningLog) -> list[list[str]]:
    rows = []
    with path.open(encoding="utf-8", newline="") as f:
        for i, rec in enumerate(csv.reader(f, delimiter=";")):
            clean = []
            for j, cell in enumerate(rec):
                v, removed = strip_note(cell)
                if removed:
                    log.add(f"{path.name}:ligne{i + 1}:col{j + 1}", cell, v, "note cachée retirée")
                clean.append(v or "")
            rows.append(clean)
    return rows


def parse_yearbook(path: Path, year: int, provinces, log: CleaningLog) -> list[dict]:
    rows = _read_csv(path, log)[1:]  # header: document;page;ligne;nb_cellules;c1..
    # keep only pages that hold the table (a page with TX Red lines)
    pages = {r[1] for r in rows if len(r) > 5 and r[5].strip() == "TX Red"}
    lines = [r for r in rows if r[1] in pages]
    out: list[dict] = []
    region = None
    fragment = ""  # single-cell line just before, e.g. 'BOUCLE DU' + 'MOUHOUN'
    pending_prom = None
    i = 0
    while i < len(lines):
        r = lines[i]
        cells = [c.strip() for c in r[4:]]
        first = cells[0] if cells else ""
        nb = int(r[3]) if r[3].isdigit() else 0
        if nb == 1 and first:
            k = ascii_key(first)
            if k in REGIONS:
                region = REGIONS[k]
                fragment = ""
            else:
                fragment = first
            i += 1
            continue
        if first == "TX Prom":
            pending_prom = [to_number(c) for c in cells[1:16]]
            i += 1
            continue
        if len(cells) > 1 and cells[1] == "TX Red":
            label = first
            red = [to_number(c) for c in cells[2:20]]
            nxt = lines[i + 1] if i + 1 < len(lines) else None
            ab_cells = [c.strip() for c in nxt[4:]] if nxt else []
            aban = [to_number(c) for c in ab_cells[1:16]] if ab_cells and ab_cells[0] == "TX Aban" else None
            where = f"{path.name}:p{r[1]}:l{r[2]}"
            full = ascii_key(f"{fragment} {label}")
            if ascii_key(label) in ("NATIONAL", "TOTALNATIONAL", "BURKINAFASO"):
                level, pcode = "national", "BF"
            elif full in REGIONS or ascii_key(label) in REGIONS:
                level, pcode = "region", REGIONS.get(full) or REGIONS[ascii_key(label)]
            else:
                level, pcode = "province", _match_province(label, region, provinces)
            fragment = ""
            if pcode is None:
                log.add(where, label, None, "libellé de province non reconnu, bloc ignoré")
            elif pending_prom is None or aban is None or None in pending_prom or None in aban or None in red:
                log.add(where, label, None, "bloc incomplet (promotion, redoublement ou abandon manquant), ignoré")
            else:
                for g, grade in enumerate(GRADES):
                    for s, sexe in enumerate(SEXES):
                        k = g * 3 + s
                        rec = {"level": level, "pcode_old": pcode, "annee": year, "classe": grade, "sexe": sexe,
                               "taux_redoublement": red[k],
                               "taux_promotion": pending_prom[k] if g < 5 else None,
                               "taux_abandon": aban[k] if g < 5 else None,
                               "source": where}
                        out.append(rec)
            pending_prom = None
            i += 2 if aban is not None else 1
            continue
        i += 1
    return out


def run() -> dict:
    provinces = _provinces()
    log = CleaningLog("dgess_flux_csv")
    rows = []
    for num, year in YEARBOOKS.items():
        path = next(CSV_DIR.glob(f"CNS{num}_*.csv"))
        rows += parse_yearbook(path, year, provinces, log)
    df = pd.DataFrame(rows)
    key = ["level", "pcode_old", "annee", "classe", "sexe"]
    dup = df[df.duplicated(key, keep=False)]
    if len(dup):
        # the same block printed twice (page break): keep it only if the copies agree
        agree = dup.groupby(key)[["taux_redoublement", "taux_promotion", "taux_abandon"]].nunique(dropna=False).max(axis=1) == 1
        bad = agree[~agree].index
        for k in bad:
            log.add(str(k), None, None, "bloc imprimé deux fois avec des valeurs différentes, retiré")
        df = df.set_index(key).drop(index=bad, errors="ignore").reset_index()
        df = df.drop_duplicates(key, keep="first")
    df["somme"] = df["taux_promotion"] + df["taux_redoublement"] + df["taux_abandon"]
    df["est_ecrete"] = (df["taux_abandon"] == 0) & df["taux_promotion"].notna()
    SILVER.mkdir(parents=True, exist_ok=True)
    df.drop(columns="somme").to_parquet(SILVER / "dgess_flux.parquet", index=False)
    n_log = log.write()
    prov = df[df.level == "province"]
    return {
        "rows": len(df),
        "province_years": prov.groupby("annee")["pcode_old"].nunique().to_dict(),
        "region_years": df[df.level == "region"].groupby("annee")["pcode_old"].nunique().to_dict(),
        "sum_not_100": int(((df["somme"] - 100).abs() > 0.3).sum()),
        "log_rows": n_log,
    }


if __name__ == "__main__":
    print(run())
