"""Internally displaced persons (PDI) per host commune, CONASUR situations shared on OCHA HDX.

Folder 03_Conditions_de_Vie_et_Emploi/PDI_CONASUR of the Data Pack (Excel originals). Three layouts:
- "Tableau" history sheets (HDX format, one row per commune or site and date, column 'date donnnée');
- CONASUR situation sheets (title block with the date, then Regions / Provinces / Communes / ... / Total);
- the GCORR incident file (May 2025), which lists displacement events, not a stock: skipped.

Output data/silver/pdi_commune.parquet, one row per commune and situation date:
commune_pcode (2025 code), commune_pcode_old, date_situation, pdi_total, pdi_enfants
(CONASUR column 'Total Enfants' = 'Enfants de moins de 5 ans' + 'Enfants de plus de 5 ans';
the files do not state the upper age), source (file!sheet!row range).

Communes are matched by name (former province + commune) on the COD-AB crosswalk, then by the
P-code printed in the file; the P-codes of the HDX history sheets are sometimes shifted, so names
win when both are present. A date found in several files is taken from one file only: the most
recent file that holds it ('après nettoyage' version first).
"""

from __future__ import annotations

import csv
import re
from datetime import datetime
from pathlib import Path

import openpyxl
import pandas as pd

from pipeline.common.bronze import ROOT, SILVER
from pipeline.common.clean import CleaningLog, ascii_key, fuzzy_pattern, register_local, strip_note, to_number

PACK = ROOT / "data" / "raw" / "challenge" / "datapack" / "extract" / "DataPack_DCB_2026"
FOLDER = PACK / "03_Conditions_de_Vie_et_Emploi" / "PDI_CONASUR"
MANIFEST = PACK / "00_Documentation_et_Referentiels" / "manifeste_telechargements.csv"
OUT = SILVER / "pdi_commune.parquet"
LICENCE = "Usage réservé au concours"
SKIP = {"pdi-gcorr-burkinafaso-may2025.xlsx": "fichier d'incidents (flux de déplacements), pas un stock de PDI : exclu"}
MONTHS = {"janvier": 1, "fevrier": 2, "mars": 3, "avril": 4, "mai": 5, "juin": 6, "juillet": 7, "aout": 8,
          "septembre": 9, "octobre": 10, "novembre": 11, "decembre": 12}
# spellings in CONASUR files -> COD-AB (after ascii_key)
COMMUNE_ALIASES = {"BANH": "BAHN", "COALLA": "KOALA", "GOURCY": "GOURSI", "GOUNGHIN": "GOUNGUEN",
                   "FADA": "FADANGOURMA", **{f"ARRONDISSEMENT{i}": "BOBODIOULASSO" for i in range(1, 8)}}


def _origins() -> dict[str, str]:
    with MANIFEST.open(encoding="utf-8-sig", newline="") as f:
        return {r["fichier"]: r["url"] for r in csv.DictReader(f, delimiter=";")}


def _date_from_text(s: str):
    if isinstance(s, datetime):
        return s
    k = ascii_key(s).lower() if s else ""
    t = re.sub(r"[^a-z0-9 /]", " ", __import__("unicodedata").normalize("NFKD", str(s)).encode("ascii", "ignore").decode().lower())
    m = re.search(r"(\d{1,2})(?:er)?\s+(" + "|".join(MONTHS) + r")\s+(\d{4})", t)
    if m:
        return datetime(int(m.group(3)), MONTHS[m.group(2)], int(m.group(1)))
    m = re.search(r"(\d{1,2})/(\d{1,2})/(\d{4})", t)
    if m:
        return datetime(int(m.group(3)), int(m.group(2)), int(m.group(1)))
    return None if not k else None


def _date_from_name(name: str):
    m = re.search(r"(\d{2})(\d{2})(20\d{2})", name)
    if m:
        return datetime(int(m.group(3)), int(m.group(2)), int(m.group(1)))
    m = re.search(r"(20\d{2})(\d{2})(\d{2})", name)
    if m:
        return datetime(int(m.group(1)), int(m.group(2)), int(m.group(3)))
    return _date_from_text(name.replace("-", " "))


