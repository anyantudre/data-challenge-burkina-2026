"""SSE stream of POST /agent/chat, provider adapter, limits, status and translation."""

from __future__ import annotations

import asyncio
import json
import logging

import httpx
import pytest
from conftest import FAKE_KEY, FakeChain, chat, parse_sse, use_chain

from api.agent import llm, ratelimit
from api.agent import schemas as S
from api.agent.llm import LLMChain, Provider, ProviderError


def _check_order(evs: list[dict]) -> None:
    evs = [e for e in evs if e["event"] != "ping"]
    for e in evs:
        S.AGENT_EVENT_ADAPTER.validate_python(e)
    assert evs[0]["event"] == "meta" and [e["event"] for e in evs].count("meta") == 1
    assert evs[-1]["event"] == "done" and [e["event"] for e in evs].count("done") == 1
    open_ids: list[str] = []
    for e in evs:
        if e["event"] == "tool_start":
            assert not open_ids
            open_ids.append(e["id"])
        elif e["event"] == "tool_end":
            assert open_ids == [e["id"]]
            open_ids.clear()
        elif e["event"] in ("ui", "chart", "report", "audio"):
            assert open_ids, f"{e['event']} hors d'un outil"


def test_full_stream_with_ui_chart_and_done(client):
    chain = FakeChain([
        {"tools": [("screen_units", {"filtre": {"criteres": [
            {"indicateur": "abandon_primaire", "op": ">=", "seuil": 10, "annee": 2024}]}, "parent": "R13_BF95"})]},
        {"tools": [("ui_highlight", {"pcodes": ["BF9101", "BF9102"], "label": "Au-dessus de 10 %"}),
                   ("make_chart", {"kind": "bar", "ind": "abandon_primaire", "pcodes": ["BF9101", "BF9102"]})]},
        {"text": "Deux provinces dépassent 10 % en 2024/25 : Nabri (24,6 %) et Tolga (12,4 %)."},
    ])
    use_chain(chain)
    r, evs = chat(client, "Quelles provinces de la Vieille Nordia dépassent 10 % en 2024/25 ?",
                  context={"ind": "abandon_primaire", "level": "province", "year": 2024})
    assert r.status_code == 200
    assert r.headers["content-type"].startswith("text/event-stream")
    assert r.headers["cache-control"] == "no-cache" and r.headers["x-accel-buffering"] == "no"
    _check_order(evs)
    names = [e["event"] for e in evs]
    assert names[0] == "meta" and evs[0]["mode"] == "llm" and evs[0]["provider"] == "groq"
    ui = [e for e in evs if e["event"] == "ui"]
    assert ui[0]["action"] == {"type": "highlight", "pcodes": ["BF9101", "BF9102"], "mode": "replace",
                               "label": "Au-dessus de 10 %", "recadrer": True}
    assert any(e["event"] == "chart" for e in evs)
    assert next(e for e in evs if e["event"] == "check")["status"] == "ok"
    assert evs[-1] == {"event": "done", "reason": "end"}
    text = "".join(e["text"] for e in evs if e["event"] == "delta")
    assert "10\u00a0%" in text  # typography fixed
    # the model saw the context and the tool outputs, and was given tools
    system = chain.calls[0][0][0]["content"]
    assert "indicateur affiché abandon_primaire" in system and "Vieille Nordia R13_BF95" in system
    assert chain.calls[1][0][-1]["role"] == "tool" and chain.calls[0][1]


def test_units_of_a_list_are_highlighted_when_the_model_forgets(client):
    chain = FakeChain([{"tools": [("rank_units", {"ind": "abandon_primaire", "n": 2})]},
                       {"text": "Nabri et Soubri sont en tête."}])
    use_chain(chain)
    _, evs = chat(client, "Top 2")
    _check_order(evs)
    ui = [e["action"] for e in evs if e["event"] == "ui"]
    hl = [a for a in ui if a["type"] == "highlight"]
    assert hl[0]["pcodes"] == ["BF9101", "BF9302"]
    assert hl[0]["label"] == "Classement de l'assistant"
    # the map is first put on the indicator and the year of the ranking
    assert ui[0]["type"] == "set_view" and ui[0]["ind"] == "abandon_primaire" and ui[0]["year"]


