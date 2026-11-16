"""Contract of the assistant: Python and TypeScript sides agree, examples are valid and honest."""

from __future__ import annotations

import importlib.util
import json
import math
from pathlib import Path

import pytest
from pydantic import ValidationError

from api.agent import schemas as S

ROOT = Path(__file__).resolve().parents[1]
CASES = json.loads((ROOT / "docs" / "agent-contract-cases.json").read_text(encoding="utf-8"))


def _load_checker():
    spec = importlib.util.spec_from_file_location("check_agent_contract", ROOT / "scripts" / "check_agent_contract.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def test_python_typescript_and_docs_agree():
    assert _load_checker().compare() == []


# ---------- schemas ----------


def _req(**kw):
    base = {"session_id": "abcdefgh", "messages": [{"role": "user", "content": "Bonjour"}]}
    return S.ChatRequest.model_validate({**base, **kw})


def test_chat_request_defaults_and_limits():
    r = _req()
    assert r.lang == "fr" and r.context.sel == []
    with pytest.raises(ValidationError):
        _req(messages=[{"role": "user", "content": "x"}] * 9)
    with pytest.raises(ValidationError):
        _req(messages=[{"role": "assistant", "content": "x"}])
    with pytest.raises(ValidationError):
        _req(context={"sel": ["BF5401"] * 61})
    with pytest.raises(ValidationError):
        _req(lang="en")


@pytest.mark.parametrize("pcode,ok", [("BF54", True), ("BF5401", True), ("R13_BF05", True), ("BF1", False),
                                      ("bf5401", False), ("BF5401;drop", False), ("R13BF05", False)])
def test_pcode_pattern(pcode, ok):
    if ok:
        S.UiSelectUnitArgs(pcode=pcode)
    else:
        with pytest.raises(ValidationError):
            S.UiSelectUnitArgs(pcode=pcode)


def test_tool_args_forbid_unknown_fields_and_bound_lists():
    with pytest.raises(ValidationError):
        S.TOOL_ARGS["rank_units"].model_validate({"ind": "abandon_primaire", "sql": "select 1"})
    with pytest.raises(ValidationError):
        S.UiHighlightArgs(pcodes=[f"BF{i:04d}" for i in range(61)])
    with pytest.raises(ValidationError):
        S.UiAddToBasketArgs(pcodes=["BF0001", "BF0002", "BF0003", "BF0004", "BF0005"])
    with pytest.raises(ValidationError):
        S.MakeChartArgs(kind="line", ind="abandon_primaire", pcodes=[f"BF{i:04d}" for i in range(5)])
    S.MakeChartArgs(kind="bar", ind="abandon_primaire", pcodes=[f"BF{i:04d}" for i in range(10)])
    with pytest.raises(ValidationError):
        S.UiSetViewArgs()
    with pytest.raises(ValidationError):
        S.FilterSpec(criteres=[])
    with pytest.raises(ValidationError):
        S.Critere(indicateur="abandon_primaire", op=">", seuil=1)
    with pytest.raises(ValidationError):
        S.Critere(indicateur="abandon_primaire", op=">=", seuil=math.inf)
    with pytest.raises(ValidationError):
        S.TranslateRequest(text="a" * 601)


def test_labels_reject_control_characters():
    with pytest.raises(ValidationError):
        S.UiHighlightArgs(pcodes=["BF5401"], label="ligne\nsuivante")


def test_ui_actions_follow_ui_tools():
    for tool, action_type in S.UI_TOOL_ACTION.items():
        args_model = S.TOOL_ARGS[tool]
        sample = {
            "ui_set_view": {"ind": "abandon_primaire"},
            "ui_highlight": {"pcodes": ["BF5401"]},
            "ui_select_unit": {"pcode": "BF5401"},
            "ui_set_filter": {"filtre": {"criteres": [], "preset": "vigilance"}},
            "ui_add_to_basket": {"pcodes": ["BF5401"]},
            "ui_clear": {},
        }[tool]
        args = args_model.model_validate(sample)
        action = S.UI_ACTION_ADAPTER.validate_python({"type": action_type, **args.model_dump()})
        assert action.type == action_type


def test_sse_frame_and_ping():
    frame = S.sse(S.EvDelta(text="Bonjour"))
    assert frame == 'event: delta\ndata: {"event":"delta","text":"Bonjour"}\n\n'
    assert S.PING == ": ping\n\n"


def test_report_href_is_valid_and_parsable():
    href = S.report_href(["BF5401", "BF6403"], ["abandon_primaire"], "Nord et Est : comparaison")
    spec = S.ReportSpec(title="x", href=href, pcodes=["BF5401", "BF6403"], inds=["abandon_primaire"])
    assert spec.href.startswith("/rapport?u=BF5401,BF6403&i=abandon_primaire&t=")
    assert " " not in href
    with pytest.raises(ValidationError):
        S.ReportSpec(title="x", href="https://ailleurs.example/rapport?u=BF54&i=x", pcodes=["BF54"], inds=["x1"])


def test_tool_definitions_are_self_contained():
    defs = S.tool_definitions()
    assert [d["function"]["name"] for d in defs] == list(S.TOOL_ARGS)
    assert "$ref" not in json.dumps(defs) and "$defs" not in json.dumps(defs)
    screen = next(d for d in defs if d["function"]["name"] == "screen_units")
    assert "criteres" in json.dumps(screen["function"]["parameters"])


def test_audio_spec_always_carries_both_mentions():
    a = S.AudioSpec(pcode="BF5401", url="/audio/BF5401.mp3")
    assert a.voix_synthese is True and a.traduction_auto is True
    with pytest.raises(ValidationError):
        S.AudioSpec(pcode="BF5401", url="/audio/BF5401.mp3", voix_synthese=False)
    with pytest.raises(ValidationError):
        S.AudioSpec(pcode="BF5401", url="https://x.example/a.mp3")
    assert S.TranslateResponse(text_mos=None, source="none").mention == "traduction automatique, non relue"


# ---------- shared filter rules: reference implementation ----------


def _row(table, pcode, ind, year):
    cell = table.get(pcode, {}).get(ind, {}).get(str(year))
    if cell is None or cell.get("v") is None or cell.get("note"):
        return None
    return cell["v"]


def _latest_observed(table, pcode, ind):
    rows = table.get(pcode, {}).get(ind, {})
    years = [int(y) for y, c in rows.items() if c.get("kind", "observed") == "observed"]
    return _row(table, pcode, ind, max(years)) if years else None


def _value(table, pcode, ind, annee):
    if annee is None:
        return _latest_observed(table, pcode, ind)
    if ind.startswith("ecoles_fermees"):
        annee -= 1
    return _row(table, pcode, ind, annee)


def _preset(table, pcode, preset, y):
    """True, False or None (missing)."""
    prev = _row(table, pcode, "abandon_primaire", y)
    if prev is None:
        return None
    if preset == "vigilance":
        return prev >= 10
    if prev >= 20:
        return True
    if prev < 10:
        return False
    a, b = _row(table, pcode, "abandon_primaire", y - 1), _row(table, pcode, "abandon_primaire", y - 3)
    if a is None or b is None:
        return None
    return a > b


def evaluate(table, filtre, y):
    out = {"retenues": [], "exclues": [], "non_evaluables": [], "enfants5_14": 0}
    for pcode in sorted(table):
        failed, missing = False, []
        checks = []
        if filtre.get("preset"):
            checks.append(("abandon_primaire", _preset(table, pcode, filtre["preset"], y)))
        for c in filtre["criteres"]:
            v = _value(table, pcode, c["indicateur"], c.get("annee"))
            ok = None if v is None else (v >= c["seuil"] if c["op"] == ">=" else v <= c["seuil"])
            checks.append((c["indicateur"], ok))
        for ind, ok in checks:
            if ok is False:
                failed = True
            elif ok is None and ind not in missing:
                missing.append(ind)
        if failed:
            out["exclues"].append(pcode)
        elif missing:
            out["non_evaluables"].append({"pcode": pcode, "criteres_manquants": missing})
        else:
            out["retenues"].append(pcode)
            out["enfants5_14"] += _latest_observed(table, pcode, "pop_5_14") or 0
    return out


@pytest.mark.parametrize("case", CASES["screen"]["cas"], ids=lambda c: c["nom"])
def test_shared_filter_cases(case):
    S.FilterSpec.model_validate(case["filtre"])
    got = evaluate(CASES["screen"]["table"], case["filtre"], CASES["screen"]["annee_prevision"])
    assert got == case["attendu"]


# ---------- the example stream shows real values ----------


def test_example_stream_matches_the_warehouse():
    from api import main as api

    if not api.WAREHOUSE.exists():
        pytest.skip("warehouse not built")
    flux = CASES["exemple_flux"]["evenements"]
    chart = next(e for e in flux if e["event"] == "chart")["chart"]
    series = chart["series"][0]
    rows = {r["year"]: r for r in api._query(
        "select year, value, lo, hi, kind from fct_indicator where pcode = ? and indicator_id = ?",
        [series["pcode"], "abandon_primaire"],
    )}
    for p in series["points"]:
        r = rows[p["year"]]
        assert r["kind"] == p["kind"]
        for k in ("value", "lo", "hi"):
            assert (r[k] is None) == (p[k] is None)
            if r[k] is not None:
                assert abs(r[k] - p[k]) < 0.005
        assert p["signale"] == (api._note("abandon_primaire", r["value"], r["kind"]) is not None)
    card = api._forecast_card("province", series["pcode"])
    text = "".join(e["text"] for e in flux if e["event"] == "delta")
    assert card["risk_class"] == "très élevé" and "très élevé" in text
    assert f"{card['rank']}e sur {card['n']} provinces" in text
