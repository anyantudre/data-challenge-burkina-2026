"""Checks on the context silver tables: ESU closures, IDPs per commune, poverty and EDS 2021.

Each test is skipped when its table has not been built (challenge data absent).
"""

import pandas as pd
import pytest

from pipeline.common.bronze import SILVER
from pipeline.common.clean import contains_marker

ESU = SILVER / "esu_fermetures.parquet"
PDI = SILVER / "pdi_commune.parquet"
CTX = SILVER / "contexte_province.parquet"
CROSSWALK = SILVER / "crosswalk_commune.parquet"


def _no_hidden_note(df: pd.DataFrame) -> None:
    # note openings and marker words, recognised by fingerprint (pipeline/common/clean.py)
    for col in df.columns:
        if df[col].dtype == object or str(df[col].dtype) in ("str", "string"):
            text = df[col].dropna().astype(str).drop_duplicates()
            hits = text[text.map(contains_marker)]
            assert hits.empty, (col, len(hits))


@pytest.mark.skipif(not ESU.exists(), reason="ESU table not built")
def test_esu_schema_and_values():
    d = pd.read_parquet(ESU)
    expected = {"date_rapport", "level", "pcode_old", "ordre_enseignement", "indicator", "value", "source",
                "methode", "controle_ok"}
    assert expected <= set(d.columns)
    assert set(d.methode) <= {"texte", "OCR"}
    assert set(d.level) <= {"province", "region", "region17", "national"}
    assert (d.value >= 0).all()
    assert d.source.str.contains(r":p\d+", regex=True).all()
    assert not d.source.str.contains("PDI_au_31_janvier", regex=False).any()
    assert d.date_rapport.dt.year.between(2021, 2026).all()
    _no_hidden_note(d)


@pytest.mark.skipif(not ESU.exists(), reason="ESU table not built")
def test_esu_text_reports_add_up():
    d = pd.read_parquet(ESU)
    t = d[(d.methode == "texte") & (d.origine == "tableau") & (d.level != "region17")]
    # every table row read from a text PDF passed the province -> region -> national checks
    assert t.controle_ok.fillna(True).all()
    # Nov 2021: 2 923 closed schools in the text and in the 'TOTAL GENERAL' row
    nov = d[(d.date_rapport == "2021-11-30") & (d.level == "national") & (d.indicator == "ecoles_fermees")]
    assert set(nov[nov.ordre_enseignement == "ensemble"].value) == {2923.0}
    prim = d[(d.date_rapport == "2021-11-30") & (d.indicator == "ecoles_fermees")
             & (d.ordre_enseignement == "primaire") & (d.origine == "tableau")]
    assert prim[prim.level == "province"].value.sum() == prim[prim.level == "national"].value.iloc[0] == 2592


@pytest.mark.skipif(not ESU.exists(), reason="ESU table not built")
def test_esu_pupils_and_girls_consistent():
    """Girls <= pupils on every row not flagged; the one known print error (Cascades, Dec 2021) is flagged."""
    d = pd.read_parquet(ESU)
    key = ["date_rapport", "level", "pcode_old", "ordre_enseignement", "origine", "base"]
    d = d.assign(base=d.indicator.str.replace("_filles", "", regex=False))
    tot = d[d.indicator.isin(["eleves_affectes", "eleves_affectes_mois", "eleves_ecoles_rouvertes"])]
    fil = d[d.indicator.str.startswith("eleves_") & d.indicator.str.contains("filles")]
    m = tot.merge(fil, on=key, suffixes=("", "_f"))
    assert len(m) > 500
    bad = m[m.value_f > m.value]
    assert (bad.controle_ok == False).all()  # noqa: E712


@pytest.mark.skipif(not PDI.exists() or not CROSSWALK.exists(), reason="PDI table not built")
def test_pdi_schema_keys_and_ranges():
    d = pd.read_parquet(PDI)
    assert {"commune_pcode", "commune_pcode_old", "date_situation", "pdi_total", "pdi_enfants", "source"} <= set(d.columns)
    x = pd.read_parquet(CROSSWALK)
    assert d.commune_pcode.isin(x.commune_pcode).all()
    assert not d.duplicated(["commune_pcode", "date_situation"]).any()
    assert (d.pdi_total >= 0).all()
    e = d.dropna(subset=["pdi_enfants"])
    assert (e.pdi_enfants <= e.pdi_total).all()
    assert d.date_situation.nunique() >= 40
    _no_hidden_note(d)


@pytest.mark.skipif(not PDI.exists(), reason="PDI table not built")
def test_pdi_national_series_is_plausible():
    d = pd.read_parquet(PDI)
    nat = d.groupby("date_situation").pdi_total.sum()
    assert nat.max() < 2.5e6  # CONASUR peak was a little above 2 million
    assert nat.loc["2023-03-31"] == 2062534


@pytest.mark.skipif(not CTX.exists(), reason="context table not built")
def test_contexte_schema_ranges_and_regions():
    d = pd.read_parquet(CTX)
    assert {"level", "pcode_old", "annee_reference", "indicator", "value", "source"} <= set(d.columns)
    assert d.source.str.contains(r"\.pdf:p\d+", regex=True).all()
    pct = d[~d.indicator.str.startswith("age_median")]
    assert pct.value.between(0, 100).all()
    ages = d[d.indicator.str.startswith("age_median")]
    assert ages.value.between(10, 35).all()
    inc = d[d.indicator == "incidence_pauvrete"]
    prov = inc[inc.level == "province"].assign(region=lambda t: t.pcode_old.str[:4])
    for _, r in inc[inc.level == "region"].iterrows():
        p = prov[prov.region == r.pcode_old]
        if len(p) > 1:
            assert p.value.min() <= r.value <= p.value.max(), r.pcode_old
    assert prov.pcode_old.nunique() >= 30
    _no_hidden_note(d)
