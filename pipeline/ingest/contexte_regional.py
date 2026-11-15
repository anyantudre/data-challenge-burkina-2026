"""Poverty, early marriage and school attendance by province or region (context variables).

Sources (Data Pack, folder 03_Conditions_de_Vie_et_Emploi), read from the PDF text layer:

1. INSD regional poverty profiles (10 regions, Profils_pauvrete_regionaux/*.pdf).
   Annex "Tableau 2 : Pauvreté selon les provinces": incidence P0, contribution C0, depth P1
   (and severity P2 in two profiles) per province, plus the "Ensemble" row for the region.
   The Centre profile has one province (Kadiogo), so it has no province table: the region
   incidence is read from annex "Tableau 1 : Pauvreté selon le milieu de résidence", row
   "Ensemble", and also stored for Kadiogo (same territory).
   Reference: consumption predicted from EHCVM 2018 grafted onto the 2019 census (RGPH 5,
   poverty mapping of 2022), so annee_reference = 2019.
2. EDS Burkina Faso 2021 (DHS FR378), by former region (13):
   - Tableau 2.12 (PDF p87, printed p41): net attendance ratio, primary and secondary, by sex.
   - Tableau 4.5 (PDF p153, printed p107): median age at first union, women 20-49 and 25-49.
   - Tableau 5.12 (PDF p178, printed p132): women 15-19 who have begun childbearing.
   The report has no table of women 20-24 married before 15 or 18 by region (Tableau 4.4,
   PDF p152, gives it only by age group, nationally); the national values are kept.

The EHCVM 2021 general report was checked and has no poverty incidence by region or province.
Values are never guessed: a row that does not parse is logged and skipped.
"""

from __future__ import annotations

import csv
import re
from pathlib import Path

import pandas as pd
import pymupdf

from pipeline.common.bronze import ROOT, SILVER
from pipeline.common.clean import CleaningLog, ascii_key, register_local, strip_note, to_number
from pipeline.ingest.dgess_flux import REGIONS, _provinces

PACK = ROOT / "data" / "raw" / "challenge" / "datapack" / "extract" / "DataPack_DCB_2026"
CDV = PACK / "03_Conditions_de_Vie_et_Emploi"
PROFILES = CDV / "Profils_pauvrete_regionaux"
EDS = CDV / "EDS_2021_Rapport_final_DHS_FR378.pdf"
MANIFEST = PACK / "00_Documentation_et_Referentiels" / "manifeste_telechargements.csv"
OUT = SILVER / "contexte_province.parquet"
LICENCE = "Usage réservé au concours"

# Spellings in the profiles that differ from the HDX reference names (after accent removal).
PROV_ALIASES = {"KOMANDJOARI": "KOMANDJARI", "KOMONDJARI": "KOMANDJARI"}
POVERTY_YEAR = 2019
EDS_YEAR = 2021


def _origins(log: CleaningLog) -> dict[str, str]:
    """file name -> download URL, from the Data Pack manifest (hidden notes stripped)."""
    out = {}
    with MANIFEST.open(encoding="utf-8-sig", newline="") as f:
        for i, rec in enumerate(csv.DictReader(f, delimiter=";")):
            clean = {}
            for k, v in rec.items():
                kept, removed = strip_note(v)
                if removed:
                    log.add(f"{MANIFEST.name}:ligne{i + 2}:{k}", v, kept, "note cachée retirée")
                clean[k] = kept
            if clean.get("fichier"):
                out[clean["fichier"]] = clean.get("url") or ""
    return out


def _lines(page) -> list[str]:
    return [l.strip() for l in page.get_text().split("\n") if l.strip()]


def _num(s: str):
    return to_number(s.replace("%", "")) if s is not None else None


# --------------------------------------------------------------------------- poverty profiles

def _region_of_profile(path: Path) -> str | None:
    key = ascii_key(path.stem.replace("PROFIL_DE_PAUVRETE_", "").replace("_VF", ""))
    return REGIONS.get(key)


def _match_province(label: str, region: str, provinces) -> str | None:
    key = ascii_key(label)
    key = PROV_ALIASES.get(key, key)
    hits = [pc for pat, pc, rc in provinces if pat.match(key) and rc == region]
    return hits[0] if len(hits) == 1 else None


