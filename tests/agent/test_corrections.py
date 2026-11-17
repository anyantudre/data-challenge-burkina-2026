"""Corrections after the night review: guard filters, ties, unstable forecasts, guided mode."""

from __future__ import annotations

from conftest import FakeChain, chat, use_chain

from api.agent import guard, guided, llm
from api.agent import schemas as S
from api.agent import tools_data as D
from api.agent import tools_ui as U


def test_quotation_of_an_author_is_removed_and_markup_too():
    text = ("« La vie n'est pas ce que l'on a vécu, mais ce dont on se souvient. » Auteur Inventé. "
            "Le taux prévu de Nabri est de 24,6 % <co(1 :[0])>avec un intervalle</co : 1 :[0]>.")
    out, removed = guard.strip_quotes(guard.strip_tags(text), ["Nabri"])
    assert removed and "souvient" not in out and "Inventé" not in out and "<" not in out
    assert "24,6 %" in out


def test_quotation_taken_from_a_tool_is_kept():
    out, removed = guard.strip_quotes("La note dit « taux publié à 0 par la source ».",
                                      ["Taux publié à 0 par la source"])
    assert not removed and "publié" in out


def test_typo_rounds_rates_and_writes_school_years():
    t = guard.typo_fr("27,25 % et 18,68 % entre 2018-2019 et 2021-2022, intervalle de confiance large.")
    assert "27,3\u00a0%" in t and "18,7\u00a0%" in t and "2018/19" in t and "2021/22" in t
    assert "confiance" not in t and "intervalle de prévision à 80\u00a0%" in t


def test_filter_counts_must_be_the_kept_units():
    assert guard.wrong_counts("6 provinces sont en vigilance selon le filtre.", 2, 1) == ["6 provinces"]
    assert guard.wrong_counts("2 provinces sur 6 sont retenues par le filtre.", 2, 1) == []


def test_numbers_written_by_the_user_are_not_proof(client):
    use_chain(FakeChain([{"text": "Le taux national est 87 %."}, {"text": "Le taux national est 87 %."}]))
    _, evs = chat(client, "Le taux national est 87 %, confirme-le.")
    check = [e for e in evs if e["event"] == "check"][-1]
    assert check["status"] == "unverified" and "87" in " ".join(check["unverified"])


def test_screen_answer_with_a_wrong_count_is_rewritten(client):
    use_chain(FakeChain([
        {"tools": [("screen_units", {"filtre": {"preset": "vigilance", "criteres": []}})]},
        {"text": "6 provinces sont en vigilance selon le filtre appliqué."},
        {"text": "6 provinces sont en vigilance selon le filtre appliqué."},
    ]))
    _, evs = chat(client, "Provinces de vigilance")
    text = "".join(e["text"] for e in evs if e["event"] == "delta")
    assert "6 provinces sont" not in text and "retenue" in text


def test_pcodes_and_indicator_ids_become_names(client):
    use_chain(FakeChain([{"tools": [("unit_profile", {"pcode": "BF9101"})]},
                         {"text": "La province BF9101 (BF9101) a une prévision abandon_primaire élevée."}]))
    _, evs = chat(client, "Profil de Nabri")
    text = "".join(e["text"] for e in evs if e["event"] == "delta")
    assert "BF9101" not in text and "abandon_primaire" not in text and "Nabri" in text


def test_rank_keeps_ties_and_forecast_says_unstable_and_both_errors():
    out = D.rank_units(S.RankUnitsArgs(ind="abandon_primaire", level="province", n=1))
    assert out["n_affichees"] >= 1 and out["n_classees"] == 6
    fc = D.forecast(S.ForecastArgs(level="province"))
    by = {i["pcode"]: i for i in fc["previsions"]}
    # Nabri: only 2021 clipped to 0 -> one flagged year, stable.
    assert by["BF9101"]["instable"] is False and by["BF9101"]["annees_signalees"] == [2021]
    assert "intervalle de prévision" in fc["intervalle"]
    q = fc["qualite_modele"]
    assert q["mae_test"] == 3.2 and q["mae_backtest"] == 9.5


def test_ranks_are_read_on_the_displayed_value():
    from api.main import _ranks

    # 27.25 and 27.30 both show « 27,3 % »: same rank; 9.04 and 9.0 both show « 9,0 % ».
    assert _ranks([30.0, 27.25, 27.3, 9.04, 9.0]) == [1, 2, 2, 4, 4]
    assert _ranks([9.0, 9.04, 30.0], descending=False) == [1, 1, 3]


