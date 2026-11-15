"""Education tables from the INSD regional statistical yearbooks 2024 (former 13 regions).

bronze: the 13 PDFs as published on insd.bf (May 2026)
silver: insd_education_commune.parquet and insd_education_province.parquet (tidy long)

The yearbooks are typeset tables, not data files, and each regional office lays them out a
little differently (year headers "2014/2015", "14/15", "14-15" or "2015"; one table per page
or several; some split by province). The parser reads word positions with pdfplumber and
assigns every number to the year column it sits under. A line that does not fit (two numbers
under one column, text where numbers should be) is dropped and logged, never repaired.
"""

from __future__ import annotations

import json
import logging
import re
import unicodedata
from concurrent.futures import ProcessPoolExecutor
from dataclasses import dataclass, field
from difflib import get_close_matches
from pathlib import Path
from urllib.parse import quote

import pandas as pd
import pdfplumber

from pipeline.common.bronze import SILVER, fetch

log = logging.getLogger("insd_annuaires")

SOURCE = "insd_annuaires"
BASE = "https://www.insd.bf/sites/default/files/2026-05/"
LICENCE = "INSD Burkina Faso, public statistical publication (cite source)"
# Former region name (as in the HDX crosswalk) -> file name on insd.bf (listing page:
# https://www.insd.bf/fr/statistiques/autres-statitiques/annuaires-statistiques-regionaux).
FILES = {
    "Boucle du Mouhoun": "Annuaire statistique 2024 de la région de la Boucle du Mouhoun_0.pdf",
    "Cascades": "Annuaire statistique 2024 de la région des Cascades.pdf",
    "Centre": "Annuaire Statistique 2024 de la région du Centre.pdf",
    "Centre-Est": "Annuaire Statistique 2024 [Région du Centre-Est].pdf",
    "Centre-Nord": "Annuaire Statistique 2024 [Région du Centre-Nord].pdf",
    "Centre-Ouest": "Annuaire statistique 2024 de la région du Centre Ouest .pdf",
    "Centre-Sud": "Annuaire Statistique 2024 de la région du Centre-Sud.pdf",
    "Est": "Annuaire Statistique 2024 [Région de l'Est].pdf",
    "Hauts-Bassins": "Annuaire statistique 2024 de la région des Hauts Bassins.pdf",
    "Nord": "Annuaire Statistique 2024 [Region du Nord].pdf",
    "Plateau-Central": "Annuaire Statistique 2024 [Région du Plateau Central]_0.pdf",
    "Sahel": "Annuaire Statistique 2024 [Région du Sahel]_0.pdf",
    "Sud-Ouest": "Annuaire statistique 2024 de la région du Sud Ouest.pdf",
}
URLS = {region: BASE + quote(name) for region, name in FILES.items()}

COLUMNS = ["region_old", "province_old", "commune_name_raw", "year", "year_label",
           "indicator", "sex", "value", "source_file", "page", "table_title"]
RATE_MAX = 200.0

# Spelling variants seen in the yearbooks -> crosswalk spelling (both normalised). The
# crosswalk uses the post-2025 official spellings (Dokui, Ouri, Koala...).
VARIANTS = {
    "k sambla": "karangasso sambla", "k vigue": "karangasso vigue", "komki lpala": "komki ipala",
    "bondokuy": "bondokui", "dokuy": "dokui", "oury": "ouri", "bomborokuy": "bomborokui",
    "wolokonto": "wolonkoto", "tanghin dassouri": "tanguen dassouri", "gounghin": "gounguen",
    "soudigui": "soudougui", "sabce": "sabse", "zimtenga": "zimtanga", "cassou": "kassou",
    "soaw": "soa", "thyou": "thiou", "ipelce": "ipelse", "coalla": "koala", "bekuy": "bekui",
    "bony": "boni", "banh": "bahn", "bokin": "boken", "gourcy": "goursi", "latodin": "la toden",
    "la todin": "la toden", "boudry": "boudri", "dapelogo": "dapeolgo", "salogho": "saolgo",
    "toeghin": "toeguen", "mengao": "pobe mengao", "bouroum": "bouroum bouroum", "zanbo": "zambo",
}
PROVINCE_VARIANTS = {"komondjoari": "komandjari"}
REGION_ALIASES = {"Sud-Ouest": {"doro", "djoro"}}