def parse_profile(path: Path, provinces, log: CleaningLog) -> list[dict]:
    region = _region_of_profile(path)
    doc = pymupdf.open(path)
    rows: list[dict] = []
    for pno, page in enumerate(doc, start=1):
        lines = _lines(page)
        for start, l in enumerate(lines):
            if re.match(r"Tableau \d+ ?: ?Pauvret. selon les provinces", l):
                break
        else:
            continue
        # header ends at the line 'personne' ('Consommation par personne')
        try:
            h_end = next(i for i in range(start, len(lines)) if lines[i].lower().endswith("personne"))
        except StopIteration:
            log.add(f"{path.name}:p{pno}", lines[start], None, "en-tête du tableau provinces non reconnu")
            continue
        header = " ".join(lines[start:h_end + 1])
        cols = ["incidence_pauvrete", "contribution_pauvrete", "profondeur_pauvrete"]
        if "Sévérité" in header or "Severite" in ascii_key(header).title():
            cols.append("severite_pauvrete")
        cols.append("consommation_par_personne")
        i = h_end + 1
        block = []
        while i < len(lines):
            label = lines[i]
            if _num(label) is not None:
                i += 1
                continue
            if re.match(r"(Tableau|Graphique|Source)", label):
                break
            vals = []
            j = i + 1
            while j < len(lines) and _num(lines[j]) is not None and len(vals) < len(cols):
                vals.append(_num(lines[j]))
                j += 1
            if len(vals) != len(cols):
                log.add(f"{path.name}:p{pno}", label, None, f"ligne incomplète ({len(vals)} valeurs sur {len(cols)}), ignorée")
                i = j
                continue
            block.append((label, dict(zip(cols, vals))))
            i = j
            if ascii_key(label).startswith("ENSEMBLE") or ascii_key(label) in REGIONS:
                break
        where = f"{path.name}:p{pno}"
        for label, vals in block:
            k = ascii_key(label)
            if k.startswith("ENSEMBLE") or k in REGIONS:
                level, pcode = "region", region
            else:
                level, pcode = "province", _match_province(label, region, provinces)
            if pcode is None:
                log.add(where, label, None, "province non rattachée au P-code, ligne ignorée")
                continue
            for ind, v in vals.items():
                if ind == "consommation_par_personne":
                    continue  # FCFA per person and year; kept out of the percent table
                rows.append({"level": level, "pcode_old": pcode, "annee_reference": POVERTY_YEAR,
                             "indicator": ind, "value": v, "source": where, "libelle_source": label,
                             "note": "RGPH 2019 + consommation EHCVM 2018 (estimation petits domaines)"})
        break
    if not rows:
        rows += _centre_fallback(path, doc, region, provinces, log)
    return rows


def _centre_fallback(path: Path, doc, region, provinces, log) -> list[dict]:
    """Region with a single province (Centre = Kadiogo): only the 'milieu' table exists."""
    for pno, page in enumerate(doc, start=1):
        lines = _lines(page)
        for s, l in enumerate(lines):
            if re.match(r"Tableau \d+ ?: ?Pauvret. selon le milieu de r.sidence", l):
                break
        else:
            continue
        for i in range(s, len(lines)):
            if ascii_key(lines[i]) == "ENSEMBLE" and i + 1 < len(lines) and _num(lines[i + 1]) is not None:
                p0 = _num(lines[i + 1])
                # the narrative must print the same figure, e.g. '(6,4%)'
                text = " ".join(p.get_text() for p in doc)
                ok = f"({lines[i + 1]}%)" in text.replace(" %", "%")
                if not ok:
                    log.add(f"{path.name}:p{pno}", p0, None, "incidence régionale non confirmée par le texte, ignorée")
                    return []
                where = f"{path.name}:p{pno}"
                note = "région à une seule province : valeur régionale (Tableau 1, ligne Ensemble)"
                provs = [pc for pat, pc, rc in provinces if rc == region]
                out = [{"level": "region", "pcode_old": region, "annee_reference": POVERTY_YEAR,
                        "indicator": "incidence_pauvrete", "value": p0, "source": where,
                        "libelle_source": "Ensemble", "note": note}]
                if len(provs) == 1:
                    out.append({**out[0], "level": "province", "pcode_old": provs[0]})
                log.add(where, "Ensemble P1 = " + (lines[i + 3] if i + 3 < len(lines) else ""), None,
                        "profondeur régionale du Centre illisible dans l'annexe (12 contre 1,2 dans le texte), non retenue")
                return out
    log.add(path.name, None, None, "aucun tableau d'incidence trouvé")
    return []


