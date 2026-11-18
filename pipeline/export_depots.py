"""Build the five challenge-platform deposits (01_collecte to 05_interpretation).

    python -m pipeline.export_depots --equipe E07 --version 1
    python -m pipeline.export_depots --equipe E07 --version 2 --ajout-04 DIR --ajout-05 DIR

writes depots/v1/ with one zip per stage, each holding files named
EQUIPE_ETAPE_DEFI_ROLE_description_vN.ext and a LISEZ-MOI.txt, plus MANIFESTE_DEPOT.csv
(zip, internal file, bytes, sha256). Platform rules enforced before anything is kept:
at most 5 zips, no file over 45 MB, ASCII names without spaces, and no team or member name
(blind review) nor hidden-note marker in any file or file name. Any violation raises
DepotError and the zips of that run are deleted.

The names to refuse are never written in the code: they are read from the variable
DEPOT_MOTS_INTERDITS ("mot1,mot2", environment first, then the git-ignored .env file). Without
it the build refuses to run. Hidden-note markers are recognised by fingerprint
(pipeline/common/clean.py).

Raw files supplied by the organisers are never re-shipped: they are listed with their hash.

Stage 05 is computed from the warehouse with the rules of the API (api/main.py): forecast ranking
of the provinces with risk class, probable rank, estimated, flagged and unstable marks; observed
ranking of the last observed year; regional aggregates. Files made outside the pipeline (analyses,
notebooks, figures) join stage 04 or 05 with --ajout-04 / --ajout-05: each file is renamed to the
convention, scanned like the others and listed in the manifest. --donnees points at another data/
folder (a copy of the main checkout, for example).
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import io
import json
import math
import os
import re
import shutil
import sys
import tempfile
import unicodedata
import zipfile
from dataclasses import dataclass, field
from datetime import date
from pathlib import Path

import duckdb
import pandas as pd

from pipeline import dictionnaire
from pipeline.common.bronze import BRONZE, DATA, GOLD, ROOT, SILVER
from pipeline.common.clean import contains_marker, strip_note

WAREHOUSE = DATA / "warehouse.duckdb"
RAW = DATA / "raw" / "challenge"
PACK = RAW / "datapack" / "extract" / "DataPack_DCB_2026"
PACK_MANIFEST = PACK / "00_Documentation_et_Referentiels" / "manifeste_telechargements.csv"
DOCS = ROOT / "docs"
MODEL_CODE = ROOT / "pipeline" / "model"
OUT_ROOT = ROOT / "depots"

DEFI = "D1"
ROLES = ("engineer", "architect", "analyst", "scientist")
MAX_ZIPS = 5
MAX_BYTES = 45 * 1024 * 1024
DATA_EXT = {".csv", ".tsv", ".xlsx", ".xls", ".json", ".parquet", ".zip"}

# Blind review: no team or member name anywhere; hidden-note markers must never ship either.
# The names live outside the repository (environment or .env), so that neither the code archive
# nor its history of new commits carries them.
FORBIDDEN_VAR = "DEPOT_MOTS_INTERDITS"
MARKER_HIT = "marqueur de note cachée"


def _setting(name: str) -> str:
    """Value of a setting: environment first, then the git-ignored .env file at the root."""
    if name in os.environ:
        return os.environ[name]
    env = ROOT / ".env"
    if env.exists():
        for line in env.read_text(encoding="utf-8").splitlines():
            key, sep, value = line.partition("=")
            if sep and key.strip() == name:
                return value.strip().strip('"').strip("'")
    return ""


def forbidden_words() -> tuple[str, ...]:
    """Names refused in the deposits (DEPOT_MOTS_INTERDITS, comma-separated)."""
    return tuple(w.strip() for w in _setting(FORBIDDEN_VAR).split(",") if w.strip())


NOTE_PLACEHOLDER = "[note cachée retirée : texte non reproduit]"

_ROLE = "|".join(ROLES)
_STAGE = "01-collecte|02-nettoyage|03-transformation|04-analyse|05-interpretation"
NAME_RE = re.compile(
    rf"^(?P<equipe>[A-Z0-9]{{2,8}})_(?P<etape>{_STAGE})_(?P<defi>D[1-9])_"
    rf"(?P<role>(?:{_ROLE})(?:-(?:{_ROLE}))*)_(?P<desc>[a-z0-9]+(?:-[a-z0-9]+)*)_v(?P<version>[1-9][0-9]*)"
    r"\.(?P<ext>[a-z0-9]+)$"
)
SAFE_NAME = re.compile(r"^[A-Za-z0-9._-]+$")
TEAM_RE = re.compile(r"^[A-Z0-9]{2,8}$")


class DepotError(RuntimeError):
    """A deposit breaks a platform rule; nothing must be uploaded."""


@dataclass
class Item:
    name: str            # final file name inside the zip (without the stage folder)
    path: Path           # staged file
    what: str            # what the file is
    source: str          # where the data comes from
    how: str             # how it was produced


@dataclass
class Stage:
    num: str
    slug: str
    role: str
    desc: str
    items: list[Item] = field(default_factory=list)
    notes: list[str] = field(default_factory=list)
    lecture: list[str] = field(default_factory=list)  # how to read the files (LISEZ-MOI)

    @property
    def folder(self) -> str:
        return f"{self.num}_{self.slug}"


# --------------------------------------------------------------------------- helpers

def use_data(data: Path) -> None:
    """Read every input (bronze, raw files of the organisers, silver, gold, warehouse) from `data`."""
    global DATA, BRONZE, SILVER, GOLD, WAREHOUSE, RAW, PACK, PACK_MANIFEST
    DATA = Path(data)
    BRONZE, SILVER, GOLD = DATA / "bronze", DATA / "silver", DATA / "gold"
    WAREHOUSE = DATA / "warehouse.duckdb"
    RAW = DATA / "raw" / "challenge"
    PACK = RAW / "datapack" / "extract" / "DataPack_DCB_2026"
    PACK_MANIFEST = PACK / "00_Documentation_et_Referentiels" / "manifeste_telechargements.csv"


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def slug(text: str) -> str:
    """ASCII, lowercase, words joined by hyphens (for the description part of a name)."""
    t = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode().lower()
    t = re.sub(r"[^a-z0-9]+", "-", t).strip("-")
    return t or "fichier"


def file_name(equipe: str, stage: Stage, role: str, desc: str, version: int, ext: str) -> str:
    return f"{equipe}_{stage.num}-{stage.slug}_{DEFI}_{role}_{slug(desc)}_v{version}.{ext.lstrip('.').lower()}"


def _q(path: Path) -> str:
    return path.as_posix().replace("'", "''")


def copy_csv(con: duckdb.DuckDBPyConnection, query: str, target: Path) -> None:
    """Write a query result as CSV: separator ';', UTF-8, header."""
    con.execute(f"copy ({query}) to '{_q(target)}' (header, delimiter ';')")


def _hits_in_text(text: str, words: tuple[str, ...]) -> list[str]:
    low = text.lower()
    hits = [w for w in words if w.lower() in low]
    if contains_marker(text):
        hits.append(MARKER_HIT)
    return hits


def find_forbidden(data: bytes, words: tuple[str, ...] | None = None) -> list[str]:
    """Forbidden names and hidden-note markers found in raw bytes (UTF-8 and Latin-1 views)."""
    words = forbidden_words() if words is None else words
    views = {data.decode("utf-8", "ignore"), data.decode("latin-1")}
    hits = [h for v in views for h in _hits_in_text(v, words)]
    if zipfile.is_zipfile(io.BytesIO(data)):  # xlsx, docx, pptx, nested zips
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            for info in z.infolist():
                hits += [f"{w} (dans {info.filename})" for w in find_forbidden(z.read(info), words)]
                hits += [f"{w} (nom {info.filename})" for w in _hits_in_text(info.filename, words)]
    return sorted(set(hits))


def scan_path(path: Path, words: tuple[str, ...] | None = None) -> list[str]:
    words = forbidden_words() if words is None else words
    hits = [f"{w} (nom du fichier)" for w in _hits_in_text(path.name, words)]
    return hits + find_forbidden(path.read_bytes(), words)


# --------------------------------------------------------------------------- 01 collecte

def bronze_manifest() -> pd.DataFrame:
    """Every bronze file (from the manifests), plus the organisers' raw files (hash only)."""
    rows = []
    bronze_dirs = sorted(p for p in BRONZE.iterdir() if p.is_dir()) if BRONZE.is_dir() else []
    for m in sorted(BRONZE.glob("*/manifest.json")):
        for rec in json.loads(m.read_text(encoding="utf-8")).values():
            rows.append({k: rec.get(k) for k in ("source", "file", "url", "licence", "sha256", "bytes", "fetched_at")})
    # bronze folders without manifest (AlphaEarth exports from Earth Engine)
    for folder in (p for p in bronze_dirs if not (p / "manifest.json").exists()):
        for f in sorted(x for x in folder.iterdir() if x.is_file()):
            rows.append({
                "source": folder.name, "file": f.name,
                "url": "Google Earth Engine, GOOGLE/SATELLITE_EMBEDDING/V1/ANNUAL (export par pipeline/ingest/alphaearth.py)"
                if folder.name == "alphaearth" else "",
                "licence": "CC BY 4.0" if folder.name == "alphaearth" else "",
                "sha256": sha256_file(f), "bytes": f.stat().st_size,
                "fetched_at": pd.Timestamp(f.stat().st_mtime, unit="s", tz="UTC").isoformat(timespec="seconds"),
            })
    cols = ["source", "file", "url", "licence", "sha256", "bytes", "fetched_at"]
    df = pd.DataFrame(rows, columns=cols)
    seen = set(df["sha256"])

    pack_urls = {}
    if PACK_MANIFEST.exists():
        pm = pd.read_csv(PACK_MANIFEST, sep=";", encoding="utf-8-sig", dtype=str)
        pack_urls = dict(zip(pm["fichier"], pm["url"]))
    raw = []
    candidates = ([p for p in RAW.glob("*") if p.is_file()] + list(RAW.glob("datapack/*.zip"))) if RAW.is_dir() else []
    for d in ("data/01_Education_MENAPLN_DGESS/CNS_DGESS/Annuaires", "01_Education_MENAPLN_DGESS/CNS_DGESS/Annuaires"):
        for num in (521, 522, 523, 524, 525, 526, 529, 530):  # yearbooks read by the pipeline
            candidates += sorted((PACK / d).glob(f"CNS{num}_*"))
    for f in candidates:
        if not f.is_file():
            continue
        digest = sha256_file(f)
        if digest in seen:
            continue
        seen.add(digest)
        rel = f.relative_to(RAW).as_posix()
        url = pack_urls.get(f.name) or pack_urls.get(f.with_suffix(".pdf").name)
        raw.append({
            "source": "challenge_organisateurs",
            "file": rel,
            "url": ("Data Pack officiel du challenge ; publication d'origine : " + url) if url
            else "Fourni par les organisateurs du challenge (plateforme et Data Pack)",
            "licence": "Usage réservé au concours (règlement du challenge)",
            "sha256": digest, "bytes": f.stat().st_size,
            "fetched_at": pd.Timestamp(f.stat().st_mtime, unit="s", tz="UTC").isoformat(timespec="seconds"),
        })
    out = pd.concat([df, pd.DataFrame(raw, columns=cols)], ignore_index=True) if raw else df
    org = out["licence"].fillna("").str.contains("concours", case=False)
    out["redistribue_dans_depot"] = "non"
    out["origine"] = org.map({True: "organisateurs (non redistribué, hash seulement)", False: "source publique externe"})
    return out.sort_values(["origine", "source", "file"]).reset_index(drop=True)


