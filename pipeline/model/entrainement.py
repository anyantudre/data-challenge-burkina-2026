"""Train, select, evaluate and forecast the province dropout rate.

Protocol (no peeking at the test year):
1. Selection: rolling backtest on the TRAIN years only (fit on years < y, predict y).
   The model with the lowest backtest MAE is chosen.
2. Reliability: every candidate is fitted on train and scored on the TEST year; this score is
   reported, not used to choose.
3. Interval: 10th and 90th percentiles of the chosen model's backtest residuals (80 % interval);
   its coverage on the test year is reported.
4. Forecast: the chosen model is refitted on train + test and predicts the `predict` rows. Its
   interval follows the same rule (the `n_backtest` most recent origins), rolled forward to the
   time of the forecast: once the test year is known it becomes the last calibration origin. The
   rule itself is not tuned on the test year.

Usage: python -m pipeline.model.entrainement [path/to/feat_province_annee.parquet]
Outputs (data/gold/, never committed): forecast_province.parquet, predictions_test.parquet,
modele_evaluation.json.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

from pipeline.common.bronze import GOLD
from pipeline.model.contrat import A_CONFIRMER, KEY, TARGET, empty_at_scoring, load, validate
from pipeline.model.evaluation import backtest_glissant, evaluer, metriques
from pipeline.model.modeles import CANDIDATS

INDICATOR_ID = "abandon_primaire"
NIVEAU_INTERVALLE = 0.80


def _bornes(yhat: np.ndarray, q_lo: float, q_hi: float) -> tuple[np.ndarray, np.ndarray]:
    """Interval bounds from log1p-scale residual quantiles, kept inside [0, 100]."""
    y = np.asarray(yhat, dtype=float)
    base = np.log1p(y)
    lo = np.minimum(np.clip(np.expm1(base + q_lo), 0, 100), y)  # min/max: float round-off
    hi = np.maximum(np.clip(np.expm1(base + q_hi), 0, 100), y)
    return lo, hi


def _quantiles_residus(bt: pd.DataFrame) -> tuple[float, float]:
    """Residual quantiles on the log1p scale: the error grows with the level, so a low-dropout
    province gets a narrow interval."""
    resid = np.log1p(bt[TARGET]) - np.log1p(bt["yhat"])
    a = (1 - NIVEAU_INTERVALLE) / 2
    # a model biased on the calibration years can give quantiles of the same sign; keeping
    # q_lo <= 0 <= q_hi guarantees lo <= value <= hi
    return min(float(resid.quantile(a)), 0.0), max(float(resid.quantile(1 - a)), 0.0)


def _origines(annees, n: int) -> list[int]:
    """The n most recent backtest origins, keeping at least 2 years to learn from."""
    if n < 1:
        raise ValueError(f"n_backtest doit valoir au moins 1 (reçu : {n})")
    return [int(y) for y in sorted(annees)[2:]][-n:]


def _split(df: pd.DataFrame) -> tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame]:
    labelled = df[df["label_disponible"].astype(bool) & df[TARGET].notna()]
    return (
        labelled[labelled["split"] == "train"],
        labelled[labelled["split"] == "test"],
        df[df["split"] == "predict"],
    )


def run(path: str | Path | None = None, out_dir: Path = GOLD, n_backtest: int = 3) -> dict:
    df = load(path)
    problems = validate(df)
    if problems:
        raise ValueError("table non conforme au contrat :\n- " + "\n- ".join(problems))
    ecartees = empty_at_scoring(df)
    df = df.drop(columns=ecartees)
    train, test, pred = _split(df)

    # 1. selection on the rolling backtest (train years only, keep >= 2 years to learn from)
    bt_years = _origines(train["annee"].unique(), n_backtest)
    backtests = {name: backtest_glissant(train, make, bt_years) for name, make in CANDIDATS.items()}
    selection = {
        name: metriques(bt[TARGET], bt["yhat"])["mae"] for name, bt in backtests.items()
    }
    best = min(selection, key=selection.get)

    # 2. reliability on the test year, for every candidate
    test_scores, test_preds = {}, []
    for name, make in CANDIDATS.items():
        yhat = make().fit(train).predict(test)
        test_scores[name] = evaluer(test, yhat).to_dict(orient="records")
        test_preds.append(test[[*KEY, TARGET]].assign(yhat=yhat, model=name))
    test_preds = pd.concat(test_preds, ignore_index=True)

    # 3. empirical interval from the chosen model's backtest residuals (train years only)
    q_lo, q_hi = _quantiles_residus(backtests[best])
    tb = test_preds[test_preds["model"] == best]
    lo_t, hi_t = _bornes(tb["yhat"].to_numpy(), q_lo, q_hi)
    couverture = float(((tb[TARGET] >= lo_t) & (tb[TARGET] <= hi_t)).mean())
    largeur = float(np.median(hi_t - lo_t))

    # 4. refit on train + test, forecast; same calibration rule, rolled forward to the test year
    known = pd.concat([train, test])
    final = CANDIDATS[best]().fit(known)
    yhat = final.predict(pred) if len(pred) else np.array([])
    cal_years = _origines(known["annee"].unique(), n_backtest)
    qf_lo, qf_hi = _quantiles_residus(backtest_glissant(known, CANDIDATS[best], cal_years))
    lo, hi = _bornes(yhat, qf_lo, qf_hi)
    forecast = pred[KEY].assign(
        indicator_id=INDICATOR_ID,
        value=np.round(yhat, 2),
        lo=np.round(lo, 2),
        hi=np.round(hi, 2),
        model=best,
    )

    out_dir.mkdir(parents=True, exist_ok=True)
    forecast.to_parquet(out_dir / "forecast_province.parquet", index=False)
    test_preds.to_parquet(out_dir / "predictions_test.parquet", index=False)
    report = {
        "modele_retenu": best,
        "selection_mae_backtest": selection,
        "annees_backtest": [int(y) for y in bt_years],
        "annee_test": sorted(int(y) for y in test["annee"].unique()),
        "annee_prevision": sorted(int(y) for y in pred["annee"].unique()),
        "test": test_scores,
        "intervalle": {"niveau": NIVEAU_INTERVALLE, "echelle": "log1p", "q_lo": q_lo, "q_hi": q_hi,
                       "annees_calibration": [int(y) for y in bt_years],
                       "couverture_test": couverture, "largeur_mediane_test": largeur},
        "intervalle_prevision": {
            "niveau": NIVEAU_INTERVALLE, "echelle": "log1p", "q_lo": qf_lo, "q_hi": qf_hi,
            "annees_calibration": cal_years,
            "largeur_mediane": float(np.median(hi - lo)) if len(pred) else None,
        },
        "variables": getattr(final, "features_", ["abandon_lag1"] if best == "persistance" else []),
        "variables_ecartees": {"vides_au_test_ou_a_la_prevision": ecartees,
                               "date_a_confirmer": sorted(A_CONFIRMER & set(df.columns))},
        "version_table": str(df["version_table"].iloc[0]) if "version_table" in df else None,
    }
    (out_dir / "modele_evaluation.json").write_text(
        json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    return report


if __name__ == "__main__":
    r = run(sys.argv[1] if len(sys.argv) > 1 else None)
    print(f"Modèle retenu : {r['modele_retenu']}  (MAE backtest : "
          + ", ".join(f"{k}={v:.2f}" for k, v in r["selection_mae_backtest"].items()) + ")")
    print(f"Couverture de l'intervalle {r['intervalle']['niveau']:.0%} sur le test : "
          f"{r['intervalle']['couverture_test']:.0%}")
    ip = r["intervalle_prevision"]
    if ip["largeur_mediane"] is not None:
        print(f"Intervalle de la prévision (calibré sur {ip['annees_calibration']}) : "
              f"largeur médiane {ip['largeur_mediane']:.1f} points")
