"""Unreadable model answers: detected after polish, replaced by the guided answer with a notice.

The five good answers are real answers of a free model to questions on the atlas, with the unit
names and figures replaced by the fictitious ones of the test warehouse (conftest); their shape
(apostrophes, « », percentages, school years, paragraphs, Markdown emphasis) is kept as written.
"""

from __future__ import annotations

import pytest
from conftest import FakeChain, chat, parse_sse, use_chain

from api.agent import guard as G
from api.agent.loop import UNUSABLE_PREFIX

# Shown whole in the site after a free model (mode « auto ») had run the tools correctly.
EXACT = '["BF5401libelle"> province prioritaire.'

GOOD = [
    # Priority in a region (forecast, interval, model errors), in paragraphs.
    "Pour la région Sudia en 2024/25, la province de Kiemdo est à prioriser en premier\u00a0: le taux "
    "d’abandon prévu est de 9,8\u00a0%, classe «\u00a0modéré\u00a0», et la prévision est large, entre "
    "5,0 et 18,0\u00a0%. \n\nWassa (6,3\u00a0%, classe «\u00a0modéré\u00a0») suit dans l’ordre de "
    "priorité. \n\nLe modèle montre une erreur moyenne de 3,2 points sur l’année de test et de 9,5 "
    "points sur les années de contrôle.",
    # Profile with counts, a variation in points and thousands.
    "Nabri (région de Nordia, ancienne région Vieille Nordia) affiche un taux d'abandon au primaire de "
    "18,3\u00a0% en 2023/24, en hausse de 2,3 points par rapport à 2022/23. Le taux d'achèvement du primaire "
    "y est de 59,5\u00a0% en 2023/24. Le taux d'abandon est prévu 2024/25 à 24,6\u00a0%, avec un intervalle "
    "de prévision à 80\u00a0% de 12,1 à 40,2\u00a0%\u00a0: classe de risque très élevé, 1er rang sur 6 "
    "provinces. À noter 35 écoles primaires fermées comptées en 2024/25, soit les fermetures de 2023/24, "
    "et 50\u00a0000 enfants de 5 à 14 ans.",
    # Threshold in a former region, one value per province.
    "Toutes les provinces de l'ancienne région Vieille Nordia présentent un taux d'abandon prévu 2024/25 "
    "supérieur à ce seuil. Nabri a un taux prévu 2024/25 de 24,6\u00a0%, entre 12,1 et 40,2\u00a0%, prévision "
    "instable. Tolga est à 12,4\u00a0%, entre 6,0 et 25,0\u00a0%.",
    # Markdown emphasis, as written by the model.
    "Pour l'abandon des filles au primaire, la province de **Soubri** a le taux le plus élevé (20,5\u00a0%), "
    "devant **Nabri** (19,5\u00a0%). Les écoles fermées ne sont relevées que pour 2 provinces sur 6.",
    # A short comparison, more digits than letters.
    "Nabri\u00a0: 18,3\u00a0% en 2023/24\u00a0; Pelga\u00a0: 3,5\u00a0% en 2023/24.",
    # A table the user asked for, as written by the model, then bullets.
    "| Province | Taux d'abandon au primaire (CP1 \u00e0 CM1) en 2023/24 |\n|---|---|\n| Nabri | 18,3\u00a0% |\n"
    "| Pelga | 3,5\u00a0% |\n| Tolga | 12,4\u00a0% |",
    "Voici la comparaison demandée pour 2023/24\u00a0:\n- **Nabri**\u00a0: 18,3\u00a0%\n- **Pelga**\u00a0: 3,5\u00a0%\n\nNabri reste la plus touchée.",
]

BAD = [
    EXACT,
    '{"pcode": "BF9101", "libelle": "Nabri", "valeur": 24.6}',
    "province prioritaire",
    "</co: 1:[0]> 24,6 % 12,4 %",
    "Nabri_libelle prevision_abandon",
    "根据数据，Nabri 的辍学率为 24,6 %。",
    "BF9101, BF9102.",
    "24,6 % 12,4 % 9,8 % 6,3 %",
]


def test_the_exact_unreadable_answer_is_caught():
    why = G.unusable(G.plain_text(EXACT))
    assert "résidu de JSON ou de balise" in why and "clés techniques" in why


@pytest.mark.parametrize("text", GOOD)
def test_good_french_answers_are_never_rejected(text):
    assert G.unusable(G.plain_text(text)) == []


@pytest.mark.parametrize("text", BAD)
def test_broken_answers_are_rejected(text):
    assert G.unusable(G.plain_text(text))


def test_short_ui_confirmations_pass():
    for t in ("Surbrillance effacée.", "Carte remise à zéro.", "Filtre retiré."):
        assert G.unusable(t) == []


def test_markdown_emphasis_is_removed():
    assert G.plain_text("La province de **Soubri** et __Nabri__.\n## Titre") == "La province de Soubri et Nabri.\nTitre"


