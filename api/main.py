"""Read-only API over the gold layer (DuckDB warehouse + simplified GeoJSON)."""

from __future__ import annotations

import hashlib
import json
import logging
import math
import os
from decimal import ROUND_HALF_UP, Decimal
from functools import lru_cache
from itertools import groupby
from pathlib import Path
from typing import Literal

import duckdb
from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.staticfiles import StaticFiles

ROOT = Path(__file__).resolve().parents[1]
WAREHOUSE = Path(os.environ.get("WAREHOUSE_PATH", ROOT / "data" / "warehouse.duckdb"))
GEO_DIR = Path(os.environ.get("GEO_DIR", ROOT / "data" / "gold" / "geo"))
# Audio fiches in Mooré: <pcode>.json (texts, file name) + the audio file, both generated.
AUDIO_DIR = Path(os.environ.get("AUDIO_DIR", ROOT / "data" / "gold" / "audio"))
# Model outputs: modele_evaluation.json (make model) and residus_backtest.json (make residus).
MODEL_DIR = Path(os.environ.get("MODEL_DIR", ROOT / "data" / "gold"))
VERSION = "0.2.0"

Level = Literal["region", "province", "commune", "region13"]

app = FastAPI(title="Décrochage scolaire, Burkina Faso", version=VERSION)
app.add_middleware(GZipMiddleware, minimum_size=1024)
app.add_middleware(
    CORSMiddleware,
    allow_origins=os.environ.get("CORS_ORIGINS", "http://localhost:3000,http://localhost:3017").split(","),
    allow_methods=["GET", "POST"],  # POST: assistant routes (api.agent), when installed
    allow_headers=["Content-Type"],
)
# Read-only data that changes only with a new build of the warehouse: one hour in the browser.
CACHED_PREFIXES = ("/geo/", "/indicators", "/model")


@app.middleware("http")
async def cache_headers(request, call_next):
    response = await call_next(request)
    if (request.method == "GET" and response.status_code == 200
            and request.url.path.startswith(CACHED_PREFIXES)):
        response.headers.setdefault("Cache-Control", "public, max-age=3600")
    return response


AUDIO_DIR.mkdir(parents=True, exist_ok=True)
app.mount("/audio", StaticFiles(directory=AUDIO_DIR), name="audio")


def _query(sql: str, params: list | None = None) -> list[dict]:
    # One short-lived read-only connection per request: the file can be rebuilt by dbt
    # between requests without restarting the API.
    with duckdb.connect(str(WAREHOUSE), read_only=True) as con:
        cur = con.execute(sql, params or [])
        cols = [d[0] for d in cur.description]
        return [dict(zip(cols, row)) for row in cur.fetchall()]


# Dropout rates come from enrolment flows (pupils of year t not found in year t+1).
# Two kinds of published values need a word of explanation in the interface.
DROPOUT_PREFIX = "abandon_primaire"
DROPOUT_HIGH = 50.0
NOTE_CLIPPED = (
    "Taux publié à 0\u00a0: le calcul donnait un taux négatif, car la classe comptait plus d'élèves "
    "l'année suivante (retours d'élèves déplacés, par exemple). La DGESS publie alors 0."
)
NOTE_HIGH = (
    "Valeur exceptionnelle\u00a0: le calcul compte comme abandons tous les élèves absents l'année "
    "suivante, y compris ceux des écoles fermées pour insécurité."
)


def _note(indicator_id: str, value: float | None, kind: str) -> str | None:
    """Short explanation of an unusual observed dropout rate, else None."""
    if kind != "observed" or value is None or not indicator_id.startswith(DROPOUT_PREFIX):
        return None
    if value == 0:
        return NOTE_CLIPPED
    if value >= DROPOUT_HIGH:
        return NOTE_HIGH
    return None


# Completion rate (TAP): a few published values are hard to believe (1.8 % in a province that
# had 55 % the year before). They are kept, with a note, so the reader does not rank on them.
TAP_PREFIX = "taux_achevement_primaire"
TAP_LOW = 10.0
TAP_BREAK = 0.5  # relative change from the previous year
NOTE_TAP_LOW = (
    "Valeur très basse (moins de 10\u00a0%)\u00a0: à vérifier avant toute comparaison. Elle peut venir "
    "d'écoles fermées pour insécurité comme d'un effectif mal saisi à la source."
)
NOTE_TAP_BREAK = (
    "Variation de plus de 50\u00a0% par rapport à l'année précédente\u00a0: à vérifier avant de "
    "comparer les années."
)


