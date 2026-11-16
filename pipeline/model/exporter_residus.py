"""Export the backtest residuals behind the forecast interval, without touching the forecast.

The forecast interval (pipeline/model/entrainement.py, `_bornes`) uses two quantiles (10 % and
90 %) of the log1p residuals of the retained model's rolling backtest, on the calibration years
of the forecast. A client that draws ranks needs the whole distribution, so this script
recomputes the same residuals with the same functions and writes 21 quantiles (0, 5, ..., 100 %).

It checks that its 10 % and 90 % quantiles equal the ones stored in modele_evaluation.json (to
1e-9): if they differ, the input table or the code changed since `make model`, and nothing is
written.

It also writes the test-year points of the retained model (observed and predicted rate per
former province and sex), for the predicted against observed plot of the Method page.

Usage: python -m pipeline.model.exporter_residus [path/to/feat_province_annee.parquet]
Input  data/gold/modele_evaluation.json (make model) and the feature table read by `make model`.
Output data/gold/residus_backtest.json (never committed). Forecast files are not rewritten.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

from pipeline.common.bronze import GOLD
from pipeline.model.contrat import TARGET, empty_at_scoring, load, validate
from pipeline.model.entrainement import NIVEAU_INTERVALLE, _origines, _quantiles_residus, _split
from pipeline.model.evaluation import backtest_glissant
from pipeline.model.modeles import CANDIDATS

PROBS = [round(i / 20, 2) for i in range(21)]
TOLERANCE = 1e-9


class ResidusError(ValueError):
    """The recomputed residuals do not match the interval of the published forecast."""


def residus(path: str | Path | None = None, gold: Path = GOLD) -> dict:
    ev_path = gold / "modele_evaluation.json"
    if not ev_path.exists():
        raise FileNotFoundError(f"{ev_path} absent : lancer d'abord make model")
    ev = json.loads(ev_path.read_text(encoding="utf-8"))
    best = ev["modele_retenu"]
    if best not in CANDIDATS:
        raise ResidusError(f"modèle retenu inconnu du code : {best}")

    df = load(path)
    problems = validate(df)
    if problems:
        raise ResidusError("table non conforme au contrat :\n- " + "\n- ".join(problems))
    df = df.drop(columns=empty_at_scoring(df))
    train, test, _ = _split(df)
    known = pd.concat([train, test])

    ip = ev["intervalle_prevision"]
    cal_years = _origines(known["annee"].unique(), len(ip["annees_calibration"]))
    if cal_years != ip["annees_calibration"]:
        raise ResidusError(f"années de calibration {cal_years} au lieu de {ip['annees_calibration']}")
    bt = backtest_glissant(known, CANDIDATS[best], cal_years)
    resid = np.log1p(bt[TARGET]) - np.log1p(bt["yhat"])
    quantiles = [float(resid.quantile(p)) for p in PROBS]

    # same values as the forecast interval: _quantiles_residus keeps q_lo <= 0 <= q_hi
    q_lo, q_hi = _quantiles_residus(bt)
    q10, q90 = quantiles[PROBS.index(0.1)], quantiles[PROBS.index(0.9)]
    checks = {
        "q_lo": (q_lo, ip["q_lo"]), "q_hi": (q_hi, ip["q_hi"]),
        "q10": (min(q10, 0.0), ip["q_lo"]), "q90": (max(q90, 0.0), ip["q_hi"]),
    }
    bad = {k: v for k, v in checks.items() if abs(v[0] - v[1]) > TOLERANCE}
    if bad:
        raise ResidusError(f"quantiles différents de ceux de la prévision : {bad}")

    # test-year points of the retained model, fitted on the train years only (as in make model)
    yhat = CANDIDATS[best]().fit(train).predict(test)
    pts = test[["province_pcode_old", "province_nom", "annee", "sexe", TARGET]].assign(prevu=yhat)
    points = [
        {"province_pcode_old": r.province_pcode_old, "province_nom": r.province_nom, "annee": int(r.annee),
         "sexe": r.sexe, "observe": round(float(getattr(r, TARGET)), 2), "prevu": round(float(r.prevu), 2)}
        for r in pts.sort_values(["sexe", "province_pcode_old"]).itertuples(index=False)
    ]

    return {
        "modele": best,
        "echelle": "log1p",
        "definition": "log1p(taux observé) - log1p(taux prévu), backtest glissant du modèle retenu",
        "niveau_intervalle": NIVEAU_INTERVALLE,
        "probs": PROBS,
        "quantiles": quantiles,
        "q_lo": q_lo,
        "q_hi": q_hi,
        "n": int(resid.notna().sum()),
        "annees_calibration": cal_years,
        "points_test": points,
        "version_table": str(df["version_table"].iloc[0]) if "version_table" in df else None,
    }


def run(path: str | Path | None = None, gold: Path = GOLD) -> dict:
    out = residus(path, gold)
    (gold / "residus_backtest.json").write_text(json.dumps(out, ensure_ascii=False, indent=2), encoding="utf-8")
    return out


if __name__ == "__main__":
    r = run(sys.argv[1] if len(sys.argv) > 1 else None)
    print(f"Résidus du backtest ({r['modele']}, années {r['annees_calibration']}, n = {r['n']}) : "
          f"{len(r['quantiles'])} quantiles, q10 = {r['quantiles'][2]:.4f}, q90 = {r['quantiles'][18]:.4f}")
