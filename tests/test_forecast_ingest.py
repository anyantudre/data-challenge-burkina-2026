"""Checks on the forecast hand-over (pipeline/ingest/forecast.py). Synthetic rows only."""

import pandas as pd

from pipeline.ingest import forecast


def table(**over) -> pd.DataFrame:
    df = pd.DataFrame({
        "province_pcode_old": ["BF0001", "BF0001", "BF0001"], "annee": [2024] * 3, "sexe": ["T", "F", "G"],
        "indicator_id": ["abandon_primaire"] * 3, "value": [12.0, 11.0, 13.0], "lo": [5.0, 4.0, 6.0],
        "hi": [30.0, 28.0, 31.0], "model": ["test"] * 3,
    })
    return df.assign(**over)


def test_valid_table_passes():
    assert forecast.check(table(), {"BF0001"}) == []


def test_contract_violations_are_reported():
    assert any("intervalle" in p for p in forecast.check(table(lo=[20.0, 4.0, 6.0])))
    assert any("sexe" in p for p in forecast.check(table(sexe=["T", "F", "X"])))
    assert any("provinces inconnues" in p for p in forecast.check(table(), {"BF9999"}))
    assert any("hors de" in p for p in forecast.check(table(value=[120.0, 11.0, 13.0], hi=[130.0, 28.0, 31.0])))
    assert any("colonnes" in p for p in forecast.check(table().drop(columns="model")))


def test_run_maps_sex_to_indicator_and_handles_a_missing_file(tmp_path, monkeypatch):
    monkeypatch.setattr(forecast, "known_provinces", lambda: None)  # synthetic province codes
    src = tmp_path / "forecast_province.parquet"
    out = tmp_path / "silver.parquet"
    assert forecast.run(src, out).empty and pd.read_parquet(out).empty
    table().to_parquet(src, index=False)
    got = forecast.run(src, out).set_index("sexe")["indicator_id"].to_dict()
    assert got == {"T": "abandon_primaire", "F": "abandon_primaire_filles", "G": "abandon_primaire_garcons"}
