"""Population by sex and 5-year age band (HDX COD-PS, 2023 and 2024 projections).

The source uses the former division (13 regions, 45 provinces). Silver keeps it as is,
in long format; dbt maps it to the 2025 division.
"""

from __future__ import annotations

import pandas as pd

from pipeline.common.bronze import SILVER, fetch

BASE = "https://data.humdata.org/dataset/a8e69c6c-16fc-4983-92ee-e04e8960b51f/resource"
FILES = {
    2023: f"{BASE}/93ce4bbd-ef70-4823-bc2b-30b9b7e8cf22/download/bfa_admpop_adm2_2023_5yr.csv",
    2024: f"{BASE}/aedb5460-8531-43d6-a126-4b8ca9e46918/download/bfa_admpop_adm2_2024.csv",
}
LICENCE = "CC BY-IGO"


def _tidy(path) -> pd.DataFrame:
    df = pd.read_csv(path, encoding="utf-8-sig")
    df.columns = [c.lower() for c in df.columns]
    band_cols = [c for c in df.columns if c[:2] in ("f_", "m_") and c[2:] != "tl"]
    long = df.melt(
        id_vars=["year", "adm1_pcode", "adm1_fr", "adm2_pcode", "adm2_fr"],
        value_vars=band_cols,
        var_name="band",
        value_name="population",
    )
    long["sex"] = long["band"].str[0].map({"f": "F", "m": "M"})
    age = long["band"].str[2:]  # "00_04" ... "75_79", "80plus"
    long["age_from"] = age.str[:2].astype(int)
    long["age_to"] = age.str[3:].where(~age.str.endswith("plus"), "120").astype(int)
    return long.rename(
        columns={
            "adm1_pcode": "region_pcode_old",
            "adm1_fr": "region_name_old",
            "adm2_pcode": "province_pcode_old",
            "adm2_fr": "province_name_old",
        }
    ).drop(columns="band")


def run() -> dict[str, int]:
    frames = []
    for year, url in FILES.items():
        path = fetch("hdx_codps", url, LICENCE, f"bfa_admpop_adm2_{year}.csv")
        df = _tidy(path)
        if (df["year"] != year).any():
            raise ValueError(f"{path.name}: year column does not match {year}")
        frames.append(df)
    out = pd.concat(frames, ignore_index=True)
    out["population"] = out["population"].astype("int64")
    SILVER.mkdir(parents=True, exist_ok=True)
    out.to_parquet(SILVER / "population_province_old.parquet", index=False)
    return {"rows": len(out), "provinces": out["province_pcode_old"].nunique(), "years": out["year"].nunique()}


if __name__ == "__main__":
    print(run())