# Dropout rate: a value just above 0 right after a value clipped to 0 comes from the same
# enrolment accounting (pupils coming back); its change from one year to the next means nothing.
DROPOUT_NEAR_ZERO = 1.0
NOTE_NEAR_ZERO = (
    "Taux presque nul (moins de 1\u00a0%) juste après un taux écrêté à 0\u00a0: même effet de calcul "
    "(retours d'élèves), à ne pas comparer aux autres années."
)


def _plausibilite_abandon(rows: list[dict]) -> None:
    """Flag observed dropout rates below 1 % that follow a rate clipped to 0 (rows of ONE unit)."""
    prev: dict | None = None
    for r in rows:
        if r.get("kind") != "observed" or r.get("value") is None:
            continue
        v = r["value"]
        if (prev is not None and r["year"] - prev["year"] == 1 and prev["value"] == 0
                and 0 < v < DROPOUT_NEAR_ZERO and r.get("note") is None):
            r["note"] = NOTE_NEAR_ZERO
        prev = r


def _plausibilite(indicator_id: str, rows: list[dict]) -> None:
    """Add a note to implausible observed completion rates of ONE unit (rows sorted by year).

    A value is flagged when it is below 10 %, or when it moves by more than 50 % from the
    previous year's value; a flagged year is not used as the reference of the next one, so the
    return to a normal level after an outlier is not flagged too. Existing notes are kept."""
    if indicator_id.startswith(DROPOUT_PREFIX):
        _plausibilite_abandon(rows)
        _stabilite(rows)
        return
    if not indicator_id.startswith(TAP_PREFIX):
        return
    prev: tuple[int, float] | None = None  # (year, value) of the last plausible observation
    for r in rows:
        v = r.get("value")
        if r.get("kind") != "observed" or v is None:
            continue
        note = None
        if v < TAP_LOW:
            note = NOTE_TAP_LOW
        elif (prev is not None and r["year"] - prev[0] == 1 and prev[1] > 0
              and abs(v - prev[1]) / prev[1] > TAP_BREAK):
            note = NOTE_TAP_BREAK
        if note is None:
            prev = (r["year"], v)
        elif r.get("note") is None:
            r["note"] = note


# A regional dropout rate aggregates its provinces: when one of them is flagged that year
# (clipped to 0, exceptional, near zero), the regional rate carries the same distortion.
REGION_LEVELS = ("region", "region13")
NOTE_REGION = (
    "Comprend {noms}, signalée{s} cette année\u00a0: taux régional faussé, à ne pas comparer "
    "aux autres années."
)


def _region_flags(indicator_id: str, level: str) -> dict[tuple[str, int], list[str]]:
    """(region pcode, year) -> names of its provinces whose observed dropout rate is flagged."""
    if level not in REGION_LEVELS or not indicator_id.startswith(DROPOUT_PREFIX):
        return {}
    rows = _query(
        """
        select f.pcode, u.name, u.region_pcode, u.former_region_name, f.year, f.value, f.kind
        from fct_indicator f join dim_unit u on u.pcode = f.pcode and u.level = 'province'
        where f.indicator_id = ? and f.level = 'province'
        order by f.pcode, f.year
        """,
        [indicator_id],
    )
    for r in rows:
        r["note"] = _note(indicator_id, r["value"], r["kind"])
    for _, unit_rows in groupby(rows, key=lambda r: r["pcode"]):
        _plausibilite_abandon(list(unit_rows))
    if level == "region13":
        r13 = {u["name"]: u["pcode"] for u in _query("select pcode, name from dim_unit where level = 'region13'")}
        region_of = lambda r: r13.get(r["former_region_name"])  # noqa: E731
    else:
        region_of = lambda r: r["region_pcode"]  # noqa: E731
    out: dict[tuple[str, int], list[str]] = {}
    for r in rows:
        if r["note"] and region_of(r):
            out.setdefault((region_of(r), r["year"]), []).append(r["name"])
    return out


def _region_note(names: list[str]) -> str:
    names = sorted(names)
    noms = f"{', '.join(names[:-1])} et {names[-1]}" if len(names) > 1 else names[0]
    return NOTE_REGION.format(noms=noms, s="s" if len(names) > 1 else "")


