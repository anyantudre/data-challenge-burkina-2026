"""API tests against the built warehouse. Run `make build` first."""

import pytest
from fastapi.testclient import TestClient

from api.main import GEO_DIR, WAREHOUSE, app

pytestmark = pytest.mark.skipif(not WAREHOUSE.exists(), reason="warehouse not built")
client = TestClient(app)


def test_health():
    assert client.get("/health").json()["status"] == "ok"


@pytest.mark.parametrize("level,n", [("region", 17), ("province", 47), ("commune", 351)])
def test_geo_counts(level, n):
    if not (GEO_DIR / f"{level}.geojson").exists():
        pytest.skip("geojson not built")
    fc = client.get(f"/geo/{level}").json()
    assert len(fc["features"]) == n
    assert all(f["properties"]["pcode"] for f in fc["features"])


def test_indicator_list_matches_contract():
    rows = client.get("/indicators").json()
    ids = {r["id"] for r in rows}
    assert {"pop_5_14", "share_girls_5_14", "density_5_14"} <= ids
    for r in rows:
        assert {"label", "unit", "levels", "years", "source", "higher_is_worse"} <= r.keys()


def test_values_cover_every_province():
    body = client.get("/indicators/pop_5_14/values", params={"level": "province"}).json()
    years = {r["year"] for r in body["rows"]}
    for y in years:
        assert len({r["pcode"] for r in body["rows"] if r["year"] == y}) == 47


def test_unknown_indicator_is_404():
    assert client.get("/indicators/nope/values").status_code == 404


def test_unit_card():
    body = client.get("/units/BF6201").json()
    assert body["level"] == "province"
    assert body["parents"][0]["pcode"] == "BF62"
    assert body["former"]["region"]
    assert "pop_5_14" in body["series"]


def test_bad_level_is_422():
    assert client.get("/geo/village").status_code == 422


def test_region13_level():
    if not (GEO_DIR / "region13.geojson").exists():
        pytest.skip("region13 geojson not built")
    fc = client.get("/geo/region13").json()
    assert len(fc["features"]) == 13
    assert all(f["properties"]["pcode"].startswith("R13_") for f in fc["features"])
    body = client.get("/indicators/tbs_primaire/values", params={"level": "region13"}).json()
    assert {r["pcode"] for r in body["rows"]} <= {f["properties"]["pcode"] for f in fc["features"]}
    card = client.get("/units/R13_BF46").json()
    assert card["level"] == "region13" and "abandon_primaire" in card["series"]


def test_unusual_dropout_values_carry_a_note():
    from api.main import _note

    assert _note("abandon_primaire", 0.0, "observed").startswith("Taux publié à 0")
    assert _note("abandon_primaire_filles", 97.6, "observed").startswith("Valeur exceptionnelle")
    assert _note("abandon_primaire", 12.3, "observed") is None
    assert _note("abandon_primaire", 0.0, "forecast") is None
    assert _note("pop_5_14", 0.0, "observed") is None
    rows = client.get("/indicators/abandon_primaire/values", params={"level": "province"}).json()["rows"]
    assert all("note" in r for r in rows)


def test_forecast_rows_carry_a_risk_class():
    from api.main import _risk

    assert _risk("abandon_primaire", 4.9, "forecast") == "faible"
    assert _risk("abandon_primaire", 5.0, "forecast") == "modéré"
    assert _risk("abandon_primaire_filles", 10.0, "forecast") == "élevé"
    assert _risk("abandon_primaire", 20.0, "forecast") == "très élevé"
    assert _risk("abandon_primaire", 30.0, "observed") is None
    rows = client.get("/indicators/abandon_primaire/values", params={"level": "province"}).json()["rows"]
    fc = [r for r in rows if r["kind"] == "forecast"]
    assert all(r["risk_class"] for r in fc)
    assert all(r["risk_class"] is None for r in rows if r["kind"] == "observed")


def test_unit_card_has_forecast_rank_when_forecasts_exist():
    rows = client.get("/indicators/abandon_primaire/values", params={"level": "province"}).json()["rows"]
    fc = [r for r in rows if r["kind"] == "forecast"]
    if not fc:
        pytest.skip("no forecast in the warehouse")
    top = max(fc, key=lambda r: r["value"])
    card = client.get(f"/units/{top['pcode']}").json()
    assert card["fiche"]["rank"] == 1
    assert card["fiche"]["n"] == len({r["pcode"] for r in fc})
    assert card["fiche"]["risk_class"] == top["risk_class"]
