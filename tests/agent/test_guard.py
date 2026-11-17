"""Number guard, citations and French typography."""

from __future__ import annotations

from conftest import FakeChain, chat, use_chain

from api.agent import guard as G
from api.agent import schemas as S


def test_french_numbers_are_read_and_years_left_aside():
    got = [(raw, v, d) for raw, v, d in G.numbers_in(
        "Loroum\u00a0: 27,9\u00a0% en 2024/25, 2e sur 47 provinces, 4\u00a0700 enfants, CP1, en 2023.")]
    assert got == [("27,9", 27.9, 1), ("47", 47.0, 0), ("4\u00a0700", 4700.0, 0)]


def test_a_four_digit_number_is_a_year_only_when_announced_or_given():
    nums = lambda t, allowed=None: [v for _, v, _ in G.numbers_in(t, allowed=allowed)]  # noqa: E731
    # year words: en, année(s), depuis, de ... à ...
    assert nums("en 2023, l'année 2022, depuis 2019, de 2018 à 2021") == []
    # a count that looks like a year is read as a number
    assert nums("2024 enfants déplacés") == [2024.0]
    assert nums("soit 1950 élèves") == [1950.0]
    # unless the tools gave that very number
    assert nums("2024 enfants déplacés", allowed={2024.0}) == []
    # outside 1900-2099, always a number
    assert nums("en 2150") == [2150.0]
    allowed = G.allowed_numbers({"valeur": 12.3})
    assert G.unverified("12,3 % en 2023 et 2024 enfants", allowed) == ["2024"]
    assert G.unverified("12,3 % de 2018 à 2022", allowed) == []


def test_a_fake_number_is_detected_and_rounding_is_tolerated():
    allowed = G.allowed_numbers({"valeur": 27.89, "bas": 6.31, "rang": 2, "liste": [1, 2, 3]}, ["seuil 10 %"])
    assert G.unverified("27,9\u00a0% ; de 6,3 ; 2e ; 3 unités ; seuil de 10\u00a0%", allowed) == []
    assert G.unverified("27,9\u00a0% mais 31,4\u00a0% ailleurs", allowed) == ["31,4"]
    assert G.unverified("28\u00a0%", allowed) == []  # 27.89 rounded to the unit
    assert G.unverified("27,8\u00a0%", allowed) == ["27,8"]


def test_shares_count_as_percentages():
    assert G.unverified("couverture de 83,3\u00a0%", G.allowed_numbers({"c": 0.8333})) == []


def test_citations_come_from_tool_sources():
    cites = G.citations(["fct_indicator:abandon_primaire", "dim_unit", "modele_evaluation.json", "doc:x"],
                        {"x": S.Citation(id="doc:x", title="Méthode, x", href="/methode#x")},
                        {"abandon_primaire": "Taux d'abandon"}, flagged=True)
    assert [c.id for c in cites] == ["donnees:abandon_primaire", "methode:decoupage", "methode:modele", "doc:x",
                                     "methode:ecretage"]


def test_typography():
    t = G.typo_fr("Taux de 27,9 % : « élevé » ; voir https://exemple.org \u2014 fin!")
    assert t == "Taux de 27,9\u00a0%\u00a0: «\u00a0élevé\u00a0»\u00a0; voir https://exemple.org, fin\u00a0!"
    assert "\u2014" not in t and "\u2013" not in G.typo_fr("a \u2013 b")
    assert G.typo_fr("Karo\u2011Peli") == "Karo-Peli"


def test_the_loop_retries_once_then_marks_unverified(client):
    chain = FakeChain([
        {"tools": [("unit_profile", {"pcode": "BF9101", "inds": ["abandon_primaire"]})]},
        {"text": "Nabri\u00a0: prévision de 24,6\u00a0% en 2024/25, contre 99,9\u00a0% ailleurs."},
        {"text": "Nabri\u00a0: prévision de 24,6\u00a0% en 2024/25, et 77,7\u00a0% encore."},
    ])
    use_chain(chain)
    _, evs = chat(client, "Profil de Nabri")
    checks = [e for e in evs if e["event"] == "check"]
    assert checks[0] == {"event": "check", "status": "retry", "unverified": ["99,9"]}
    assert checks[-1] == {"event": "check", "status": "unverified", "unverified": ["77,7"]}
    text = "".join(e["text"] for e in evs if e["event"] == "delta")
    assert "99,9" not in text and "77,7" in text
    assert evs[-1] == {"event": "done", "reason": "end"}


