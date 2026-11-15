"""Reliability measures: error metrics, ranking quality, rolling-origin backtest.

The ranking metrics matter as much as the error: the decision maker uses the forecast to pick the
provinces to watch, so we report whether the true top 10 is found (`rappel_top10`).
"""

from __future__ import annotations

from collections.abc import Callable

import numpy as np
import pandas as pd

from pipeline.model.contrat import KEY, TARGET


def _spearman(y: np.ndarray, yhat: np.ndarray) -> float:
    if len(y) < 3:
        return float("nan")
    ry = pd.Series(y).rank().to_numpy()
    rp = pd.Series(yhat).rank().to_numpy()
    if ry.std() == 0 or rp.std() == 0:
        return float("nan")
    return float(np.corrcoef(ry, rp)[0, 1])


def rappel_top_k(y: np.ndarray, yhat: np.ndarray, k: int = 10) -> float:
    """Share of the k highest true rates that are also in the k highest predicted rates."""
    k = min(k, len(y))
    if k == 0:
        return float("nan")
    top_true = set(np.argsort(-y, kind="stable")[:k])
    top_pred = set(np.argsort(-yhat, kind="stable")[:k])
    return len(top_true & top_pred) / k


def metriques(y, yhat, poids=None) -> dict[str, float]:
    y = np.asarray(y, dtype=float)
    yhat = np.asarray(yhat, dtype=float)
    err = yhat - y
    out = {
        "n": int(len(y)),
        "mae": float(np.mean(np.abs(err))),
        "rmse": float(np.sqrt(np.mean(err**2))),
        "biais": float(np.mean(err)),
        "spearman": _spearman(y, yhat),
        "rappel_top10": rappel_top_k(y, yhat, 10),
    }
    if poids is not None:
        w = np.asarray(poids, dtype=float)
        ok = ~np.isnan(w)
        if ok.any() and w[ok].sum() > 0:
            out["mae_pondere"] = float(np.average(np.abs(err[ok]), weights=w[ok]))
    return out


def evaluer(df: pd.DataFrame, yhat: np.ndarray) -> pd.DataFrame:
    """Metrics per sex (ranking metrics are computed within each year x sex, then averaged)."""
    d = df.assign(_yhat=np.asarray(yhat, dtype=float))
    rows = []
    for sexe, g in d.groupby("sexe", sort=False):
        m = metriques(g[TARGET], g["_yhat"], g["eleves"] if "eleves" in g else None)
        per_year = [metriques(gy[TARGET], gy["_yhat"]) for _, gy in g.groupby("annee")]
        m["spearman"] = float(np.nanmean([p["spearman"] for p in per_year]))
        m["rappel_top10"] = float(np.nanmean([p["rappel_top10"] for p in per_year]))
        rows.append({"sexe": sexe, **m})
    return pd.DataFrame(rows)


def backtest_glissant(
    labelled: pd.DataFrame, make_model: Callable[[], object], annees: list[int]
) -> pd.DataFrame:
    """For each year y: fit on years < y, predict year y. Returns KEY, y, yhat, origine."""
    parts = []
    for y in annees:
        past = labelled[labelled["annee"] < y]
        cur = labelled[labelled["annee"] == y]
        if past.empty or cur.empty:
            continue
        model = make_model().fit(past)
        parts.append(
            cur[[*KEY, TARGET, *(["eleves"] if "eleves" in cur else [])]].assign(
                yhat=model.predict(cur), origine=y
            )
        )
    if not parts:
        raise ValueError("backtest impossible : pas assez d'années étiquetées")
    return pd.concat(parts, ignore_index=True)
