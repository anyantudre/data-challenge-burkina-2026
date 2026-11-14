"""Main challenge file: DGESS primary-school statistics 2015/16-2024/25 (13 former regions).

Reads the 13 primary sheets of the Excel workbook into one long table
(region x year x breakdown x indicator). The pre-school sheet is out of scope for Défi 1.
Hidden notes are removed from every cell before parsing and logged.
"""

from __future__ import annotations

import re

import openpyxl
import pandas as pd

from pipeline.common.bronze import ROOT, SILVER
from pipeline.common.clean import CleaningLog, ascii_key, register_local, strip_note, to_number

RAW = ROOT / "data" / "raw" / "challenge" / "DONNEES_STATISTQUES_ PRESCOLAIRE ET PRIMAIRE_2016_2025_DCB.xlsx"
ORIGIN = "equation.africadataentry.com, espace challenge (DGESS/MEBAPLN), publié le 9 nov. 2026"
SHA256 = "3b87d432c99a83d935003fa8d89083e2ada851791eb7eb6ddecbdaf8759fe4e8"

# sheet -> (indicator id, layout, label of the breakdown in column B)
SHEETS = {
    "Feuil1": ("effectif_primaire", "rows", "sexe"),
    "Feuil2": ("effectif_primaire", "rows", "statut"),
    "Feuil3": ("effectif_primaire", "rows", "milieu"),
    "Feuil4": ("effectif_primaire", "rows3", "statut_classe"),
    "Feuil5": ("nouveaux_inscrits_cp1", "rows", "sexe"),
    "Feuil6": ("tba_primaire", "gft", "sexe"),
    "Feuil7": ("tbs_primaire", "gft", "sexe"),
    "Feuil8": ("taux_achevement_primaire", "gft", "sexe"),
    "Feuil9": ("taux_reussite_cep", "rows", "sexe"),
    "Feuil10": ("ips_tba_primaire", "single", None),
    "Feuil11": ("ips_tbs_primaire", "single", None),
    "Feuil12": ("ips_tap_primaire", "single", None),
    "Feuil13": ("ecoles_primaire", "rows", "statut"),
}

REGIONS_OLD = {
    "BOUCLEDUMOUHOUN": "BF46", "CASCADES": "BF47", "CENTRE": "BF13", "CENTREEST": "BF48",
    "CENTRENORD": "BF49", "CENTREOUEST": "BF50", "CENTRESUD": "BF51", "EST": "BF52",
    "HAUTSBASSINS": "BF53", "HAUTBASSINS": "BF53", "NORD": "BF54", "PLATEAUCENTRAL": "BF55",
    "SAHEL": "BF56", "SUDOUEST": "BF57",
    "NATIONAL": "BF", "BURKINAFASO": "BF", "TOTALGENERAL": "BF",
}
SEXE = {"GARCONS": "G", "G": "G", "FILLES": "F", "F": "F", "TOTAL": "T", "T": "T"}


def school_year(header) -> int | None:
    """'2015-2016', '2015/16', '2015-16' -> 2015. A bare session year (CEP) is handled by the caller."""
    s = str(header).strip()
    m = re.match(r"^(20\d\d)\s*[-/]\s*(\d{2,4})$", s)
    if m:
        return int(m.group(1))
    if re.fullmatch(r"20\d\d", s) or isinstance(header, int):
        return int(s)
    return None


def _clean_sheet(ws, log: CleaningLog) -> list[list]:
    grid = []
    for row in ws.iter_rows():
        out = []
        for c in row:
            v, removed = strip_note(c.value)
            if removed:
                log.add(f"{ws.title}!{c.coordinate}", c.value, v, "note cachée retirée")
                if isinstance(v, str) and "\n" in v:
                    v = v.split("\n")[0].strip()
            out.append(v)
        grid.append(out)
    return grid


def _year_columns(header_row: list, cep: bool) -> dict[int, int]:
    cols = {}
    for j, h in enumerate(header_row):
        if h is None:
            continue
        y = school_year(h)
        if y is None:
            continue
        # CEP: '2016' is the session that closes school year 2015/16
        cols[j] = y - 1 if cep and re.fullmatch(r"20\d\d", str(h).strip()) else y
    return cols


