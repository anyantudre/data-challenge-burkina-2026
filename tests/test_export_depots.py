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
    extra = tmp_path / "ajout"
    extra.mkdir()
    (extra / "notes.md").write_text(f"Auteur : {word}\n", encoding="utf-8")
    with pytest.raises(ed.DepotError, match=word):
        ed.build("E07", 1, out_root=tmp_path / "depots", extras={"05": [extra]})
    assert not list((tmp_path / "depots" / "v1").glob("*.zip"))


def _zip_names(out, stage):
    (z,) = out.glob(f"E07_{stage}-*.zip")
    with zipfile.ZipFile(z) as zf:
        return [n.split("/")[-1] for n in zf.namelist()], zf.read(f"{zf.namelist()[0].split('/')[0]}/LISEZ-MOI.txt").decode()


@pytest.mark.skipif(not ed.WAREHOUSE.exists(), reason="warehouse not built")
def test_stages_02_04_05_hold_what_they_promise(tmp_path, names):
    a4, a5 = tmp_path / "a4", tmp_path / "a5" / "figures"
    a4.mkdir()
    a5.mkdir(parents=True)
    (a4 / "Analyse exploratoire.ipynb").write_text("{}", encoding="utf-8")
    (a5 / "carte risque.png").write_bytes(b"\x89PNG fake")
    (a5 / ".cache").write_text("x", encoding="utf-8")
    ed.build("E07", 1, out_root=tmp_path / "d", extras={"04": [a4], "05": [a5.parent]})
    out = tmp_path / "d" / "v1"
    n02, _ = _zip_names(out, "02")
    assert not any("forecast" in n or "prevision" in n for n in n02)
    n04, r04 = _zip_names(out, "04")
    assert any(n.endswith(".py") and "code-modele-entrainement" in n for n in n04)
    assert "E07_04-analyse_D1_scientist_analyse-exploratoire_v1.ipynb" in n04
    if (ed.GOLD / "modele_evaluation.json").exists():
        assert "E07_04-analyse_D1_scientist_modele-evaluation_v1.json" in n04
    assert "à venir" not in r04
    n05, r05 = _zip_names(out, "05")
    assert any("classement-previsions-provinces" in n for n in n05)
    assert any("classement-observe-provinces" in n for n in n05)
    assert "E07_05-interpretation_D1_analyst_agregats-regions_v1.csv" in n05
    assert "E07_05-interpretation_D1_scientist_figures-carte-risque_v1.png" in n05
    assert not any("cache" in n for n in n05)
    assert "à venir" not in r05 and "rang_probable_bas" in r05
    rows = list(csv.DictReader((out / "MANIFESTE_DEPOT.csv").open(encoding="utf-8"), delimiter=";"))
    assert any(r["fichier"].endswith("figures-carte-risque_v1.png") for r in rows)


@pytest.mark.skipif(not ed.WAREHOUSE.exists(), reason="warehouse not built")
def test_forecast_ranking_follows_the_api(tmp_path):
    t = ed.interpretation_tables(ed.WAREHOUSE, ed.GOLD)
    fc = t["previsions"]
    assert len(fc) == 47 and fc.rang.min() == 1
    assert (fc.rang_probable_bas <= fc.rang).all() and (fc.rang <= fc.rang_probable_haut).all()
    # same displayed value, same rank
    for _, g in fc.groupby("taux_affiche"):
        assert g.rang.nunique() == 1
    obs = t["observe"]
    assert obs[obs.signalee].rang.isna().all() and obs[~obs.signalee].rang.notna().all()
    assert set(t["regions"].niveau) == {"region 2025", "ancienne region"}


def test_missing_extra_folder_is_refused(tmp_path, names):
    with pytest.raises(ed.DepotError, match="introuvable"):
        ed.build("E07", 1, out_root=tmp_path, extras={"04": [tmp_path / "absent"]})
    with pytest.raises(ed.DepotError, match="04, 05"):
        ed.build("E07", 1, out_root=tmp_path, extras={"03": [tmp_path]})


def test_bronze_manifest_without_bronze_folder(tmp_path, monkeypatch):
    monkeypatch.setattr(ed, "BRONZE", tmp_path / "bronze")
    monkeypatch.setattr(ed, "RAW", tmp_path / "raw")
    monkeypatch.setattr(ed, "PACK", tmp_path / "raw" / "pack")
    monkeypatch.setattr(ed, "PACK_MANIFEST", tmp_path / "raw" / "pack" / "m.csv")
    man = ed.bronze_manifest()
    assert len(man) == 0 and {"source", "sha256", "origine"} <= set(man.columns)


def test_rank_ranges_are_seeded_and_contain_the_displayed_rank():
    items = [{"pcode": f"P{i}", "value": v, "lo": v / 3, "hi": v * 2, "group": None}
             for i, v in enumerate([30.0, 27.25, 27.3, 9.5, 5.0])]
    res = {"echelle": "log1p", "probs": [0, 0.1, 0.5, 0.9, 1], "quantiles": [-2, -1.37, 0.07, 1.02, 2.8]}
    from api.main import _round1

    a = ed.rank_ranges(items, res, _round1, draws=300, seed=7)
    assert a == ed.rank_ranges(items, res, _round1, draws=300, seed=7)
    assert a["P1"][0] <= 2 <= a["P1"][1] and a["P2"][0] <= 2 <= a["P2"][1]
    # first values of the generator of the atlas (mulberry32, seed 1)
    r = ed._mulberry32(1)
    assert [round(r(), 6) for _ in range(3)] == [0.627074, 0.002736, 0.527447]


@pytest.mark.skipif(not (SILVER / "journal_nettoyage.csv").exists(), reason="silver not built")
def test_quality_report_has_the_required_checks():
    import duckdb

    with duckdb.connect(str(ed.WAREHOUSE), read_only=True) as con:
        q = ed.quality_report(con, SILVER)
    for check in ("nombre de lignes", "complétude 45 provinces", "P + R + A = 100", "G + F = T",
                  "somme des 13 régions = national", "notes cachées retirées"):
        assert check in set(q.controle)