def _flag_regions(indicator_id: str, level: str, rows: list[dict], pcode: str | None = None) -> None:
    """Note on the observed regional rates that include a flagged province. Rows carry their
    pcode, or all belong to `pcode`."""
    flags = _region_flags(indicator_id, level)
    for r in rows:
        names = flags.get((pcode or r["pcode"], r["year"]))
        if r.get("kind") == "observed" and r.get("value") is not None and names and not r.get("note"):
            r["note"] = _region_note(names)



def _flag_region_unit(indicator_id: str, pcode: str, rows: list[dict]) -> None:
    """_flag_regions for the rows of one unit, whatever its level (no-op below the region)."""
    if not indicator_id.startswith(DROPOUT_PREFIX):
        return
    lv = _query("select level from dim_unit where pcode = ?", [pcode])
    if lv and lv[0]["level"] in REGION_LEVELS:
        _flag_regions(indicator_id, lv[0]["level"], rows, pcode=pcode)

# A forecast that rests on a series with at least 2 flagged years is shown as unstable: the median
# of past rates is then a weak guide. A flagged year is an observed rate that carries a note:
# clipped to 0, 50 % and above, below 1 % right after a rate clipped to 0, and, for a region, a
# year in which one of its provinces is flagged.
INSTABLE_MIN = 2


def _annees_signalees(rows: list[dict]) -> list[int]:
    """Years of the observed rows that carry a note."""
    return [r["year"] for r in rows if r.get("kind") == "observed" and r.get("note")]


def _stabilite(rows: list[dict]) -> None:
    """Forecast rows of ONE unit's dropout series: flagged years of the series and `instable`.

    The interface must not rank on a forecast that rests on flagged values without saying so."""
    flagged = _annees_signalees(rows)
    for r in rows:
        if r.get("kind") == "forecast":
            r["annees_signalees"] = flagged
            r["instable"] = len(flagged) >= INSTABLE_MIN


# Risk classes of the forecast dropout rate (%), thresholds proposed with the model:
# below 5 low, 5 to 10 moderate, 10 to 20 high, 20 and above very high.
RISK_CLASSES = [(5.0, "faible"), (10.0, "modéré"), (20.0, "élevé")]
RISK_TOP = "très élevé"


def _round1(value: float) -> float:
    """Rate rounded to one decimal as the atlas displays it (half up on the shortest decimal
    form: 9.95 shows "10,0 %"), so the class always matches the figure the reader sees."""
    return float(Decimal(repr(float(value))).quantize(Decimal("0.1"), rounding=ROUND_HALF_UP))


def _ranks(values: list[float], descending: bool = True) -> list[int]:
    """Competition ranks (1, 2, 2, 4) of `values`, read on the displayed value (`_round1`): two
    units the reader sees at 27,3 % share their rank even when the stored rates differ."""
    shown = [_round1(v) for v in values]
    order = sorted(shown, reverse=descending)
    first: dict[float, int] = {}
    for i, v in enumerate(order):
        first.setdefault(v, i + 1)
    return [first[v] for v in shown]


def _audio_url(name: str) -> str | None:
    """URL of a generated audio file, versioned by its size and modification time (`?v=`): the
    voice step rewrites `<pcode>.mp3` in place and /audio sends no Cache-Control, so a browser could
    replay the previous recording under an unchanged URL. None when the file is missing."""
    try:
        st = (AUDIO_DIR / name).stat()
    except OSError:
        return None
    version = hashlib.sha256(f"{st.st_size}:{st.st_mtime_ns}".encode()).hexdigest()[:12]
    return f"/audio/{name}?v={version}"


def _risk(indicator_id: str, value: float | None, kind: str) -> str | None:
    """Risk class of a forecast dropout rate, on the displayed (rounded) value, else None."""
    if kind != "forecast" or value is None or not indicator_id.startswith(DROPOUT_PREFIX):
        return None
    shown = _round1(value)
    return next((label for bound, label in RISK_CLASSES if shown < bound), RISK_TOP)


def _forecast_card(level: str, pcode: str) -> dict | None:
    """Forecast summary of a unit for the main dropout indicator: risk class and rank among the
    units of its level (highest displayed rate first, ties share the rank, `_ranks`), for the latest
    forecast year."""
    rows = _query(
        """
        with f as (
            select pcode, year, value from fct_indicator
            where kind = 'forecast' and indicator_id = ? and level = ? and value is not null
              and year = (select max(year) from fct_indicator
                          where kind = 'forecast' and indicator_id = ? and level = ?)
        )
        select pcode, year, value, count(*) over () as n
        from f
        """,
        [DROPOUT_PREFIX, level, DROPOUT_PREFIX, level],
    )
    for r, rank in zip(rows, _ranks([r["value"] for r in rows])):
        r["rank"] = rank
    row = next((r for r in rows if r["pcode"] == pcode), None)
    if row is None:
        return None
    tie = sum(1 for r in rows if r["rank"] == row["rank"]) > 1
    return {"risk_class": _risk(DROPOUT_PREFIX, row["value"], "forecast"), "rank": row["rank"],
            "tie": tie, "n": row["n"], "year": row["year"]}


