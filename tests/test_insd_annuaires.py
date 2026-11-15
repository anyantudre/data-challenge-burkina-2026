"""Checks on the INSD yearbook education extract. Data tests skip when silver is not built."""

import pandas as pd
import pytest

from pipeline.common.bronze import SILVER
from pipeline.ingest.insd_annuaires import (
    URLS,
    _assign,
    _merge_numbers,
    Col,
    classify_title,
    norm,
    parse_year,
    sum_check,
)

COMMUNE = SILVER / "insd_education_commune.parquet"
PROVINCE = SILVER / "insd_education_province.parquet"
RATES = ("tba_", "tbs_", "taux_")


def test_thirteen_regions():
    assert len(URLS) == 13
    assert all(u.startswith("https://www.insd.bf/") and u.endswith(".pdf") for u in URLS.values())


def test_norm():
    assert norm("Dédougou") == norm("DEDOUGOU") == "dedougou"
    assert norm("Karangasso-Vigué") == "karangasso vigue"


@pytest.mark.parametrize("tok,expected", [
    ("2014/2015", ("school", 2014)), ("14/15", ("school", 2014)), ("14-15", ("school", 2014)),
    ("2015", ("single", 2015)), ("2014/2016", None), ("abc", None),
])
def test_parse_year(tok, expected):
    assert parse_year(tok) == expected


@pytest.mark.parametrize("title,expected", [
    ("Tableau 02.04.012 : Effectifs des élèves du primaire par commune et par sexe", "effectif_primaire"),
    ("Tableau 02.04.013 : Effectifs des enseignants du primaire par commune et par sexe", "enseignants_primaire"),
    ("Tableau 02.04.017 : Taux d\u2019achèvement au primaire par province et par sexe (en %)", "taux_achevement_primaire"),
    ("Tableau 02.04.015 : Taux brut d'admission au CP1 par province et par sexe (en %)", "tba_primaire"),
    ("Tableau 02.04.018 : Effectifs des élèves présentés au Certificat d\u2019études primaires (CEP)", "presentes_cep"),
    ("Tableau 02.04.023 : Effectifs des élèves du post-primaire de l\u2019enseignement général par commune",
     "effectif_post_primaire"),
    ("Tableau 02.04.20: Nombre d'établissements du primaire fermés pour insécurité par commune",
     "ecoles_fermees_primaire"),
    ("Tableau 02.04.007 : Taux de préscolarisation par province et par sexe", None),
    ("Tableau 02.04.009 : Nombre de salles de classe du primaire par commune et par statut", None),
])
def test_classify_title(title, expected):
    got = classify_title(title)
    assert (got[0] if got else None) == expected


def _w(text, x0, x1):
    return {"text": text, "x0": x0, "x1": x1, "top": 0}


def test_thousands_merge_and_columns():
    cols = [Col(171.9, 219.0, "2014/2015", "school", 2014), Col(251.3, 298.5, "2015/2016", "school", 2015),
            Col(330.7, 377.8, "2016/2017", "school", 2016)]
    vals = _merge_numbers([_w("3", 195.4, 200.9), _w("186", 203.7, 220.4), _w("5", 293.0, 298.6)])
    assert [v["text"] for v in vals] == ["3186", "5"]
    assert _assign(vals, cols) == {0: "3186", 1: "5"}  # missing third cell stays missing
    # two numbers under one column: refuse the line
    assert _assign([_w("12", 200, 210), _w("13", 212, 219)], cols) is None


@pytest.fixture(scope="module")
def com():
    if not COMMUNE.exists():
        pytest.skip("silver not built")
    return pd.read_parquet(COMMUNE)


@pytest.fixture(scope="module")
def prov():
    if not PROVINCE.exists():
        pytest.skip("silver not built")
    return pd.read_parquet(PROVINCE)


def test_schema(com, prov):
    for col in ["region_old", "province_old", "commune_name_raw", "commune_pcode", "year", "indicator",
                "sex", "value", "source_file", "page"]:
        assert col in com.columns
    for col in ["region_old", "province_old", "province_pcode_old", "year", "indicator", "sex", "value"]:
        assert col in prov.columns
    assert set(com.sex) <= {"F", "M", "T"} and set(prov.sex) <= {"F", "M", "T"}
    assert com.region_old.nunique() <= 13


def test_values_in_range(com, prov):
    for df in (com, prov):
        assert (df.value >= 0).all()
        rates = df[df.indicator.str.startswith(RATES)]
        assert rates.value.between(0, 200).all()
        counts = df[~df.indicator.str.startswith(RATES)]
        assert (counts.value == counts.value.round()).all()


def test_years_plausible(com, prov):
    for df in (com, prov):
        assert df.year.between(2010, 2025).all()


def test_unique_keys(com, prov):
    assert not com.duplicated(["region_old", "province_old", "commune_name_raw", "indicator", "sex", "year"]).any()
    assert not prov.duplicated(["region_old", "province_old", "indicator", "sex", "year"]).any()


def test_province_codes(prov):
    assert prov.province_pcode_old.notna().all()
    assert prov.province_pcode_old.nunique() <= 45


def test_match_rate(com):
    names = com.drop_duplicates(["region_old", "commune_name_raw"])
    assert names.commune_pcode.notna().mean() >= 0.95
    assert com.commune_pcode.nunique() >= 340  # 351 communes in the crosswalk


def test_commune_sum_matches_province(com, prov):
    com = com.assign(kind="count")
    prov = prov.assign(kind="count")
    enrol = ["effectif_primaire", "enseignants_primaire"]
    c = com[com.indicator.isin(enrol) & com.commune_pcode.notna()]
    p = prov[prov.indicator.isin(enrol)]
    check = sum_check(c, p)
    if check.empty:
        pytest.skip("no overlapping commune / province figures")
    # The yearbooks' own province totals often disagree with their communes (Houet totals
    # without Bobo-Dioulasso in some years, Sissili teachers...). Measured on the 2024 run:
    # 76 % (pupils) and 81 % (teachers) agree within 2 %. A parsing regression drops this fast.
    assert check.ok.mean() >= 0.7