def local_name(region: str) -> str:
    return "annuaire_2024_" + region.lower().replace(" ", "_").replace("-", "_") + ".pdf"


def download() -> dict[str, Path]:
    return {r: fetch(SOURCE, URLS[r], LICENCE, local_name(r)) for r in URLS}


# --------------------------------------------------------------------------- text helpers
def norm(s: str) -> str:
    """Lower case ASCII, punctuation to spaces: 'Dédougou' and 'DEDOUGOU' compare equal."""
    s = unicodedata.normalize("NFKD", str(s)).encode("ascii", "ignore").decode().lower()
    s = re.sub(r"[^a-z0-9]+", " ", s)
    return re.sub(r"\s+", " ", s).strip()


def classify_title(title: str) -> tuple[str, str] | None:
    """Map a table title to (indicator id, kind). kind: count | rate | exam_count | exam_rate.

    Returns None for tables we do not ingest. Order matters: the specific tests come first.
    """
    t = norm(title)
    if any(k in t for k in ("petite enfance", "prescolar", "salle", "paillot", "grossesse",
                            "alphab", "bepc", "bac ", "bac", " cap ", " bep ", "auditeur")):
        if not ("ferme" in t and "insecurite" in t):
            return None
    if "ferme" in t and "insecurite" in t:
        if "primaire" in t and "post" not in t and "general" not in t:
            return "ecoles_fermees_primaire", "closed"
        if "general" in t:
            return "ecoles_fermees_post_primaire", "closed"
        return None
    if "technique et professionnel" in t:
        return None
    if "cep" in t or "certificat d etudes primaire" in t:
        if "presente" in t:
            return "presentes_cep", "exam_count"
        if "admis" in t and ("proportion" in t or "taux" in t or "%" in title):
            return "taux_admis_cep", "exam_rate"
        if "admis" in t:
            return "admis_cep", "exam_count"
        return None
    post = "post" in t
    sec = "secondaire" in t
    prim = "primaire" in t and not post
    if "taux brut d admission" in t:
        return ("tba_primaire", "rate") if prim or "cp1" in t else None
    if "taux brut de scolarisation" in t:
        if post and not sec:
            return "tbs_post_primaire", "rate"
        if sec and not post:
            return "tbs_secondaire", "rate"
        return ("tbs_primaire", "rate") if prim else None
    if "achevement" in t:
        if post and not sec:
            return "taux_achevement_post_primaire", "rate"
        if sec and not post:
            return "taux_achevement_secondaire", "rate"
        return ("taux_achevement_primaire", "rate") if prim else None
    if "enseignant" in t:
        if prim:
            return "enseignants_primaire", "count"
        if post and sec:
            return "enseignants_post_primaire_secondaire", "count"
        return None  # "enseignants par commune" without level: ambiguous
    if "eleve" in t or "effectif" in t:
        if post and sec:
            return None  # post-primary + secondary combined (and sometimes + technical)
        if post:
            return "effectif_post_primaire", "count"
        if sec:
            return "effectif_secondaire", "count"
        if prim:
            return "effectif_primaire", "count"
        return None
    if "ecoles du primaire" in t and "nombre" in t:
        return "ecoles_primaire", "count"
    return None


CATEGORIES = {
    "filles": "F", "fille": "F", "f": "F", "femmes": "F", "femme": "F", "feminin": "F",
    "garcons": "M", "garcon": "M", "g": "M", "hommes": "M", "homme": "M", "masculin": "M",
    "ensemble": "T", "total": "T", "t": "T", "e": "T",
    "public": "public", "publique": "public", "pubic": "public", "prive": "prive", "privee": "prive",
    "general": "other", "technique": "other", "laic": "other", "confessionnel": "other",
}
NULL_TOKENS = {"nd", "n d", "-", "\u2013", "\u2014", "…", "...", "x", "na", "/"}