def build_collecte(st: Stage, ctx: dict) -> None:
    e, v, tmp = ctx["equipe"], ctx["version"], ctx["tmp"]
    man = bronze_manifest()
    n = file_name(e, st, "engineer", "manifeste-sources-brutes", v, "csv")
    man.to_csv(tmp / n, sep=";", index=False, encoding="utf-8")
    st.items.append(Item(n, tmp / n,
        f"Manifeste consolidé des {len(man)} fichiers bruts référencés : source, fichier, URL, licence, SHA-256, taille, date de collecte.",
        "Manifestes data/bronze/<source>/manifest.json ; fichiers des organisateurs hachés sur place",
        "Fusion des manifestes de la couche bronze. Les fichiers des organisateurs (Excel principal, règlement, Data Pack) "
        "ne sont pas redistribués : ils sont seulement identifiés par leur empreinte SHA-256."))
    for src, role, desc, what in (
        (DOCS / "sources_donnees.md", "architect", "sources-donnees",
         "Inventaire des sources retenues, optionnelles et écartées : producteur, publication, année, licence, extraction, limites."),
        (DOCS / "strategie_etl.md", "architect", "plan-parcours-donnees",
         "Plan du parcours des données : couches bronze, silver, gold et service, schéma en étoile, contrôles qualité, contrat de la table de modélisation."),
    ):
        if src.exists():
            n = file_name(e, st, role, desc, v, "md")
            shutil.copyfile(src, tmp / n)
            st.items.append(Item(n, tmp / n, what, "Documentation du projet", f"Copie de docs/{src.name}"))
        else:
            st.notes.append(f"docs/{src.name} absent : non inclus.")
    fiches = sorted((DOCS / "sources").glob("*.md"))
    if fiches:
        n = file_name(e, st, "architect", "fiches-sources", v, "md")
        body = "# Fiches des sources externes\n\n" + "\n\n---\n\n".join(f.read_text(encoding="utf-8").strip() for f in fiches)
        (tmp / n).write_text(body + "\n", encoding="utf-8")
        st.items.append(Item(n, tmp / n, f"Fiches détaillées de {len(fiches)} sources externes (producteur, licence, méthode d'extraction, contrôles).",
                             "Documentation du projet", "Concaténation de docs/sources/*.md"))


# --------------------------------------------------------------------------- 02 nettoyage

MODEL_OUTPUTS = {"forecast_province"}  # silver copies of model outputs, left out of stage 02