@lru_cache(maxsize=4)
def _geojson(level: str) -> dict:
    return json.loads((GEO_DIR / f"{level}.geojson").read_text(encoding="utf-8"))


@app.get("/health")
def health() -> dict:
    return {"status": "ok", "version": VERSION}


@lru_cache(maxsize=4)
def _search_names(level: str) -> dict[str, dict]:
    """Other names a reader may type for a region or a province: its name before 2025 (« Nord »
    for Yaadga) and the names of its communes (« Ouagadougou » for Kadiogo)."""
    if level not in ("region", "province"):
        return {}
    col = "region_pcode" if level == "region" else "province_pcode"
    former = "former_region_name" if level == "region" else "former_province_name"
    out: dict[str, dict] = {}
    for u in _query(f"select pcode, name, {former} as former from dim_unit where level = ?", [level]):
        out[u["pcode"]] = {"former": u["former"] if u["former"] and u["former"] != u["name"] else None,
                           "communes": []}
    for c in _query(f"select {col} as parent, name from dim_unit where level = 'commune' order by name"):
        if c["parent"] in out:
            out[c["parent"]]["communes"].append(c["name"])
    return out


@app.get("/geo/{level}")
def geo(level: Level) -> dict:
    g = _geojson(level)
    names = _search_names(level)
    if not names:
        return g
    return {**g, "features": [{**f, "properties": {**f["properties"], **names.get(f["properties"]["pcode"], {})}}
                              for f in g["features"]]}


@app.get("/indicators")
def indicators() -> list[dict]:
    rows = _query(
        """
        select d.indicator_id as id, d.label, d.unit, d.source, d.description,
               d.higher_is_worse,
               list(distinct f.level order by f.level) as levels,
               list(distinct f.year order by f.year) as years
        from dim_indicator d
        join fct_indicator f using (indicator_id)
        group by all
        order by id
        """
    )
    return rows


@app.get("/indicators/{indicator_id}/values")
def indicator_values(indicator_id: str, level: Level = Query("province")) -> dict:
    rows = _query(
        """
        select pcode, year, value, lo, hi, kind, is_estimated
        from fct_indicator
        where indicator_id = ? and level = ?
        order by pcode, year
        """,
        [indicator_id, level],
    )
    if not rows and not _query("select 1 from dim_indicator where indicator_id = ?", [indicator_id]):
        raise HTTPException(404, f"indicateur inconnu : {indicator_id}")
    for r in rows:
        r["note"] = _note(indicator_id, r["value"], r["kind"])
        r["risk_class"] = _risk(indicator_id, r["value"], r["kind"])
    _flag_regions(indicator_id, level, rows)
    for _, unit_rows in groupby(rows, key=lambda r: r["pcode"]):  # sorted by pcode, year
        _plausibilite(indicator_id, list(unit_rows))
    return {"indicator": indicator_id, "level": level, "rows": rows}


