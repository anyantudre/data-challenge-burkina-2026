"""Data and action tools on the synthetic warehouse."""

from __future__ import annotations

import json
import re
from pathlib import Path

import duckdb
import pytest
from pydantic import ValidationError

from api.agent import schemas as S
from api.agent import tools_data as D
from api.agent import tools_ui as U
from api.agent.loop import OFFERED, run_tool

ROOT = Path(__file__).resolve().parents[2]


def test_find_units_ignores_accents_and_finds_former_regions():
    out = D.find_units(S.FindUnitsArgs(query="NABRÍ"))
    assert out["unites"][0]["pcode"] == "BF9101"
    out = D.find_units(S.FindUnitsArgs(query="vieille nordia"))
    assert out["unites"][0]["pcode"] == "R13_BF95"
    assert "sources" in out and out["sources"]


def test_unit_profile_gives_nd_delta_after_a_flagged_value_and_the_forecast_card():
    out = D.unit_profile(S.UnitProfileArgs(pcode="BF9102", inds=["abandon_primaire"]))
    e = out["indicateurs"][0]
    assert e["variation_derniere_annee"] == {"de": 2022, "a": 2023, "variation": 1.0}
    flagged = [p for p in e["serie"] if p.get("signalee")]
    assert [p["annee"] for p in flagged] == [2021]
    assert out["fiche_prevision"]["rang"] == 3 and out["fiche_prevision"]["sur"] == 6
    out = D.unit_profile(S.UnitProfileArgs(pcode="BF9101", inds=["taux_achevement_primaire"]))
    serie = out["indicateurs"][0]["serie"]
    assert next(p for p in serie if p["annee"] == 2021)["signalee"] is True  # 1.8 %: plausibility note
    out = D.unit_profile(S.UnitProfileArgs(pcode="BF9302"))
    assert out["estimee"] is True
    assert {"dim_unit", "fct_indicator:abandon_primaire", "modele_evaluation.json"} <= set(out["sources"])


def test_unit_profile_reads_closed_schools_in_t_minus_1():
    out = D.unit_profile(S.UnitProfileArgs(pcode="BF9101", inds=["ecoles_fermees_primaire_province"]))
    assert "A-1" in out["indicateurs"][0]["lecture"]


def test_unknown_unit_or_indicator_is_refused():
    with pytest.raises(D.ToolError):
        D.unit_profile(S.UnitProfileArgs(pcode="BF9999"))
    with pytest.raises(D.ToolError):
        D.rank_units(S.RankUnitsArgs(ind="inconnu_x"))
    with pytest.raises(D.ToolError):
        D.rank_units(S.RankUnitsArgs(ind="abandon_primaire", year=2030))


def test_rank_units_with_former_region_parent_and_quartiles():
    out = D.rank_units(S.RankUnitsArgs(ind="abandon_primaire", parent="R13_BF95"))
    assert out["annee"] == 2024 and out["type"] == "forecast"
    assert [u["pcode"] for u in out["unites"]] == ["BF9101", "BF9102"]
    out = D.rank_units(S.RankUnitsArgs(ind="abandon_primaire", n=3))
    assert [u["rang"] for u in out["unites"]] == [1, 2, 3]
    assert out["stats"]["n"] == 6 and out["stats"]["mediane"] == pytest.approx((9.8 + 12.4) / 2, abs=0.01)
    asc = D.rank_units(S.RankUnitsArgs(ind="abandon_primaire", order="asc", n=1, year=2023))
    assert asc["unites"][0]["pcode"] == "BF9301" and asc["type"] == "observed"


def test_compare_units_latest_observed_and_forecast():
    out = D.compare_units(S.CompareUnitsArgs(pcodes=["BF9101", "BF9201"], inds=["abandon_primaire"]))
    pts = out["comparaison"][0]["valeurs"][0]["points"]
    assert [(p["annee"], p["type"]) for p in pts] == [(2023, "observed"), (2024, "forecast")]


