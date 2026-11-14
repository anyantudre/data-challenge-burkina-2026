"""AlphaEarth embeddings summarised per former province with a PCA fitted on training years only.

1. Commune embeddings (64 bands, yearly) -> former province, weighted by commune area.
2. PCA (centring + SVD) fitted on the years used for training the model (<= TRAIN_LAST_YEAR),
   then applied to every year: no information from the test or forecast years leaks into the
   components.
3. Output silver/alphaearth_province_pca.parquet: province_pcode_old, annee, ae_pc1..ae_pcK,
   plus a JSON with the explained variance.

The feature table joins year t-1 to school year t: the calendar-year composite of year t is
only complete after the start of school year t.
"""

from __future__ import annotations

import json

import numpy as np
import pandas as pd

from pipeline.common.bronze import SILVER

BANDS = [f"A{i:02d}" for i in range(64)]
TRAIN_LAST_YEAR = 2021  # embeddings of years <= 2021 feed school years <= 2022 (train split)
K = 8


def run() -> dict:
    ae = pd.read_parquet(SILVER / "alphaearth_commune.parquet")
    com = pd.read_parquet(SILVER / "admin_commune.parquet")[["pcode", "pcode_old", "area_sqkm"]]
    com["province_pcode_old"] = com["pcode_old"].str[:6]
    df = ae.merge(com.rename(columns={"pcode": "commune_pcode"}), on="commune_pcode", how="inner")
    w = df["area_sqkm"].to_numpy()[:, None]
    df[BANDS] = df[BANDS].to_numpy() * w
    agg = df.groupby(["province_pcode_old", "year"], as_index=False)[BANDS + ["area_sqkm"]].sum()
    agg[BANDS] = agg[BANDS].to_numpy() / agg[["area_sqkm"]].to_numpy()

    x = agg[BANDS].to_numpy()
    train = agg["year"].to_numpy() <= TRAIN_LAST_YEAR
    mean = x[train].mean(axis=0)
    _, s, vt = np.linalg.svd(x[train] - mean, full_matrices=False)
    explained = (s**2) / (s**2).sum()
    scores = (x - mean) @ vt[:K].T

    out = agg[["province_pcode_old", "year"]].rename(columns={"year": "annee"}).copy()
    for k in range(K):
        out[f"ae_pc{k + 1}"] = scores[:, k].round(5)
    out.to_parquet(SILVER / "alphaearth_province_pca.parquet", index=False)
    info = {
        "fit_years": sorted(int(y) for y in agg.loc[train, "year"].unique()),
        "components": K,
        "explained_variance": [round(float(v), 4) for v in explained[:K]],
        "explained_total": round(float(explained[:K].sum()), 4),
        "provinces": int(out["province_pcode_old"].nunique()),
    }
    (SILVER / "alphaearth_province_pca.json").write_text(json.dumps(info, indent=2), encoding="utf-8")
    return info


if __name__ == "__main__":
    print(run())
