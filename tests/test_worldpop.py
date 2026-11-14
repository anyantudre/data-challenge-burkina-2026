"""WorldPop ingestion: URL building, zonal sum on a toy raster, and checks on the silver output."""

import geopandas as gpd
import numpy as np
import pandas as pd
import pytest
import rasterio
from rasterio.transform import from_origin
from shapely.geometry import box

from pipeline.common.bronze import SILVER
from pipeline.ingest import worldpop

OUT = SILVER / "worldpop_commune.parquet"


def test_band_url():
    assert worldpop.band_url("f", "05", 2024) == (
        "https://data.worldpop.org/GIS/AgeSex_structures/Global_2015_2030/R2025A/2024/BFA/v1/100m/"
        "constrained/bfa_f_05_2024_CN_100m_R2025A_v1.tif"
    )


def test_run_rejects_years_outside_release():
    with pytest.raises(ValueError):
        worldpop.run([2014])


def test_zonal_sum_splits_cells_on_boundaries(tmp_path):
    # 4x4 grid of 1-degree cells, every cell = 1 person, nodata in one corner.
    data = np.ones((4, 4), dtype="float32")
    data[0, 0] = -99999
    path = tmp_path / "toy.tif"
    with rasterio.open(
        path, "w", driver="GTiff", height=4, width=4, count=1, dtype="float32",
        crs="EPSG:4326", transform=from_origin(0, 4, 1, 1), nodata=-99999,
    ) as dst:
        dst.write(data, 1)
    zones = gpd.GeoDataFrame(
        {"pcode": ["A", "B"]}, geometry=[box(0, 0, 1.5, 4), box(1.5, 0, 4, 4)], crs=4326
    )
    sums = worldpop.zonal_sum(path, zones)
    assert sums["A"] == pytest.approx(5.0)  # 4 full cells minus nodata + 4 half cells
    assert sums["B"] == pytest.approx(10.0)
    assert sums.sum() == pytest.approx(15.0)


@pytest.fixture(scope="module")
def out():
    if not OUT.exists():
        pytest.skip("worldpop_commune.parquet not built")
    return pd.read_parquet(OUT)


def test_schema(out):
    assert list(out.columns) == worldpop.COLUMNS
    assert set(out["sex"]) == {"F", "M"}
    assert set(zip(out["age_from"], out["age_to"])) == {(5, 9), (10, 14)}


def test_complete_grid(out):
    communes = gpd.read_parquet(SILVER / "admin_commune.parquet")["pcode"]
    assert set(out["commune_pcode"]) == set(communes)
    assert out["commune_pcode"].nunique() == 351
    n_years = out["year"].nunique()
    assert len(out) == 351 * n_years * 4
    assert not out.duplicated(["commune_pcode", "year", "sex", "age_from"]).any()


def test_no_empty_commune(out):
    assert out["population"].notna().all()
    assert (out["population"] > 0).all()


def test_national_totals_plausible(out):
    # Burkina Faso has roughly 5-7 million children aged 5-14 over 2020-2030.
    totals = out.groupby("year")["population"].sum()
    assert totals.between(4e6, 9e6).all()
    # Sex ratio close to 1.
    by_sex = out.groupby(["year", "sex"])["population"].sum().unstack()
    assert ((by_sex["M"] / by_sex["F"]).between(0.95, 1.1)).all()


def test_ratio_to_codps_reported(out):
    if not (SILVER / "population_province_old.parquet").exists():
        pytest.skip("COD-PS not built")
    cmp = worldpop.compare_codps()
    # Not forced equal; only guard against an order-of-magnitude error.
    assert cmp["ratio"].between(0.5, 1.5).all()
