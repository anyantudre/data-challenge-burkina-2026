"""Checks on the dropout model (pipeline/model). Synthetic data only: no challenge data in git."""

import numpy as np
import pandas as pd
import pytest

from pipeline.model import contrat, entrainement, evaluation, modeles


def synthetic(n_prov: int = 12, seed: int = 0) -> pd.DataFrame:
    """A table shaped like feat_province_annee v2 (annee = t, train <= 2022, test 2023, predict 2024)."""
    rng = np.random.default_rng(seed)
    rows = []
    for p in range(n_prov):
        base = rng.uniform(2, 15)
        for sexe, shift in [("G", 0.5), ("F", -0.5), ("T", 0.0)]:
            for annee in range(2016, 2025):
                y = base + shift + 0.3 * (annee - 2016) + rng.normal(0, 0.8)
                rows.append({
                    "province_pcode_old": f"BF{p:04d}", "province_nom": f"P{p}",
                    "region13_pcode": f"BF{p % 4:02d}", "annee": annee, "sexe": sexe,
                    "y_abandon": max(y, 0.0), "eleves": float(rng.integers(5_000, 80_000)),
                    "eleves_par_maitre": rng.uniform(35, 60),
                })
    df = pd.DataFrame(rows).sort_values(["province_pcode_old", "sexe", "annee"])
    g = df.groupby(["province_pcode_old", "sexe"])["y_abandon"]
    df["abandon_lag1"] = g.shift(1)
    df["abandon_lag2"] = g.shift(2)
    df["split"] = np.select([df["annee"] <= 2022, df["annee"] == 2023], ["train", "test"], "predict")
    df.loc[df["split"] == "predict", "y_abandon"] = np.nan
    df["label_disponible"] = df["y_abandon"].notna()
    df["version_table"] = "synthetique"
    return df.reset_index(drop=True)


def test_synthetic_table_respects_the_contract():
    assert contrat.validate(synthetic()) == []


@pytest.mark.parametrize(
    "corrupt, message",
    [
        (lambda d: d.drop(columns="split"), "colonnes manquantes"),
        (lambda d: pd.concat([d, d.head(1)]), "doublons"),
        (lambda d: d.assign(y_abandon=d["y_abandon"].fillna(5.0)), "fuite"),
        (lambda d: d.assign(split=np.where(d["annee"] == 2016, "test", d["split"])), "précéder"),
        (lambda d: d.assign(sexe=d["sexe"].replace("T", "X")), "sexe"),
        (lambda d: d.assign(y_abandon=d["y_abandon"] * 20), "hors de"),
        (lambda d: d.assign(y_abandon=d["y_abandon"].where(d["split"] != "test")), "lignes de test"),
        # what a CSV with blanks gives: an object column, where astype(bool) turns NaN into True
        (lambda d: d.assign(label_disponible=d["label_disponible"].astype(object)
                            .where(d["annee"] != 2016, None)), "booléen"),
    ],
)
def test_validate_reports_contract_violations(corrupt, message):
    problems = contrat.validate(corrupt(synthetic()))
    assert any(message in p for p in problems), problems


def test_same_year_columns_are_never_features():
    df = synthetic().assign(y_abandon_recalcule=1.0, ecoles_fermees=3.0, part_ecoles_fermees=1.0)
    feats = contrat.available_features(df)
    assert not {"y_abandon_recalcule", "y_abandon", "ecoles_fermees", "part_ecoles_fermees"} & set(feats)
    assert feats[:2] == ["abandon_lag1", "abandon_lag2"]


def test_load_picks_the_highest_delivery_version(tmp_path, monkeypatch):
    monkeypatch.setattr(contrat.bronze, "GOLD", tmp_path)
    for v in ["v2", "v9", "v10"]:
        (tmp_path / f"livraison_{v}").mkdir()
        synthetic(n_prov=2).assign(version_table=v).to_parquet(
            tmp_path / f"livraison_{v}" / "feat_province_annee.parquet", index=False)
    assert contrat.load()["version_table"].iloc[0] == "v10"  # not v9, as text order would give