def _parse(name: str, grid: list[list], log: CleaningLog) -> list[dict]:
    indicator, layout, breakdown = SHEETS[name]
    header = grid[1]
    rows: list[dict] = []
    region = None

    def emit(region_label, dims: dict, year, value, cell):
        key = ascii_key(region_label)
        pcode = REGIONS_OLD.get(key)
        if pcode is None:
            log.add(f"{name}!{cell}", region_label, None, "libellé de région inconnu, ligne ignorée")
            return
        num = to_number(value)
        if num is None:
            return
        rows.append({"region_pcode_old": pcode, "annee": year, "indicator_id": indicator,
                     **dims, "value": num, "source": f"{name}!{cell}"})

    if layout in ("rows", "rows3"):
        years = _year_columns(header, cep=(name == "Feuil9"))
        level_col = 1 if layout == "rows" else 2
        statut = classe = None
        for i, r in enumerate(grid[2:], start=3):
            if layout == "rows" and r[0]:
                region = r[0]
            if layout == "rows3":
                if r[0]:
                    statut = str(r[0]).strip().upper()
                if r[1]:
                    classe = str(r[1]).strip().upper()
            lab = r[level_col] if level_col < len(r) else None
            if lab is None:
                continue
            lab_key = ascii_key(lab)
            if layout == "rows":
                if breakdown == "sexe":
                    if lab_key not in SEXE:
                        continue
                    dims = {"sexe": SEXE[lab_key], "statut": "ENSEMBLE", "milieu": "ENSEMBLE", "classe": "ENSEMBLE"}
                    reg = region
                elif breakdown == "statut":
                    # Feuil2: national, block = statut, B = sexe. Feuil13: block = région, B = statut.
                    if name == "Feuil2":
                        if lab_key not in SEXE:
                            continue
                        st = ascii_key(region)
                        if st in REGIONS_OLD:
                            st = "ENSEMBLE"
                        dims = {"sexe": SEXE[lab_key], "statut": st, "milieu": "ENSEMBLE", "classe": "ENSEMBLE"}
                        reg = "NATIONAL"
                    else:
                        st = {"PUBLIC": "PUBLIC", "PRIVE": "PRIVE", "TOTAL": "ENSEMBLE"}.get(lab_key)
                        if st is None:
                            continue
                        dims = {"sexe": "T", "statut": st, "milieu": "ENSEMBLE", "classe": "ENSEMBLE"}
                        reg = region
                else:  # milieu (national)
                    if lab_key not in SEXE:
                        continue
                    mil = ascii_key(region)
                    mil = "ENSEMBLE" if mil in REGIONS_OLD else mil
                    dims = {"sexe": SEXE[lab_key], "statut": "ENSEMBLE", "milieu": mil, "classe": "ENSEMBLE"}
                    reg = "NATIONAL"
            else:  # Feuil4: statut x classe x sexe, national
                if lab_key not in SEXE or classe is None:
                    continue
                st = ascii_key(statut)
                st = "ENSEMBLE" if st in ("NATIONAL", "TOTALGENERAL") else st
                cl = "ENSEMBLE" if classe == "TOTAL" else classe
                dims = {"sexe": SEXE[lab_key], "statut": st, "milieu": "ENSEMBLE", "classe": cl}
                reg = "NATIONAL"
            for j, y in years.items():
                if j < len(r):
                    emit(reg, dims, y, r[j], f"{openpyxl.utils.get_column_letter(j + 1)}{i}")
    elif layout == "gft":
        years_at = {j: school_year(h) for j, h in enumerate(header) if h is not None and school_year(h)}
        sexes = grid[2]
        for i, r in enumerate(grid[3:], start=4):
            if not r[0]:
                continue
            for j0, y in years_at.items():
                for k in range(3):
                    j = j0 + k
                    sx = SEXE.get(ascii_key(sexes[j])) if j < len(sexes) else None
                    if sx and j < len(r):
                        dims = {"sexe": sx, "statut": "ENSEMBLE", "milieu": "ENSEMBLE", "classe": "ENSEMBLE"}
                        emit(r[0], dims, y, r[j], f"{openpyxl.utils.get_column_letter(j + 1)}{i}")
    else:  # single value per region-year
        years = _year_columns(header, cep=False)
        for i, r in enumerate(grid[2:], start=3):
            if not r[0]:
                continue
            for j, y in years.items():
                if j < len(r):
                    dims = {"sexe": "T", "statut": "ENSEMBLE", "milieu": "ENSEMBLE", "classe": "ENSEMBLE"}
                    emit(r[0], dims, y, r[j], f"{openpyxl.utils.get_column_letter(j + 1)}{i}")
    return rows


def run() -> dict:
    register_local("dgess_challenge", RAW, "Usage réservé au concours (règlement du challenge)", ORIGIN)
    wb = openpyxl.load_workbook(RAW, data_only=True)
    log = CleaningLog("dgess_excel")
    rows = []
    for name in SHEETS:
        rows += _parse(name, _clean_sheet(wb[name], log), log)
    log.add("PRESCOLAIRE", None, None, "feuille hors périmètre du Défi 1, non chargée")
    df = pd.DataFrame(rows)
    # National totals are printed on several sheets (Feuil1, 2, 3, 4): a free cross-check.
    key = ["region_pcode_old", "annee", "indicator_id", "sexe", "statut", "milieu", "classe"]
    spread = df.groupby(key)["value"].agg(["min", "max", "size"]).reset_index()
    clash = spread[(spread["size"] > 1) & ((spread["max"] - spread["min"]).abs() > 0.5)]
    if len(clash):
        raise ValueError(f"{len(clash)} totals differ between sheets:\n{clash.head()}")
    repeated = df[df.duplicated(key, keep="first")]
    for _, r in repeated.iterrows():
        log.add(r["source"], r["value"], None, "total répété sur une autre feuille, identique : copie ignorée")
    df = df.drop_duplicates(key, keep="first")
    SILVER.mkdir(parents=True, exist_ok=True)
    df.to_parquet(SILVER / "dgess_region.parquet", index=False)
    n_log = log.write()
    return {"rows": len(df), "indicators": df["indicator_id"].nunique(), "notes_et_regles": n_log}


if __name__ == "__main__":
    print(run())
