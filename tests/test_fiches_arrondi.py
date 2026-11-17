"""One rounding for the audio fiches, the API and the site; versioned audio URLs."""

import os
import re
from decimal import ROUND_HALF_UP, Decimal

import pytest

from api import main
from pipeline.fiches import generer_fiches as gf

NB = " "
# Values whose binary form sits just below or on a half: f"{v:.1f}" and round() go down on them.
VALEURS = [5.05, 9.95, 12.25, 4.99, 18.5, 34.5, 18.45, 0.05, 4.95, 19.95, 99.95, 7.25, 10.0, 0.0]
CLASSE = {"faible": "faible", "modere": "modéré", "eleve": "élevé", "tres_eleve": "très élevé"}


@pytest.mark.parametrize("v", VALEURS)
def test_pct_affiche_le_chiffre_de_l_api(v):
    assert gf.pct(v) == f"{main._round1(v):.1f}".replace(".", ",") + NB + "%"


@pytest.mark.parametrize("v", VALEURS)
def test_risque_classe_comme_l_api(v):
    assert CLASSE[gf.risque(v)] == main._risk("abandon_primaire", v, "forecast")


@pytest.mark.parametrize("v", VALEURS)
def test_par_cent_arrondit_le_chiffre_affiche(v):
    shown = Decimal(repr(main._round1(v)))
    assert gf.par_cent(v) == max(1, int(shown.quantize(Decimal("1"), rounding=ROUND_HALF_UP)))


def test_cas_signales():
    assert gf.pct(9.95) == f"10,0{NB}%" and gf.risque(9.95) == "eleve"  # BF5404
    assert gf.pct(4.99) == f"5,0{NB}%" and gf.risque(4.99) == "modere"  # BF6102
    assert gf.pct(5.05) == f"5,1{NB}%" and gf.pct(12.25) == f"12,3{NB}%"
    assert gf.par_cent(18.5) == 19 and gf.par_cent(18.45) == 19 and gf.par_cent(0.2) == 1


def _row(**kw):
    base = {"level": "province", "pcode": "BFX", "nom": "Exemple", "region": "Essai", "ancienne": "Exemple",
            "annee": 2023, "annee_fermees": 2024, "abandon_t": 5.3, "abandon_f": 4.4, "abandon_g": 6.2,
            "abandon_prev": 4.7, "estime": False, "epm": 48.2, "fermees": 12, "prevision": 9.95}
    return {**base, **kw}


def test_prevision_et_encadrement_arrondis_au_demi_superieur():
    segs = gf.segments(_row(epm=34.5))
    assert any(s["t"] == "prevision_eleve" for s in segs)
    enc = next(s for s in segs if s["t"] == "encadrement")
    assert enc["p"]["N"] == 35
    assert "en moyenne 35 élèves" in gf.texte(segs)


@pytest.mark.parametrize("n", [0, 0.0, None])
def test_aucune_ecole_fermee_n_est_pas_dite(n):
    segs = gf.segments(_row(fermees=n))
    assert all(s["t"] != "fermees" for s in segs)
    assert "fermées" not in gf.texte(segs)


def test_url_audio_versionnee(tmp_path, monkeypatch):
    monkeypatch.setattr(main, "AUDIO_DIR", tmp_path)
    assert main._audio_url("BF9101.mp3") is None
    f = tmp_path / "BF9101.mp3"
    f.write_bytes(b"ID3 ancienne voix")
    first = main._audio_url("BF9101.mp3")
    assert re.fullmatch(r"/audio/BF9101\.mp3\?v=[0-9a-f]{12}", first)
    assert main._audio_url("BF9101.mp3") == first  # stable while the file is unchanged
    f.write_bytes(b"ID3 nouvelle voix, regeneree")
    st = f.stat()
    os.utime(f, ns=(st.st_atime_ns, st.st_mtime_ns + 1_000_000_000))
    assert main._audio_url("BF9101.mp3") != first
