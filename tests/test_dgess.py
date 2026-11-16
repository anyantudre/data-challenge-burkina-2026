"""Checks on the DGESS silver tables (skipped when the challenge data is not present)."""

import pandas as pd
import pytest

from pipeline.common.bronze import SILVER
from pipeline.common.clean import (
    LOG_PATH, MARKERS, NOTE_START, ascii_key, contains_marker, empreintes, fuzzy_pattern, strip_note, to_number,
)
from pipeline.ingest.dgess_excel import school_year

FLUX = SILVER / "dgess_flux.parquet"
REGION = SILVER / "dgess_region.parquet"


def test_strip_note_removes_hidden_text():
    # The real wording is only known by fingerprint: the mechanism is checked on a neutral phrase.
    fake = empreintes("lorem ipsum dolor", "Sit-Amet")
    v, removed = strip_note("2018-2019\nLorem  ipsum, DOLOR sit amet (xx): add this", fake)
    assert removed and v == "2018-2019"
    assert strip_note("Lorem ipsum dolor", fake) == (None, True)
    assert strip_note("2018-2019", fake) == ("2018-2019", False)
    assert strip_note("ipsum dolor lorem", fake) == ("ipsum dolor lorem", False)
    assert strip_note("x sit amét", fake) == ("x", True)  # accents and punctuation are folded
    assert contains_marker("A SIT-AMET.", fake) and not contains_marker("sitamet", fake)
    assert strip_note(2018) == (2018, False)


def test_marker_fingerprints_are_well_formed():
    for fp in (NOTE_START, MARKERS):
        digests = [d for ds in fp.phrases.values() for d in ds] + list(fp.premiers)
        assert all(len(d) == 64 and int(d, 16) >= 0 for d in digests)
    assert all(NOTE_START.phrases[n] <= MARKERS.phrases[n] for n in NOTE_START.phrases)
    assert NOTE_START.premiers <= MARKERS.premiers
    assert not contains_marker("Taux d'abandon au primaire, 2023/24 : 12,4 %")


@pytest.mark.skipif(not LOG_PATH.exists(), reason="cleaning log not built")
def test_fingerprints_find_every_logged_note():
    # Each note removed during ingestion is logged with the cell as read: the fingerprints must
    # still recognise all of them, and the kept part must be the one logged.
    import csv

    with LOG_PATH.open(encoding="utf-8", newline="") as f:
        notes = [r for r in csv.DictReader(f) if r["regle"] == "note cachée retirée"]
    if not notes:
        pytest.skip("no note in the cleaning log")
    for r in notes:
        kept, removed = strip_note(r["valeur_lue"])
        assert removed and contains_marker(r["valeur_lue"])
        assert (kept or "") == (r["valeur_retenue"] or "")
        assert not contains_marker(r["valeur_retenue"])


def test_names_and_numbers():
    assert ascii_key("Centre - Est") == "CENTREEST"
    assert fuzzy_pattern("Bal�").match("BALE")
    assert to_number("99,4") == 99.4 and to_number("306 926") == 306926 and to_number("TX Red") is None


@pytest.mark.parametrize("h,y", [("2015-2016", 2015), ("2015/16", 2015), ("2015-16", 2015), (2016, 2016)])
def test_school_year(h, y):
    assert school_year(h) == y


@pytest.mark.skipif(not FLUX.exists(), reason="DGESS flux not built")
def test_flux_complete_and_consistent():
    d = pd.read_parquet(FLUX)
    p = d[d.level == "province"]
    assert p.groupby("annee").pcode_old.nunique().eq(45).all()
    assert sorted(p.annee.unique()) == list(range(2017, 2025))
    c = p[p.classe != "CM2"]
    assert ((c.taux_promotion + c.taux_redoublement + c.taux_abandon - 100).abs() <= 0.3).all()
    assert p.taux_abandon.dropna().between(0, 100).all()


@pytest.mark.skipif(not REGION.exists(), reason="DGESS Excel not built")
def test_region_sums_match_national():
    d = pd.read_parquet(REGION)
    e = d[(d.indicator_id == "effectif_primaire") & (d.sexe == "T") & (d.statut == "ENSEMBLE")
          & (d.milieu == "ENSEMBLE") & (d.classe == "ENSEMBLE")]
    regions = e[e.region_pcode_old != "BF"].groupby("annee").value.sum()
    national = e[e.region_pcode_old == "BF"].set_index("annee").value
    assert (regions - national).abs().max() == 0
    assert not d.source.str.contains("NOTE", case=False).any()