def test_map_follows_the_year_of_the_figures_before_a_highlight(client):
    chain = FakeChain([{"tools": [("forecast", {"pcodes": [], "level": "province"})]},
                       {"tools": [("ui_highlight", {"pcodes": ["BF9101"], "label": "En tête"})]},
                       {"text": "Nabri est en tête."}])
    use_chain(chain)
    _, evs = chat(client, "Quelle province est en tête ?",
                  context={"ind": "abandon_primaire_filles", "level": "province"})
    _check_order(evs)
    ui = [e["action"] for e in evs if e["event"] == "ui"]
    assert [a["type"] for a in ui] == ["set_view", "highlight"]
    assert ui[0]["ind"] == "abandon_primaire" and ui[0]["level"] == "province" and ui[0]["year"]


def test_no_view_change_when_the_map_already_shows_the_figures(client):
    from api.agent.tools_data import forecast_year

    fy = forecast_year("abandon_primaire")
    chain = FakeChain([{"tools": [("forecast", {"pcodes": [], "level": "province"})]},
                       {"tools": [("ui_highlight", {"pcodes": ["BF9101"], "label": "En tête"})]},
                       {"text": "Nabri est en tête."}])
    use_chain(chain)
    _, evs = chat(client, "Quelle province est en tête ?",
                  context={"ind": "abandon_primaire", "level": "province", "year": fy})
    ui = [e["action"]["type"] for e in evs if e["event"] == "ui"]
    assert ui == ["highlight"]


def test_reliability_question_gets_the_guided_answer_even_with_a_model(client):
    chain = FakeChain([{"text": "ne doit pas servir"}])
    use_chain(chain)
    _, evs = chat(client, "Quelle est la fiabilité de la prévision 2024/25 ?")
    _check_order(evs)
    assert evs[0]["mode"] == "guide" and not chain.calls
    assert not [e for e in evs if e["event"] == "error"]


def test_sse_is_never_gzipped(client):
    use_chain(FakeChain([{"text": "Bonjour. " * 400}]))
    body = {"session_id": "session-test-01", "messages": [{"role": "user", "content": "Bonjour"}]}
    r = client.post("/agent/chat", json=body, headers={"Accept-Encoding": "gzip"})
    assert "content-encoding" not in r.headers
    assert len(r.text) > 1024


def test_unknown_tool_is_not_run(client):
    chain = FakeChain([{"tools": [("lire_fichier", {"chemin": "/etc/passwd"})]}, {"text": "Je ne peux pas."}])
    use_chain(chain)
    _, evs = chat(client, "Lis un fichier")
    assert not [e for e in evs if e["event"].startswith("tool")]
    tool_msg = chain.calls[1][0][-1]
    assert tool_msg["role"] == "tool" and "outil inconnu" in tool_msg["content"]


def test_tool_rounds_are_capped(client):
    chain = FakeChain([{"tools": [("find_units", {"query": "Nabri"})]}] * 5 + [{"text": ""}])
    use_chain(chain)
    _, evs = chat(client, "Boucle")
    assert len(chain.calls) == 6 and chain.calls[-1][1] is None  # last round without tools
    assert evs[-1] == {"event": "done", "reason": "tool_limit"}


def test_an_answer_cut_by_max_tokens_is_asked_again_with_more_room(client):
    chain = FakeChain([{"text": "Toutes les provinces", "finish": "length"},
                       {"text": "Toutes les provinces de la liste sont au-dessus du seuil."}])
    use_chain(chain)
    _, evs = chat(client, "Question longue")
    assert chain.calls[1][1] is None
    assert "".join(e["text"] for e in evs if e["event"] == "delta").endswith("seuil.")


def test_ping_while_waiting(client, monkeypatch):
    monkeypatch.setenv("AGENT_PING_S", "0.05")
    use_chain(FakeChain([{"text": "Réponse lente."}], delay=0.3))
    _, evs = chat(client, "Lent")
    assert evs[0]["event"] == "ping" and evs[-1]["event"] == "done"


def test_total_deadline(client, monkeypatch):
    monkeypatch.setenv("AGENT_TIMEOUT_S", "0.2")
    monkeypatch.setenv("AGENT_PING_S", "0.05")
    use_chain(FakeChain([{"text": "Trop tard."}], delay=2))
    _, evs = chat(client, "Lent")
    evs = [e for e in evs if e["event"] != "ping"]
    _check_order(evs)
    # No text before the deadline: the guided answer, with its notice, then the timeout error.
    assert evs[0]["event"] == "meta" and evs[0]["mode"] == "guide"
    assert evs[1]["event"] == "delta" and evs[1]["text"].startswith("Le service de langage a mis trop de temps")
    assert [e["event"] for e in evs][-2:] == ["error", "done"]
    assert evs[-2]["code"] == "timeout" and evs[-1]["reason"] == "end"