def check_poverty(df: pd.DataFrame) -> dict:
    """Implied population shares (C_i * P0_region / P0_i) must sum to about 100 per region,
    and the region incidence must lie between the province minimum and maximum."""
    res = {}
    for reg, g in df.groupby(df["source"].str.split(":").str[0]):
        w = g.pivot_table(index=["level", "pcode_old"], columns="indicator", values="value")
        prov = w.loc["province"] if "province" in w.index.get_level_values(0) else None
        regv = w.loc["region"].iloc[0] if "region" in w.index.get_level_values(0) else None
        if prov is None or regv is None or "contribution_pauvrete" not in w or len(prov) < 2:
            res[reg] = {"provinces": 0 if prov is None else len(prov), "check": "n/a"}
            continue
        shares = (prov["contribution_pauvrete"] * regv["incidence_pauvrete"] / prov["incidence_pauvrete"]).sum()
        between = prov["incidence_pauvrete"].min() <= regv["incidence_pauvrete"] <= prov["incidence_pauvrete"].max()
        res[reg] = {"provinces": len(prov), "somme_parts_pop": round(float(shares), 1),
                    "contrib_sum": round(float(prov["contribution_pauvrete"].sum()), 1),
                    "ok": bool(abs(shares - 100) <= 2.5 and between)}
    return res


# --------------------------------------------------------------------------- EDS 2021

def _region_block(lines: list[str], start: int, ncols: int, where: str, log: CleaningLog):
    """Read 'Région' rows after lines[start] until 'Ensemble'; returns {pcode|'BF': values}."""
    out = {}
    i = start
    while i < len(lines) and not lines[i].startswith("Région"):
        i += 1
    i += 1
    in_regions = True
    while i < len(lines):
        label = re.sub(r"\d$", "", lines[i]).strip()
        k = ascii_key(label)
        if in_regions and k in REGIONS or k == "ENSEMBLE" and not in_regions:
            vals = lines[i + 1:i + 1 + ncols]
            nums = [None if v == "a" else _num(v) for v in vals]
            if any(v not in ("a",) and _num(v) is None for v in vals):
                log.add(where, f"{label}: {vals}", None, "ligne EDS illisible, ignorée")
            else:
                out["BF" if k == "ENSEMBLE" else REGIONS[k]] = nums
            i += 1 + ncols
            if k == "ENSEMBLE":
                break
            continue
        if in_regions and out and k not in REGIONS and label and _num(label) is None:
            in_regions = False  # next section (quintile, instruction...) until 'Ensemble'
        i += 1
    return out


def parse_eds(log: CleaningLog) -> list[dict]:
    doc = pymupdf.open(EDS)
    rows = []

    def emit(block, names, page, printed, table, note=""):
        for pc, vals in block.items():
            for name, v in zip(names, vals):
                if name is None or v is None:
                    continue
                rows.append({"level": "national" if pc == "BF" else "region", "pcode_old": pc,
                             "annee_reference": EDS_YEAR, "indicator": name, "value": v,
                             "source": f"{EDS.name}:p{page}", "libelle_source": f"{table} (p. imprimée {printed})",
                             "note": note})

    sahel_est = "Sahel et Est : couverture partielle (contexte sécuritaire), à interpréter avec prudence"

    # Tableau 2.12, PDF p87: 8 columns (TNF M, F, T, IPG, TBF M, F, T, IPG)
    page = 87
    lines = _lines(doc[page - 1])
    assert any(l.startswith("Tableau 2.12") for l in lines), "Tableau 2.12 introuvable p87"
    names = ["tnf_{}_garcons", "tnf_{}_filles", "tnf_{}_ensemble", None, None, None, None, None]
    for level_name, marker in (("primaire", "NIVEAU PRIMAIRE"), ("secondaire", "NIVEAU SECONDAIRE")):
        s = lines.index(marker)
        block = _region_block(lines, s, 8, f"{EDS.name}:p{page}", log)
        emit(block, [n.format(level_name) if n else None for n in names], page, 41, "Tableau 2.12", sahel_est)

    # Tableau 4.5, PDF p153: women 20-49, women 25-49, men 30-49, men 30-59
    page = 153
    lines = _lines(doc[page - 1])
    assert any(l.startswith("Tableau 4.5") for l in lines), "Tableau 4.5 introuvable p153"
    block = _region_block(lines, 0, 4, f"{EDS.name}:p{page}", log)
    emit(block, ["age_median_1re_union_femmes_20_49", "age_median_1re_union_femmes_25_49", None, None],
         page, 107, "Tableau 4.5", sahel_est)

    # Tableau 5.12, PDF p178: women 15-19: live birth, pregnancy loss, pregnant, ever pregnant, n
    page = 178
    lines = _lines(doc[page - 1])
    assert any(l.startswith("Tableau 5.12") for l in lines), "Tableau 5.12 introuvable p178"
    block = _region_block(lines, 0, 5, f"{EDS.name}:p{page}", log)
    emit(block, ["pct_femmes_15_19_naissance_vivante", None, None, "pct_femmes_15_19_deja_enceintes", None],
         page, 132, "Tableau 5.12", sahel_est)

    # Tableau 4.4, PDF p152: national only. Women 20-24 in first union before 15 and 18.
    page = 152
    lines = _lines(doc[page - 1])
    i = lines.index("20\u201324")  # first occurrence is in the FEMME block
    v15, v18 = _num(lines[i + 1]), _num(lines[i + 2])
    assert "FEMME" in lines[:i], "bloc FEMME attendu avant 20-24"
    for name, v in (("pct_femmes_20_24_union_avant_15", v15), ("pct_femmes_20_24_union_avant_18", v18)):
        rows.append({"level": "national", "pcode_old": "BF", "annee_reference": EDS_YEAR, "indicator": name,
                     "value": v, "source": f"{EDS.name}:p{page}", "libelle_source": "Tableau 4.4 (p. imprimée 106)",
                     "note": "national seulement : le rapport ne donne pas cet indicateur par région"})
    log.add(f"{EDS.name}", None, None,
            "pas de tableau régional « femmes 20-24 en union avant 15/18 ans » dans FR378 ; "
            "remplacé par l'âge médian à la première union (Tableau 4.5) et la grossesse précoce (Tableau 5.12)")
    return rows