def test_features_empty_at_scoring_time_are_set_aside(tmp_path):
    df = synthetic()
    df["eleves_par_salle"] = np.where(df["split"] == "predict", np.nan, 50.0)
    assert contrat.empty_at_scoring(df) == ["eleves_par_salle"]
    src = tmp_path / "feat.parquet"
    df.to_parquet(src, index=False)
    report = entrainement.run(src, out_dir=tmp_path)
    assert report["variables_ecartees"]["vides_au_test_ou_a_la_prevision"] == ["eleves_par_salle"]
    assert "eleves_par_salle" not in report["variables"]


def test_backtest_needs_at_least_one_origin():
    with pytest.raises(ValueError):
        entrainement._origines(range(2016, 2023), 0)


def test_interval_always_contains_the_forecast():
    # a model biased low everywhere: every residual is positive
    bt = pd.DataFrame({"y_abandon": [10.0, 20.0, 30.0], "yhat": [5.0, 8.0, 12.0]})
    q_lo, q_hi = entrainement._quantiles_residus(bt)
    assert q_lo <= 0 <= q_hi
    yhat = np.array([0.0, 4.0, 60.0])
    lo, hi = entrainement._bornes(yhat, q_lo, q_hi)
    assert (lo <= yhat).all() and (yhat <= hi).all()


def test_ranking_metrics():
    y = np.arange(20, dtype=float)
    assert evaluation.rappel_top_k(y, y) == 1.0
    assert evaluation.rappel_top_k(y, -y) == 0.0
    m = evaluation.metriques(y, y + 1)
    assert m["mae"] == pytest.approx(1.0) and m["biais"] == pytest.approx(1.0)
    assert m["spearman"] == pytest.approx(1.0)


def test_persistence_uses_lag_then_falls_back():
    df = synthetic()
    model = modeles.Persistance().fit(df[df["split"] == "train"])
    yhat = model.predict(df)
    has_lag = df["abandon_lag1"].notna().to_numpy()
    assert np.allclose(yhat[has_lag], df.loc[has_lag, "abandon_lag1"].clip(0, 100))
    assert not np.isnan(yhat).any()


def test_province_median_only_uses_past_years():
    df = synthetic()
    one = df[(df["province_pcode_old"] == "BF0000") & (df["sexe"] == "T")]
    model = modeles.MedianeProvince().fit(one[one["split"] == "train"])
    row = one[one["annee"] == 2019]
    expected = one.loc[one["annee"] < 2019, "y_abandon"].median()
    assert model.predict(row)[0] == pytest.approx(expected)


class _Spy:
    """Records the latest year it was trained on."""

    seen: list[int] = []

    def fit(self, df):
        _Spy.seen.append(int(df["annee"].max()))
        return self

    def predict(self, df):
        return np.zeros(len(df))


def test_rolling_backtest_never_trains_on_the_predicted_year():
    df = synthetic()
    _Spy.seen = []
    bt = evaluation.backtest_glissant(df[df["split"] == "train"], _Spy, [2020, 2021, 2022])
    assert _Spy.seen == [2019, 2020, 2021]
    assert sorted(bt["origine"].unique()) == [2020, 2021, 2022]


def test_run_writes_a_forecast_that_follows_the_output_contract(tmp_path):
    src = tmp_path / "feat_province_annee.parquet"
    df = synthetic()
    df.to_parquet(src, index=False)
    report = entrainement.run(src, out_dir=tmp_path)

    fc = pd.read_parquet(tmp_path / "forecast_province.parquet")
    assert list(fc.columns) == ["province_pcode_old", "annee", "sexe", "indicator_id",
                                "value", "lo", "hi", "model"]
    assert len(fc) == (df["split"] == "predict").sum()
    assert (fc["lo"] <= fc["value"]).all() and (fc["value"] <= fc["hi"]).all()
    assert set(fc["annee"]) == {2024}
    assert report["modele_retenu"] in modeles.CANDIDATS
    assert report["annees_backtest"] == [2020, 2021, 2022]
    assert report["annee_test"] == [2023]
    # the test interval is calibrated on train years only; the forecast one rolls forward
    assert report["intervalle"]["annees_calibration"] == [2020, 2021, 2022]
    assert report["intervalle_prevision"]["annees_calibration"] == [2021, 2022, 2023]
    # on a trending synthetic series, a fitted model must beat the province mean on the test year
    mae = {m: next(r["mae"] for r in rows if r["sexe"] == "T") for m, rows in report["test"].items()}
    assert min(mae["ridge"], mae["gbm"]) < mae["moyenne_province"]
