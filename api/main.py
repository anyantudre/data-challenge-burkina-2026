"""Read-only API over the gold layer (DuckDB warehouse + simplified GeoJSON)."""

from __future__ import annotations

import json
import os
from functools import lru_cache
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
VERSION = "0.1.0"

Level = Literal["region", "province", "commune", "region13"]

app = FastAPI(title="Décrochage scolaire, Burkina Faso", version=VERSION)
app.add_middleware(GZipMiddleware, minimum_size=1024)
app.add_middleware(
    CORSMiddleware,
    allow_origins=os.environ.get("CORS_ORIGINS", "http://localhost:3000,http://localhost:3017").split(","),
    allow_methods=["GET"],
    allow_headers=["*"],
)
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
    "Taux publié à 0 : le calcul donnait un taux négatif, car la classe comptait plus d'élèves "
    "l'année suivante (retours d'élèves déplacés, par exemple). La DGESS publie alors 0."
)
NOTE_HIGH = (
    "Valeur exceptionnelle : le calcul compte comme abandons tous les élèves absents l'année "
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


# Risk classes of the forecast dropout rate (%), thresholds proposed with the model:
# below 5 low, 5 to 10 moderate, 10 to 20 high, 20 and above very high.
RISK_CLASSES = [(5.0, "faible"), (10.0, "modéré"), (20.0, "élevé")]
RISK_TOP = "très élevé"


def _risk(indicator_id: str, value: float | None, kind: str) -> str | None:
    """Risk class of a forecast dropout rate, else None."""
    if kind != "forecast" or value is None or not indicator_id.startswith(DROPOUT_PREFIX):
        return None
    return next((label for bound, label in RISK_CLASSES if value < bound), RISK_TOP)


def _forecast_card(level: str, pcode: str) -> dict | None:
    """Forecast summary of a unit for the main dropout indicator: risk class and rank among the
    units of its level (highest rate first, ties share the rank), for the latest forecast year."""
    rows = _query(
        """
        with f as (
            select pcode, year, value from fct_indicator
            where kind = 'forecast' and indicator_id = ? and level = ? and value is not null
              and year = (select max(year) from fct_indicator
                          where kind = 'forecast' and indicator_id = ? and level = ?)
        )
        select pcode, year, value, rank() over (order by value desc) as rank, count(*) over () as n
        from f
        """,
        [DROPOUT_PREFIX, level, DROPOUT_PREFIX, level],
    )
    row = next((r for r in rows if r["pcode"] == pcode), None)
    if row is None:
        return None
    return {"risk_class": _risk(DROPOUT_PREFIX, row["value"], "forecast"), "rank": row["rank"],
            "n": row["n"], "year": row["year"]}


@lru_cache(maxsize=4)
def _geojson(level: str) -> dict:
    return json.loads((GEO_DIR / f"{level}.geojson").read_text(encoding="utf-8"))


@app.get("/health")
def health() -> dict:
    return {"status": "ok", "version": VERSION}


@app.get("/geo/{level}")
def geo(level: Level) -> dict:
    return _geojson(level)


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

    card = {
        "pcode": u["pcode"],
        "name": u["name"],
        "level": u["level"],
        "parents": parents,
        "former": {"region": u["former_region_name"], "province": u["former_province_name"]},
        "series": series,
        "fiche": _forecast_card(u["level"], u["pcode"]),
    }
    meta = AUDIO_DIR / f"{pcode}.json"
    if meta.exists():
        a = json.loads(meta.read_text(encoding="utf-8"))
        if a.get("file") and (AUDIO_DIR / a["file"]).exists():  # French text alone: no audio yet
            card["audio"] = {"lang": a.get("lang", "mos"), "url": f"/audio/{a['file']}",
                             "text_fr": a.get("text_fr"), "text_mos": a.get("text_mos")}
    return card