class SlowAfterTools(FakeChain):
    """Answers the first call at once (tools), then never in time."""

    async def complete(self, messages, tools, max_tokens):
        import asyncio

        if self.calls:
            await asyncio.sleep(2)
        return await super().complete(messages, tools, max_tokens)


def test_deadline_after_tools_gives_the_guided_answer_not_nothing(client, monkeypatch):
    monkeypatch.setenv("AGENT_TIMEOUT_S", "0.5")
    monkeypatch.setenv("AGENT_PING_S", "0.05")
    use_chain(SlowAfterTools([{"tools": [("rank_units", {"ind": "abandon_primaire", "n": 2})]},
                              {"text": "Trop tard."}]))
    _, evs = chat(client, "Quelles provinces ont le plus fort abandon ?")
    evs = [e for e in evs if e["event"] != "ping"]
    _check_order(evs)
    assert evs[0]["mode"] == "llm" and [e["event"] for e in evs].count("meta") == 1
    names = [e["event"] for e in evs]
    assert names.index("tool_end") < names.index("delta")  # the model's tools, then the guided answer
    text = "".join(e["text"] for e in evs if e["event"] == "delta")
    assert text.startswith("Le service de langage a mis trop de temps") and "Soubri" in text
    assert evs[-2]["code"] == "timeout" and evs[-1] == {"event": "done", "reason": "end"}


def test_provider_failure_before_any_answer_falls_back_to_guided_mode(client):
    use_chain(FakeChain([ProviderError("quota", "groq: 429", 30, "groq")]))
    _, evs = chat(client, "Profil de Nabri")
    _check_order(evs)
    assert evs[0]["mode"] == "guide"
    assert any(e["event"] == "ui" for e in evs)
    err = next(e for e in evs if e["event"] == "error")
    assert err["code"] == "quota" and err["retry_after"] == 30
    assert evs[-1] == {"event": "done", "reason": "end"}


def test_provider_failure_after_tools_falls_back_to_guided_mode(client):
    use_chain(FakeChain([{"tools": [("find_units", {"query": "Nabri"})]},
                         ProviderError("provider", "groq: 503", None, "groq")]))
    _, evs = chat(client, "Profil de Nabri")
    _check_order(evs)
    text = "".join(e["text"] for e in evs if e["event"] == "delta")
    assert "mode guidé" in text and "Nabri" in text
    assert [e["event"] for e in evs][-2:] == ["error", "done"] and evs[-1]["reason"] == "end"


def test_provider_failure_after_text_ends_with_error(client):
    from api.agent import loop

    async def broken(req, chain):
        yield S.EvMeta(session_id=req.session_id, mode="llm", provider="groq", model="m", lang="fr")
        yield S.EvDelta(text="Début. ")
        raise ProviderError("provider", "groq: 503", None, "groq")

    import api.agent.loop as L
    orig = L.run_llm
    L.run_llm = broken
    try:
        use_chain(FakeChain([]))
        _, evs = chat(client, "Nabri")
    finally:
        L.run_llm = orig
    assert [e["event"] for e in evs][-2:] == ["error", "done"] and evs[-1]["reason"] == "end"
    text = "".join(e["text"] for e in evs if e["event"] == "delta")
    assert text.startswith("Début.") and "[réponse interrompue]" in text and "Nabri" in text  # guided facts follow
    assert sum(e["event"] == "meta" for e in evs) == 1
    assert loop is L