def check_eds(df: pd.DataFrame) -> dict:
    res = {}
    for ind, g in df.groupby("indicator"):
        reg = g[g.level == "region"]
        nat = g[g.level == "national"]
        res[ind] = {"regions": int(reg.pcode_old.nunique()), "national": bool(len(nat)),
                    "national_entre_min_max": bool(len(nat) and len(reg)
                                                   and reg.value.min() <= nat.value.iloc[0] <= reg.value.max())
                    if len(reg) else None}
    return res


# --------------------------------------------------------------------------- run

def run() -> dict:
    log = CleaningLog("contexte_regional")
    origins = _origins(log)
    provinces = _provinces()
    rows = []
    for path in sorted(PROFILES.glob("*.pdf")):
        register_local("contexte", path, LICENCE, origins.get(path.name, ""))
        rows += parse_profile(path, provinces, log)
    register_local("contexte", EDS, LICENCE, origins.get(EDS.name, ""))
    rows += parse_eds(log)
    log.add("INSD_EHCVM_2021_Rapport_General.pdf", None, None,
            "rapport vérifié : aucun tableau d'incidence de la pauvreté par région ou province, non utilisé")

    df = pd.DataFrame(rows)
    df["annee_reference"] = df["annee_reference"].astype("int64")
    df["value"] = df["value"].astype(float)
    key = ["level", "pcode_old", "annee_reference", "indicator"]
    dup = df.duplicated(key, keep=False)
    if dup.any():
        for r in df[dup].itertuples():
            log.add(r.source, f"{r.pcode_old} {r.indicator} {r.value}", None, "doublon, première occurrence gardée")
        df = df.drop_duplicates(key, keep="first")

    pct = ~df.indicator.str.startswith("age_median")
    bad = df[(pct & ~df.value.between(0, 100)) | (~pct & ~df.value.between(10, 35))]
    assert bad.empty, f"valeurs hors bornes:\n{bad}"

    pov = df[df.source.str.startswith("PROFIL")]
    checks_pov = check_poverty(pov)
    checks_eds = check_eds(df[df.source.str.startswith("EDS")])

    SILVER.mkdir(parents=True, exist_ok=True)
    df.to_parquet(OUT, index=False)
    n_log = log.write()
    inc = pov[(pov.indicator == "incidence_pauvrete")]
    return {
        "rows": len(df),
        "by_indicator_level": {f"{i}|{l}": int(n) for (i, l), n in df.groupby(["indicator", "level"]).size().items()},
        "poverty_provinces": int(inc[inc.level == "province"].pcode_old.nunique()),
        "poverty_regions": sorted(inc[inc.level == "region"].pcode_old.unique().tolist()),
        "poverty_checks": checks_pov,
        "eds_checks": checks_eds,
        "log_rows": n_log,
    }


if __name__ == "__main__":
    import json

    print(json.dumps(run(), indent=1, ensure_ascii=False, default=str))