def test_a_markdown_table_becomes_one_line_per_row():
    t = G.plain_text("| Province | Taux 2023/24 |\n|:--|--:|\n| Nabri | 18,3 % |\n| Pelga | 3,5 % |")
    assert t == "Taux 2023/24, par province\u00a0:\nNabri\u00a0: 18,3 %;\nPelga\u00a0: 3,5 %."


def _text(evs):
    return "".join(e["text"] for e in evs if e["event"] == "delta")


def test_an_unreadable_answer_falls_back_to_the_guided_mode(client):
    chain = FakeChain([{"tools": [("rank_units", {"ind": "abandon_primaire", "n": 2})]}, {"text": EXACT}])
    use_chain(chain)
    _, evs = chat(client, "Quelles provinces de la région Sudia faut-il prioriser en 2024/25 ?")
    assert evs[0]["event"] == "meta" and evs[0]["mode"] == "llm"
    assert [e["event"] for e in evs].count("meta") == 1
    text = _text(evs)
    assert text.startswith("Réponse du modèle inutilisable\u00a0: réponse en mode guidé.")
    assert "ne répond plus" not in text and "BF5401" not in text and "libelle" not in text and '["' not in text
    assert "Kiemdo" in text  # the guided answer, from the warehouse
    assert not any(e["event"] == "error" for e in evs)
    assert evs[-1] == {"event": "done", "reason": "end"}
    assert len(chain.calls) == 2  # no new attempt with the model


def test_the_fallback_is_not_cached(client):
    chain = FakeChain([{"text": EXACT}, {"text": "Kiemdo est la province la plus touchée de Sudia."}])
    use_chain(chain)
    _, a = chat(client, "Que montre la carte ?")
    assert _text(a).startswith(UNUSABLE_PREFIX)
    body = {"session_id": "autre-session-03", "messages": [{"role": "user", "content": "Que montre la carte ?"}]}
    b = parse_sse(client.post("/agent/chat", json=body).text)
    assert _text(b).startswith("Kiemdo") and len(chain.calls) == 2


def test_an_answer_in_markdown_is_shown_plain(client):
    chain = FakeChain([{"tools": [("unit_profile", {"pcode": "BF9101", "inds": ["abandon_primaire"]})]},
                       {"text": "La province de **Nabri** a une prévision de 24,6\u00a0% en 2024/25."}])
    use_chain(chain)
    _, evs = chat(client, "Profil de Nabri")
    assert _text(evs) == "La province de Nabri a une prévision de 24,6\u00a0% en 2024/25."


def test_a_table_asked_for_is_shown_as_lines_not_replaced(client):
    chain = FakeChain([
        {"tools": [("compare_units", {"pcodes": ["BF9101", "BF9102"], "inds": ["abandon_primaire"]})]},
        {"text": "| Province | Taux 2023/24 |\n|---|---|\n| Nabri | 18,3\u00a0% |\n| Tolga | 11,0\u00a0% |"},
    ])
    use_chain(chain)
    _, evs = chat(client, "Fais un tableau comparant Nabri et Tolga sur l'abandon en 2023/24.")
    text = _text(evs)
    assert not text.startswith(UNUSABLE_PREFIX) and "|" not in text
    assert "Nabri\u00a0: 18,3\u00a0%" in text and "Tolga\u00a0: 11,0\u00a0%" in text


def test_an_unreadable_new_attempt_keeps_the_first_text(client):
    chain = FakeChain([
        {"tools": [("unit_profile", {"pcode": "BF9101", "inds": ["abandon_primaire"]})]},
        {"text": "Nabri\u00a0: prévision de 24,6\u00a0% en 2024/25, contre 99,9\u00a0% ailleurs."},
        {"text": '{"texte": "Nabri"}'},
    ])
    use_chain(chain)
    _, evs = chat(client, "Profil de Nabri")
    assert "Nabri\u00a0: prévision de 24,6" in _text(evs) and "texte" not in _text(evs)
    assert next(e for e in evs if e["event"] == "check" and e["status"] != "retry")["status"] == "unverified"


def test_a_residue_at_the_very_end_is_cut_not_the_whole_answer(client):
    chain = FakeChain([
        {"tools": [("unit_profile", {"pcode": "BF9101", "inds": ["pop_5_14"]})]},
        {"text": "Nabri compte 50 000 habitants de 5 à 14 ans en 2023. !include @ui_select_unit(pcode=BF9101)"},
    ])
    use_chain(chain)
    _, evs = chat(client, "Quelle population de 5 à 14 ans à Nabri ?")
    text = _text(evs)
    assert not text.startswith(UNUSABLE_PREFIX)
    assert text.startswith("Nabri compte 50") and text.endswith("000 habitants de 5 à 14 ans en 2023.")
    assert "include" not in text and "@" not in text


def test_a_residue_in_the_middle_still_falls_back(client):
    chain = FakeChain([{"text": '{"pcode": "BF9101"} Nabri est en tête des provinces de la région.'}])
    use_chain(chain)
    _, evs = chat(client, "Quelle province est en tête ?")
    assert _text(evs).startswith(UNUSABLE_PREFIX)
