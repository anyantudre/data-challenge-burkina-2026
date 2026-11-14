"""Administrative boundaries of Burkina Faso (HDX COD-AB v03, 17 regions / 47 provinces / 351 communes).

bronze: the zip as published on HDX
silver: one GeoParquet per level + a crosswalk to the former 13 regions / 45 provinces
gold:   simplified GeoJSON for the web map
"""

from __future__ import annotations

import json
import zipfile

import geopandas as gpd
import pandas as pd

from pipeline.common.bronze import GOLD, SILVER, fetch

URL = (
    "https://data.humdata.org/dataset/2940ed80-4b69-4b98-abaf-af79088852c5/resource/"
    "612520fc-1223-4dc2-bf60-a1e9a0e8c42c/download/bfa_admin_boundaries.geojson.zip"
)
LICENCE = "CC BY-IGO"
LEVELS = {1: "region", 2: "province", 3: "commune"}
# Simplification tolerance in degrees for the web layer (about 500 m / 200 m).
WEB_TOLERANCE = {1: 0.005, 2: 0.003, 3: 0.002}


def _read_level(zf: zipfile.ZipFile, level: int) -> gpd.GeoDataFrame:
    with zf.open(f"bfa_admin{level}.geojson") as f:
        gdf = gpd.read_file(f)
    return gdf.to_crs(4326)


def _normalise(gdf: gpd.GeoDataFrame, level: int) -> gpd.GeoDataFrame:
    cols = {f"adm{level}_pcode": "pcode", f"adm{level}_name1": "name"}
    for parent in range(1, level):
        cols[f"adm{parent}_pcode"] = f"adm{parent}_pcode"
        cols[f"adm{parent}_name1"] = f"adm{parent}_name"
    if f"adm{level}_pcode_old" in gdf.columns:
        cols[f"adm{level}_pcode_old"] = "pcode_old"
        cols[f"adm{level}_name_old"] = "name_old"
    out = gdf[list(cols) + ["area_sqkm", "valid_on", "version", "geometry"]].rename(columns=cols)
    # name1 is the French spelling; fall back to the English one when missing.
    out["name"] = out["name"].fillna(gdf[f"adm{level}_name"])
    out.insert(0, "level", LEVELS[level])
    return out


def run() -> dict[str, int]:
    zip_path = fetch("hdx_codab", URL, LICENCE, "bfa_admin_boundaries.geojson.zip")
    SILVER.mkdir(parents=True, exist_ok=True)
    (GOLD / "geo").mkdir(parents=True, exist_ok=True)

    counts: dict[str, int] = {}
    with zipfile.ZipFile(zip_path) as zf:
        frames = {lvl: _normalise(_read_level(zf, lvl), lvl) for lvl in LEVELS}

    for lvl, gdf in frames.items():
        name = LEVELS[lvl]
        gdf.to_parquet(SILVER / f"admin_{name}.parquet", index=False)
        web = gdf[["pcode", "name"] + [c for c in gdf.columns if c.startswith("adm")] + ["geometry"]].copy()
        web["geometry"] = web.geometry.simplify(WEB_TOLERANCE[lvl], preserve_topology=True)
        web.to_file(GOLD / "geo" / f"{name}.geojson", driver="GeoJSON", COORDINATE_PRECISION=4)
        counts[name] = len(gdf)

    # The 13 former regions (before the 2025 reform), dissolved from the communes, which the
    # reform did not change. Codes are prefixed: they collide with the 2025 region codes.
    reg_names = frames[1].drop(columns="geometry").drop_duplicates("pcode_old").set_index("pcode_old")["name_old"]
    com = frames[3][["pcode_old", "geometry"]].copy()
    com["region_old"] = com["pcode_old"].str[:4]
    r13 = com.dissolve(by="region_old").reset_index()
    r13 = r13.assign(pcode="R13_" + r13["region_old"], name=r13["region_old"].map(reg_names))[["pcode", "name", "geometry"]]
    r13["geometry"] = r13.geometry.simplify(WEB_TOLERANCE[1], preserve_topology=True)
    r13.to_file(GOLD / "geo" / "region13.geojson", driver="GeoJSON", COORDINATE_PRECISION=4)
    counts["region13"] = len(r13)

    # Crosswalk: each commune with its new and former region / province codes.
    communes = frames[3].drop(columns="geometry")
    provinces = frames[2].drop(columns="geometry")[["pcode", "pcode_old", "name_old"]]
    regions = frames[1].drop(columns="geometry")[["pcode", "pcode_old", "name_old"]]
    xwalk = (
        communes[["pcode", "name", "adm2_pcode", "adm2_name", "adm1_pcode", "adm1_name", "pcode_old"]]
        .rename(columns={"pcode": "commune_pcode", "name": "commune_name", "pcode_old": "commune_pcode_old"})
        .merge(provinces.add_prefix("prov_"), left_on="adm2_pcode", right_on="prov_pcode", how="left")
        .merge(regions.add_prefix("reg_"), left_on="adm1_pcode", right_on="reg_pcode", how="left")
        .drop(columns=["prov_pcode", "reg_pcode"])
        .rename(
            columns={
                "adm2_pcode": "province_pcode",
                "adm2_name": "province_name",
                "adm1_pcode": "region_pcode",
                "adm1_name": "region_name",
                "prov_pcode_old": "province_pcode_old",
                "prov_name_old": "province_name_old",
                "reg_pcode_old": "region_pcode_old",
                "reg_name_old": "region_name_old",
            }
        )
    )
    pd.DataFrame(xwalk).to_parquet(SILVER / "crosswalk_commune.parquet", index=False)
    counts["crosswalk"] = len(xwalk)
    (GOLD / "geo" / "counts.json").write_text(json.dumps(counts), encoding="utf-8")
    return counts


if __name__ == "__main__":
    print(run())
