"""French text of the audio fiches: charter, definition, flagged values, Mooré text without digits."""

import json
import re
from pathlib import Path

import pytest

from pipeline.fiches import generer_fiches as gf
from pipeline.fiches.nombres_moore import francais, moore

AUDIO = Path(__file__).resolve().parents[1] / "data" / "gold" / "audio"
NB = " "


def _row(**kw):
    base = {"level": "province", "pcode": "BFX", "nom": "Exemple", "region": "Essai", "ancienne": "Exemple",
            "annee": 2023, "annee_fermees": 2024, "abandon_t": 5.3, "abandon_f": 4.4, "abandon_g": 6.2,
            "abandon_prev": 4.7, "estime": False, "epm": 48.2, "fermees": 12, "prevision": 7.25}
    return {**base, **kw}


def _fr(**kw):
    return gf.texte(gf.segments(_row(**kw)))


def test_charte_annees_et_espaces():
    t = _fr()
    assert "2023/24" in t and "2024/25" in t
    assert "2023-2024" not in t and "2024-2025" not in t
    assert f"5,3{NB}%" in t and f"filles{NB}:" in t
    assert not re.search(r"\d %|\w :", t)  # never an ordinary space before % or :
    assert "\u2014" not in t and "\u2013" not in t


def test_definition_du_flux():
    t = _fr()
    assert "n'ont pas été retrouvés à l'école l'année suivante" in t
    assert "avant la fin de l'année" not in t


def test_valeurs_signalees():
    t = _fr(abandon_t=0.0)
    assert "donnée non fiable" in t and "0,0" not in t
    t = _fr(abandon_prev=0.0)
    assert "donnée non fiable" in t and "0,0" not in t
    assert "non fiable" in _fr(abandon_t=62.1)


def test_prevision_classe_et_ordre_de_grandeur():
    t = _fr(prevision=7.25)
    assert "Prévision pour 2024/25" in t and "risque modéré" in t and "ordre de grandeur" in t
    assert "risque très élevé" in _fr(prevision=37.5)


def test_estime_et_fermees_comme_le_panneau():
    t = _fr(estime=True, ancienne="Soum")
    assert "estimés" in t and "Soum" in t
    # Latest annual INSD value under its own school year, as on the panel, the fiche and /methode.
    t = _fr(fermees=230, annee_fermees=2024)
    assert "En 2024/25, l'INSD compte 230 écoles primaires fermées" in t and "date non précisée" in t
    assert "dernier relevé disponible avant" not in t and "(2022)" not in t


def test_niveaux():
    assert _fr(level="region", nom="Liptako").startswith("Région Liptako.")
    assert _fr(level="region13", nom="Sahel").startswith("Ancienne région Sahel")


def test_source_de_traduction_sans_chiffre_d_annee():
    for seg in gf.segments(_row(estime=True)):
        src = re.sub(r"\{\w+\}", "", gf.TEMPLATES[seg["t"]]["mt"])
        assert not re.search(r"\d", src), src


def test_oral():
    o = gf.oral(_fr())
    assert "deux-mille-vingt-trois" in o and "cinq virgule trois pour cent" in o
    assert not re.search(r"\d", o)


def test_nombres():
    assert francais(48) == "quarante-huit" and francais(71) == "soixante-et-onze" and francais(80) == "quatre-vingts"
    assert francais(2023) == "deux-mille-vingt-trois"
    assert moore(5) == ("a nu", False)
    assert moore(48) == ("pis-naase la a nii", True)
    assert moore(11)[0] == "piig la a yembre"
    for n in range(1, 2000):
        assert not re.search(r"\d", moore(n)[0])


# The folder can exist without any sheet (e.g. on the CI runner), so skip on the files, not the folder.
@pytest.mark.skipif(not any(AUDIO.glob("*.json")), reason="fiches non générées (data/ hors git)")
def test_fiches_generees():
    fiches = [json.loads(p.read_text(encoding="utf-8")) for p in AUDIO.glob("*.json")]
    assert len(fiches) == 77
    for f in fiches:
        t = f["text_fr"]
        assert not re.search(r"\d{4}-\d{4}", t), f["pcode"]
        assert "avant la fin de l'année" not in t
        assert not re.search(r"(?<!\d)0,0", t), f["pcode"]
        if f.get("text_mos"):
            assert not re.search(r"[\d%]", f["text_mos"]), f["pcode"]
        assert "model" not in f
    files = {p.suffix for p in AUDIO.iterdir()}
    assert files <= {".json", ".mp3"}


def test_pas_de_comparaison_avec_un_taux_presque_nul():
    # Loroum: 0,7 % in 2022/23 just after a 0: flagged on screen, never compared in the summary.
    t = _fr(abandon_prev=0.69)
    assert "non fiable" in t and "0,7" not in t


def test_jamais_de_comparaison_avec_une_annee_signalee_par_l_api():
    # A rate the API flags (a regional rate that includes a flagged province, for example) is never
    # compared, even when it looks plausible.
    t = _fr(abandon_prev=4.7, signalees=[2022])
    assert "non fiable" in t and "4,7" not in t and "plus que" not in t and "moins que" not in t


def test_intervalle_et_prevision_instable():
    t = _fr(prevision=27.9, prevision_bas=6.31, prevision_haut=79.38, instable=True)
    assert f"Intervalle de prévision à 80{NB}%{NB}: de 6,3{NB}% à 79,4{NB}%." in t
    assert "Prévision instable" in t and "ordre de grandeur" in t
    t = _fr(prevision=37.5, prevision_bas=8.7, prevision_haut=100.0, instable=True)
    assert f"de 8,7{NB}% à 100{NB}%, très incertain" in t and "100,0" not in t
    t = _fr(prevision=7.25, prevision_bas=3.0, prevision_haut=12.0)
    assert "Intervalle de prévision" in t and "instable" not in t
    o = gf.oral(_fr(prevision=27.9, prevision_bas=6.31, prevision_haut=79.38, instable=True))
    assert "quatre-vingts pour cent" in o and not re.search(r"\d", o)


def test_loroum_ne_compare_pas_et_cite_la_derniere_valeur():
    t = _fr(abandon_t=34.34, abandon_prev=0.69, signalees=[2020, 2021, 2022], instable=True, prevision=27.89,
            prevision_bas=6.31, prevision_haut=79.38, fermees=230, annee_fermees=2024)
    assert "0,7" not in t and "plus que l'année précédente" not in t
    assert "Prévision instable" in t and "de 6,3" in t and "79,4" in t
    assert "230 écoles" in t and "2024/25" in t and "285" not in t
