"""Checks on the challenge-platform deposit generator (pipeline/export_depots.py)."""

import csv
import zipfile

import pytest

from pipeline import export_depots as ed
from pipeline.common import clean, empreintes
from pipeline.common.bronze import SILVER

GOOD = [
    "E07_02-nettoyage_D1_engineer_effectifs-primaire-propres_v2.csv",
    "EXX_01-collecte_D1_engineer-architect_sources-et-manifeste_v1.zip",
    "E07_05-interpretation_D1_analyst-scientist_risque-et-interpretation_v12.zip",
]
BAD = [
    "E07_02-nettoyage_D1_engineer_effectifs primaire_v2.csv",   # space
    "E07_02-nettoyage_D1_engineer_effectifs-propres_v2.csv".replace("propres", "proprés"),  # accent
    "E07_02-nettoyage_D1_ingenieur_effectifs_v2.csv",            # unknown role
    "E07_06-rapport_D1_engineer_effectifs_v2.csv",               # unknown stage
    "E07_02-nettoyage_D1_engineer_effectifs.csv",                # no version
    "E07_02-nettoyage_D1_engineer_Effectifs_v2.csv",             # upper case description
]


@pytest.mark.parametrize("name", GOOD)
def test_naming_accepts_convention(name):
    assert ed.NAME_RE.match(name)
    assert ed.validate_names([name]) == []


@pytest.mark.parametrize("name", BAD)
def test_naming_rejects_violations(name):
    assert ed.validate_names([name])


def test_file_name_is_built_by_the_convention():
    st = ed.Stage("02", "nettoyage", "engineer", "x")
    n = ed.file_name("E07", st, "engineer", "Effectifs primaire propres", 2, "CSV")
    assert n == "E07_02-nettoyage_D1_engineer_effectifs-primaire-propres_v2.csv"
    assert ed.NAME_RE.match(n)


@pytest.fixture
def names(monkeypatch):
    # invented words: the real list is never written in the repository (DEPOT_MOTS_INTERDITS)
    monkeypatch.setenv(ed.FORBIDDEN_VAR, "Zorglub, Quidam Martin,Equipe-Fictive")
    return ed.forbidden_words()


@pytest.fixture
def fake_note(monkeypatch):
    # a neutral phrase registered as a note opening, in place of the real wording
    fake = clean.empreintes("lorem ipsum dolor")
    # The fingerprints live in pipeline.common.empreintes (re-exported by clean).
    for mod in (clean, empreintes):
        monkeypatch.setattr(mod, "NOTE_START", empreintes.NOTE_START | fake)
        monkeypatch.setattr(mod, "MARKERS", empreintes.MARKERS | fake)
    return "Lorem ipsum dolor"


def test_forbidden_words_come_from_the_environment(tmp_path, monkeypatch):
    monkeypatch.setenv(ed.FORBIDDEN_VAR, " a , b ,,")
    assert ed.forbidden_words() == ("a", "b")
    monkeypatch.setenv(ed.FORBIDDEN_VAR, "")
    assert ed.forbidden_words() == ()
    with pytest.raises(ed.DepotError, match=ed.FORBIDDEN_VAR):
        ed.build("E07", 1, out_root=tmp_path)
    assert not list(tmp_path.rglob("*.zip"))


def test_forbidden_scan(tmp_path, names, fake_note):
    assert names == ("Zorglub", "Quidam Martin", "Equipe-Fictive")
    assert ed.find_forbidden("taux d'abandon par province".encode()) == []
    for word in names:
        assert word in ed.find_forbidden(f"x {word.lower()} y".encode("utf-8"))
    assert ed.MARKER_HIT in ed.find_forbidden(f"x {fake_note.upper()} y".encode("utf-8"))
    # names hidden inside an office file (a zip of XML parts) are found too
    p = tmp_path / "f.xlsx"
    with zipfile.ZipFile(p, "w") as z:
        z.writestr("docProps/core.xml", f"<creator>{names[1].lower()}</creator>")
    assert ed.scan_path(p)


def test_journal_redaction(tmp_path, names, fake_note):
    src = tmp_path / "j.csv"
    with src.open("w", encoding="utf-8", newline="") as f:
        w = csv.writer(f)
        w.writerow(["horodatage", "source", "localisation", "valeur_lue", "valeur_retenue", "regle"])
        w.writerow(["t", "s", "Feuil1!F2", f"2018-2019\n{fake_note} (xx): blah", "2018-2019", "r"])
    out = tmp_path / "o.csv"
    assert ed.redacted_journal(src, out) == 1
    assert ed.find_forbidden(out.read_bytes()) == []
    assert "2018-2019" in out.read_text(encoding="utf-8")


def test_bad_team_code_is_refused(tmp_path):
    with pytest.raises(ed.DepotError):
        ed.build("e 07", 1, out_root=tmp_path)


@pytest.mark.skipif(not ed.WAREHOUSE.exists(), reason="warehouse not built")
def test_build_on_tmp_dir(tmp_path, names):
    summary = ed.build("E07", 1, out_root=tmp_path)
    out = tmp_path / "v1"
    zips = sorted(out.glob("*.zip"))
    assert 1 <= len(zips) <= ed.MAX_ZIPS == 5
    assert zips[0].name.startswith("E07_01-collecte")
    for z in zips:
        assert ed.NAME_RE.match(z.name)
        assert z.stat().st_size <= ed.MAX_BYTES
        with zipfile.ZipFile(z) as zf:
            names = zf.namelist()
            folder = names[0].split("/")[0]
            assert any(n.endswith("/LISEZ-MOI.txt") for n in names)
            for n in names:
                assert n.split("/")[0] == folder
                assert ed.validate_names([n.split("/")[-1]]) == []
                assert ed.find_forbidden(zf.read(n)) == []
            # raw files of the organisers are never re-shipped
            assert not any(n.lower().endswith((".xlsx", ".pdf")) for n in names)
    manifest = out / "MANIFESTE_DEPOT.csv"
    rows = list(csv.DictReader(manifest.open(encoding="utf-8"), delimiter=";"))
    assert {r["zip"] for r in rows} == {z.name for z in zips}
    assert all(len(r["sha256"]) == 64 for r in rows)
    assert len(summary["zips"]) == len(zips)


@pytest.mark.skipif(not ed.WAREHOUSE.exists(), reason="warehouse not built")
def test_build_fails_loudly_on_forbidden_string(tmp_path, names):
    word = names[0]
    analysis = tmp_path / "analysis"
    analysis.mkdir()
    (analysis / "notes.md").write_text(f"Auteur : {word}\n", encoding="utf-8")
    with pytest.raises(ed.DepotError, match=word):
        ed.build("E07", 1, out_root=tmp_path / "depots", analysis=analysis)
    assert not list((tmp_path / "depots" / "v1").glob("*.zip"))


@pytest.mark.skipif(not (SILVER / "journal_nettoyage.csv").exists(), reason="silver not built")
def test_quality_report_has_the_required_checks():
    import duckdb

    with duckdb.connect(str(ed.WAREHOUSE), read_only=True) as con:
        q = ed.quality_report(con, SILVER)
    for check in ("nombre de lignes", "complétude 45 provinces", "P + R + A = 100", "G + F = T",
                  "somme des 13 régions = national", "notes cachées retirées"):
        assert check in set(q.controle)