def _case_warehouse(tmp_path, table) -> Path:
    """The shared filter table of docs/agent-contract-cases.json as a warehouse."""
    path = tmp_path / "cas.duckdb"
    con = duckdb.connect(str(path))
    con.execute("create table dim_unit (level varchar, pcode varchar, name varchar, region_pcode varchar, "
                "region_name varchar, province_pcode varchar, province_name varchar, "
                "former_region_name varchar, former_province_name varchar)")
    con.execute("create table dim_indicator (indicator_id varchar, label varchar, unit varchar, source varchar, "
                "higher_is_worse boolean, description varchar)")
    con.execute("create table fct_indicator (level varchar, pcode varchar, year bigint, indicator_id varchar, "
                "value double, lo double, hi double, kind varchar, is_estimated boolean)")
    inds = set()
    for pcode, by_ind in table.items():
        con.execute("insert into dim_unit values ('province', ?, ?, null, null, null, null, null, null)", [pcode, pcode])
        for ind, years in by_ind.items():
            inds.add(ind)
            for y, cell in years.items():
                v = cell["v"]
                if cell.get("note"):  # a clipped value: _note flags 0 on observed dropout rows
                    assert ind == "abandon_primaire" and v == 0.0
                con.execute("insert into fct_indicator values ('province', ?, ?, ?, ?, null, null, ?, false)",
                            [pcode, int(y), ind, v, cell.get("kind", "observed")])
    for ind in inds:
        con.execute("insert into dim_indicator values (?, ?, '%', 's', true, 'd')", [ind, ind])
    con.close()
    return path


def test_screen_units_passes_the_shared_cases(tmp_path, monkeypatch):
    from api import main

    cases = json.loads((ROOT / "docs" / "agent-contract-cases.json").read_text(encoding="utf-8"))["screen"]
    # The table flags a redoublement value with a note that _note cannot produce: drop it so the
    # warehouse holds no value there (missing and flagged are the same rule).
    table = json.loads(json.dumps(cases["table"]))
    for by_ind in table.values():
        for ind, years in by_ind.items():
            for y in [y for y, c in years.items() if c.get("note") and ind != "abandon_primaire"]:
                del years[y]
    monkeypatch.setattr(main, "WAREHOUSE", _case_warehouse(tmp_path, table))
    for case in cases["cas"]:
        out = D.screen_units(S.ScreenUnitsArgs(filtre=S.FilterSpec.model_validate(case["filtre"])))
        got = {"retenues": [r["pcode"] for r in out["retenues"]], "exclues": out["exclues"],
               "non_evaluables": out["non_evaluables"], "enfants5_14": out["enfants5_14"]}
        assert got == case["attendu"], case["nom"]


def test_screen_units_on_the_synthetic_warehouse():
    f = S.FilterSpec(criteres=[S.Critere(indicateur="abandon_primaire", op=">=", seuil=10, annee=2024)])
    out = D.screen_units(S.ScreenUnitsArgs(filtre=f, parent="R13_BF95"))
    assert [r["pcode"] for r in out["retenues"]] == ["BF9101", "BF9102"]
    v = D.screen_units(S.ScreenUnitsArgs(filtre=S.FilterSpec(preset="vigilance")))
    assert v["mention"] == "à vérifier sur le terrain"
    assert {r["pcode"] for r in v["retenues"]} == {"BF9101", "BF9102", "BF9302"}


def test_forecast_carries_model_quality():
    out = D.forecast(S.ForecastArgs(pcodes=["BF9101"]))
    p = out["previsions"][0]
    assert (p["valeur"], p["bas"], p["haut"], p["rang"], p["classe_risque"]) == (24.6, 12.1, 40.2, 1, "très élevé")
    q = out["qualite_modele"]
    assert q["mae_test"] == 3.2 and q["spearman_test"] == 0.612 and q["top10_retrouvees"] == "7/10"


def test_texts_are_one_short_line_without_control_characters():
    assert D.clean("a\x00b\u200bc\nd" + "x" * 300) == ("a b c d" + "x" * 300)[:120]
    assert "\u200b" not in D.clean("x\u200by")


