"""Candidate models with a common `fit(df) / predict(df)` interface.

Baselines first: a model is only worth keeping if it beats persistence (`abandon_lag1`) and the
province mean on the rolling backtest. Predictions are clipped to [0, 100] (rates in %).
"""

from __future__ import annotations

from collections.abc import Callable

import numpy as np
import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import HistGradientBoostingRegressor
from sklearn.impute import SimpleImputer
from sklearn.linear_model import Ridge
from sklearn.pipeline import Pipeline, make_pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler

from pipeline.model.contrat import TARGET, available_features


def _clip(a: np.ndarray) -> np.ndarray:
    return np.clip(a, 0.0, 100.0)


class MoyenneProvince:
    """Mean of the training target for the same province and sex (global mean as fallback)."""

    name = "moyenne_province"

    def fit(self, df: pd.DataFrame) -> "MoyenneProvince":
        self.means_ = df.groupby(["province_pcode_old", "sexe"])[TARGET].mean()
        self.by_sex_ = df.groupby("sexe")[TARGET].mean()
        self.global_ = float(df[TARGET].mean())
        return self

    def predict(self, df: pd.DataFrame) -> np.ndarray:
        idx = pd.MultiIndex.from_frame(df[["province_pcode_old", "sexe"]])
        out = pd.Series(self.means_.reindex(idx).to_numpy(), index=df.index)
        out = out.fillna(df["sexe"].map(self.by_sex_)).fillna(self.global_)
        return _clip(out.to_numpy(dtype=float))


class MedianeProvince:
    """Median of the province's past rates (years < t seen at fit time), robust to shock years.

    The 2020-2021 closures put some provinces near 100 % for a year or two; the median keeps the
    structural level, which ranks the following years better than last year's value does.
    """

    name = "mediane_province"

    def fit(self, df: pd.DataFrame) -> "MedianeProvince":
        hist = df[["province_pcode_old", "sexe", "annee", TARGET]].dropna()
        # per province x sex: years and rates, built once and reused by every predict call
        self.hist_ = {
            k: (g["annee"].to_numpy(), g[TARGET].to_numpy(dtype=float))
            for k, g in hist.groupby(["province_pcode_old", "sexe"])
        }
        self.fallback_ = MoyenneProvince().fit(df)
        return self

    def predict(self, df: pd.DataFrame) -> np.ndarray:
        out = self.fallback_.predict(df).astype(float)
        for i, (p, s, t) in enumerate(df[["province_pcode_old", "sexe", "annee"]].itertuples(index=False)):
            h = self.hist_.get((p, s))
            if h is not None:
                past = h[1][h[0] < t]
                if len(past):
                    out[i] = float(np.median(past))
        return _clip(out)


class Persistance:
    """Last observed rate (`abandon_lag1`); province mean when the lag is missing."""

    name = "persistance"

    def fit(self, df: pd.DataFrame) -> "Persistance":
        self.fallback_ = MoyenneProvince().fit(df)
        return self

    def predict(self, df: pd.DataFrame) -> np.ndarray:
        lag = df["abandon_lag1"].to_numpy(dtype=float) if "abandon_lag1" in df else np.full(len(df), np.nan)
        return _clip(np.where(np.isnan(lag), self.fallback_.predict(df), lag))


class Regression:
    """scikit-learn regressor on the contract features available at fit time, plus the sex."""

    def __init__(self, name: str, make_estimator: Callable[[], object], scale: bool, families=None):
        self.name = name
        self.make_estimator = make_estimator
        self.scale = scale
        self.families = families

    def fit(self, df: pd.DataFrame) -> "Regression":
        self.features_ = available_features(df, self.families)
        if not self.features_:
            raise ValueError(f"{self.name} : aucune variable disponible")
        num = (
            make_pipeline(SimpleImputer(strategy="median", add_indicator=True), StandardScaler())
            if self.scale
            else "passthrough"  # gradient boosting handles missing values natively
        )
        prep = ColumnTransformer(
            [
                ("num", num, self.features_),
                ("sexe", OneHotEncoder(categories=[["G", "F", "T"]], handle_unknown="ignore"), ["sexe"]),
            ],
            sparse_threshold=0.0,
        )
        self.pipe_ = Pipeline([("prep", prep), ("model", self.make_estimator())])
        self.pipe_.fit(df[[*self.features_, "sexe"]], df[TARGET].to_numpy(dtype=float))
        return self

    def predict(self, df: pd.DataFrame) -> np.ndarray:
        return _clip(self.pipe_.predict(df[[*self.features_, "sexe"]]))


# Factories: each call returns a fresh, unfitted model (needed by the rolling backtest).
CANDIDATS: dict[str, Callable[[], object]] = {
    "persistance": Persistance,
    "moyenne_province": MoyenneProvince,
    "mediane_province": MedianeProvince,
    "ridge": lambda: Regression("ridge", lambda: Ridge(alpha=1.0), scale=True),
    "gbm": lambda: Regression(
        "gbm",
        lambda: HistGradientBoostingRegressor(
            max_iter=300, learning_rate=0.05, max_leaf_nodes=15, min_samples_leaf=20,
            l2_regularization=1.0, random_state=0,
        ),
        scale=False,
    ),
    # absolute-error loss: the 2020-2021 shocks (up to 100 %) do not drag the fit
    "gbm_robuste": lambda: Regression(
        "gbm_robuste",
        lambda: HistGradientBoostingRegressor(
            loss="absolute_error", max_iter=300, learning_rate=0.05, max_leaf_nodes=15,
            min_samples_leaf=20, l2_regularization=1.0, random_state=0,
        ),
        scale=False,
    ),
}