def quality_report(con: duckdb.DuckDBPyConnection, silver: Path) -> pd.DataFrame:
    rows: list[dict] = []

    def add(controle, table, perimetre, mesure, valeur, seuil, ok):
        rows.append({"controle": controle, "table": table, "perimetre": perimetre, "mesure": mesure,
                     "valeur": valeur, "seuil": seuil, "statut": "OK" if ok else ("INFO" if ok is None else "ECART")})

    tables = [r[0] for r in con.execute(
        "select table_name from information_schema.tables where table_schema='main' and table_type='BASE TABLE' order by 1").fetchall()]
    for t in tables:
        add("nombre de lignes", t, "table entière", "lignes", con.execute(f'select count(*) from "{t}"').fetchone()[0], "", None)

    # completeness: 45 provinces x years (x 6 grades x 3 sexes)
    for annee, prov, n in con.execute(
            "select annee, count(distinct province_pcode_old), count(*) from fct_flux_scolaire group by 1 order by 1").fetchall():
        add("complétude 45 provinces", "fct_flux_scolaire", f"annee={annee}", "provinces distinctes", prov, "45", prov == 45)
        add("complétude province x classe x sexe", "fct_flux_scolaire", f"annee={annee}", "lignes", n, "810 (45 x 6 x 3)", n == 810)
    for annee, n, nul in con.execute(
            "select annee, count(*), count(*) filter (where abandon_cycle is null) from mart_abandon_province group by 1 order by 1").fetchall():
        add("complétude cible", "mart_abandon_province", f"annee={annee}", "lignes (dont cible vide)", f"{n} ({nul})", "135 (45 x 3), 0 vide", n == 135 and nul == 0)
    miss = con.execute("""
        select count(*) from (select province_pcode_old from dim_province) p
        cross join (select distinct annee from fct_flux_scolaire) y
        anti join (select distinct province_pcode_old, annee from fct_flux_scolaire) f using (province_pcode_old, annee)
    """).fetchone()[0]
    add("complétude 45 provinces x années", "fct_flux_scolaire", "toutes années", "couples province x année absents", miss, "0", miss == 0)

    # promotion + redoublement + abandon = 100
    n, ok, worst = con.execute("""
        select count(*), count(*) filter (where abs(taux_promotion + taux_redoublement + taux_abandon - 100) <= 0.2),
               max(abs(taux_promotion + taux_redoublement + taux_abandon - 100))
        from fct_flux_scolaire
        where classe <> 'CM2' and taux_promotion is not null and taux_redoublement is not null and taux_abandon is not null
    """).fetchone()
    add("P + R + A = 100", "fct_flux_scolaire", "CP1 à CM1, toutes provinces et années", "lignes conformes / lignes", f"{ok} / {n}", "écart <= 0,2 point", ok == n)
    add("P + R + A = 100", "fct_flux_scolaire", "CP1 à CM1", "écart maximal (points)", round(worst or 0, 3), "<= 0,2", (worst or 0) <= 0.2)
    ecr = con.execute("select round(avg(case when est_ecrete then 1.0 else 0 end), 3) from fct_flux_scolaire where classe <> 'CM2'").fetchone()[0]
    add("abandon écrêté à 0 par le producteur", "fct_flux_scolaire", "CP1 à CM1", "part des lignes", ecr, "information", None)

    # G + F = T on counts
    n, exact, worst = con.execute("""
        with p as (
            select region_pcode_old, annee, indicator_id, statut, milieu, classe,
                   sum(value) filter (where sexe='G') g, sum(value) filter (where sexe='F') f, sum(value) filter (where sexe='T') t
            from fct_region_dgess where indicator_id in ('effectif_primaire', 'nouveaux_inscrits_cp1')
            group by all)
        select count(*), count(*) filter (where abs(g + f - t) < 1e-6), max(abs(g + f - t))
        from p where g is not null and f is not null and t is not null
    """).fetchone()
    add("G + F = T", "fct_region_dgess", "effectifs et nouveaux inscrits CP1", "groupes égaux / groupes", f"{exact} / {n}", "égalité exacte", exact == n)
    add("G + F = T", "fct_region_dgess", "effectifs et nouveaux inscrits CP1", "écart maximal (élèves)", round(worst or 0, 3), "0", (worst or 0) < 1e-6)

    # sum of the 13 regions = national
    res = con.execute("""
        with r as (
            select annee, indicator_id, sexe, statut, milieu, classe,
                   sum(value) filter (where region_pcode_old <> 'BF') reg,
                   count(*) filter (where region_pcode_old <> 'BF') n_reg,
                   sum(value) filter (where region_pcode_old = 'BF') nat
            from fct_region_dgess
            where indicator_id in ('effectif_primaire', 'nouveaux_inscrits_cp1', 'ecoles_primaire')
            group by all)
        select indicator_id, count(*), count(*) filter (where abs(reg - nat) / nullif(nat, 0) < 0.01),
               max(abs(reg - nat) / nullif(nat, 0))
        from r where nat is not null and n_reg = 13 group by 1 order by 1
    """).fetchall()
    if res:
        for ind, n, ok, worst in res:
            add("somme des 13 régions = national", "fct_region_dgess", ind, "groupes conformes / groupes", f"{ok} / {n}", "écart < 1 %", ok == n)
            add("somme des 13 régions = national", "fct_region_dgess", ind, "écart relatif maximal", round(worst or 0, 6), "< 0,01", (worst or 0) < 0.01)
    else:
        add("somme des 13 régions = national", "fct_region_dgess", "comptes", "groupes comparables", 0,
            "le total national n'est publié qu'avec les 13 régions dans la même ventilation", None)

    # no hidden-note marker left in silver or gold (recognised by fingerprint, see clean.py)
    def markers(db: duckdb.DuckDBPyConnection, relation: str, column: str) -> int:
        values = db.execute(f'select "{column}", count(*) from {relation} where "{column}" is not null group by 1').fetchall()
        return sum(n for v, n in values if contains_marker(v))

    found = 0
    for t in tables:
        for (c,) in con.execute("select column_name from information_schema.columns where table_name=? and data_type='VARCHAR'", [t]).fetchall():
            found += markers(con, f'"{t}"', c)
    mem = duckdb.connect()
    for f in sorted(silver.glob("*.parquet")):
        cols = [r[0] for r in mem.execute(f"describe select * from read_parquet('{_q(f)}')").fetchall() if r[1] == "VARCHAR"]
        for c in cols:
            found += markers(mem, f"read_parquet('{_q(f)}')", c)
    mem.close()
    add("notes cachées retirées", "silver + gold", "toutes colonnes texte", "occurrences du marqueur de note cachée", found, "0", found == 0)
    return pd.DataFrame(rows)


def quality_markdown(q: pd.DataFrame) -> str:
    counts = q[q.controle == "nombre de lignes"]
    checks = q[q.controle != "nombre de lignes"]
    n_ecart = int((checks.statut == "ECART").sum())
    out = ["# Rapport qualité de l'entrepôt", "",
           f"Calculé le {date.today().isoformat()} sur l'entrepôt DuckDB (tables dbt). "
           f"{len(checks)} contrôles, dont {n_ecart} en écart.", "",
           "## Contrôles", "", "| Contrôle | Table | Périmètre | Mesure | Valeur | Seuil | Statut |", "|---|---|---|---|---|---|---|"]
    out += [f"| {r.controle} | `{r.table}` | {r.perimetre} | {r.mesure} | {r.valeur} | {r.seuil} | {r.statut} |" for r in checks.itertuples()]
    out += ["", "## Volumes", "", "| Table | Lignes |", "|---|---:|"]
    out += [f"| `{r.table}` | {r.valeur} |" for r in counts.itertuples()]
    out += ["", "Statuts : OK = seuil respecté ; ECART = à expliquer dans la documentation ; INFO = mesure sans seuil.", ""]
    return "\n".join(out)


