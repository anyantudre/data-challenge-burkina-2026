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

ROOT = Path(__file__).resolve().parents[1]
WAREHOUSE = Path(os.environ.get("WAREHOUSE_PATH", ROOT / "data" / "warehouse.duckdb"))
GEO_DIR = Path(os.environ.get("GEO_DIR", ROOT / "data" / "gold" / "geo"))
VERSION = "0.1.0"

Level = Literal["region", "province", "commune"]

app = FastAPI(title="Décrochage scolaire, Burkina Faso", version=VERSION)
app.add_middleware(GZipMiddleware, minimum_size=1024)
app.add_middleware(
    CORSMiddleware,
    allow_origins=os.environ.get("CORS_ORIGINS", "http://localhost:3000,http://localhost:3017").split(","),
    allow_methods=["GET"],
    allow_headers=["*"],
)


def _query(sql: str, params: list | None = None) -> list[dict]:
    # One short-lived read-only connection per request: the file can be rebuilt by dbt
    # between requests without restarting the API.
    with duckdb.connect(str(WAREHOUSE), read_only=True) as con:
        cur = con.execute(sql, params or [])
        cols = [d[0] for d in cur.description]
        return [dict(zip(cols, row)) for row in cur.fetchall()]


@lru_cache(maxsize=3)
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
        series.setdefault(r.pop("indicator_id"), []).append(r)

    return {
        "pcode": u["pcode"],
        "name": u["name"],
        "level": u["level"],
        "parents": parents,
        "former": {"region": u["former_region_name"], "province": u["former_province_name"]},
        "series": series,
    }
