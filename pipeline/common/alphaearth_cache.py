"""Silver AlphaEarth table from the bronze cache, without Earth Engine.

pipeline/ingest/alphaearth.py queries Earth Engine (account and project needed) and keeps one
Parquet per year in data/bronze/alphaearth/. When every year is already cached, this script
rebuilds data/silver/alphaearth_commune.parquet from those files alone, with the same checks, so
`make all` runs on a machine without Earth Engine access. A missing year is an error: it asks
for `python -m pipeline.ingest.alphaearth` (Earth Engine) instead of guessing.

Usage: python -m pipeline.common.alphaearth_cache
"""

from __future__ import annotations

import pandas as pd

from pipeline.common.bronze import BRONZE, SILVER

YEARS = list(range(2017, 2026))  # same years as pipeline.ingest.alphaearth.DEFAULT_YEARS
BANDS = [f"A{i:02d}" for i in range(64)]


def run(years: list[int] = YEARS) -> dict:
    cache = BRONZE / "alphaearth"
    paths = [cache / f"alphaearth_commune_{y}.parquet" for y in years]
    missing = [p.name for p in paths if not p.exists()]
    if missing:
        raise SystemExit(f"cache AlphaEarth incomplet ({', '.join(missing)}) : "
                         "lancer python -m pipeline.ingest.alphaearth (compte Earth Engine)")
    out = pd.concat([pd.read_parquet(p) for p in paths], ignore_index=True)
    if out[BANDS].isna().any(axis=1).any():
        raise ValueError("communes-années sans embedding dans le cache")
    communes = pd.read_parquet(SILVER / "admin_commune.parquet", columns=["pcode"])
    if out["commune_pcode"].nunique() != len(communes):
        raise ValueError("des communes manquent dans le cache AlphaEarth")
    SILVER.mkdir(parents=True, exist_ok=True)
    out.to_parquet(SILVER / "alphaearth_commune.parquet", index=False)
    return {"rows": len(out), "years": sorted(int(y) for y in out["year"].unique())}


if __name__ == "__main__":
    print(run())