def test_a_verified_answer_passes_without_retry(client):
    chain = FakeChain([
        {"tools": [("forecast", {"pcodes": ["BF9101"]})]},
        {"text": "Nabri : 24,6 % prévu en 2024/25 (intervalle de 12,1 à 40,2 %), rang 1 sur 6."},
    ])
    use_chain(chain)
    _, evs = chat(client, "Prévision pour Nabri ?")
    assert [e for e in evs if e["event"] == "check"] == [{"event": "check", "status": "ok", "unverified": []}]
    cites = next(e for e in evs if e["event"] == "citations")["citations"]
    assert {"donnees:abandon_primaire", "methode:modele"} <= {c["id"] for c in cites}
    assert len(chain.calls) == 2


def _checks(evs):
    return [e for e in evs if e["event"] == "check"]


def test_the_level_of_the_interval_is_never_unverified(client):
    chain = FakeChain([
        {"tools": [("unit_profile", {"pcode": "BF9101", "inds": ["abandon_primaire"]})]},
        {"text": "Nabri : 24,6 % prévu en 2024/25, intervalle de prévision à 80 % entre 12,1 et 40,2 %."},
    ])
    use_chain(chain)
    _, evs = chat(client, "Prévision pour Nabri ?")
    assert _checks(evs) == [{"event": "check", "status": "ok", "unverified": []}]
    assert len(chain.calls) == 2  # no new attempt


def test_80_outside_the_interval_is_still_checked(client):
    chain = FakeChain([
        {"tools": [("unit_profile", {"pcode": "BF9101", "inds": ["abandon_primaire"]})]},
        {"text": "Nabri : 24,6 % prévu en 2024/25, et 80 écoles fermées."},
        {"text": "Nabri : 24,6 % prévu en 2024/25, et 80 écoles fermées."},
    ])
    use_chain(chain)
    _, evs = chat(client, "Prévision pour Nabri ?")
    assert _checks(evs)[-1]["unverified"] == ["80"]


def test_the_threshold_of_the_question_is_right_where_the_answer_speaks_of_it(client):
    chain = FakeChain([
        {"tools": [("rank_units", {"ind": "abandon_primaire", "n": 6, "year": 2023})]},
        {"text": "En 2023/24, 2 provinces dépassent 12 % d'abandon : Nabri (18,3 %) et Soubri (19,0 %)."},
    ])
    use_chain(chain)
    _, evs = chat(client, "Combien de provinces dépassent 12 % d'abandon en 2023/24 ?")
    assert _checks(evs) == [{"event": "check", "status": "ok", "unverified": []}]


def test_a_number_of_the_question_proves_nothing_elsewhere(client):
    chain = FakeChain([
        {"tools": [("rank_units", {"ind": "abandon_primaire", "n": 6, "year": 2023})]},
        {"text": "En 2023/24, Nabri a 18,3 % et Tolga 12 %."},
        {"text": "En 2023/24, Nabri a 18,3 % et Tolga 12 %."},
    ])
    use_chain(chain)
    _, evs = chat(client, "Combien de provinces dépassent 12 % d'abandon en 2023/24 ?")
    assert _checks(evs)[-1]["unverified"] == ["12"]


def test_the_threshold_of_a_filter_is_right_in_a_threshold_sentence(client):
    chain = FakeChain([
        {"tools": [("screen_units", {"filtre": {"criteres": [
            {"indicateur": "abandon_primaire", "op": ">=", "seuil": 15, "annee": 2023}]}})]},
        {"text": "Avec un seuil de 15 % en 2023/24, 2 provinces sont retenues : Nabri et Soubri."},
    ])
    use_chain(chain)
    _, evs = chat(client, "Quelles provinces ont un fort abandon en 2023/24 ?")
    assert _checks(evs)[-1]["unverified"] == []
