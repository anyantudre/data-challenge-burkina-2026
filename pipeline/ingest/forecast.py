"""Model forecasts handed over by the data scientist, checked against the contract.

Input  data/gold/forecast_province.parquet (written by `make model`, never committed), one row per
       former province (45), school year and sex: province_pcode_old, annee, sexe, indicator_id,
       value, lo, hi, model. Contract: docs/strategie_etl.md (model output).
Output data/silver/forecast_province.parquet, same rows with the indicator of each sex
       (abandon_primaire, abandon_primaire_filles, abandon_primaire_garcons). Without an input
       file the output is an empty table with the same columns, so dbt builds either way.
"""

from __future__ import annotations

import sys
from pathlib import Path

import pandas as pd

from pipeline.common.bronze import GOLD, SILVER

SRC = GOLD / "forecast_province.parquet"
OUT = SILVER / "forecast_province.parquet"
COLUMNS = ["province_pcode_old", "annee", "sexe", "indicator_id", "value", "lo", "hi", "model"]
SEX_SUFFIX = {"T": "", "F": "_filles", "G": "_garcons"}
INDICATORS = {"abandon_primaire"}


def empty() -> pd.DataFrame:
    return pd.DataFrame({
        "province_pcode_old": pd.Series(dtype="string"), "annee": pd.Series(dtype="int64"),
        "sexe": pd.Series(dtype="string"), "indicator_id": pd.Series(dtype="string"),
        "value": pd.Series(dtype="float64"), "lo": pd.Series(dtype="float64"),
        "hi": pd.Series(dtype="float64"), "model": pd.Series(dtype="string"),
    })


def check(df: pd.DataFrame, provinces: set[str] | None = None) -> list[str]:
    """Contract violations of a forecast table (empty list = usable)."""
    missing = [c for c in COLUMNS if c not in df.columns]
    if missing:
        return [f"colonnes manquantes : {missing}"]
    problems = []
    if df.duplicated(["province_pcode_old", "annee", "sexe", "indicator_id"]).any():
        problems.append("doublons sur province_pcode_old, annee, sexe, indicator_id")
    if bad := set(df["sexe"]) - set(SEX_SUFFIX):
        problems.append(f"valeurs de sexe inconnues : {sorted(bad)}")
    if bad := set(df["indicator_id"]) - INDICATORS:
        problems.append(f"indicateurs inattendus : {sorted(bad)}")
    if df["value"].isna().any():
        problems.append("valeurs prévues manquantes")
    if ((df["value"] < 0) | (df["value"] > 100)).any():
        problems.append("valeurs prévues hors de [0, 100]")
    both = df["lo"].notna() & df["hi"].notna()
    if ((df.loc[both, "lo"] > df.loc[both, "value"]) | (df.loc[both, "value"] > df.loc[both, "hi"])).any():
        problems.append("intervalle qui ne contient pas la valeur prévue (lo <= value <= hi)")
    if provinces is not None and (bad := set(df["province_pcode_old"]) - provinces):
        problems.append(f"provinces inconnues : {sorted(bad)}")
    return problems


def known_provinces() -> set[str] | None:
    """The 45 former provinces of the dropout data, when the silver table exists."""
    p = SILVER / "dgess_flux_pdf.parquet"
    if not p.exists():
        return None
    df = pd.read_parquet(p, columns=["level", "pcode_old"])
    return set(df.loc[df["level"] == "province", "pcode_old"])


def run(src: Path = SRC, out: Path = OUT) -> pd.DataFrame:
    out.parent.mkdir(parents=True, exist_ok=True)
    if not src.exists():
        empty().to_parquet(out, index=False)
        print(f"{src} absent : table de prévision vide")
        return empty()
    df = pd.read_parquet(src)
    problems = check(df, known_provinces())
    if problems:
        raise ValueError(f"{src} non conforme au contrat :\n- " + "\n- ".join(problems))
    df = df[COLUMNS].assign(
        annee=df["annee"].astype("int64"),
        indicator_id=df["indicator_id"] + df["sexe"].map(SEX_SUFFIX),
    )
    df.to_parquet(out, index=False)
    print(f"{out} : {len(df)} lignes, années {sorted(int(a) for a in df['annee'].unique())}, modèle {sorted(df['model'].unique())}")
    return df


if __name__ == "__main__":
    run(Path(sys.argv[1]) if len(sys.argv) > 1 else SRC)