def _columns(header: list) -> dict:
    cols = {}
    for j, h in enumerate(header):
        k = ascii_key(h)
        if not k:
            continue
        if k.startswith("REGION") and "region" not in cols:
            cols["region"] = j
        elif k.startswith("PROVINCE") and "province" not in cols:
            cols["province"] = j
        elif k.startswith("COMMUNE") and "commune" not in cols:
            cols["commune"] = j
        elif k in ("TOTALINDIVIDUS", "TOTALINDIVIDUS2", "TOTALPDIS", "TOTALPDI", "NOMBRETOTALDEPDI"):
            cols["total"] = j
        elif k == "TOTALENFANTS":
            cols["enfants"] = j
        elif k.startswith("DATEDON"):
            cols["date"] = j
        elif k in ("ADMIN3PCODE", "ADMIN3PCOD"):
            cols["pcode"] = j
    return cols


class Matcher:
    def __init__(self):
        x = pd.read_parquet(SILVER / "crosswalk_commune.parquet")
        self.old_to_new = dict(zip(x.commune_pcode_old, x.commune_pcode))
        self.rows = [(fuzzy_pattern(p), fuzzy_pattern(c), ascii_key(c), co)
                     for p, c, co in x[["province_name_old", "commune_name", "commune_pcode_old"]].itertuples(index=False)]
        # former commune names (some communes were renamed in COD-AB v03): the 'PCODES' sheet that
        # CONASUR ships in the March 2022 file lists the old names with their P-codes
        ref = FOLDER / "situation-des-pdi-par-communes-31-mars-2022-pcodes.xlsx"
        if ref.exists():
            ws = openpyxl.load_workbook(ref, read_only=True, data_only=True)["PCODES"]
            for r in list(ws.iter_rows(values_only=True))[1:]:
                prov, com, co = r[4], r[6], r[7]
                if isinstance(com, str) and co in self.old_to_new:
                    self.rows.append((fuzzy_pattern(prov or ""), fuzzy_pattern(com), ascii_key(com), co))
        self.by_prov = {}
        for pp, cp, k, co in self.rows:
            self.by_prov.setdefault(co[:6], set()).add((k, co))

    def match(self, province, commune, pcode):
        ck = ascii_key(commune)
        ck = COMMUNE_ALIASES.get(ck, ck)
        pk = ascii_key(province)
        if ck:
            hits = {co for pp, cp, _, co in self.rows if cp.match(ck) and pp.match(pk)}
            if len(hits) != 1:
                hits = {co for _, cp, _, co in self.rows if cp.match(ck)}
            if len(hits) != 1:  # 'Ouagadougou' vs 'Ouagadougou (arrondissements)': prefix match
                hits = {co for _, _, k, co in self.rows if len(ck) >= 5 and (k.startswith(ck) or ck.startswith(k))}
            if len(hits) == 1:
                return hits.pop(), "nom"
            # close spelling within the same former province (e.g. 'Namissigma' / 'Namissiguima')
            import difflib
            provs = {co[:6] for pp, _, _, co in self.rows if pk and pp.match(pk)}
            cand = {(k, co) for pr in provs for k, co in self.by_prov.get(pr, ())}
            scored = sorted(((difflib.SequenceMatcher(None, ck, k).ratio(), co) for k, co in cand), reverse=True)
            if scored and scored[0][0] >= 0.8 and (len(scored) == 1 or scored[1][0] < scored[0][0] - 0.1
                                                   or scored[1][1] == scored[0][1]):
                return scored[0][1], "nom approché"
        if isinstance(pcode, str) and pcode.strip() in self.old_to_new:
            return pcode.strip(), "pcode"
        return None, None