YEAR_PAIR = re.compile(r"^((?:19|20)\d\d)\s*[/-]\s*((?:19|20)?\d\d)$")
YEAR_SHORT = re.compile(r"^(\d\d)\s*[/-]\s*(\d\d)$")
YEAR_SINGLE = re.compile(r"^(?:19|20)\d\d$")
NUM = re.compile(r"^\d+(?:[,.]\d+)?$")


def parse_year(tok: str) -> tuple[str, int] | None:
    """Return (kind, year) where kind is 'school' (start year) or 'single'."""
    m = YEAR_PAIR.match(tok)
    if m:
        a = int(m.group(1))
        b = m.group(2)
        b = int(b) if len(b) == 4 else 2000 + int(b)
        return ("school", a) if b == a + 1 else None
    m = YEAR_SHORT.match(tok)
    if m:
        a, b = int(m.group(1)), int(m.group(2))
        return ("school", 2000 + a) if b == a + 1 else None
    if YEAR_SINGLE.match(tok):
        return "single", int(tok)
    return None


# --------------------------------------------------------------------------- page parsing
@dataclass
class Col:
    x0: float
    x1: float
    label: str
    kind: str
    year: int

    @property
    def xc(self) -> float:
        return (self.x0 + self.x1) / 2


@dataclass
class TableState:
    title: str
    indicator: str | None
    kind: str | None
    cols: list[Col] = field(default_factory=list)
    entity: str | None = None
    seq: int = 0  # running entity counter, keeps the order of rows within the table


def _lines(page) -> list[list[dict]]:
    words = page.extract_words(x_tolerance=1.5, y_tolerance=2, keep_blank_chars=False)
    words.sort(key=lambda w: (round(w["top"]), w["x0"]))
    lines: list[list[dict]] = []
    for w in words:
        if lines and abs(lines[-1][0]["top"] - w["top"]) <= 2.5:
            lines[-1].append(w)
        else:
            lines.append([w])
    return [sorted(line, key=lambda w: w["x0"]) for line in lines]


def _header(line: list[dict]) -> list[Col] | None:
    # Join tokens split around the slash ("2014/ 2015") before testing.
    toks: list[dict] = []
    for w in line:
        if toks and (toks[-1]["text"].endswith(("/", "-")) or w["text"].startswith(("/", "-"))) \
                and w["x0"] - toks[-1]["x1"] < 4:
            toks[-1] = {**toks[-1], "text": toks[-1]["text"] + w["text"], "x1": w["x1"]}
        else:
            toks.append(dict(w))
    cols = []
    for w in toks:
        y = parse_year(w["text"])
        if y is None:
            return None
        cols.append(Col(w["x0"], w["x1"], w["text"], *y))
    return cols or None


def _merge_numbers(tokens: list[dict]) -> list[dict]:
    """Join thousands groups: '3' '186' -> '3186' when the gap is a thin space."""
    out: list[dict] = []
    for w in tokens:
        txt = w["text"]
        if (out and re.match(r"^\d{3}(?:,\d+)?$", txt) and re.match(r"^\d{1,3}(?:\d{3})*$", out[-1]["text"])
                and w["x0"] - out[-1]["x1"] < 4.0 and out[-1]["text"] not in NULL_TOKENS):
            out[-1] = {**out[-1], "text": out[-1]["text"] + txt, "x1": w["x1"]}
        else:
            out.append(dict(w))
    return out


def _assign(values: list[dict], cols: list[Col]) -> dict[int, str] | None:
    if len(cols) > 1:
        spacing = min(b.xc - a.xc for a, b in zip(cols, cols[1:]))
    else:
        spacing = 80.0
    tol = 0.45 * spacing
    out: dict[int, str] = {}
    for v in values:
        xc = (v["x0"] + v["x1"]) / 2
        dists = [min(abs(v["x1"] - c.x1), abs(xc - c.xc)) for c in cols]
        i = min(range(len(cols)), key=dists.__getitem__)
        if dists[i] > tol or i in out:
            return None
        out[i] = v["text"]
    return out


