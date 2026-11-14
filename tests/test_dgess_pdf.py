"""Checks on the tables read from the DGESS primary yearbooks (PDF).

Data tests are skipped when the silver files have not been built.
"""

import pandas as pd
import pytest

from pipeline.common.bronze import SILVER
from pipeline.ingest.dgess_effectifs import _columns, _numbers
from pipeline.ingest.dgess_flux_pdf import _column_centres

FLUX_PDF = SILVER / "dgess_flux_pdf.parquet"
FLUX_CSV = SILVER / "dgess_flux.parquet"
EFF = SILVER / "dgess_effectifs.parquet"
RECALC = SILVER / "dgess_flux_recalcule.parquet"
REGION = SILVER / "dgess_region.parquet"
KEY = ["level", "pcode_old", "annee", "classe", "sexe"]


def _w(x0, x1, text, y=100.0):
    return (x0, y, x1, y + 10, text)


def test_thousands_are_merged_but_columns_are_not():
    line = [_w(30, 60, "Garçons"), _w(94, 98, "6"), _w(100, 112, "076"), _w(136, 144, "14"),
            _w(161, 165, "3"), _w(167, 179, "238"), _w(203, 211, "33")]
    assert [v for _, v in _numbers(line)] == [6076, 14, 3238, 33]
    # a 3-digit number far from the previous one starts a new cell
    assert [v for _, v in _numbers([_w(10, 20, "393"), _w(45, 57, "272"), _w(59, 71, "246")])] == [393, 272246]


def test_header_columns():
    words = []
    x = 100
    for _ in range(7):
        words += [_w(x, x + 15, "Total"), _w(x + 30, x + 45, "dont"), _w(x + 47, x + 52, "R.")]
        x += 70
    assert len(_columns(words)) == 14
    gft = [_w(200 + 30 * k, 206 + 30 * k, s, y=150) for k, s in enumerate(["G", "F", "T"] * 6)]
    assert len(_column_centres(gft, first_row_y=180)) == 18
    assert _column_centres(gft[:-1], first_row_y=180) is None


@pytest.mark.skipif(not FLUX_PDF.exists(), reason="dgess_flux_pdf not built")
def test_flux_pdf_complete_and_consistent():
    d = pd.read_parquet(FLUX_PDF)
    p = d[d.level == "province"]
    assert sorted(p.annee.unique()) == list(range(2017, 2025))
    assert p.groupby("annee").pcode_old.nunique().eq(45).all()
    assert not d.duplicated(KEY).any()
    c = d[d.classe != "CM2"]
    assert ((c.taux_promotion + c.taux_redoublement + c.taux_abandon - 100).abs() <= 0.3).all()
    assert d[d.classe == "CM2"].taux_promotion.isna().all()
    assert d.source.str.match(r"^CNS5\d\d_.*\.pdf:p\d+$").all()
    assert not d.source.str.contains("NOTE", case=False).any()


@pytest.mark.skipif(not (FLUX_PDF.exists() and FLUX_CSV.exists()), reason="flux tables not built")
def test_flux_pdf_matches_csv_twin():
    a, b = pd.read_parquet(FLUX_PDF), pd.read_parquet(FLUX_CSV)
    assert list(a.columns) == list(b.columns)
    m = a.merge(b, on=KEY, suffixes=("_pdf", "_csv"))
    assert len(m) == len(b)  # every CSV value has a PDF twin
    same = n = 0
    for r in ["taux_redoublement", "taux_promotion", "taux_abandon"]:
        x, y = m[f"{r}_pdf"], m[f"{r}_csv"]
        mask = x.notna() | y.notna()
        n += mask.sum()
        same += (((x - y).abs() < 1e-9) & mask).sum()
    assert same / n >= 0.99


@pytest.mark.skipif(not EFF.exists(), reason="dgess_effectifs not built")
def test_effectifs_add_up():
    d = pd.read_parquet(EFF)
    p = d[d.level == "province"]
    assert set(p.annee.unique()) == set(range(2016, 2025))
    assert p.groupby("annee").pcode_old.nunique().ge(44).all()
    w = d.pivot_table(index=["level", "pcode_old", "annee", "classe"], columns="sexe", values="eleves", aggfunc="first")
    assert (w["G"] + w["F"] == w["T"]).all()
    g = d[d.classe != "ENSEMBLE"].groupby(["level", "pcode_old", "annee", "sexe"]).eleves.sum()
    t = d[d.classe == "ENSEMBLE"].set_index(["level", "pcode_old", "annee", "sexe"]).eleves
    assert (g - t).abs().max() == 0
    assert (d.redoublants <= d.eleves).all()
    nat = d[(d.level == "national") & (d.classe == "ENSEMBLE") & (d.sexe == "T")].set_index("annee").eleves
    prov = p[(p.classe == "ENSEMBLE") & (p.sexe == "T")].groupby("annee").eleves.sum()
    assert (prov.reindex(nat.index) - nat).abs().max() == 0
    st = d[d.enseignants.notna()]
    assert ((st.classe == "ENSEMBLE") & (st.sexe == "T")).all()
    assert st[st.level == "province"].groupby("annee").size().ge(44).all()


@pytest.mark.skipif(not (EFF.exists() and REGION.exists()), reason="tables not built")
def test_effectifs_national_matches_excel():
    d = pd.read_parquet(EFF)
    e = pd.read_parquet(REGION)
    e = e[(e.indicator_id == "effectif_primaire") & (e.region_pcode_old == "BF") & (e.sexe == "T")
          & (e.statut == "ENSEMBLE") & (e.milieu == "ENSEMBLE") & (e.classe == "ENSEMBLE")].set_index("annee").value
    nat = d[(d.level == "national") & (d.classe == "ENSEMBLE") & (d.sexe == "T")].set_index("annee").eleves
    diff = (nat - e).dropna()
    assert (diff.drop(2017, errors="ignore") == 0).all()
    assert abs(diff.get(2017, 0)) <= 41  # known gap, documented in docs/sources/dgess_annuaires.md


@pytest.mark.skipif(not (RECALC.exists() and FLUX_PDF.exists()), reason="tables not built")
def test_published_rates_describe_previous_transition():
    r = pd.read_parquet(RECALC)
    p = pd.read_parquet(FLUX_PDF)
    p = p[p.level == "province"]
    m = p.merge(r, on=["pcode_old", "annee", "classe", "sexe"])
    assert ((m.taux_redoublement - m.taux_redoublement_recalc).abs() <= 0.1).mean() > 0.95
    shifted = p.merge(r.assign(annee=r.annee - 1), on=["pcode_old", "annee", "classe", "sexe"])
    assert ((shifted.taux_redoublement - shifted.taux_redoublement_recalc).abs() <= 0.1).mean() < 0.2
    # clipped published dropout (0) always hides a negative recomputed one
    clip = m[(m.taux_abandon == 0) & m.taux_promotion.notna()]
    assert (clip.taux_abandon_recalc < 0.05).mean() > 0.95
