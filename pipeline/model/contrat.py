"""Load `feat_province_annee` and check it against the contract (docs/strategie_etl.md, section 5).

Year convention (see pipeline/export_livraison.py): `annee` = t, the school year DURING which
pupils drop out (transition t -> t+1, published in yearbook t+1). The split is read from the
`split` column, never hard-coded, so a change of convention upstream does not move the test year
silently.
"""

from __future__ import annotations

from pathlib import Path

import pandas as pd

from pipeline.common.bronze import GOLD

TARGET = "y_abandon"
KEY = ["province_pcode_old", "annee", "sexe"]
REQUIRED = [*KEY, "province_nom", "region13_pcode", TARGET, "split", "label_disponible"]
SPLITS = ("train", "test", "predict")
SEXES = ("G", "F", "T")

# Candidate features, by family. Only those present in the table are used, so the same code
# runs on v0 (history only) and on later versions (context, satellite).
FEATURES = {
    "historique": [
        "abandon_lag1", "abandon_lag2", "abandon_recalcule_lag1", "redoublement_lag1",
        "part_ecretees_lag1", "promotion_cm1_lag1", "ratio_effectif_lag1",
    ],
    "offre": ["eleves", "eleves_par_maitre", "eleves_par_salle", "ecoles", "pop_5_14"],
    "contexte": [
        "ecoles_fermees", "part_ecoles_fermees", "pdi", "pdi_enfants",
        "pdi_pour_1000_enfants_5_14", "pauvrete",
    ],
    "satellite": [f"ae_pc{i}" for i in range(1, 9)],
}

# Same-year quantities: known only after year t, so they would leak the target.
LEAKS = {TARGET, "y_abandon_recalcule", "label_disponible"}

DEFAULT_PATHS = [
    GOLD / "feat_province_annee.parquet",
    *sorted(GOLD.glob("livraison_v*/feat_province_annee.parquet"), reverse=True),
]


def load(path: str | Path | None = None) -> pd.DataFrame:
    """Read the feature table (Parquet or CSV with `;`). Without a path, take the gold table,
    then the most recent delivery folder."""
    candidates = [Path(path)] if path else DEFAULT_PATHS
    for p in candidates:
        if p.exists():
            if p.suffix == ".csv":
                return pd.read_csv(p, sep=";", decimal=".")
            return pd.read_parquet(p)
    tried = ", ".join(str(p) for p in candidates) or str(GOLD)
    raise FileNotFoundError(f"feat_province_annee introuvable (cherché : {tried})")


def available_features(df: pd.DataFrame, families: list[str] | None = None) -> list[str]:
    """Contract features present in `df` and not entirely empty, in contract order."""
    fams = families or list(FEATURES)
    cols = [c for f in fams for c in FEATURES[f]]
    return [c for c in cols if c in df.columns and c not in LEAKS and df[c].notna().any()]


def validate(df: pd.DataFrame) -> list[str]:
    """Return the list of contract violations (empty = table usable)."""
    problems: list[str] = []
    missing = [c for c in REQUIRED if c not in df.columns]
    if missing:
        return [f"colonnes manquantes : {missing}"]

    dup = df.duplicated(KEY).sum()
    if dup:
        problems.append(f"{dup} doublons sur la clé {KEY}")
    bad_sex = set(df["sexe"].dropna()) - set(SEXES)
    if bad_sex:
        problems.append(f"valeurs de sexe inconnues : {sorted(bad_sex)}")
    bad_split = set(df["split"].dropna()) - set(SPLITS)
    if bad_split:
        problems.append(f"valeurs de split inconnues : {sorted(bad_split)}")

    years = {s: set(df.loc[df["split"] == s, "annee"]) for s in SPLITS}
    for a, b in [("train", "test"), ("test", "predict")]:
        if years[a] and years[b] and max(years[a]) >= min(years[b]):
            problems.append(f"les années {a} doivent précéder les années {b}")
    if not years["test"]:
        problems.append("aucune ligne de test")

    labelled = df[df["split"].isin(["train", "test"])]
    if labelled.empty or labelled[TARGET].isna().all():
        problems.append("aucune cible disponible en train/test")
    if df.loc[df["split"] == "predict", TARGET].notna().any():
        problems.append("la cible est renseignée sur des lignes predict (fuite)")
    y = df[TARGET].dropna()
    if ((y < 0) | (y > 100)).any():
        problems.append("taux d'abandon hors de [0, 100]")
    return problems