def _value(tok: str, kind: str) -> float | None:
    if tok.lower() in NULL_TOKENS:
        return None
    if kind in ("rate", "exam_rate"):
        return float(tok.replace(",", "."))
    if not re.match(r"^\d+$", tok):
        raise ValueError(tok)
    return float(tok)


def parse_pdf(path: Path, region: str) -> tuple[pd.DataFrame, list[str]]:
    """Return raw rows (entity names not yet classified) and a list of log messages."""
    rows: list[dict] = []
    notes: list[str] = []
    mixed: set[str] = set()  # tables whose rows are not sex / status (e.g. general vs technical)
    st: TableState | None = None
    with pdfplumber.open(path) as pdf:
        for pno, page in enumerate(pdf.pages, start=1):
            text = page.extract_text() or ""
            if re.search(r"\.{8,}", text):  # table of contents / list of tables
                continue
            lines = _lines(page)
            i = 0
            while i < len(lines):
                line = lines[i]
                raw = " ".join(w["text"] for w in line)
                if re.match(r"^\s*Tableau\s+\d", raw):
                    title = raw
                    x_title = line[0]["x0"]
                    i += 1
                    # Continuation lines: text only, not left of the title margin, at most 3.
                    for _ in range(3):
                        if i >= len(lines) or _header(lines[i]) is not None:
                            break
                        nxt = lines[i]
                        if nxt[0]["x0"] < x_title - 5 or any(NUM.match(w["text"]) for w in nxt):
                            break
                        title += " " + " ".join(w["text"] for w in nxt)
                        i += 1
                    title = re.sub(r"\s+\(suite\)", "", title, flags=re.I)
                    ind = classify_title(title)
                    st = TableState(title=title, indicator=ind[0] if ind else None,
                                    kind=ind[1] if ind else None)
                    continue
                if raw.strip().lower().startswith("source"):
                    st = None
                    i += 1
                    continue
                if st is None or st.indicator is None:
                    i += 1
                    continue
                cols = _header(line)
                if cols:
                    # Some labels wrap: "19-" on the line above, "20" on the line below.
                    above = lines[i - 1] if i > 0 else []
                    below = lines[i + 1] if i + 1 < len(lines) else []
                    if above and below and len(above) == len(below) \
                            and all(re.match(r"^\d\d[-/]$", w["text"]) for w in above) \
                            and all(re.match(r"^\d\d$", w["text"]) for w in below):
                        for a, b in zip(above, below):
                            y = parse_year(a["text"] + b["text"])
                            if y and abs(a["x0"] - b["x0"]) < 6:
                                cols.append(Col(min(a["x0"], b["x0"]), max(a["x1"], b["x1"]),
                                                a["text"] + b["text"], *y))
                        cols.sort(key=lambda c: c.x0)
                        i += 1
                    st.cols = cols
                    i += 1
                    continue
                if not st.cols:
                    i += 1
                    continue
                spacing = (st.cols[-1].xc - st.cols[0].xc) / max(1, len(st.cols) - 1) if len(st.cols) > 1 else 80
                boundary = st.cols[0].x0 - min(0.5 * spacing, 30)
                label = " ".join(w["text"] for w in line if w["x1"] <= boundary + 2)
                vals = [w for w in line if w["x1"] > boundary + 2]
                if vals and not all(NUM.match(w["text"]) or w["text"].lower() in NULL_TOKENS for w in vals):
                    i += 1  # footer or prose crossing the columns
                    continue
                vals = _merge_numbers(vals)
                key = norm(re.sub(r"^[^A-Za-zÀ-ÿ]+", "", label))  # footnote marks: "1Femmes"
                cat = CATEGORIES.get(key)
                if not vals:
                    if label and cat is None:
                        st.entity = label.strip()
                        st.seq += 1
                    i += 1
                    continue
                if cat is None:
                    if not label:
                        i += 1
                        continue
                    st.entity, cat = label.strip(), "T"
                    st.seq += 1
                if cat == "other":
                    mixed.add(st.title[:200])
                if st.entity is None or cat == "other":
                    i += 1
                    continue
                assigned = _assign(vals, st.cols)
                if assigned is None:
                    notes.append(f"{path.name} p{pno} [{st.indicator}] unplaceable line: {raw[:90]}")
                    i += 1
                    continue
                for ci, tok in assigned.items():
                    col = st.cols[ci]
                    try:
                        v = _value(tok, st.kind)
                    except ValueError:
                        notes.append(f"{path.name} p{pno} [{st.indicator}] bad number {tok!r}: {raw[:80]}")
                        continue
                    if v is None:
                        continue
                    if col.kind == "single":
                        if st.kind.startswith("exam"):
                            year = col.year - 1  # session of June Y closes school year Y-1/Y
                        elif st.kind == "closed":
                            year = col.year  # calendar year as printed, see year_label
                        else:
                            notes.append(f"{path.name} p{pno} [{st.indicator}] single-year header, skipped")
                            break
                    else:
                        year = col.year
                    indicator = st.indicator
                    sex = cat
                    if cat in ("public", "prive"):
                        indicator, sex = f"{st.indicator}_{cat}", "T"
                    rows.append({
                        "region_old": region, "entity_raw": st.entity, "seq": st.seq,
                        "year": year, "year_label": col.label, "indicator": indicator,
                        "base_indicator": st.indicator, "sex": sex, "value": v,
                        "kind": st.kind, "source_file": path.name, "page": pno,
                        "table_title": st.title[:200],
                    })
                i += 1
    df = pd.DataFrame(rows)
    if mixed and not df.empty:
        for t in mixed:
            notes.append(f"{path.name}: table skipped, rows are not sex/status: {t[:100]}")
        df = df[~df.table_title.isin(mixed)]
    return df, notes