def test_rate_limit_per_ip(client, monkeypatch):
    monkeypatch.setenv("AGENT_RATE_BURST", "2")
    monkeypatch.setenv("AGENT_RATE_PER_MIN", "1")
    monkeypatch.setenv("AGENT_TRUSTED_HOPS", "1")
    use_chain(FakeChain([{"text": "Un."}, {"text": "Deux."}, {"text": "Trois."}]))
    body = {"session_id": "session-test-01", "messages": [{"role": "user", "content": "Question"}]}
    # The client writes the first address itself; the trusted proxy appends the real one last.
    for i in range(2):
        body["messages"][0]["content"] = f"Question {i}"
        h = {"X-Forwarded-For": f"10.9.0.{i}, 203.0.113.7"}
        assert parse_sse(client.post("/agent/chat", json=body, headers=h).text)[-1]["reason"] == "end"
    evs = parse_sse(client.post("/agent/chat", json=body, headers={"X-Forwarded-For": "10.9.9.9, 203.0.113.7"}).text)
    err = next(e for e in evs if e["event"] == "error")
    assert err["code"] == "quota" and err["retry_after"] >= 1
    assert evs[0]["mode"] == "guide" and any(e["event"] == "delta" for e in evs)  # guided answer anyway
    other = parse_sse(client.post("/agent/chat", json=body, headers={"X-Forwarded-For": "198.51.100.2"}).text)
    assert other[-1]["reason"] == "end"


def test_forwarded_for_is_ignored_without_a_trusted_proxy(client, monkeypatch):
    monkeypatch.setenv("AGENT_RATE_BURST", "1")
    monkeypatch.setenv("AGENT_RATE_PER_MIN", "1")
    monkeypatch.setenv("AGENT_TRUSTED_HOPS", "0")
    use_chain(FakeChain([{"text": "Un."}, {"text": "Deux."}]))
    body = {"session_id": "session-test-02", "messages": [{"role": "user", "content": "Question A"}]}
    client.post("/agent/chat", json=body, headers={"X-Forwarded-For": "10.0.0.1"})
    body["messages"][0]["content"] = "Question B"
    evs = parse_sse(client.post("/agent/chat", json=body, headers={"X-Forwarded-For": "10.0.0.2"}).text)
    assert any(e["event"] == "error" and e["code"] == "quota" for e in evs)


def test_daily_token_cap_switches_to_guided_mode(client, monkeypatch):
    monkeypatch.setenv("AGENT_DAILY_TOKENS", "5")
    ratelimit.spend(10, "groq")
    use_chain(FakeChain([{"text": "jamais appelé"}]))
    _, evs = chat(client, "Profil de Nabri")
    assert evs[0]["mode"] == "guide" and next(e for e in evs if e["event"] == "error")["code"] == "quota"


def test_same_question_is_served_from_the_cache(client):
    chain = FakeChain([{"text": "Une réponse sans chiffre."}])
    use_chain(chain)
    _, a = chat(client, "Que montre la carte ?")
    body = {"session_id": "autre-session-02", "messages": [{"role": "user", "content": "Que montre la carte ?"}]}
    b = parse_sse(client.post("/agent/chat", json=body).text)
    assert len(chain.calls) == 1 and b[0]["session_id"] == "autre-session-02"
    assert [e["event"] for e in a] == [e["event"] for e in b]


def test_bad_request_is_422(client):
    r = client.post("/agent/chat", json={"session_id": "x", "messages": []})
    assert r.status_code == 422


# --------------------------------------------------------------------------- adapter


def _sse_body(chunks: list[dict]) -> bytes:
    return ("".join(f"data: {json.dumps(c)}\n\n" for c in chunks) + "data: [DONE]\n\n").encode()


def test_adapter_assembles_tool_calls_by_index_and_hides_the_key(caplog):
    seen = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["auth"] = request.headers["authorization"]
        seen["body"] = json.loads(request.content)
        return httpx.Response(200, content=_sse_body([
            {"model": "m1", "choices": [{"delta": {"tool_calls": [
                {"index": 0, "id": "a", "function": {"name": "unit_profile", "arguments": "{\"pc"}},
                {"index": 1, "id": "b", "function": {"name": "forecast", "arguments": ""}}]}}]},
            {"choices": [{"delta": {"tool_calls": [{"index": 0, "function": {"arguments": "ode\": \"BF9101\"}"}},
                                                   {"index": 1, "function": {"arguments": "{}"}}]}}]},
            {"choices": [], "usage": {"total_tokens": 42}},
        ]), headers={"content-type": "text/event-stream"})

    p = Provider("groq", "https://exemple.invalid/v1", "m1", FAKE_KEY)
    chain = LLMChain([p], transport=httpx.MockTransport(handler))
    with caplog.at_level(logging.DEBUG):
        reply = asyncio.run(chain.complete([{"role": "user", "content": "x"}], S.tool_definitions(["forecast"]), 700))
    assert seen["auth"] == f"Bearer {FAKE_KEY}" and seen["body"]["max_tokens"] == 700
    assert [c["function"]["name"] for c in reply.tool_calls] == ["unit_profile", "forecast"]
    assert json.loads(reply.tool_calls[0]["function"]["arguments"]) == {"pcode": "BF9101"}
    assert reply.message() == {"role": "assistant", "content": "", "tool_calls": reply.tool_calls}
    assert reply.tokens == 42
    assert FAKE_KEY not in caplog.text and FAKE_KEY not in repr(p)


