"""School-age population per commune from WorldPop age/sex structures (R2025A, 100 m, constrained).

bronze: one GeoTIFF per year, sex and 5-year band (f_05, f_10, m_05, m_10), as published
silver: worldpop_commune.parquet, long format, one row per commune x year x sex x age band

Only the four bands we need are downloaded (about 48 MB each). Zonal sums use exactextract,
which weights each 100 m cell by the fraction covered by the commune polygon, so cells cut
by a commune boundary are split instead of dropped or counted twice.

Usage: python -m pipeline.ingest.worldpop [2020 2021 ...]
"""

from __future__ import annotations

import sys
from collections.abc import Iterable

import geopandas as gpd
import pandas as pd
from exactextract import exact_extract

from pipeline.common.bronze import SILVER, fetch

RELEASE = "R2025A"
VARIANT = "CN"  # constrained; the only 100 m variant WorldPop publishes for R2025A
BASE = "https://data.worldpop.org/GIS/AgeSex_structures/Global_2015_2030"
LICENCE = "CC BY 4.0"
DEFAULT_YEARS = tuple(range(2020, 2027))
AVAILABLE_YEARS = range(2015, 2031)
# (sex, band code in the file name, age_from, age_to)
BANDS = [("f", "05", 5, 9), ("f", "10", 10, 14), ("m", "05", 5, 9), ("m", "10", 10, 14)]
COLUMNS = ["commune_pcode", "year", "sex", "age_from", "age_to", "population", "release"]


def band_filename(sex: str, band: str, year: int) -> str:
    return f"bfa_{sex}_{band}_{year}_{VARIANT}_100m_{RELEASE}_v1.tif"


def band_url(sex: str, band: str, year: int) -> str:
    return f"{BASE}/{RELEASE}/{year}/BFA/v1/100m/constrained/{band_filename(sex, band, year)}"


def zonal_sum(raster_path, communes: gpd.GeoDataFrame) -> pd.Series:
    """Coverage-weighted sum of the raster over each commune, indexed by pcode."""
    df = exact_extract(str(raster_path), communes[["pcode", "geometry"]], "sum", include_cols=["pcode"], output="pandas")
    return df.set_index("pcode")["sum"]


def run(years: Iterable[int] = DEFAULT_YEARS) -> dict[str, int]:
    years = sorted(set(int(y) for y in years))
    bad = [y for y in years if y not in AVAILABLE_YEARS]
    if bad:
        raise ValueError(f"WorldPop {RELEASE} covers 2015-2030, got {bad}")

    communes = gpd.read_parquet(SILVER / "admin_commune.parquet")[["pcode", "geometry"]].to_crs(4326)
    frames = []
    for year in years:
        for sex, band, age_from, age_to in BANDS:
            path = fetch("worldpop", band_url(sex, band, year), LICENCE, band_filename(sex, band, year))
            sums = zonal_sum(path, communes)
            frames.append(
                pd.DataFrame(
                    {
                        "commune_pcode": sums.index,
                        "year": year,
                        "sex": sex.upper(),
                        "age_from": age_from,
                        "age_to": age_to,
                        "population": sums.to_numpy(),
                        "release": f"WorldPop {RELEASE} {VARIANT} 100m v1",
                    }
                )
            )
    out = pd.concat(frames, ignore_index=True)[COLUMNS]
    out["year"] = out["year"].astype("int64")
    out["age_from"] = out["age_from"].astype("int64")
    out["age_to"] = out["age_to"].astype("int64")
    out["population"] = out["population"].astype("float64")

    if out["population"].isna().any() or (out["population"] <= 0).any():
        empty = out.loc[out["population"].isna() | (out["population"] <= 0), "commune_pcode"].unique()
        raise ValueError(f"communes with no population: {list(empty)[:10]}")

    SILVER.mkdir(parents=True, exist_ok=True)
    out.to_parquet(SILVER / "worldpop_commune.parquet", index=False)
    return {"rows": len(out), "communes": out["commune_pcode"].nunique(), "years": out["year"].nunique()}


def compare_codps() -> pd.DataFrame:
    """National 5-14 totals, WorldPop vs COD-PS, for the years both cover."""
    wp = pd.read_parquet(SILVER / "worldpop_commune.parquet").groupby("year")["population"].sum()
    ps = pd.read_parquet(SILVER / "population_province_old.parquet")
    ps = ps[(ps["age_from"] >= 5) & (ps["age_to"] <= 14)].groupby("year")["population"].sum()
    both = pd.DataFrame({"worldpop": wp, "codps": ps}).dropna()
    both["ratio"] = both["worldpop"] / both["codps"]
    return both


if __name__ == "__main__":
    args = [int(a) for a in sys.argv[1:]]
    print(run(args or DEFAULT_YEARS))
    print(compare_codps())