# --------------------------------------------------------------------------- name matching
def _region_names(xw: pd.DataFrame, region: str) -> tuple[dict, dict]:
    sub = xw[xw.region_name_old == region]
    provs = {norm(p): p for p in sub.province_name_old.unique()}
    communes: dict[str, list] = {}
    for _, r in sub.iterrows():
        communes.setdefault(norm(r.commune_name), []).append(r)
    return provs, communes


def _clean(name: str) -> str:
    return norm(re.sub(r"^[^A-Za-zÀ-ÿ]+", "", str(name)))


def _match_province(key: str, provs: dict) -> str | None:
    key = PROVINCE_VARIANTS.get(key, key)
    # Exact only: fuzzy matching confuses provinces and communes (Banwa / Bana).
    return provs.get(key)


def _match_commune(name: str, province: str | None, communes: dict) -> tuple[str | None, str | None]:
    key = _clean(name)
    cands = communes.get(key) or communes.get(VARIANTS.get(key, key))  # exact name first
    key = VARIANTS.get(key, key)
    if not cands:
        close = get_close_matches(key, list(communes), n=1, cutoff=0.88)
        cands = communes.get(close[0]) if close else None
    if not cands:
        return None, None
    if len(cands) > 1 and province:
        cands = [c for c in cands if c.province_name_old == province] or cands
    if len(cands) > 1:
        return None, None
    c = cands[0]
    return c.commune_pcode, c.province_name_old


def table_id(title: str) -> str:
    """'Tableau 02. 04. 12 : ...' -> '02.04.12'. Continuation pages reword titles, not numbers."""
    m = re.match(r"\s*Tableau\s+([\d\s.]+?)\s*:", title)
    return re.sub(r"\s+", "", m.group(1)).rstrip(".") if m else title