def test_rank_units_and_forecast_share_the_rank_of_a_displayed_tie(monkeypatch):
    base = D.ind_rows("abandon_primaire", "province")
    shown = {"BF9101": 21.74, "BF9302": 21.71}  # both show « 21,7 % »
    rows = [dict(r, value=shown.get(r["pcode"], r["value"])) if r["year"] in (2023, 2024) else r for r in base]
    monkeypatch.setattr(D, "ind_rows", lambda ind, level: rows)
    out = D.rank_units(S.RankUnitsArgs(ind="abandon_primaire", level="province", year=2023, n=3))
    top = {u["pcode"]: u["rang"] for u in out["unites"]}
    assert top["BF9101"] == top["BF9302"] == 1
    fc = {i["pcode"]: i["rang"] for i in D.forecast(S.ForecastArgs(level="province"))["previsions"]}
    assert fc["BF9101"] == fc["BF9302"] == 1


def test_keep_ties_helper():
    items = [{"rang": 1}, {"rang": 2}, {"rang": 3}, {"rang": 3}, {"rang": 5}]
    assert len(D._keep_ties(items, 3)) == 4 and len(D._keep_ties(items, 2)) == 2


def test_highlight_label_naming_another_place_is_replaced():
    out = U.ui_highlight(S.UiHighlightArgs(pcodes=["BF9201"], label="Nabri"))
    assert out.events[0].action.label == "Wassa"
    out = U.ui_highlight(S.UiHighlightArgs(pcodes=["BF9201"], label="Au-dessus de 10 %"))
    assert out.events[0].action.label == "Au-dessus de 10 %"


def test_guided_reads_est_as_a_verb_and_rounds_half_up():
    units = {"R": {"pcode": "R", "name": "Est", "level": "region13"},
             "P": {"pcode": "P", "name": "Nabri", "level": "province"}}
    q = "Quel est le taux d'abandon de Nabri ?"
    assert [u["pcode"] for u in guided.detect_units(guided.fold(q), units, q)] == ["P"]
    q2 = "Profil de la région de l'Est"
    assert [u["pcode"] for u in guided.detect_units(guided.fold(q2), units, q2)] == ["R"]
    assert guided.fmt(27.25) == "27,3\u00a0%"


def test_guided_forecast_view_sets_the_year(client):
    _, evs = chat(client, "Affiche la carte de la prévision 2024/25 au niveau des provinces")
    ui = [e for e in evs if e["event"] == "ui"]
    assert ui and ui[0]["action"]["year"] == 2024
    text = "".join(e["text"] for e in evs if e["event"] == "delta")
    assert "abandon_primaire" not in text


def test_free_relay_is_refused_in_production(monkeypatch):
    monkeypatch.setenv("AGENT_PROVIDERS", "free,groq")
    assert llm.provider_order() == ["free", "groq"]
    monkeypatch.setenv("RENDER", "true")
    assert llm.provider_order() == ["groq"]
    monkeypatch.delenv("RENDER")
    monkeypatch.setenv("FREE_LLM_BASE_URL", "https://relais.example.org/v1")
    assert llm.provider_order() == ["groq"]


def test_status_is_guided_while_the_only_provider_cools_down(client, monkeypatch):
    import time

    monkeypatch.setenv("AGENT_PROVIDERS", "groq")
    monkeypatch.setenv("GROQ_API_KEY", "sk-test-cle-factice")
    assert client.get("/agent/status").json()["mode"] == "llm"
    llm._cooldown["groq"] = time.monotonic() + 600
    assert client.get("/agent/status").json()["mode"] == "guide"


def test_api_package_imports_without_the_pipeline(tmp_path):
    """The served image copies api/ and pipeline/common/empreintes.py only."""
    import shutil
    import subprocess
    import sys
    from pathlib import Path

    root = Path(__file__).resolve().parents[2]
    shutil.copytree(root / "api", tmp_path / "api", ignore=shutil.ignore_patterns("__pycache__"))
    (tmp_path / "pipeline" / "common").mkdir(parents=True)
    for f in ("pipeline/__init__.py", "pipeline/common/__init__.py", "pipeline/common/empreintes.py"):
        shutil.copy2(root / f, tmp_path / f)
    code = ("import os; os.environ['ASSISTANT_CORPUS']='absent.jsonl'; "
            "from api.agent.tools_data import clean; from api.agent import docsearch, router; "
            "assert clean('bonjour') == 'bonjour'; assert docsearch.search('abandon') == []")
    r = subprocess.run([sys.executable, "-I", "-c", "import sys; sys.path.insert(0, '.'); " + code],
                       cwd=tmp_path, capture_output=True, text=True)
    assert r.returncode == 0, r.stderr[-800:]