def redacted_journal(src: Path, target: Path) -> int:
    """Copy the cleaning log, replacing the text of the removed hidden notes by a placeholder."""
    with src.open(encoding="utf-8", newline="") as f:
        rows = list(csv.DictReader(f))
        fields = list(rows[0].keys()) if rows else []
    n = 0
    for r in rows:
        for k, val in r.items():
            kept, removed = strip_note(val)
            if removed:
                r[k] = f"{kept or ''} {NOTE_PLACEHOLDER}".strip()
                n += 1
    with target.open("w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=fields, delimiter=";")
        w.writeheader()
        w.writerows(rows)
    return n


def build_nettoyage(st: Stage, ctx: dict) -> None:
    e, v, tmp, con, silver = ctx["equipe"], ctx["version"], ctx["tmp"], ctx["con"], ctx["silver"]
    mem = duckdb.connect()
    # The model forecast is not cleaned data: it ships with the model (stage 04), never here.
    parquets = sorted(f for f in silver.glob("*.parquet") if f.stem not in MODEL_OUTPUTS)
    if not parquets:
        st.notes.append("Aucune table silver trouvée (data/silver/*.parquet) : relancer `make ingest`.")
    for f in parquets:
        desc = dictionnaire.TABLES.get(f.stem, ("Table silver.", "", ""))
        cols = mem.execute(f"describe select * from read_parquet('{_q(f)}')").fetchall()
        geo = [c[0] for c in cols if c[1].upper().startswith("GEOMETRY")]
        keep = ", ".join(f'"{c[0]}"' for c in cols if c[0] not in geo)
        n = file_name(e, st, "engineer", f"silver-{f.stem}", v, "csv")
        copy_csv(mem, f"select {keep} from read_parquet('{_q(f)}')", tmp / n)
        how = "Export CSV (séparateur ';', UTF-8) du Parquet silver"
        if geo:
            how += f" ; colonne(s) géométrique(s) {', '.join(geo)} retirée(s) (les limites sont publiées par HDX COD-AB)"
        st.items.append(Item(n, tmp / n, f"Table propre `{f.stem}` : {desc[0]} Grain : {desc[1]}.", desc[2] or "voir dictionnaire",
                             how + f". Produit par `make ingest` (pipeline/ingest/*.py) dans data/silver/{f.name}."))
    mem.close()
    journal = silver / "journal_nettoyage.csv"
    if journal.exists():
        n = file_name(e, st, "engineer", "journal-nettoyage", v, "csv")
        k = redacted_journal(journal, tmp / n)
        st.items.append(Item(n, tmp / n,
            "Journal de nettoyage : pour chaque correction, horodatage, source, localisation (feuille!cellule ou fichier:ligne), "
            "valeur lue, valeur retenue, règle appliquée.",
            "Fichier principal DGESS et CSV des annuaires du Data Pack",
            f"Écrit par pipeline/common/clean.py pendant `make ingest`. Le texte des notes cachées retirées ({k} cellules) "
            "est remplacé par une mention, pour ne pas le redistribuer."))
    else:
        st.notes.append("journal_nettoyage.csv absent : relancer `make ingest`.")
    for js, desc, what in (("insd_education_parse_notes.json", "notes-extraction-insd", "Notes d'extraction des annuaires INSD (lignes écartées et pourquoi)."),
                           ("insd_education_parse_log.json", "rapport-extraction-insd", "Rapport d'extraction des annuaires INSD : rattachement des communes, contrôles de sommes, valeurs écartées.")):
        if (silver / js).exists():
            n = file_name(e, st, "engineer", desc, v, "json")
            shutil.copyfile(silver / js, tmp / n)
            st.items.append(Item(n, tmp / n, what, "INSD, annuaires statistiques régionaux 2024", "Écrit par pipeline/ingest/insd_annuaires.py"))
    if con is not None:
        q = quality_report(con, silver)
        n = file_name(e, st, "engineer", "rapport-qualite", v, "csv")
        q.to_csv(tmp / n, sep=";", index=False, encoding="utf-8")
        st.items.append(Item(n, tmp / n, "Rapport qualité (une ligne par contrôle) : volumes par table, complétude 45 provinces x années, "
                             "P + R + A = 100, G + F = T, somme des régions = national, absence de note cachée.",
                             "Entrepôt data/warehouse.duckdb", "Calculé par pipeline/export_depots.py (fonction quality_report)."))
        n = file_name(e, st, "engineer", "rapport-qualite", v, "md")
        (tmp / n).write_text(quality_markdown(q), encoding="utf-8")
        st.items.append(Item(n, tmp / n, "Même rapport qualité, mis en forme en Markdown.", "Entrepôt data/warehouse.duckdb",
                             "Calculé par pipeline/export_depots.py."))
        ctx["quality"] = q
    else:
        st.notes.append("Entrepôt absent : rapport qualité non calculé (relancer `make build`).")


# --------------------------------------------------------------------------- 03 transformation

MARTS = ["dim_province", "dim_annee_scolaire", "dim_indicator", "dim_unit", "fct_flux_scolaire",
         "fct_region_dgess", "mart_abandon_province", "fct_indicator"]
STAR = ["dim_province", "dim_annee_scolaire", "dim_indicator", "dim_unit", "fct_flux_scolaire",
        "fct_region_dgess", "mart_abandon_province", "feat_province_annee", "fct_indicator"]
KEYS = {
    "dim_province": {"province_pcode_old": "PK"},
    "dim_annee_scolaire": {"annee": "PK"},
    "dim_indicator": {"indicator_id": "PK"},
    "dim_unit": {"pcode": "PK"},
    "fct_flux_scolaire": {"province_pcode_old": "PK, FK", "annee": "PK, FK", "classe": "PK", "sexe": "PK"},
    "fct_region_dgess": {"region_pcode_old": "PK", "annee": "PK, FK", "indicator_id": "PK", "sexe": "PK",
                         "statut": "PK", "milieu": "PK", "classe": "PK"},
    "mart_abandon_province": {"province_pcode_old": "PK, FK", "annee": "PK, FK", "sexe": "PK"},
    "feat_province_annee": {"province_pcode_old": "PK, FK", "annee": "PK, FK", "sexe": "PK"},
    "fct_indicator": {"pcode": "PK, FK", "year": "PK, FK", "indicator_id": "PK, FK", "kind": "PK"},
}
RELATIONS = [
    ("dim_province", "||--o{", "fct_flux_scolaire", "province_pcode_old"),
    ("dim_annee_scolaire", "||--o{", "fct_flux_scolaire", "annee"),
    ("dim_province", "||--o{", "mart_abandon_province", "province_pcode_old"),
    ("dim_annee_scolaire", "||--o{", "mart_abandon_province", "annee"),
    ("dim_province", "||--o{", "feat_province_annee", "province_pcode_old"),
    ("dim_annee_scolaire", "||--o{", "feat_province_annee", "annee"),
    ("dim_annee_scolaire", "||--o{", "fct_region_dgess", "annee"),
    ("dim_unit", "||--o{", "fct_indicator", "pcode"),
    ("dim_indicator", "||--o{", "fct_indicator", "indicator_id"),
    ("dim_annee_scolaire", "||--o{", "fct_indicator", "year = annee"),
    ("dim_province", "}o--|{", "dim_unit", "provinces_2025"),
]


def schema_markdown(con: duckdb.DuckDBPyConnection) -> str:
    present = {r[0] for r in con.execute("select table_name from information_schema.tables where table_schema='main'").fetchall()}
    tables = [t for t in STAR if t in present]
    out = ["# Schéma des données (étoile)", "",
           "Généré depuis les colonnes de l'entrepôt DuckDB par `pipeline/export_depots.py` : il suit toujours les tables réelles.", "",
           "Clé stable : l'ancienne province (`province_pcode_old`, 45 provinces). L'année est l'année de début de l'année scolaire. "
           "Une série en 17 régions se recalcule depuis les provinces (comptes additionnés, taux pondérés), jamais en ventilant un taux régional.", "",
           "```mermaid", "erDiagram"]
    for t in tables:
        out.append(f"    {t} {{")
        for c, typ in con.execute("select column_name, data_type from information_schema.columns "
                                  "where table_schema='main' and table_name=? order by ordinal_position", [t]).fetchall():
            typ = re.sub(r"[^A-Za-z0-9_]", "_", typ.split("(")[0])
            key = KEYS.get(t, {}).get(c)
            out.append(f"        {typ} {c}" + (f" {key.replace(' ', '')}" if key else ""))
        out.append("    }")
    for a, card, b, label in RELATIONS:
        if a in tables and b in tables:
            out.append(f'    {a} {card} {b} : "{label}"')
    out += ["```", "", "## Tables", "", "| Table | Rôle | Grain | Lignes |", "|---|---|---|---:|"]
    for t in tables:
        desc, grain, _ = dictionnaire.TABLES.get(t, ("", "", ""))
        role = "dimension" if t.startswith("dim_") else "fait" if t.startswith("fct_") else "mart" if t.startswith("mart_") else "table de modélisation"
        n = con.execute(f'select count(*) from "{t}"').fetchone()[0]
        out.append(f"| `{t}` | {role} | {grain} | {n} |")
    out += ["", "## Lignage", "",
            "- `fct_flux_scolaire` : taux publiés lus dans les annuaires DGESS (silver `dgess_flux`), niveau province.",
            "- `mart_abandon_province` : agrégation de `fct_flux_scolaire` sur CP1 à CM1 (cible du modèle).",
            "- `feat_province_annee` : grille 45 provinces x années x sexes, cible de l'année, historique (t-1, t-2) et population 5-14 ans.",
            "- `fct_region_dgess` : fichier principal DGESS en format long (13 régions et national) ; sert de contrôle des agrégats.",
            "- `fct_indicator` : vue servie à l'API et à la carte, au découpage 2025 (`dim_unit`) ; les provinces scindées reçoivent la valeur "
            "de leur ancienne province avec `is_estimated` = vrai.",
            "- `dim_province.provinces_2025` relie chaque ancienne province à une ou plusieurs provinces 2025 de `dim_unit`.", ""]
    return "\n".join(out)


def build_transformation(st: Stage, ctx: dict) -> None:
    e, v, tmp, con = ctx["equipe"], ctx["version"], ctx["tmp"], ctx["con"]
    if con is None:
        st.notes.append("Entrepôt absent : marts, dictionnaire et schéma non générés (relancer `make build`).")
        return
    present = {r[0] for r in con.execute("select table_name from information_schema.tables where table_schema='main'").fetchall()}
    for t in MARTS:
        if t not in present:
            st.notes.append(f"Table {t} absente de l'entrepôt : non incluse.")
            continue
        desc, grain, src = dictionnaire.TABLES.get(t, ("", "", ""))
        n = file_name(e, st, "architect", t.replace("_", "-"), v, "csv")
        copy_csv(con, f'select * from "{t}"', tmp / n)
        st.items.append(Item(n, tmp / n, f"Table `{t}` : {desc} Grain : {grain}.", src,
                             f"Modèle dbt dbt/models/marts/{t}.sql (ou seed), construit par `make transform` ; export CSV (';', UTF-8)."))
    cols, tables = dictionnaire.collect(ctx["warehouse"], ctx["silver"])
    n = file_name(e, st, "architect", "dictionnaire-variables", v, "csv")
    cols.to_csv(tmp / n, sep=";", index=False, encoding="utf-8")
    st.items.append(Item(n, tmp / n, f"Dictionnaire des variables : {len(cols)} colonnes de {len(tables)} tables (type, description, unité, source, grain).",
                         "Entrepôt et fichiers silver ; descriptions de dbt/models/schema.yml et de pipeline/dictionnaire.py",
                         "Généré par pipeline/dictionnaire.py (fonction collect)."))
    n = file_name(e, st, "architect", "dictionnaire-variables", v, "md")
    (tmp / n).write_text(dictionnaire.to_markdown(cols, tables), encoding="utf-8")
    st.items.append(Item(n, tmp / n, "Même dictionnaire, en Markdown, table par table.", "idem", "Généré par pipeline/dictionnaire.py."))
    n = file_name(e, st, "architect", "schema-etoile", v, "md")
    (tmp / n).write_text(schema_markdown(con), encoding="utf-8")
    st.items.append(Item(n, tmp / n, "Schéma en étoile : diagramme Mermaid (erDiagram) généré depuis les colonnes de l'entrepôt, grain et lignage de chaque table.",
                         "Entrepôt data/warehouse.duckdb", "Généré par pipeline/export_depots.py (fonction schema_markdown)."))


# --------------------------------------------------------------------------- 04 / 05 analyse and interpretation

SKIP_PARTS = {"__pycache__", ".ipynb_checkpoints", ".git", ".venv", "node_modules"}
EXTRA_STAGES = ("04", "05")


def _extra_files(folder: Path) -> list[Path]:
    """Files of a folder given with --ajout-04 / --ajout-05 (hidden files and caches left out)."""
    if not folder.is_dir():
        raise DepotError(f"dossier d'ajout introuvable : {folder}")
    return sorted(p for p in folder.rglob("*") if p.is_file()
                  and not (set(p.relative_to(folder).parts) & SKIP_PARTS)
                  and not any(part.startswith(".") for part in p.relative_to(folder).parts))


def _unique(tmp: Path, name: str) -> str:
    """`name`, or the same name with -2, -3... before _vN when a file of the stage already has it."""
    if not (tmp / name).exists():
        return name
    stem, _, rest = name.rpartition("_v")
    k = 2
    while (tmp / f"{stem}-{k}_v{rest}").exists():
        k += 1
    return f"{stem}-{k}_v{rest}"


def add_extras(st: Stage, ctx: dict) -> None:
    """Files made outside the pipeline for this stage: renamed to the convention (role scientist),
    parquet exported as CSV, then scanned and listed in the manifest like every other file."""
    e, v, tmp = ctx["equipe"], ctx["version"], ctx["tmp"]
    for folder in ctx.get("extras", {}).get(st.num, []):
        folder = Path(folder)
        for f in _extra_files(folder):
            rel = f.relative_to(folder)
            parquet = f.suffix.lower() == ".parquet"
            ext = "csv" if parquet else (f.suffix.lstrip(".").lower() or "txt")
            n = _unique(tmp, file_name(e, st, "scientist", rel.with_suffix("").as_posix(), v, ext))
            if parquet:
                mem = duckdb.connect()
                copy_csv(mem, f"select * from read_parquet('{_q(f)}')", tmp / n)
                mem.close()
                how = "Export CSV (';', UTF-8) du fichier Parquet fourni, renommé selon la convention"
            else:
                shutil.copyfile(f, tmp / n)
                how = "Copie du fichier fourni, renommée selon la convention"
            st.items.append(Item(n, tmp / n, f"Fichier d'analyse ajouté à l'étape {st.num} (« {rel.as_posix()} »).",
                                 "Travaux de modélisation et d'analyse sur les tables de l'entrepôt", how + "."))


def _copy_model_file(st: Stage, ctx: dict, src: Path, desc: str, what: str, how: str) -> bool:
    """Copy a model output under a scientist name (parquet exported as CSV); False when absent."""
    if not src.exists():
        return False
    e, v, tmp = ctx["equipe"], ctx["version"], ctx["tmp"]
    if src.suffix == ".parquet":
        n = file_name(e, st, "scientist", desc, v, "csv")
        mem = duckdb.connect()
        copy_csv(mem, f"select * from read_parquet('{_q(src)}')", tmp / n)
        mem.close()
    else:
        n = file_name(e, st, "scientist", desc, v, src.suffix)
        shutil.copyfile(src, tmp / n)
    st.items.append(Item(n, tmp / n, what, "Modèle entraîné sur feat_province_annee", how))
    return True


def test_predictions(gold: Path) -> tuple[pd.DataFrame | None, str]:
    """Predictions of the retained model on the test year: predictions_test.parquet when the
    training wrote it, else the test points of residus_backtest.json (same model, same year)."""
    pq = gold / "predictions_test.parquet"
    if pq.exists():
        return pd.read_parquet(pq), "Export CSV de data/gold/predictions_test.parquet (pipeline/model/entrainement.py)."
    res = gold / "residus_backtest.json"
    if res.exists():
        r = json.loads(res.read_text(encoding="utf-8"))
        pts = pd.DataFrame(r.get("points_test") or [])
        if len(pts):
            pts.insert(0, "modele", r.get("modele"))
            pts["ecart_prevu_moins_observe"] = (pts["prevu"] - pts["observe"]).round(2)
            return pts, ("Points de test de data/gold/residus_backtest.json (pipeline/model/exporter_residus.py) : "
                         "taux observé et taux prévu par le modèle retenu, par ancienne province et sexe.")
    return None, ""


test_predictions.__test__ = False  # not a pytest test, despite its name


def _first_line(f: Path) -> str:
    """First line of the module docstring, without its final dot."""
    for line in f.read_text(encoding="utf-8").splitlines():
        t = line.strip().strip('"').strip()
        if t:
            return t.rstrip(".")
    return f.stem


def build_analyse(st: Stage, ctx: dict) -> None:
    e, v, tmp, con, gold = ctx["equipe"], ctx["version"], ctx["tmp"], ctx["con"], ctx["gold"]
    feat = gold / "feat_province_annee.parquet"
    n = file_name(e, st, "scientist", "table-modelisation-province-annee", v, "csv")
    what = ("Table de modélisation : 1 ligne = ancienne province x année scolaire x sexe (2016/17 à 2024/25, annee = année "
            "de début) ; cible y_abandon, historique (t-1, t-2), population 5-14 ans, split train (annee <= 2022, "
            "jusqu'à 2022/23) / test (2023, soit 2023/24) / predict (2024, soit 2024/25).")
    src = dictionnaire.TABLES["feat_province_annee"][2]
    if feat.exists():
        mem = duckdb.connect()
        copy_csv(mem, f"select * from read_parquet('{_q(feat)}')", tmp / n)
        mem.close()
        st.items.append(Item(n, tmp / n, what, src, "Export CSV de data/gold/feat_province_annee.parquet."))
    elif con is not None and con.execute("select count(*) from information_schema.tables where table_name='feat_province_annee'").fetchone()[0]:
        copy_csv(con, "select * from feat_province_annee", tmp / n)
        st.items.append(Item(n, tmp / n, what, src, "Modèle dbt dbt/models/marts/feat_province_annee.sql ; export CSV (';', UTF-8)."))
    else:
        st.notes.append("Table feat_province_annee absente : relancer `make build`.")

    # code of the model
    for f in sorted(MODEL_CODE.glob("*.py")):
        if f.name == "__init__.py":
            continue
        n = file_name(e, st, "scientist", f"code-modele-{f.stem}", v, "py")
        shutil.copyfile(f, tmp / n)
        st.items.append(Item(n, tmp / n, f"Code du modèle, pipeline/model/{f.name} : {_first_line(f)}.",
                             "Code du projet", f"Copie de pipeline/model/{f.name}."))

    # evaluation, residuals, test predictions, forecast
    if not _copy_model_file(st, ctx, gold / "modele_evaluation.json", "modele-evaluation",
                            "Évaluation du modèle : candidats, erreur moyenne du backtest glissant (sélection), scores sur "
                            "l'année de test 2023/24 par sexe (MAE, RMSE, biais, Spearman, rappel du top 10), intervalle "
                            "de prévision à 80 %.",
                            "Écrit par pipeline/model/entrainement.py (`make model`)."):
        st.notes.append("data/gold/modele_evaluation.json absent : relancer `make model`.")
    if not _copy_model_file(st, ctx, gold / "residus_backtest.json", "residus-backtest",
                            "Quantiles des résidus du backtest (échelle log1p), d'où viennent l'intervalle de prévision "
                            "et les rangs probables ; points de l'année de test.",
                            "Écrit par pipeline/model/exporter_residus.py (`make residus`)."):
        st.notes.append("data/gold/residus_backtest.json absent : relancer `make residus`.")
    preds, how = test_predictions(gold)
    if preds is not None:
        n = file_name(e, st, "scientist", "predictions-test-2023-24", v, "csv")
        preds.to_csv(tmp / n, sep=";", index=False, encoding="utf-8")
        st.items.append(Item(n, tmp / n, "Prédictions du modèle retenu sur l'année de test 2023/24 : taux observé, "
                             "taux prévu et écart, par ancienne province et sexe.",
                             "Modèle entraîné sur feat_province_annee", how))
    else:
        st.notes.append("Prédictions de l'année de test absentes : relancer `make model` puis `make residus`.")
    if not _copy_model_file(st, ctx, gold / "forecast_province.parquet", "previsions-province",
                            "Prévisions du modèle par ancienne province, année et sexe, avec intervalle à 80 % (lo, hi) "
                            "et nom du modèle.",
                            "Export CSV de data/gold/forecast_province.parquet (`make model`)."):
        st.notes.append("data/gold/forecast_province.parquet absent : relancer `make model`.")
    add_extras(st, ctx)


# ---- probable rank: the same draws as web/src/lib/uncertainty.ts (rankRanges), so that the deposit
# gives the interval the atlas shows (1000 draws, seed 20242025, residuals of residus_backtest.json).

DRAWS = 1000
SEED = 20242025
_M32 = 0xFFFFFFFF


def _mulberry32(seed: int):
    """mulberry32 of the atlas, on unsigned 32-bit integers: same seed, same draws."""
    a = seed & _M32

    def rand() -> float:
        nonlocal a
        a = (a + 0x6D2B79F5) & _M32
        t = a
        t = ((t ^ (t >> 15)) * (t | 1)) & _M32
        t ^= (t + (((t ^ (t >> 7)) * (t | 61)) & _M32)) & _M32
        return ((t ^ (t >> 14)) & _M32) / 4294967296

    return rand


def _quantile_at(probs: list[float], qs: list[float], u: float) -> float:
    n = min(len(probs), len(qs))
    if n == 0:
        return 0.0
    if u <= probs[0]:
        return qs[0]
    if u >= probs[n - 1]:
        return qs[n - 1]
    i = 1
    while i < n - 1 and probs[i] < u:
        i += 1
    p0, p1 = probs[i - 1], probs[i]
    t = (u - p0) / (p1 - p0) if p1 > p0 else 0.0
    return qs[i - 1] + t * (qs[i] - qs[i - 1])


def _fallback_quantiles(value: float, lo: float, hi: float) -> tuple[list[float], list[float]]:
    q_lo = math.log1p(max(0.0, lo)) - math.log1p(value)
    q_hi = math.log1p(max(0.0, hi)) - math.log1p(value)
    s_lo, s_hi = (0 - q_lo) / 0.4, (q_hi - 0) / 0.4
    return [0, 0.1, 0.5, 0.9, 1], [q_lo - 0.1 * s_lo, q_lo, 0, q_hi, q_hi + 0.1 * s_hi]


def _competition_ranks(values: list[float]) -> list[int]:
    order = sorted(range(len(values)), key=lambda i: -values[i])
    ranks = [0] * len(values)
    for k, i in enumerate(order):
        ranks[i] = ranks[order[k - 1]] if k > 0 and values[i] == values[order[k - 1]] else k + 1
    return ranks


def rank_ranges(items: list[dict], residuals: dict | None, round1, draws: int = DRAWS,
                seed: int = SEED) -> dict[str, tuple[int, int]]:
    """pcode -> (p10, p90) of the drawn ranks, widened to contain the rank of the displayed value.
    `items` (pcode, value, lo, hi, group) in pcode order, as the atlas draws them."""
    if not items:
        return {}
    probs, qs = (residuals or {}).get("probs") or [], (residuals or {}).get("quantiles") or []
    usable = ((residuals or {}).get("echelle") in (None, "log1p") and len(probs) >= 2 and len(probs) == len(qs)
              and all(math.isfinite(x) for x in [*probs, *qs]))
    shared = (probs, qs) if usable else None
    group_of = [it["group"] or f"#{it['pcode']}" for it in items]
    groups = list(dict.fromkeys(group_of))
    g_index = {g: i for i, g in enumerate(groups)}
    own = [None if shared or it["lo"] is None or it["hi"] is None else _fallback_quantiles(it["value"], it["lo"], it["hi"])
           for it in items]
    point = _competition_ranks([round1(it["value"]) for it in items])
    drawn: list[list[int]] = [[] for _ in items]
    rand = _mulberry32(seed)
    for _ in range(max(1, draws)):
        u = [rand() for _ in groups]
        sim = []
        for i, it in enumerate(items):
            q = shared or own[i]
            r = _quantile_at(q[0], q[1], u[g_index[group_of[i]]]) if q else 0.0
            sim.append(min(100.0, max(0.0, math.expm1(math.log1p(it["value"]) + r))))
        for i, rk in enumerate(_competition_ranks(sim)):
            drawn[i].append(rk)

    def pct(s: list[int], p: float) -> int:  # Math.round of the atlas: half up
        return s[min(len(s) - 1, max(0, math.floor((len(s) - 1) * p + 0.5)))]

    out = {}
    for i, it in enumerate(items):
        s = sorted(drawn[i])
        out[it["pcode"]] = (min(pct(s, 0.1), point[i]), max(pct(s, 0.9), point[i]))
    return out


def _api(warehouse: Path, gold: Path):
    """api.main read on `warehouse`: its notes, risk classes, flags and ranks are the rules of the
    atlas, reused here rather than written twice."""
    os.environ.setdefault("AUDIO_DIR", str(gold / "audio"))
    from api import main as api

    api.WAREHOUSE = warehouse
    return api


def _school_year(y: int) -> str:
    return f"{y}/{str(y + 1)[2:]}"


def _name_key(name: str | None) -> str:
    return unicodedata.normalize("NFKD", name or "").encode("ascii", "ignore").decode().lower()


def _r4(x: float | None) -> float | None:
    return None if x is None else round(x, 4)


def interpretation_tables(warehouse: Path, gold: Path) -> dict[str, pd.DataFrame]:
    """Forecast ranking of the provinces, observed ranking of the last observed year, regional
    aggregates; every rule (notes, risk class, flags, ranks on the displayed value) from api.main."""
    api = _api(warehouse, gold)
    previous = api.WAREHOUSE
    try:
        return _interpretation_tables(api, gold)
    finally:
        api.WAREHOUSE = previous


def _interpretation_tables(api, gold: Path) -> dict[str, pd.DataFrame]:
    ind = api.DROPOUT_PREFIX
    units = {u["pcode"]: u for u in api._query("select * from dim_unit")}
    rows = api.indicator_values(ind, "province")["rows"]
    fc_year = max((r["year"] for r in rows if r["kind"] == "forecast"), default=None)
    obs_year = max((r["year"] for r in rows if r["kind"] == "observed" and r["value"] is not None), default=None)
    res_path = gold / "residus_backtest.json"
    residuals = json.loads(res_path.read_text(encoding="utf-8")) if res_path.exists() else None
    name = lambda p: units.get(p, {}).get("name")  # noqa: E731

    def base(r: dict) -> dict:
        u = units.get(r["pcode"], {})
        return {"pcode": r["pcode"], "province": u.get("name"), "region": u.get("region_name"),
                "ancienne_province": u.get("former_province_name"), "annee": r["year"],
                "annee_scolaire": _school_year(r["year"])}

    out: dict[str, pd.DataFrame] = {"annees": pd.DataFrame([{"prevision": fc_year, "observe": obs_year}])}

    # forecast ranking of the provinces (2025 division)
    fc = sorted((r for r in rows if r["kind"] == "forecast" and r["year"] == fc_year and r["value"] is not None),
                key=lambda r: (-r["value"], _name_key(name(r["pcode"]))))
    ranks = api._ranks([r["value"] for r in fc])
    items = sorted(({"pcode": r["pcode"], "value": r["value"], "lo": r["lo"], "hi": r["hi"],
                     "group": f"est:{r['value']!r}:{r['lo']!r}:{r['hi']!r}" if r["is_estimated"] else None} for r in fc),
                   key=lambda it: it["pcode"])
    ranges = rank_ranges(items, residuals, api._round1)
    out["previsions"] = pd.DataFrame([{
        "rang": rk, "rang_probable_bas": ranges[r["pcode"]][0], "rang_probable_haut": ranges[r["pcode"]][1],
        "sur": len(fc), **base(r), "taux_prevu": _r4(r["value"]), "taux_affiche": api._round1(r["value"]),
        "borne_basse_80": _r4(r["lo"]), "borne_haute_80": _r4(r["hi"]),
        "classe_risque": r["risk_class"], "estimee": bool(r["is_estimated"]),
        "annees_signalees": " ".join(_school_year(y) for y in r.get("annees_signalees", [])),
        "instable": bool(r.get("instable")),
    } for r, rk in zip(fc, ranks)])

    # observed ranking: a value with a note goes after the ranked ones, without a rank (as the atlas)
    obs = sorted((r for r in rows if r["kind"] == "observed" and r["year"] == obs_year and r["value"] is not None),
                 key=lambda r: (-r["value"], _name_key(name(r["pcode"]))))
    kept = [r for r in obs if not r.get("note")]
    flagged = [r for r in obs if r.get("note")]
    pairs = [*zip(kept, api._ranks([r["value"] for r in kept])), *((r, None) for r in flagged)]
    out["observe"] = pd.DataFrame([{
        "rang": rk, "sur": len(kept), **base(r), "taux_observe": _r4(r["value"]), "taux_affiche": api._round1(r["value"]),
        "classe_risque": api._risk(ind, r["value"], "forecast"), "estimee": bool(r["is_estimated"]),
        "signalee": bool(r.get("note")), "note": r.get("note") or "",
    } for r, rk in pairs])
    out["observe"]["rang"] = out["observe"]["rang"].astype("Int64")

    # regional aggregates: 17 regions (2025) and 13 former regions
    reg = []
    for level, label in (("region", "region 2025"), ("region13", "ancienne region")):
        lrows = api.indicator_values(ind, level)["rows"]
        for kind, year in (("observed", obs_year), ("forecast", fc_year)):
            sel = sorted((r for r in lrows if r["kind"] == kind and r["year"] == year and r["value"] is not None),
                         key=lambda r: -r["value"])
            ranked = [r for r in sel if kind == "forecast" or not r.get("note")]
            rk = dict(zip((r["pcode"] for r in ranked), api._ranks([r["value"] for r in ranked])))
            for r in sel:
                reg.append({"niveau": label, "type": "prevision" if kind == "forecast" else "observe",
                            "rang": rk.get(r["pcode"]), "sur": len(ranked), "pcode": r["pcode"], "region": name(r["pcode"]),
                            "annee": year, "annee_scolaire": _school_year(year), "taux": _r4(r["value"]),
                            "taux_affiche": api._round1(r["value"]), "borne_basse_80": _r4(r["lo"]),
                            "borne_haute_80": _r4(r["hi"]), "classe_risque": api._risk(ind, r["value"], "forecast"),
                            "instable": bool(r.get("instable")) if kind == "forecast" else None,
                            "note": r.get("note") or ""})
    out["regions"] = pd.DataFrame(reg)
    out["regions"]["rang"] = out["regions"]["rang"].astype("Int64")
    return out


READING_05 = [
    "Taux d'abandon du primaire (CP1 à CM1), en %. annee = année de début de l'année scolaire.",
    "Intervalle (borne_basse_80, borne_haute_80) : intervalle de prévision à 80 %.",
    "classe_risque : lue sur le taux affiché à une décimale ; faible (moins de 5), modéré (5 à 10), "
    "élevé (10 à 20), très élevé (20 et plus).",
    "rang : 1 = taux le plus élevé ; deux unités au même taux affiché partagent le rang.",
    "rang_probable_bas / rang_probable_haut : 10e et 90e centiles des rangs de 1000 tirages (graine 20242025) "
    "qui ajoutent aux prévisions les résidus du backtest (residus_backtest.json) ; mêmes tirages que l'atlas.",
    "estimee : province créée en 2025, qui reçoit la valeur de son ancienne province.",
    "signalee / note : valeur observée accompagnée d'une note (taux publié à 0, taux de 50 % et plus, taux de "
    "moins de 1 % juste après un 0 ; pour une région, une de ses provinces signalée). Elle n'entre pas dans "
    "le classement observé.",
    "instable : au moins deux années signalées dans la série ; la prévision est alors un repère fragile.",
    "Les classements et les règles sont ceux de l'API de l'atlas (api/main.py).",
]


def build_interpretation(st: Stage, ctx: dict) -> None:
    e, v, tmp, con = ctx["equipe"], ctx["version"], ctx["tmp"], ctx["con"]
    if con is None:
        st.notes.append("Entrepôt absent : classements non calculés (relancer `make build`, puis `make model`).")
    else:
        t = interpretation_tables(ctx["warehouse"], ctx["gold"])
        fy, oy = int(t["annees"].prevision[0]), int(t["annees"].observe[0])
        src = "Entrepôt data/warehouse.duckdb (fct_indicator, dim_unit) et data/gold/residus_backtest.json"
        how = ("Calculé par pipeline/export_depots.py (interpretation_tables) avec les règles de l'API de l'atlas "
               "(api/main.py) : notes, classes de risque, signalements, rangs sur la valeur affichée.")
        for key, desc, what in (
            ("previsions", f"classement-previsions-provinces-{_school_year(fy)}",
             f"Classement des {len(t['previsions'])} provinces (découpage 2025) par taux d'abandon prévu en {_school_year(fy)} : "
             "rang, rang probable, taux prévu et affiché, intervalle à 80 %, classe de risque, province estimée, "
             "années signalées, prévision instable."),
            ("observe", f"classement-observe-provinces-{_school_year(oy)}",
             f"Classement des provinces par taux d'abandon observé en {_school_year(oy)} ; les valeurs signalées "
             "sont listées à la fin, sans rang."),
            ("regions", "agregats-regions",
             f"Taux d'abandon des 17 régions (2025) et des 13 anciennes régions : observé en {_school_year(oy)}, "
             f"prévu en {_school_year(fy)}, rang, classe de risque, note."),
        ):
            n = file_name(e, st, "analyst", desc, v, "csv")
            t[key].to_csv(tmp / n, sep=";", index=False, encoding="utf-8")
            st.items.append(Item(n, tmp / n, what, src, how))
        st.lecture += READING_05
    add_extras(st, ctx)


# --------------------------------------------------------------------------- assembly

STAGES = [
    ("01", "collecte", "engineer-architect", "sources-et-manifeste", build_collecte),
    ("02", "nettoyage", "engineer", "donnees-propres-et-journal", build_nettoyage),
    ("03", "transformation", "architect", "schema-dictionnaire-et-marts", build_transformation),
    ("04", "analyse", "analyst-scientist", "table-modele-et-analyses", build_analyse),
    ("05", "interpretation", "analyst-scientist", "risque-et-interpretation", build_interpretation),
]

STAGE_TITLES = {
    "01": "Collecte : données brutes référencées et plan du parcours des données",
    "02": "Nettoyage : données propres, journal de nettoyage et rapport qualité",
    "03": "Transformation : schéma en étoile, dictionnaire des variables et tables finales",
    "04": "Analyse : table de modélisation, code et évaluation du modèle, prévisions et analyses",
    "05": "Interprétation : risque de décrochage par province et réponse au défi",
}


def lisez_moi(st: Stage, ctx: dict, zip_name: str) -> str:
    lines = [
        f"LISEZ-MOI - {zip_name}",
        "",
        f"Défi 1 : où le risque de décrochage scolaire est-il le plus fort, par région, et comment l'anticiper ?",
        f"Étape {st.num} - {STAGE_TITLES[st.num]}.",
        f"Version v{ctx['version']}, générée le {date.today().isoformat()}.",
        "",
        "Conventions",
        "- annee = année de début de l'année scolaire (2024 = 2024/25).",
        "- Clé province : province_pcode_old (45 anciennes provinces, P-codes OCHA/HDX COD-AB).",
        "- Sexe : G (garçons), F (filles), T (total). CSV : séparateur point-virgule, encodage UTF-8.",
        "- Les fichiers bruts fournis par les organisateurs ne sont pas redistribués ; ils sont identifiés par leur empreinte SHA-256.",
        "",
        "Contenu",
    ]
    if not st.items:
        lines.append("- (aucun fichier de données dans cette version)")
    for it in st.items:
        lines += [f"- {it.name}", f"    Contenu : {it.what}", f"    Source : {it.source}", f"    Production : {it.how}"]
    if st.lecture:
        lines += ["", "Lecture des colonnes"] + [f"- {n}" for n in st.lecture]
    if st.notes:
        lines += ["", "Absent de cette version"] + [f"- {n}" for n in st.notes]
    lines += [
        "",
        "Pour régénérer",
        "1. make build        (bronze -> silver -> entrepôt dbt, tests compris)",
        "2. make model && make forecast && make transform-forecast && make residus   (modèle, prévision servie, résidus)",
        f"3. python -m pipeline.export_depots --equipe {ctx['equipe']} --version {ctx['version']}"
        " [--ajout-04 DOSSIER] [--ajout-05 DOSSIER]",
        "Le script refuse de produire un dépôt qui contient un nom d'équipe ou de membre, un nom de fichier",
        "avec espace ou accent, ou un fichier de plus de 45 Mo.",
        "",
    ]
    return "\n".join(lines)


def validate_names(names: list[str]) -> list[str]:
    errors = []
    for n in names:
        if n == "LISEZ-MOI.txt":
            continue
        if not SAFE_NAME.match(n):
            errors.append(f"nom avec espace, accent ou caractère interdit : {n}")
        elif not NAME_RE.match(n):
            errors.append(f"nom hors convention EQUIPE_ETAPE_DEFI_ROLE_description_vN : {n}")
    return errors


def build(equipe: str, version: int, out_root: Path = OUT_ROOT, warehouse: Path | None = None,
          silver: Path | None = None, gold: Path | None = None,
          extras: dict[str, list[Path]] | None = None) -> dict:
    """Build depots/v<version>/ and return a summary. Raises DepotError on any rule violation.

    `extras`: stage number ("04" or "05") -> folders whose files join that stage's zip."""
    warehouse = WAREHOUSE if warehouse is None else warehouse
    silver = SILVER if silver is None else silver
    gold = GOLD if gold is None else gold
    extras = {k: [Path(d) for d in v] for k, v in (extras or {}).items() if v}
    if set(extras) - set(EXTRA_STAGES):
        raise DepotError(f"ajouts possibles aux étapes {', '.join(EXTRA_STAGES)} seulement")
    for folders in extras.values():
        for d in folders:
            if not d.is_dir():
                raise DepotError(f"dossier d'ajout introuvable : {d}")
    if not TEAM_RE.match(equipe):
        raise DepotError(f"code équipe invalide : {equipe!r} (attendu : 2 à 8 lettres majuscules ou chiffres, ex. E07)")
    words = forbidden_words()
    if not words:
        raise DepotError(f"{FORBIDDEN_VAR} vide : impossible de garantir l'évaluation à l'aveugle "
                         "(définir la liste des noms à refuser dans l'environnement ou dans .env)")
    if any(w.lower() in equipe.lower() for w in words):
        raise DepotError("le code équipe contient un nom interdit (évaluation à l'aveugle)")
    if version < 1:
        raise DepotError("la version doit être >= 1")
    out = out_root / f"v{version}"
    out.mkdir(parents=True, exist_ok=True)
    for old in list(out.glob("*.zip")) + [out / "MANIFESTE_DEPOT.csv"]:
        old.unlink(missing_ok=True)

    con = duckdb.connect(str(warehouse), read_only=True) if warehouse.exists() else None
    work = Path(tempfile.mkdtemp(prefix="_build_", dir=out))
    summary = {"dossier": str(out), "zips": [], "manifeste": str(out / "MANIFESTE_DEPOT.csv")}
    written: list[Path] = []
    try:
        stages = []
        for num, slug_, role, desc, builder in STAGES:
            st = Stage(num, slug_, role, desc)
            tmp = work / st.folder
            tmp.mkdir()
            ctx = {"equipe": equipe, "version": version, "tmp": tmp, "con": con, "warehouse": warehouse,
                   "silver": silver, "gold": gold, "extras": extras}
            builder(st, ctx)
            stages.append(st)
        if len(stages) > MAX_ZIPS:
            raise DepotError(f"{len(stages)} archives : la plateforme en accepte {MAX_ZIPS} au plus ici")

        errors: list[str] = []
        manifest_rows = []
        for st in stages:
            zname = f"{equipe}_{st.num}-{st.slug}_{DEFI}_{st.role}_{st.desc}_v{version}.zip"
            readme = work / st.folder / "LISEZ-MOI.txt"
            readme.write_text(lisez_moi(st, {"equipe": equipe, "version": version}, zname), encoding="utf-8")
            files = [it.path for it in st.items] + [readme]
            errors += validate_names([zname] + [f.name for f in files])
            for f in files:
                errors += [f"{st.folder}/{f.name} : {h}" for h in scan_path(f)]
            if errors:
                continue
            zpath = out / zname
            with zipfile.ZipFile(zpath, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
                for f in files:
                    z.write(f, f"{st.folder}/{f.name}")
            written.append(zpath)
            size = zpath.stat().st_size
            if size > MAX_BYTES:
                errors.append(f"{zname} : {size / 1e6:.1f} Mo > 45 Mo")
            errors += [f"{zname} : {h}" for h in scan_path(zpath)]
            for f in files:
                manifest_rows.append({"zip": zname, "fichier": f"{st.folder}/{f.name}", "octets": f.stat().st_size, "sha256": sha256_file(f)})
            manifest_rows.append({"zip": zname, "fichier": "(archive)", "octets": size, "sha256": sha256_file(zpath)})
            summary["zips"].append({"zip": zname, "octets": size, "fichiers": [f.name for f in files], "absents": st.notes})
        if len(written) > MAX_ZIPS:
            errors.append(f"{len(written)} archives > {MAX_ZIPS}")
        if errors:
            raise DepotError("dépôt refusé :\n  - " + "\n  - ".join(errors))
        mpath = out / "MANIFESTE_DEPOT.csv"
        pd.DataFrame(manifest_rows).to_csv(mpath, sep=";", index=False, encoding="utf-8")
        hits = scan_path(mpath)
        if hits:
            raise DepotError(f"MANIFESTE_DEPOT.csv : {hits}")
        return summary
    except Exception:
        for z in written:
            z.unlink(missing_ok=True)
        (out / "MANIFESTE_DEPOT.csv").unlink(missing_ok=True)
        raise
    finally:
        if con is not None:
            con.close()
        shutil.rmtree(work, ignore_errors=True)


def print_summary(summary: dict) -> None:
    print(f"Dépôts écrits dans {summary['dossier']}")
    total = 0
    for z in summary["zips"]:
        total += z["octets"]
        print(f"\n{z['zip']}  ({z['octets'] / 1e6:.2f} Mo, {len(z['fichiers'])} fichiers)")
        for f in z["fichiers"]:
            print(f"    {f}")
        for n in z["absents"]:
            print(f"    [absent] {n}")
    print(f"\n{len(summary['zips'])} archives, {total / 1e6:.2f} Mo au total. Manifeste : {summary['manifeste']}")


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Génère les 5 dépôts de la plateforme du challenge.")
    ap.add_argument("--equipe", required=True, help="code équipe (ex. E07)")
    ap.add_argument("--version", type=int, required=True, help="numéro de version (1, 2, ...)")
    ap.add_argument("--out", type=Path, default=OUT_ROOT, help="dossier racine (défaut : depots/)")
    ap.add_argument("--donnees", type=Path, default=None,
                    help="dossier data/ à lire (défaut : data/ du dépôt), en lecture seule")
    ap.add_argument("--ajout-04", type=Path, action="append", default=[], metavar="DOSSIER",
                    help="fichiers d'analyse à joindre au zip 04 (renommés selon la convention ; répétable)")
    ap.add_argument("--ajout-05", type=Path, action="append", default=[], metavar="DOSSIER",
                    help="fichiers d'interprétation à joindre au zip 05 (renommés selon la convention ; répétable)")
    a = ap.parse_args(argv)
    if a.donnees is not None:
        use_data(a.donnees)
    try:
        summary = build(a.equipe, a.version, a.out, extras={"04": a.ajout_04, "05": a.ajout_05})
    except DepotError as err:
        print(f"ERREUR : {err}", file=sys.stderr)
        return 1
    print_summary(summary)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