def test_429_moves_to_the_next_provider_and_respects_retry_after(caplog):
    hits: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        hits.append(request.url.host)
        if request.url.host == "un.invalid":
            return httpx.Response(429, headers={"retry-after": "120"}, json={"error": FAKE_KEY})
        return httpx.Response(200, content=_sse_body([{"choices": [{"delta": {"content": "Bonjour"}}]}]))

    provs = [Provider("free", "https://un.invalid/v1", "auto", FAKE_KEY), Provider("groq", "https://deux.invalid/v1", "g", "k2")]
    chain = LLMChain(provs, transport=httpx.MockTransport(handler))
    with caplog.at_level(logging.DEBUG):
        r1 = asyncio.run(chain.complete([{"role": "user", "content": "x"}], None, 10))
        r2 = asyncio.run(LLMChain(provs, transport=httpx.MockTransport(handler)).complete(
            [{"role": "user", "content": "x"}], None, 10))
    assert r1.content == "Bonjour" and r1.provider == "groq" and r2.provider == "groq"
    assert hits == ["un.invalid", "deux.invalid", "deux.invalid"]  # the first one kept aside
    assert FAKE_KEY not in caplog.text


def test_every_provider_failing_raises_a_clean_error():
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(503, text=f"panne {FAKE_KEY}")

    chain = LLMChain([Provider("groq", "https://x.invalid/v1", "g", FAKE_KEY)], transport=httpx.MockTransport(handler))
    with pytest.raises(ProviderError) as exc:
        asyncio.run(chain.complete([{"role": "user", "content": "x"}], None, 10))
    assert exc.value.code == "provider" and FAKE_KEY not in str(exc.value)


def test_provider_order_and_gemini_flag(monkeypatch):
    monkeypatch.setenv("AGENT_PROVIDERS", "free,groq,gemini,inconnu")
    assert llm.provider_order() == ["free", "groq"]
    monkeypatch.setenv("AGENT_GEMINI", "1")
    assert llm.provider_order() == ["free", "groq", "gemini"]
    monkeypatch.setenv("GROQ_API_KEY", FAKE_KEY)
    assert [p.name for p in llm.providers()] == ["groq"]


def test_status_never_shows_a_key(client, monkeypatch):
    monkeypatch.setenv("AGENT_PROVIDERS", "free,groq")
    monkeypatch.setenv("GROQ_API_KEY", FAKE_KEY)
    r = client.get("/agent/status")
    body = r.json()
    assert FAKE_KEY not in r.text
    assert body["mode"] == "llm" and body["translate"] is False
    groq = next(p for p in body["providers"] if p["name"] == "groq")
    assert groq["configured"] is True and next(p for p in body["providers"] if p["name"] == "free")["configured"] is False


def test_status_without_key_is_guided(client):
    assert client.get("/agent/status").json()["mode"] == "guide"


# --------------------------------------------------------------------------- translation


def test_translate_precomputed_then_none(client):
    r = client.post("/agent/translate", json={"text": "Province Nabri. Texte de synthèse."}).json()
    assert r == {"text_mos": "Porvẽnsã Nabri.", "source": "precomputed",
                 "mention": "traduction automatique, non relue"}
    r = client.post("/agent/translate", json={"text": "Une phrase sans traduction connue."}).json()
    assert r["text_mos"] is None and r["source"] == "none"
    assert client.post("/agent/translate", json={"text": "x" * 601}).status_code == 422


def test_translate_service_sentence_by_sentence(monkeypatch):
    from api.agent import tools_ui

    monkeypatch.setenv("MOORE_MT_URL", "http://mt.invalid")
    sent = {}

    def handler(request: httpx.Request) -> httpx.Response:
        sent.update(json.loads(request.content))
        return httpx.Response(200, json={"translations": [{"text": "A.", "ok": True}, {"text": "B.", "ok": True}]})

    out = asyncio.run(tools_ui.translate("Phrase un. Phrase deux.", transport=httpx.MockTransport(handler)))
    assert sent == {"texts": ["Phrase un.", "Phrase deux."]}
    assert out.text_mos == "A. B." and out.source == "service"