@app.get("/units/{pcode}")
def unit(pcode: str) -> dict:
    found = _query("select * from dim_unit where pcode = ?", [pcode])
    if not found:
        raise HTTPException(404, f"unité inconnue : {pcode}")
    u = found[0]
    parents = []
    if u["region_pcode"]:
        parents.append({"level": "region", "pcode": u["region_pcode"], "name": u["region_name"]})
    if u["province_pcode"]:
        parents.append({"level": "province", "pcode": u["province_pcode"], "name": u["province_name"]})

    series: dict[str, list[dict]] = {}
    for r in _query(
        """
        select indicator_id, year, value, lo, hi, kind, is_estimated
        from fct_indicator where pcode = ? order by indicator_id, year
        """,
        [pcode],
    ):
        ind = r.pop("indicator_id")
        r["note"] = _note(ind, r["value"], r["kind"])
        r["risk_class"] = _risk(ind, r["value"], r["kind"])
        series.setdefault(ind, []).append(r)
    for ind, rows in series.items():
        if u["level"] in REGION_LEVELS:
            _flag_regions(ind, u["level"], rows, pcode=u["pcode"])
        _plausibilite(ind, rows)

    fiche = _forecast_card(u["level"], u["pcode"])
    if fiche is not None:
        flagged = _annees_signalees(series.get(DROPOUT_PREFIX, []))
        fiche["annees_signalees"] = flagged
        fiche["instable"] = len(flagged) >= INSTABLE_MIN
    card = {
        "pcode": u["pcode"],
        "name": u["name"],
        "level": u["level"],
        "parents": parents,
        "former": {"region": u["former_region_name"], "province": u["former_province_name"]},
        "series": series,
        "fiche": fiche,
    }
    meta = AUDIO_DIR / f"{pcode}.json"
    if meta.exists():
        a = json.loads(meta.read_text(encoding="utf-8"))
        url = _audio_url(a["file"]) if a.get("file") else None  # French text alone: no audio yet
        if url:
            card["audio"] = {"lang": a.get("lang", "mos"), "url": url,
                             "text_fr": a.get("text_fr"), "text_mos": a.get("text_mos")}
    return card


# --------------------------------------------------------------------------- model summary

def _finite(x):
    """JSON-safe copy: NaN and infinities become None (Starlette refuses them)."""
    if isinstance(x, float):
        return x if math.isfinite(x) else None
    if isinstance(x, dict):
        return {k: _finite(v) for k, v in x.items()}
    if isinstance(x, list):
        return [_finite(v) for v in x]
    return x


def _read_json(name: str) -> dict | None:
    path = MODEL_DIR / name
    if not path.exists():
        return None
    return json.loads(path.read_text(encoding="utf-8"))


@app.get("/model")
def model(sexe: Literal["T", "F", "G"] = Query("T")) -> dict:
    """Summary of the dropout model: the candidates and their test scores, the retained model,
    its 80 % interval and, when exported, the backtest residual quantiles of the forecast
    interval (so a client can draw ranks with the same uncertainty as the pipeline)."""
    ev = _read_json("modele_evaluation.json")
    if ev is None:
        raise HTTPException(404, "modèle pas encore entraîné (make model)")
    best = ev["modele_retenu"]
    candidats = []
    for name, rows in ev.get("test", {}).items():
        by_sex = {r["sexe"]: {k: v for k, v in r.items() if k != "sexe"} for r in rows}
        candidats.append({
            "model": name,
            "retenu": name == best,
            "mae_backtest": ev.get("selection_mae_backtest", {}).get(name),
            "test": by_sex.get(sexe),
        })
    ip = ev.get("intervalle_prevision", {})
    it = ev.get("intervalle", {})
    res = _read_json("residus_backtest.json")
    residus = None
    if res is not None:
        residus = {k: res.get(k) for k in ("echelle", "probs", "quantiles", "n", "annees_calibration", "modele")}
    return _finite({
        "modele_retenu": best,
        "sexe": sexe,
        "annees_backtest": ev.get("annees_backtest", []),
        "annee_test": (ev.get("annee_test") or [None])[0],
        "annee_prevision": (ev.get("annee_prevision") or [None])[0],
        "candidats": candidats,
        "intervalle": {
            "niveau": ip.get("niveau"), "echelle": ip.get("echelle"),
            "q_lo": ip.get("q_lo"), "q_hi": ip.get("q_hi"),
            "annees_calibration": ip.get("annees_calibration"),
            "largeur_mediane": ip.get("largeur_mediane"),
        },
        "intervalle_test": {
            "q_lo": it.get("q_lo"), "q_hi": it.get("q_hi"),
            "annees_calibration": it.get("annees_calibration"),
            "couverture": it.get("couverture_test"), "largeur_mediane": it.get("largeur_mediane_test"),
        },
        "residus": residus,
        "points_test": [p for p in (res or {}).get("points_test", []) if p.get("sexe") == sexe],
        "sources": ["data/gold/modele_evaluation.json", "data/gold/residus_backtest.json"],
    })


# --------------------------------------------------------------------------- assistant
# Optional: the assistant package may be absent (or its dependencies missing); the atlas API
# must start anyway. Imported last because api.agent reuses the helpers defined above.
try:
    from api.agent.router import router as _agent_router
except ImportError as exc:  # depends on the installed packages
    logging.getLogger(__name__).warning("assistant non chargé : %s", exc)
else:
    app.include_router(_agent_router)
