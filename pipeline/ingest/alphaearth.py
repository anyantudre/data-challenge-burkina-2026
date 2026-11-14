"""AlphaEarth satellite embeddings averaged per commune (Google Earth Engine).

Dataset: GOOGLE/SATELLITE_EMBEDDING/V1/ANNUAL, one 64-band image per year since 2017,
10 m, unit-length vectors (bands A00..A63). We take the mean of each band over each
commune; the modelling step reduces the 64 bands with a PCA fitted on training years only.

Requires an Earth Engine account and a Cloud project registered for Earth Engine:
    earthengine authenticate
    set EE_PROJECT=<your-project-id>
"""

from __future__ import annotations

import os
import sys
import time

import geopandas as gpd
import pandas as pd

from pipeline.common.bronze import BRONZE, SILVER

COLLECTION = "GOOGLE/SATELLITE_EMBEDDING/V1/ANNUAL"
BANDS = [f"A{i:02d}" for i in range(64)]
# Means over communes of hundreds of km²: 100 m keeps the result stable and the
# requests well inside Earth Engine limits.
SCALE_M = 100
DEFAULT_YEARS = list(range(2017, 2026))


def _init():
    import ee

    project = os.environ.get("EE_PROJECT")
    if not project:
        raise SystemExit("EE_PROJECT is not set (Cloud project registered for Earth Engine).")
    ee.Initialize(project=project)
    return ee


def _communes_fc(ee):
    gdf = gpd.read_parquet(SILVER / "admin_commune.parquet")[["pcode", "geometry"]]
    # Light simplification keeps the upload small; ~100 m is below the reduction scale.
    gdf["geometry"] = gdf.geometry.simplify(0.001, preserve_topology=True)
    return ee.FeatureCollection(gdf.__geo_interface__), gdf


def _year(ee, fc, year: int) -> pd.DataFrame:
    img = (
        ee.ImageCollection(COLLECTION)
        .filterDate(f"{year}-01-01", f"{year + 1}-01-01")
        .filterBounds(fc.geometry())
        .mosaic()
        .select(BANDS)
    )
    reduced = img.reduceRegions(collection=fc, reducer=ee.Reducer.mean(), scale=SCALE_M, tileScale=4)
    rows = [f["properties"] for f in reduced.getInfo()["features"]]
    df = pd.DataFrame(rows)
    df.insert(1, "year", year)
    return df[["pcode", "year", *BANDS]].rename(columns={"pcode": "commune_pcode"})


def run(years: list[int] | None = None) -> dict:
    years = years or DEFAULT_YEARS
    ee = _init()
    fc, gdf = _communes_fc(ee)

    cache = BRONZE / "alphaearth"
    cache.mkdir(parents=True, exist_ok=True)
    frames = []
    for y in years:
        path = cache / f"alphaearth_commune_{y}.parquet"
        if not path.exists():
            t0 = time.time()
            df = _year(ee, fc, y)
            df.to_parquet(path, index=False)
            print(f"{y}: {len(df)} communes in {time.time() - t0:.0f}s")
        frames.append(pd.read_parquet(path))

    out = pd.concat(frames, ignore_index=True)
    missing = out[BANDS].isna().any(axis=1)
    if missing.any():
        raise ValueError(f"{missing.sum()} commune-years without embedding: {out.loc[missing, 'commune_pcode'].unique()[:10]}")
    if out["commune_pcode"].nunique() != len(gdf):
        raise ValueError("some communes are missing from the Earth Engine result")
    out.to_parquet(SILVER / "alphaearth_commune.parquet", index=False)
    return {"rows": len(out), "years": sorted(out["year"].unique().tolist())}


if __name__ == "__main__":
    print(run([int(a) for a in sys.argv[1:]] or None))