NATIONAL = {"burkina faso", "burkina", "national", "ensemble burkina", "faso", "faso garcons", "faso filles"}
# Pieces of wrapped labels ("Centre-" / "Ouest") and typos of category labels.
JUNK = {"pubic", "prve", "ouest", "est", "nord", "sud", "centre", "o"}
PREFIX = re.compile(r"^(?:(?:total province|province|total|ensemble)\s+)?(?:(?:du|de la|de l|des|de|d)\s+)?")


def classify_entities(raw: pd.DataFrame, xw: pd.DataFrame) -> tuple[pd.DataFrame, pd.DataFrame, list[str]]:
    """Split raw rows into commune rows and province rows; drop region / national totals.

    Tables list the communes of a province, then the province total. A name equal to a
    province is a total only when communes come before it (Kompienga is both). Unmatched
    communes get the province of the total that closes their block; a crosswalk province
    that differs from the block is logged.
    """
    notes: list[str] = []
    com_out, prov_out = [], []
    raw = raw.assign(table_id=raw.table_title.map(table_id))
    for (region, src, _tid), tbl in raw.groupby(["region_old", "source_file", "table_id"], sort=False):
        title = tbl.table_title.iloc[0]
        provs, communes = _region_names(xw, region)
        rk = norm(region)
        # Totals may carry the post-2025 region name (Djôrô, printed "Dôrô"); skip names that
        # are also former provinces (Kadiogo, Sourou, Tapoa, Soum).
        new_regions = {norm(n) for n in xw.loc[xw.region_name_old == region, "region_name"].unique()}
        reg_keys = {rk, "total region", "region", "ensemble region", "total"} | (new_regions - set(provs))             | REGION_ALIASES.get(region, set())
        ents = tbl.drop_duplicates(["page", "seq"])[["page", "seq", "entity_raw"]].values.tolist()
        sexes = tbl.groupby(["page", "seq"]).sex.agg(lambda x: frozenset(x))
        # A label overprinted on a category ("MeFnilgleaso" = Mengao + Filles) gives two T
        # values for the same cell: the entity line and the Ensemble line.
        doubled = tbl.groupby(["page", "seq", "indicator", "year", "sex"]).size().groupby(["page", "seq"]).max() > 1
        has_breakdown = tbl.sex.isin(["F", "M"]).any() or tbl.indicator.str.endswith(("_public", "_prive")).any()
        nt = norm(title)
        by_province = "par province" in nt and "commune" not in nt
        role: dict[tuple, list] = {}
        pending: list[tuple] = []
        for page, seq, ent in ents:
            k = _clean(ent)
            k2 = PREFIX.sub("", k).strip()
            if k in NATIONAL or k in reg_keys or k.startswith(("total region", "region ", "burkina")) \
                    or k in CATEGORIES or k in JUNK:
                role[(page, seq)] = ["drop", None, None, ent]
                if k not in CATEGORIES and k not in JUNK:
                    pending = []
                continue
            pcode, prov = _match_commune(ent, None, communes)
            pname = _match_province(k2, provs)
            if k in ("total province", "province", "ensemble province"):
                # "Total province": the province of the communes listed above it.
                got = [role[p][1] for p in pending if role[p][1]]
                pname = max(set(got), key=got.count) if got else None
                if pname is None:
                    role[(page, seq)] = ["drop", None, None, ent]
                    continue
            exact_commune = _clean(ent) in communes
            if pname and (pcode is None or pending or by_province or not exact_commune):
                role[(page, seq)] = ["province", pname, None, ent]
                for p in pending:
                    if role[p][1] is None:
                        role[p][1] = pname
                    elif role[p][1] != pname:
                        notes.append(f"{src}: commune {role[p][3]!r} is in {role[p][1]} (crosswalk) "
                                     f"but listed under {pname}")
                pending = []
            elif pcode is None and has_breakdown and (sexes[(page, seq)] == frozenset({"T"}) or doubled[(page, seq)]):
                # Unknown name whose numbers sit on its own line in a table that has
                # Filles/Garçons or Public/Privé rows: a garbled or wrapped label. Drop.
                role[(page, seq)] = ["drop", None, None, ent]
                notes.append(f"{src}: dropped unreadable label {ent!r} ({title[:60]})")
            else:
                role[(page, seq)] = ["commune", prov, pcode, ent]
                pending.append((page, seq))
        r = tbl.copy()
        info = [role[(p, s)] for p, s in zip(r.page, r.seq)]
        r["level"] = [x[0] for x in info]
        r["province_old"] = [x[1] for x in info]
        r["commune_pcode"] = [x[2] for x in info]
        com_out.append(r[r.level == "commune"])
        prov_out.append(r[r.level == "province"])
    com = pd.concat(com_out, ignore_index=True)
    prov = pd.concat(prov_out, ignore_index=True)
    return com, prov, notes