def read_file(path: Path, matcher: Matcher, log: CleaningLog) -> list[dict]:
    wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    for ws in wb.worksheets:
        rows = [list(r) for r in ws.iter_rows(values_only=True)]
        for i, r in enumerate(rows[:15]):
            for j, v in enumerate(r):
                clean, removed = strip_note(v)
                if removed:
                    log.add(f"{path.name}!{ws.title}!R{i + 1}C{j + 1}", v, clean, "note cachée retirée")
                    r[j] = clean
            cols = _columns(r)
            if {"commune", "total"} <= cols.keys():
                break
        else:
            continue
        head = i
        sheet_date = None
        for r in rows[:head]:
            for v in r:
                d = _date_from_text(v) if isinstance(v, str) else None
                sheet_date = sheet_date or d
        sheet_date = sheet_date or _date_from_name(path.stem)
        out = []
        for n, r in enumerate(rows[head + 1:], start=head + 2):
            r = [strip_note(v)[0] if isinstance(v, str) else v for v in r]
            commune = r[cols["commune"]] if cols["commune"] < len(r) else None
            total = to_number(r[cols["total"]]) if cols["total"] < len(r) else None
            if not isinstance(commune, str) or commune.startswith("#") or total is None:
                continue
            if ascii_key(commune).startswith("TOTAL"):
                continue
            d = r[cols["date"]] if "date" in cols else sheet_date
            if not isinstance(d, datetime):
                log.add(f"{path.name}!{ws.title}!R{n}", d, None, "date de situation illisible, ligne ignorée")
                continue
            province = r[cols["province"]] if "province" in cols else None
            pcode = r[cols["pcode"]] if "pcode" in cols else None
            co, how = matcher.match(province, commune, pcode)
            if co is None:
                log.add(f"{path.name}!{ws.title}!R{n}", f"{province} / {commune}", None, "commune non rattachée, ligne ignorée")
                continue
            if how == "nom approché":
                log.add(f"{path.name}!{ws.title}!R{n}", f"{province} / {commune}", co, "commune rattachée par orthographe proche (même province)")
            if how != "pcode" and isinstance(pcode, str) and pcode.strip() and pcode.strip() != co:
                log.add(f"{path.name}!{ws.title}!R{n}", pcode, co, "P-code du fichier ≠ P-code du nom ; nom retenu")
            enf = to_number(r[cols["enfants"]]) if "enfants" in cols and cols["enfants"] < len(r) else None
            out.append({"commune_pcode_old": co, "date_situation": pd.Timestamp(d.date()), "pdi_total": total,
                        "pdi_enfants": enf, "fichier": path.name, "feuille": ws.title, "ligne": n})
        return out
    log.add(path.name, None, None, "aucune feuille avec colonnes Commune et Total : fichier ignoré")
    return []