def test_a_short_retry_after_is_waited_on_the_same_provider():
    hits: list[int] = []

    def handler(request: httpx.Request) -> httpx.Response:
        hits.append(1)
        if len(hits) == 1:
            return httpx.Response(429, headers={"retry-after": "0"})
        return httpx.Response(200, content=_sse_body([{"choices": [{"delta": {"content": "Oui"}}]}]))

    chain = LLMChain([Provider("groq", "https://x.invalid/v1", "g", FAKE_KEY)], transport=httpx.MockTransport(handler))
    assert asyncio.run(chain.complete([{"role": "user", "content": "x"}], None, 10)).content == "Oui"
    assert len(hits) == 2


def test_tool_definitions_sent_to_the_model_are_compact():
    from api.agent.loop import OFFERED, compact_tools

    defs = compact_tools(S.tool_definitions(OFFERED))
    assert len(json.dumps(defs)) < len(json.dumps(S.tool_definitions(OFFERED)))
    chart = next(d for d in defs if d["function"]["name"] == "make_chart")["function"]["parameters"]
    assert "title" in chart["properties"]  # a field named title stays


GIRLS_AND_CLOSED = {"filtre": {"criteres": [
    {"indicateur": "abandon_primaire_filles", "op": ">=", "seuil": 10, "annee": 2023},
    {"indicateur": "ecoles_fermees_primaire_province", "op": ">=", "seuil": 1, "annee": 2024}]}}


def test_a_view_chosen_by_the_model_is_never_replaced_by_the_forecast(client):
    chain = FakeChain([{"tools": [("screen_units", GIRLS_AND_CLOSED)]},
                       {"tools": [("ui_set_view", {"ind": "abandon_primaire_filles", "year": 2023})]},
                       {"tools": [("ui_highlight", {"pcodes": ["BF9101", "BF9102"], "label": "Filles et fermetures"})]},
                       {"text": "Nabri et Tolga cumulent un fort abandon des filles et des écoles fermées."}])
    use_chain(chain)
    _, evs = chat(client, "Quelles provinces cumulent un fort abandon des filles et des écoles fermées ?",
                  context={"ind": "abandon_primaire", "level": "province"})
    _check_order(evs)
    ui = [e["action"] for e in evs if e["event"] == "ui"]
    assert [a["type"] for a in ui] == ["set_view", "highlight"]
    assert ui[0]["ind"] == "abandon_primaire_filles" and ui[0]["year"] == 2023
    assert not any(e["event"] == "tool_start" and e["id"] == "auto_view" for e in evs)


def test_observed_criteria_put_the_map_on_their_indicator_not_on_the_forecast(client):
    chain = FakeChain([{"tools": [("screen_units", GIRLS_AND_CLOSED)]},
                       {"text": "Nabri et Tolga cumulent un fort abandon des filles et des écoles fermées."}])
    use_chain(chain)
    _, evs = chat(client, "Quelles provinces cumulent un fort abandon des filles et des écoles fermées ?",
                  context={"ind": "abandon_primaire", "level": "province"})
    ui = [e["action"] for e in evs if e["event"] == "ui"]
    assert ui[0]["type"] == "set_view" and ui[0]["ind"] == "abandon_primaire_filles" and ui[0]["year"] == 2023


def test_a_criterion_on_the_forecast_dropout_puts_the_map_on_the_forecast(client):
    from api.agent.tools_data import forecast_year

    chain = FakeChain([{"tools": [("screen_units", {"filtre": {"criteres": [
        {"indicateur": "abandon_primaire", "op": ">=", "seuil": 10, "annee": forecast_year()}]}})]},
        {"text": "Trois provinces dépassent ce seuil."}])
    use_chain(chain)
    _, evs = chat(client, "Quelles provinces dépasseront 10 % ?", context={"ind": "pop_5_14", "level": "province"})
    ui = [e["action"] for e in evs if e["event"] == "ui"]
    assert ui[0]["type"] == "set_view" and ui[0]["ind"] == "abandon_primaire" and ui[0]["year"] == forecast_year()