def test_ui_highlight_validates_pcodes_and_the_limit():
    with pytest.raises(D.ToolError):
        U.ui_highlight(S.UiHighlightArgs(pcodes=["BF9101", "BF9999"]))
    with pytest.raises(ValidationError):
        S.UiHighlightArgs(pcodes=[f"BF{9000 + i}" for i in range(61)])
    out = U.ui_highlight(S.UiHighlightArgs(pcodes=["BF9101", "BF9101", "BF9102"], label="Nord"))
    ev = out.events[0]
    assert ev.event == "ui" and ev.action.type == "highlight" and ev.action.pcodes == ["BF9101", "BF9102"]
    assert out.result == {"ok": True, "applied": "2 provinces en surbrillance", "n": 2,
                          "unites": [{"nom": "Nabri", "niveau": "province"}, {"nom": "Tolga", "niveau": "province"}]}


def test_ui_set_view_checks_level_and_year():
    with pytest.raises(D.ToolError):
        U.ui_set_view(S.UiSetViewArgs(ind="pop_5_14", level="commune"))
    with pytest.raises(D.ToolError):
        U.ui_set_view(S.UiSetViewArgs(ind="abandon_primaire", year=2010))
    out = U.ui_set_view(S.UiSetViewArgs(ind="abandon_primaire", level="province", year=2024))
    assert out.events[0].action.type == "set_view"


def test_make_chart_fetches_its_own_values():
    out = U.make_chart(S.MakeChartArgs(kind="line", ind="abandon_primaire", pcodes=["BF9101"]))
    chart = out.events[0].chart
    pts = chart.series[0].points
    assert [p.value for p in pts][:5] == [12.0, 14.5, 0.0, 16.0, 18.25]
    assert [p.signale for p in pts][2] is True and pts[-1].kind == "forecast" and pts[-1].lo == 12.1
    assert chart.source == "Annuaires synthétiques"
    bar = U.make_chart(S.MakeChartArgs(kind="bar", ind="abandon_primaire", pcodes=["BF9101", "BF9201"])).events[0].chart
    assert all(len(s.points) == 1 for s in bar.series)


def test_make_report_and_audio():
    rep = U.make_report(S.MakeReportArgs(pcodes=["BF9101", "BF9201"], inds=["abandon_primaire"], title="Deux provinces"))
    assert rep.events[0].report.href == "/rapport?u=BF9101,BF9201&i=abandon_primaire&t=Deux%20provinces"
    au = U.moore_audio(S.MooreAudioArgs(pcode="BF9101")).events[0].audio
    # Versioned: a regenerated MP3 gets a new URL, so no browser replays the old one.
    assert re.fullmatch(r"/audio/BF9101\.mp3\?v=[0-9a-f]{12}", au.url)
    assert au.voix_synthese and au.traduction_auto
    with pytest.raises(D.ToolError):
        U.moore_audio(S.MooreAudioArgs(pcode="BF9102"))


def test_run_tool_refuses_invented_arguments_and_reports_it():
    run = run_tool("rank_units", {"ind": "abandon_primaire", "sql": "drop table x"}, "t1")
    assert not run.ok and "arguments refusés" in run.result["erreur"]
    names = [e.event for e in run.events]
    assert names == ["tool_start", "tool_end"]
    assert run.events[0].args == {}


def test_the_model_is_never_offered_free_sql_files_or_mooree_writing():
    assert "translate_moore" not in OFFERED
    defs = json.dumps(S.tool_definitions(OFFERED))
    for word in ("sql", "file_path", "url\""):
        assert word not in defs.lower()


def test_counts_are_whole_numbers_and_a_partial_ranking_says_its_coverage():
    out = D.rank_units(S.RankUnitsArgs(ind="ecoles_fermees_primaire_province", n=5))
    assert [(u["nom"], u["valeur"]) for u in out["unites"]] == [("Nabri", 35), ("Tolga", 3)]
    assert all(isinstance(u["valeur"], int) for u in out["unites"])
    assert out["n_classees"] == 2 and out["n_total"] == 6
    assert out["couverture"].startswith("données disponibles pour 2 provinces sur 6")
    full = D.rank_units(S.RankUnitsArgs(ind="abandon_primaire", n=2))
    assert "couverture" not in full and isinstance(full["unites"][0]["valeur"], float)
    cmp_ = D.compare_units(S.CompareUnitsArgs(pcodes=["BF9101", "BF9102"], inds=["ecoles_fermees_primaire_province"]))
    assert cmp_["comparaison"][0]["valeurs"][0]["points"][0]["valeur"] == 35