def run() -> dict:
    origins = _origins()
    matcher = Matcher()
    log = CleaningLog("pdi")
    recs = []
    files = sorted(FOLDER.glob("*.xlsx"))
    for path in files:
        register_local("pdi", path, LICENCE, origins.get(path.name, "Data Pack DCB 2026"))
        if path.name in SKIP:
            log.add(path.name, None, None, SKIP[path.name])
            continue
        recs += read_file(path, matcher, log)
    raw = pd.DataFrame(recs)
    # sum sites / villages of the same commune and date within one file
    g = raw.groupby(["fichier", "date_situation", "commune_pcode_old"])
    agg = g.agg(pdi_total=("pdi_total", "sum"), feuille=("feuille", "first"),
                lmin=("ligne", "min"), lmax=("ligne", "max"), n=("ligne", "size")).reset_index()
    enf = g.pdi_enfants.apply(lambda s: s.sum() if s.notna().all() else None).reset_index()
    agg = agg.merge(enf, on=["fichier", "date_situation", "commune_pcode_old"])
    # one file per date: most recent file first, 'nettoyage' version first
    last = agg.groupby("fichier").date_situation.max()
    rank = sorted(last.index, key=lambda f: (last[f], "nettoyage" in f), reverse=True)
    agg["rang"] = agg.fichier.map({f: i for i, f in enumerate(rank)})
    chosen = agg.groupby("date_situation").rang.min()
    dropped = agg[agg.rang != agg.date_situation.map(chosen)]
    for (f, d), n in dropped.groupby(["fichier", "date_situation"]).size().items():
        log.add(f"{f}:{d.date()}", n, None, "date déjà fournie par un fichier plus récent : lignes écartées")
    # cross-check: national total of each discarded copy against the copy kept for the same date
    tot = agg.groupby(["date_situation", "fichier"]).agg(pdi=("pdi_total", "sum"), rang=("rang", "first")).reset_index()
    kept_tot = tot[tot.rang == tot.date_situation.map(chosen)].set_index("date_situation").pdi
    cross = tot[tot.rang != tot.date_situation.map(chosen)].assign(retenu=lambda t: t.date_situation.map(kept_tot))
    cross["ecart_pct"] = (100 * (cross.pdi - cross.retenu) / cross.retenu).round(2)
    df = agg[agg.rang == agg.date_situation.map(chosen)].copy()
    # children missing in the kept copy: take them from another file of the same date only when
    # that file gives exactly the same total for the commune
    alt = agg[(agg.rang != agg.date_situation.map(chosen)) & agg.pdi_enfants.notna()]
    alt = alt.sort_values("rang").drop_duplicates(["date_situation", "commune_pcode_old", "pdi_total"])
    df = df.merge(alt[["date_situation", "commune_pcode_old", "pdi_total", "pdi_enfants", "fichier"]]
                  .rename(columns={"pdi_enfants": "enf_alt", "fichier": "fichier_enf"}),
                  on=["date_situation", "commune_pcode_old", "pdi_total"], how="left")
    fill = df.pdi_enfants.isna() & df.enf_alt.notna()
    df.loc[fill, "pdi_enfants"] = df.loc[fill, "enf_alt"]
    df["source_enfants"] = df.fichier.where(~fill, df.fichier_enf).where(df.pdi_enfants.notna(), None)
    df["commune_pcode"] = df.commune_pcode_old.map(matcher.old_to_new)
    df["source"] = df.fichier + "!" + df.feuille + "!L" + df.lmin.astype(str) + "-" + df.lmax.astype(str)
    df["enfants_definition"] = "CONASUR 'Total Enfants' (<5 ans + >5 ans), âge maximal non précisé"
    # drop all-zero history placeholders (rows '0' before a commune is first recorded)
    zero = df.pdi_total == 0
    df = df[["commune_pcode", "commune_pcode_old", "date_situation", "pdi_total", "pdi_enfants",
             "source", "source_enfants", "enfants_definition"]].sort_values(["date_situation", "commune_pcode"]).reset_index(drop=True)
    bad = df[(df.pdi_enfants > df.pdi_total)]
    for _, r in bad.iterrows():
        log.add(r.source, r.pdi_enfants, None, "enfants > total : pdi_enfants retiré")
    df.loc[df.pdi_enfants > df.pdi_total, "pdi_enfants"] = None
    SILVER.mkdir(parents=True, exist_ok=True)
    df.to_parquet(OUT, index=False)
    n_log = log.write()
    per = df.groupby("date_situation").agg(communes=("commune_pcode", "nunique"), pdi=("pdi_total", "sum"),
                                           enfants_dispo=("pdi_enfants", lambda s: int(s.notna().sum())),
                                           source=("source", lambda s: s.iloc[0].split("!")[0]))
    return {"rows": len(df), "dates": len(per),
            "cross_check": cross.drop(columns="rang").astype({"date_situation": str}).to_dict("records"), "zero_rows": int(zero.sum()), "log_rows": n_log,
            "per_date": per.reset_index().astype({"date_situation": str}).to_dict("records")}


if __name__ == "__main__":
    import json

    print(json.dumps(run(), indent=1, ensure_ascii=False, default=str))
