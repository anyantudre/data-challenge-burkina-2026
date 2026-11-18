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
    # The class follows the figure shown with one decimal (9,95 shows "10,0 %").
    assert _risk("abandon_primaire", 4.94, "forecast") == "faible"
    assert _risk("abandon_primaire", 4.99, "forecast") == "modéré"
    assert _risk("abandon_primaire", 9.94, "forecast") == "modéré"
    assert _risk("abandon_primaire", 9.95, "forecast") == "élevé"
    assert _risk("abandon_primaire", 19.95, "forecast") == "très élevé"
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
    # tie: another unit shows the same rate (rounded to one decimal)
    from api.main import _round1

    shown = _round1(top["value"])
    assert card["fiche"]["tie"] == (sum(1 for r in fc if _round1(r["value"]) == shown) > 1)


def test_implausible_completion_rates_carry_a_note():
    from api.main import NOTE_TAP_BREAK, NOTE_TAP_LOW, _plausibilite

    def obs(year, value, note=None):
        return {"year": year, "value": value, "kind": "observed", "note": note}

    rows = [obs(2020, 55.3), obs(2021, 1.8), obs(2022, 50.0), obs(2023, 20.0)]
    _plausibilite("taux_achevement_primaire", rows)
    # below 10 %; the return to 50 is not compared with the flagged 2021; 50 -> 20 breaks
    assert [r["note"] for r in rows] == [None, NOTE_TAP_LOW, None, NOTE_TAP_BREAK]
    rows = [obs(2017, 32.4), obs(2018, 14.3), obs(2019, 30.0, "déjà là")]
    _plausibilite("taux_achevement_primaire_filles", rows)
    assert rows[1]["note"] == NOTE_TAP_BREAK and rows[2]["note"] == "déjà là"
    rows = [obs(2020, 5.0)]
    _plausibilite("tbs_primaire", rows)
    assert rows[0]["note"] is None

    body = client.get("/indicators/taux_achevement_primaire/values", params={"level": "province"}).json()
    if not body["rows"]:
        pytest.skip("completion rate not built")
    low = [r for r in body["rows"] if r["kind"] == "observed" and r["value"] is not None and r["value"] < 10]
    assert all(r["note"] == NOTE_TAP_LOW for r in low)
    card = client.get(f"/units/{low[0]['pcode']}").json()
    same = [r for r in card["series"]["taux_achevement_primaire"] if r["year"] == low[0]["year"]]
    assert same[0]["note"] == NOTE_TAP_LOW


def test_unstable_forecast_flag():
    card = client.get("/units/BF6403").json()  # Yagha: several clipped or exceptional years
    if card.get("fiche") is None:
        pytest.skip("no forecast in the warehouse")
    assert card["fiche"]["instable"] is True
    notes = [r["year"] for r in card["series"]["abandon_primaire"] if r["kind"] == "observed" and r["note"]]
    assert card["fiche"]["annees_signalees"] == notes and len(notes) >= 2
    stable = client.get("/units/BF6201").json()["fiche"]
    assert stable["instable"] is (len(stable["annees_signalees"]) >= 2)


def test_model_summary_on_the_built_model():
    from api.main import MODEL_DIR

    if not (MODEL_DIR / "modele_evaluation.json").exists():
        pytest.skip("model not trained")
    body = client.get("/model").json()
    assert len(body["candidats"]) == 6
    assert [c["model"] for c in body["candidats"] if c["retenu"]] == [body["modele_retenu"]]
    assert all(c["test"]["mae"] is not None for c in body["candidats"])
    assert body["intervalle"]["q_lo"] <= 0 <= body["intervalle"]["q_hi"]
    if body["residus"] is None:
        pytest.skip("residuals not exported (make residus)")
    q = body["residus"]["quantiles"]
    assert len(q) == len(body["residus"]["probs"]) == 21
    assert q == sorted(q)
    assert abs(min(q[2], 0) - body["intervalle"]["q_lo"]) < 1e-9
    assert abs(max(q[18], 0) - body["intervalle"]["q_hi"]) < 1e-9
    assert body["points_test"] and all(p["sexe"] == "T" for p in body["points_test"])


def test_regional_rate_with_a_flagged_province_carries_a_note():
    prov = client.get("/indicators/abandon_primaire/values", params={"level": "province"}).json()["rows"]
    flagged = {(r["pcode"][:4], r["year"]) for r in prov if r["kind"] == "observed" and r["note"]}
    if not flagged:
        pytest.skip("no flagged province in the warehouse")
    reg = client.get("/indicators/abandon_primaire/values", params={"level": "region"}).json()["rows"]
    noted = {(r["pcode"], r["year"]) for r in reg if r["kind"] == "observed" and r["note"]}
    assert flagged <= noted
    pcode, year = sorted(flagged)[0]
    card = client.get(f"/units/{pcode}").json()
    point = next(p for p in card["series"]["abandon_primaire"] if p["year"] == year)
    assert point["note"]