# --------------------------------------------------------------------------- quality
def quality_filter(df: pd.DataFrame, notes: list[str]) -> pd.DataFrame:
    if df.empty:
        return df
    bad = df.value < 0
    is_rate = df.kind.isin(["rate", "exam_rate"])
    bad |= is_rate & (df.value > RATE_MAX)
    for _, r in df[bad].iterrows():
        notes.append(f"dropped out-of-range {r.indicator} {r.entity_raw} {r.year_label} {r.sex}={r.value} "
                     f"({r.source_file} p{r.page})")
    return df[~bad]


def table_priority(df: pd.DataFrame) -> pd.Series:
    """0 for tables broken down by sex, 1 for one row per entity, 2 for tables by status.

    The total of the 'by sex' table is kept over the 'Ensemble' of the 'by status' table.
    """
    by_table = df.groupby(["source_file", "table_id"])
    has_sex = by_table.sex.transform(lambda s: s.isin(["F", "M"]).any()).astype(bool)
    has_status = by_table.indicator.transform(lambda s: s.str.endswith(("_public", "_prive")).any()).astype(bool)
    return pd.Series(1, index=df.index).mask(has_status, 2).mask(has_sex, 0)


def dedupe(df: pd.DataFrame, keys: list[str], notes: list[str]) -> pd.DataFrame:
    """Same figure printed in several tables or pages. Keep the copy from the best ranked
    table (see table_priority); if equally ranked copies disagree, drop the key."""
    if df.empty:
        return df
    df = df.assign(_prio=table_priority(df))
    best = df.groupby(keys, dropna=False)["_prio"].transform("min")
    other = df[df._prio != best]
    df = df[df._prio == best]
    nuniq = df.groupby(keys, dropna=False)["value"].transform("nunique")
    for k, grp in df[nuniq > 1].groupby(keys, dropna=False):
        notes.append(f"conflicting values dropped {k}: {sorted(grp.value.unique())}")
    kept = df[nuniq == 1].drop_duplicates(keys)
    diff = other.merge(kept[keys + ["value"]], on=keys, suffixes=("", "_kept"))
    diff = diff[diff.value != diff.value_kept]
    notes.append(f"{len(diff)} totals differ between the 'by status' and the 'by sex' table (kept 'by sex')")
    return kept.drop(columns="_prio")


def sum_check(com: pd.DataFrame, prov: pd.DataFrame, tol: float = 0.02,
              keys: tuple = ("province_old", "indicator", "sex", "year", "source_file", "table_id")) -> pd.DataFrame:
    """Compare the sum of communes with the province total printed in the same table."""
    keys = [k for k in keys if k in com.columns and k in prov.columns]
    rate = ("tba_", "tbs_", "taux_")
    s = (com[~com.indicator.str.startswith(rate)].dropna(subset=["province_old"])
         .groupby(keys).agg(commune_sum=("value", "sum"), n_communes=("value", "size")).reset_index())
    p = prov[~prov.indicator.str.startswith(rate)][keys + ["value"]].drop_duplicates(keys)
    m = s.merge(p.rename(columns={"value": "province_total"}), on=keys)
    m["rel_diff"] = (m.commune_sum - m.province_total).abs() / m.province_total.clip(lower=1)
    m["ok"] = m.rel_diff <= tol
    return m


