"""Interface strings: long values translated sentence by sentence, with the same checks."""

from pipeline.moore.traduire_ui import phrases, traduire_espace


class Faux:
    """Stand-in translator: drops French accents, so a sentence passes the checks unless it keeps
    a French letter on purpose (« à »)."""

    def __init__(self):
        self.appels: list[list[str]] = []

    def traduire(self, textes):
        self.appels.append(list(textes))
        return [t.replace("é", "e").replace("è", "e") for t in textes]


GL = {"termes": {"province": {"mos": "porvẽnsã"}}, "ne_pas_traduire": ["*.unite"], "longueur_max": 40}


def test_split_on_sentence_ends_only():
    assert phrases("Une mesure ; 11 provinces. Écart de 1,5 % au plus. {n} zones.") == [
        "Une mesure ; 11 provinces.", "Écart de 1,5 % au plus.", "{n} zones."]
    assert phrases("Valeur n.d. connue") == ["Valeur n.d. connue"]


def test_long_value_is_translated_sentence_by_sentence():
    tr = Faux()
    fr = {"long": "Première phrase assez longue ici. Deuxième phrase avec {n} zones.", "x.unite": "élèves"}
    mos, rapport = traduire_espace(tr, fr, GL)
    assert mos == {"long": "Premiere phrase assez longue ici. Deuxieme phrase avec {n} zones."}
    assert rapport["long"].startswith("traduite phrase par phrase")
    assert rapport["x.unite"] == "francais : exclue"
    assert all(len(t) < 40 for appel in tr.appels for t in appel)


def test_a_rejected_sentence_keeps_the_whole_value_in_french():
    mos, rapport = traduire_espace(Faux(), {"k": "Une phrase correcte et longue. Puis une phrase à rejeter ici."}, GL)
    assert mos == {}
    assert rapport["k"].startswith("francais : phrase rejetee 1/2")


def test_glossary_applies_to_a_whole_sentence():
    mos, _ = traduire_espace(Faux(), {"k": "Une phrase assez longue pour couper. Province."}, GL)
    assert mos["k"].endswith("Porvẽnsã")