# --------------------------------------------------------------------------- run
def run(regions: list[str] | None = None, reparse: bool = False, workers: int = 4) -> dict:
    """Parse the PDFs (slow, ~2 min each; cached in insd_education_raw.parquet) and build silver."""
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    paths = download()
    xw = pd.read_parquet(SILVER / "crosswalk_commune.parquet")
    raw_path = SILVER / "insd_education_raw.parquet"
    notes_path = SILVER / "insd_education_parse_notes.json"
    if reparse or not raw_path.exists():
        frames, notes = [], []
        todo = [(p, r) for r, p in paths.items() if not regions or r in regions]
        with ProcessPoolExecutor(max_workers=workers) as pool:
            for (path, region), (df, n) in zip(todo, pool.map(parse_pdf, *zip(*todo))):
                log.info("%s: %d raw values, %d notes", region, len(df), len(n))
                frames.append(df)
                notes += n
        raw = pd.concat(frames, ignore_index=True)
        raw.to_parquet(raw_path, index=False)
        notes_path.write_text(json.dumps(notes, ensure_ascii=False), encoding="utf-8")
    else:
        raw = pd.read_parquet(raw_path)
        notes = json.loads(notes_path.read_text(encoding="utf-8"))
    com, prov, n = classify_entities(raw, xw)
    notes += n
    com = quality_filter(com, notes)
    prov = quality_filter(prov, notes)

    check = sum_check(com, prov)
    com = com.rename(columns={"entity_raw": "commune_name_raw"})
    com = dedupe(com, ["region_old", "commune_name_raw", "province_old", "indicator", "sex", "year"], notes)
    prov = dedupe(prov, ["region_old", "province_old", "indicator", "sex", "year"], notes)

    # Province pcodes (former 45 provinces).
    pmap = xw.drop_duplicates("province_name_old").set_index("province_name_old").province_pcode_old
    prov["province_pcode_old"] = prov.province_old.map(pmap)
    com["province_pcode_old"] = com.province_old.map(pmap)

    keep_c = COLUMNS[:2] + ["province_pcode_old", "commune_name_raw", "commune_pcode"] + COLUMNS[3:]
    keep_p = ["region_old", "province_old", "province_pcode_old"] + COLUMNS[3:]
    com_out = com[keep_c].sort_values(["region_old", "commune_name_raw", "indicator", "year", "sex"])
    prov_out = prov[keep_p].sort_values(["region_old", "province_old", "indicator", "year", "sex"])
    for c in ("year", "page"):
        com_out[c] = com_out[c].astype("int32")
        prov_out[c] = prov_out[c].astype("int32")
    com_out.to_parquet(SILVER / "insd_education_commune.parquet", index=False)
    prov_out.to_parquet(SILVER / "insd_education_province.parquet", index=False)

    names = com_out.drop_duplicates(["region_old", "commune_name_raw"])
    unmatched = names[names.commune_pcode.isna()][["region_old", "commune_name_raw"]]
    report = {
        "commune_rows": len(com_out),
        "province_rows": len(prov_out),
        "commune_names": len(names),
        "commune_names_matched": int(names.commune_pcode.notna().sum()),
        "commune_rows_matched_share": round(float(com_out.commune_pcode.notna().mean()), 4),
        "unmatched": unmatched.values.tolist(),
        "sum_checks": int(len(check)),
        "sum_checks_failed": int((~check.ok).sum()),
        "indicators_commune": com_out.groupby("indicator").size().to_dict(),
        "indicators_province": prov_out.groupby("indicator").size().to_dict(),
        "notes": len(notes),
    }
    (SILVER / "insd_education_parse_log.json").write_text(
        json.dumps({"report": report, "notes": notes,
                    "sum_check_failures": check[~check.ok].astype(str).to_dict("records")},
                   indent=1, ensure_ascii=False), encoding="utf-8")
    return report


if __name__ == "__main__":
    import sys

    print(json.dumps(run(reparse="--reparse" in sys.argv), indent=1, ensure_ascii=False))
