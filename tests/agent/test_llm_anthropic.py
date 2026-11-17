"""Claude adapter (api/agent/llm_anthropic.py) and the chain anthropic -> gemini -> groq.

No network: the SDK runs over a simulated httpx2 transport, Gemini and Groq over httpx.MockTransport.
"""

from __future__ import annotations

import asyncio
import json
import logging
import time

import httpx
import httpx2
import pytest
from conftest import FAKE_KEY, chat, use_chain

from api.agent import llm
from api.agent import schemas as S
from api.agent.llm import ANTHROPIC_CONTENT, STABLE_CHARS, LLMChain, OpenAICompat, Provider, ProviderError
from api.agent.llm_anthropic import (
    FIRST_ROUND_400_COOLDOWN_S, LONG_COOLDOWN_S, AnthropicAdapter, build_params, convert_messages, convert_tools, effort, echo_ready,
)

TOOLS = [{"type": "function", "function": {"name": "forecast", "description": "Prévision",
                                            "parameters": {"type": "object", "properties": {"pcode": {"type": "string"}}}}},
         {"type": "function", "function": {"name": "find_units", "description": "Recherche",
                                            "parameters": {"type": "object", "properties": {"query": {"type": "string"}}}}}]
THINK = {"type": "thinking", "thinking": "", "signature": "sig-abc"}


def claude(key: str = FAKE_KEY) -> Provider:
    return Provider("anthropic", "", "claude-opus-5-5", key)


def sse(blocks: list[dict], stop: str = "end_turn", usage: dict | None = None, model: str = "claude-opus-5-5") -> bytes:
    """Body of a streamed Messages API answer made of `blocks`."""
    u = {"input_tokens": 10, "output_tokens": 1, "cache_read_input_tokens": 0, "cache_creation_input_tokens": 0}
    u.update(usage or {})
    ev: list[dict] = [{"type": "message_start", "message": {
        "id": "msg_1", "type": "message", "role": "assistant", "model": model, "content": [],
        "stop_reason": None, "stop_sequence": None, "usage": u}}]
    for i, b in enumerate(blocks):
        if b["type"] == "thinking":
            ev += [{"type": "content_block_start", "index": i, "content_block": {"type": "thinking", "thinking": "", "signature": ""}},
                   {"type": "content_block_delta", "index": i, "delta": {"type": "signature_delta", "signature": b["signature"]}}]
        elif b["type"] == "text":
            ev += [{"type": "content_block_start", "index": i, "content_block": {"type": "text", "text": ""}},
                   {"type": "content_block_delta", "index": i, "delta": {"type": "text_delta", "text": b["text"]}}]
        elif b["type"] == "tool_use":
            ev += [{"type": "content_block_start", "index": i, "content_block": {"type": "tool_use", "id": b["id"], "name": b["name"], "input": {}}},
                   {"type": "content_block_delta", "index": i, "delta": {"type": "input_json_delta", "partial_json": json.dumps(b["input"])}}]
        ev.append({"type": "content_block_stop", "index": i})
    ev += [{"type": "message_delta", "delta": {"stop_reason": stop, "stop_sequence": None}, "usage": {"output_tokens": 20}},
           {"type": "message_stop"}]
    return "".join(f"event: {e['type']}\ndata: {json.dumps(e)}\n\n" for e in ev).encode()


def ok(body: bytes) -> httpx2.Response:
    return httpx2.Response(200, content=body, headers={"content-type": "text/event-stream"})


def err(status: int, etype: str, message: str, headers: dict | None = None) -> httpx2.Response:
    return httpx2.Response(status, headers=headers or {},
                           json={"type": "error", "error": {"type": etype, "message": message}})


class Script:
    """httpx2 transport answering the scripted responses in order, keeping each request body."""

    def __init__(self, *responses):
        self.responses = list(responses)
        self.bodies: list[dict] = []
        self.headers: list[dict] = []

    def __call__(self, request: httpx2.Request) -> httpx2.Response:
        self.bodies.append(json.loads(request.content))
        self.headers.append(dict(request.headers))
        r = self.responses.pop(0)
        if isinstance(r, Exception):
            raise r
        return r

    @property
    def transport(self) -> httpx2.MockTransport:
        return httpx2.MockTransport(self)


def run(coro):
    return asyncio.run(coro)


# --------------------------------------------------------------------------- conversion


def test_messages_are_converted_to_the_messages_api():
    msgs = [
        {"role": "system", "content": "RÈGLES ET CATALOGUE. Vue : Nabri.", STABLE_CHARS: 20},
        {"role": "assistant", "content": "Ancienne réponse coupée par la fenêtre."},
        {"role": "user", "content": "Bonjour"},
        {"role": "user", "content": "Et Nabri ?"},
        {"role": "assistant", "content": "", "tool_calls": [
            {"id": "call:1", "type": "function", "function": {"name": "forecast", "arguments": "{\"pcode\": \"BF9101\"}"}},
            {"id": "call_2", "type": "function", "function": {"name": "find_units", "arguments": "{pas du json"}}]},
        {"role": "tool", "tool_call_id": "call:1", "content": "{\"ok\": true}"},
        {"role": "tool", "tool_call_id": "call_2", "content": "{\"ok\": false}"},
    ]
    system, out = convert_messages(msgs)
    assert system == [{"type": "text", "text": "RÈGLES ET CATALOGUE.", "cache_control": {"type": "ephemeral"}},
                      {"type": "text", "text": " Vue : Nabri."}]
    assert [m["role"] for m in out] == ["user", "assistant", "user"]  # leading answer dropped, users merged
    assert out[0]["content"] == [{"type": "text", "text": "Bonjour"}, {"type": "text", "text": "Et Nabri ?"}]
    assert out[1]["content"] == [
        {"type": "tool_use", "id": "call_1", "name": "forecast", "input": {"pcode": "BF9101"}},
        {"type": "tool_use", "id": "call_2", "name": "find_units", "input": {}}]  # invalid JSON: empty input
    assert out[2]["content"] == [  # both tool results in ONE user message, ids cleaned the same way
        {"type": "tool_result", "tool_use_id": "call_1", "content": "{\"ok\": true}"},
        {"type": "tool_result", "tool_use_id": "call_2", "content": "{\"ok\": false}"}]


def test_claude_blocks_are_passed_back_unchanged_thinking_included():
    raw = [THINK, {"type": "text", "text": "Je regarde."},
           {"type": "tool_use", "id": "toolu_1", "name": "forecast", "input": {"pcode": "BF9101"}}]
    msgs = [{"role": "user", "content": "Nabri ?"},
            {"role": "assistant", "content": "", "tool_calls": [
                {"id": "toolu_1", "type": "function", "function": {"name": "forecast", "arguments": "{}"}}],
             ANTHROPIC_CONTENT: raw},
            {"role": "tool", "tool_call_id": "toolu_1", "content": "{}"}]
    _, out = convert_messages(msgs)
    assert out[1] == {"role": "assistant", "content": raw}


def test_an_assistant_turn_last_is_refused_no_prefill():
    with pytest.raises(ProviderError) as exc:
        convert_messages([{"role": "user", "content": "x"}, {"role": "assistant", "content": "Début"}])
    assert exc.value.code == "provider"


def test_tools_are_converted():
    assert convert_tools(TOOLS)[0] == {"name": "forecast", "description": "Prévision",
                                       "input_schema": {"type": "object", "properties": {"pcode": {"type": "string"}}}}


def test_a_round_without_tools_still_declares_them_with_tool_choice_none():
    hist = [{"role": "user", "content": "x"},
            {"role": "assistant", "content": "", "tool_calls": [
                {"id": "a", "type": "function", "function": {"name": "forecast", "arguments": "{}"}}]},
            {"role": "tool", "tool_call_id": "a", "content": "{}"}]
    p = build_params(claude(), hist, None, 700, declared=TOOLS)
    assert p["tools"] == convert_tools(TOOLS) and p["tool_choice"] == {"type": "none"}
    # the tools of the first rounds unknown: the called ones are declared, minimal
    p = build_params(claude(), hist, None, 700)
    assert [t["name"] for t in p["tools"]] == ["forecast"] and p["tool_choice"] == {"type": "none"}
    # no tool in the history: no tool at all
    p = build_params(claude(), [{"role": "user", "content": "x"}], None, 700, declared=TOOLS)
    assert "tools" not in p and "tool_choice" not in p
    p = build_params(claude(), [{"role": "user", "content": "x"}], TOOLS, 700)
    assert p["tool_choice"] == {"type": "auto"}


def test_request_parameters(monkeypatch):
    p = build_params(claude(), [{"role": "user", "content": "x"}], None, 700)
    assert p["model"] == "claude-opus-5-5" and p["max_tokens"] == 4096  # floor for the thinking
    assert build_params(claude(), [{"role": "user", "content": "x"}], None, 1400)["max_tokens"] == 5600
    # medium by default: low wrote false starts in the trials, for 0.011 $ less per question
    assert p["output_config"] == {"effort": "medium"} and p["cache_control"] == {"type": "ephemeral"}
    assert p["betas"] == ["server-side-fallback-2026-07-01"] and p["fallbacks"] == "default"
    assert not {"thinking", "temperature", "top_p", "top_k"} & set(p)
    monkeypatch.setenv("ANTHROPIC_EFFORT", "high")
    assert effort() == "high"
    monkeypatch.setenv("ANTHROPIC_EFFORT", "max")
    assert effort() == "medium"


def test_private_keys_never_reach_an_openai_compatible_provider():
    seen = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["body"] = json.loads(request.content)
        return httpx.Response(200, content=b'data: {"choices": [{"delta": {"content": "Oui"}}]}\n\ndata: [DONE]\n\n')

    msgs = [{"role": "system", "content": "Règles.", STABLE_CHARS: 7},
            {"role": "user", "content": "x"},
            {"role": "assistant", "content": "", "tool_calls": [
                {"id": "toolu_1", "type": "function", "function": {"name": "forecast", "arguments": "{}"}}],
             ANTHROPIC_CONTENT: [THINK]},
            {"role": "tool", "tool_call_id": "toolu_1", "content": "{}"}]
    run(OpenAICompat(Provider("gemini", "https://g.invalid/v1", "g", "k"), httpx.MockTransport(handler))
        .complete(msgs, None, 10))
    assert all(not k.startswith("_") for m in seen["body"]["messages"] for k in m)
    assert "thinking" not in json.dumps(seen["body"])
    assert msgs[2][ANTHROPIC_CONTENT] == [THINK]  # the history itself is untouched


def test_echo_drops_the_declining_model_blocks_before_the_last_fallback():
    fb = {"type": "fallback", "from": {"model": "a"}, "to": {"model": "b"}}
    blocks = [THINK, {"type": "text", "text": "Début"}, {"type": "tool_use", "id": "t0", "name": "x", "input": {}},
              fb, THINK, {"type": "tool_use", "id": "t1", "name": "x", "input": {}}]
    assert echo_ready(blocks) == [{"type": "text", "text": "Début"}, fb, THINK, blocks[-1]]


# --------------------------------------------------------------------------- streamed answers


def test_stream_gives_tool_calls_raw_blocks_and_tokens():
    s = Script(ok(sse([THINK, {"type": "text", "text": "Je regarde."},
                       {"type": "tool_use", "id": "toolu_1", "name": "forecast", "input": {"pcode": "BF9101"}}],
                      stop="tool_use", usage={"cache_read_input_tokens": 100, "cache_creation_input_tokens": 5})))
    r = run(AnthropicAdapter(claude(), s.transport).complete([{"role": "user", "content": "x"}], TOOLS, 700))
    assert r.provider == "anthropic" and r.model == "claude-opus-5-5" and r.finish_reason == "tool_calls"
    assert r.tool_calls == [{"id": "toolu_1", "type": "function",
                             "function": {"name": "forecast", "arguments": "{\"pcode\": \"BF9101\"}"}}]
    assert r.tokens == 10 + 20 + 100 + 5
    msg = r.message()
    assert msg["content"] == "" and msg[ANTHROPIC_CONTENT][0] == THINK
    assert s.headers[0]["anthropic-beta"] == "server-side-fallback-2026-07-01"
    assert s.headers[0]["authorization"] == f"Bearer {FAKE_KEY}"


def test_max_tokens_is_length_and_a_cut_tool_call_is_not_run():
    s = Script(ok(sse([THINK, {"type": "tool_use", "id": "t", "name": "forecast", "input": {}}], stop="max_tokens")))
    r = run(AnthropicAdapter(claude(), s.transport).complete([{"role": "user", "content": "x"}], TOOLS, 700))
    assert r.finish_reason == "length" and r.tool_calls == [] and "_anthropic_content" not in r.message()


def test_a_refusal_is_a_provider_failure():
    s = Script(ok(sse([], stop="refusal")))
    with pytest.raises(ProviderError) as exc:
        run(AnthropicAdapter(claude(), s.transport).complete([{"role": "user", "content": "x"}], None, 700))
    assert exc.value.code == "provider" and exc.value.retry_after is None


@pytest.mark.parametrize("response, code, wait", [
    (err(429, "rate_limit_error", f"trop vite {FAKE_KEY}", {"retry-after": "30"}), "quota", 30),
    (err(400, "invalid_request_error", f"Your credit balance is too low to access the Anthropic API. {FAKE_KEY}"),
     "provider", LONG_COOLDOWN_S),
    (err(402, "billing_error", "facturation"), "provider", LONG_COOLDOWN_S),
    (err(401, "authentication_error", f"invalid x-api-key {FAKE_KEY}"), "provider", LONG_COOLDOWN_S),
    (err(403, "permission_error", "interdit"), "provider", LONG_COOLDOWN_S),
    (err(529, "overloaded_error", "surchargé"), "provider", None),
    (err(500, "api_error", "panne", {"retry-after": "12"}), "provider", 12),
    # a 400 on the first round of a one-message question: the account, likely (kept aside 5 min)
    (err(400, "invalid_request_error", "messages: invalides"), "provider", FIRST_ROUND_400_COOLDOWN_S),
    # Claude's spending cap is a 429 for the SDK, but it lasts
    (httpx2.Response(429, json={"type": "error", "error": {
        "type": "rate_limit_error", "message": "limite", "details": {"error_code": "enforced_spend_limit_reached"}}}),
     "provider", LONG_COOLDOWN_S),
    (httpx2.ReadTimeout("lent"), "timeout", None),
    (httpx2.ConnectError("refusé"), "provider", None),
])
def test_errors_are_mapped_without_the_key(response, code, wait, caplog):
    s = Script(response)
    with caplog.at_level(logging.DEBUG), pytest.raises(ProviderError) as exc:
        run(AnthropicAdapter(claude(), s.transport).complete([{"role": "user", "content": "x"}], None, 700))
    assert (exc.value.code, exc.value.retry_after, exc.value.provider) == (code, wait, "anthropic")
    assert FAKE_KEY not in str(exc.value) and FAKE_KEY not in caplog.text
    assert len(s.bodies) == 1  # no retry inside the SDK: the chain moves on at once


# --------------------------------------------------------------------------- chain


def _openai_handler(hits: list[str], bodies: list[dict]):
    def handler(request: httpx.Request) -> httpx.Response:
        hits.append(request.url.host)
        bodies.append(json.loads(request.content))
        if request.url.host == "gemini.invalid":
            return httpx.Response(503, text=f"panne {FAKE_KEY}")
        return httpx.Response(200, content=b'data: {"choices": [{"delta": {"content": "Groq"}}]}\n\ndata: [DONE]\n\n')
    return handler


def test_chain_anthropic_then_gemini_then_groq_and_used_up_credit_is_kept_aside(caplog):
    provs = [claude(), Provider("gemini", "https://gemini.invalid/v1", "g", "kg"),
             Provider("groq", "https://groq.invalid/v1", "q", "kq")]
    hits: list[str] = []
    bodies: list[dict] = []
    s = Script(err(400, "invalid_request_error", "Your credit balance is too low to access the Anthropic API."))
    with caplog.at_level(logging.DEBUG):
        r = run(LLMChain(provs, httpx.MockTransport(_openai_handler(hits, bodies)), s.transport).complete(
            [{"role": "user", "content": "x"}], None, 10))
        assert r.provider == "groq" and r.content == "Groq"
        assert hits == ["gemini.invalid", "groq.invalid"]
        assert llm._cooldown["anthropic"] - time.monotonic() > LONG_COOLDOWN_S - 60
        # next question: Claude is not tried again during the pause
        r2 = run(LLMChain(provs, httpx.MockTransport(_openai_handler(hits, bodies)), Script().transport).complete(
            [{"role": "user", "content": "y"}], None, 10))
    assert r2.provider == "groq" and len(s.bodies) == 1
    assert FAKE_KEY not in caplog.text


def test_switch_to_gemini_in_the_middle_of_a_conversation_strips_claude_blocks():
    provs = [claude(), Provider("gemini", "https://ok.invalid/v1", "g", "kg")]
    s = Script(ok(sse([THINK, {"type": "tool_use", "id": "toolu_1", "name": "forecast", "input": {}}], stop="tool_use")),
               err(529, "overloaded_error", "surchargé"))
    bodies: list[dict] = []

    def handler(request: httpx.Request) -> httpx.Response:
        bodies.append(json.loads(request.content))
        return httpx.Response(200, content=b'data: {"choices": [{"delta": {"content": "Fin."}}]}\n\ndata: [DONE]\n\n')

    chain = LLMChain(provs, httpx.MockTransport(handler), s.transport)
    msgs = [{"role": "system", "content": "Règles.", STABLE_CHARS: 7}, {"role": "user", "content": "x"}]

    async def two_rounds():
        r1 = await chain.complete(msgs, TOOLS, 700)
        msgs.append(r1.message())
        msgs.append({"role": "tool", "tool_call_id": "toolu_1", "content": "{}"})
        return r1, await chain.complete(msgs, None, 700)

    r1, r2 = run(two_rounds())
    assert r1.provider == "anthropic" and r2.provider == "gemini" and r2.content == "Fin."
    # Claude's second request: same tools (tool_choice none), thinking block passed back
    assert s.bodies[1]["tool_choice"] == {"type": "none"} and s.bodies[1]["tools"] == s.bodies[0]["tools"]
    assert s.bodies[1]["messages"][1]["content"][0] == THINK
    sent = json.dumps(bodies[0])
    assert "_anthropic_content" not in sent and "_stable_chars" not in sent and "sig-abc" not in sent
    assert bodies[0]["messages"][2]["tool_calls"][0]["id"] == "toolu_1"
    # a call written by Claude has no thought signature: Gemini 3 gets the documented skip value
    assert bodies[0]["messages"][2]["tool_calls"][0]["extra_content"] == llm.SKIP_SIGNATURE


def test_default_order_and_status_never_show_a_key(client, monkeypatch):
    monkeypatch.delenv("AGENT_PROVIDERS")
    assert llm.provider_order() == ["anthropic", "groq"]  # Gemini only with AGENT_GEMINI=1
    monkeypatch.setenv("AGENT_GEMINI", "1")
    assert llm.provider_order() == ["anthropic", "gemini", "groq"]
    assert llm.providers() == []  # no key: none configured
    monkeypatch.setenv("ANTHROPIC_API_KEY", FAKE_KEY)
    monkeypatch.setenv("GROQ_API_KEY", FAKE_KEY + "-groq")
    assert [p.name for p in llm.providers()] == ["anthropic", "groq"]
    r = client.get("/agent/status")
    assert FAKE_KEY not in r.text
    body = r.json()
    a = next(p for p in body["providers"] if p["name"] == "anthropic")
    assert body["mode"] == "llm" and a == {"name": "anthropic", "configured": True, "model": "claude-opus-5-5"}
    llm._cooldown["anthropic"] = time.monotonic() + 600  # kept aside: Groq still answers
    assert client.get("/agent/status").json()["mode"] == "llm"


def test_full_answer_through_claude(client):
    """Two rounds through the loop: the thinking block and the tool result go back to Claude."""
    s = Script(ok(sse([THINK, {"type": "tool_use", "id": "toolu_9", "name": "find_units", "input": {"query": "Nabri"}}],
                      stop="tool_use")),
               ok(sse([{"type": "text", "text": "Nabri est une province de la région Nordia."}])))
    use_chain(LLMChain([claude()], anthropic_transport=s.transport))
    r, evs = chat(client, "Où est Nabri ?")
    assert r.status_code == 200
    for e in evs:
        if e["event"] != "ping":
            S.AGENT_EVENT_ADAPTER.validate_python(e)
    assert evs[0]["provider"] == "anthropic" and evs[0]["model"] == "claude-opus-5-5"
    assert "Nabri" in "".join(e["text"] for e in evs if e["event"] == "delta")
    first, second = s.bodies
    assert first["system"][0]["cache_control"] == {"type": "ephemeral"}
    assert "Ce que l'utilisateur voit" not in first["system"][0]["text"]  # the view after the breakpoint
    assert second["messages"][1] == {"role": "assistant", "content": [
        THINK, {"type": "tool_use", "id": "toolu_9", "name": "find_units", "input": {"query": "Nabri"}}]}
    assert second["messages"][2]["content"][0]["tool_use_id"] == "toolu_9"
    assert first["system"] == second["system"] and first["tools"] == second["tools"]  # stable prefix
    assert FAKE_KEY not in r.text


def test_gemini_thought_signature_is_passed_back_to_gemini_only():
    sig = {"google": {"thought_signature": "sig-gemini"}}
    first = {"choices": [{"delta": {"tool_calls": [{"index": 0, "id": "c1", "type": "function", "extra_content": sig,
                                                    "function": {"name": "forecast", "arguments": "{}"}}]}}]}
    bodies: list[dict] = []
    answers = [f"data: {json.dumps(first)}\n\ndata: [DONE]\n\n".encode(),
               b'data: {"choices": [{"delta": {"content": "Fin."}}]}\n\ndata: [DONE]\n\n']

    def handler(request: httpx.Request) -> httpx.Response:
        bodies.append(json.loads(request.content))
        return httpx.Response(200, content=answers[min(len(bodies) - 1, 1)])

    gem = OpenAICompat(Provider("gemini", "https://g.invalid/v1", "gemini-3-flash-preview", "kg"),
                       httpx.MockTransport(handler))
    msgs = [{"role": "user", "content": "x"}]
    r = run(gem.complete(msgs, TOOLS, 700))
    assert r.tool_calls[0]["extra_content"] == sig
    msgs += [r.message(), {"role": "tool", "tool_call_id": "c1", "content": "{}"}]
    run(gem.complete(msgs, TOOLS, 700))
    assert bodies[1]["messages"][1]["tool_calls"][0]["extra_content"] == sig  # unchanged
    groq = OpenAICompat(Provider("groq", "https://q.invalid/v1", "q", "kq"), httpx.MockTransport(handler))
    run(groq.complete(msgs, TOOLS, 700))
    assert "extra_content" not in bodies[2]["messages"][1]["tool_calls"][0]  # Groq refuses unknown fields
    assert "extra_content" in msgs[1]["tool_calls"][0]  # the history itself is not changed


def test_gemini_parallel_calls_without_index_stay_separate():
    acc: dict = {}
    llm.merge_tool_deltas(acc, [{"id": "a", "type": "function", "function": {"name": "ui_set_view", "arguments": "{}"}}])
    llm.merge_tool_deltas(acc, [{"id": "b", "type": "function", "function": {"name": "ui_highlight",
                                                                            "arguments": '{"pcodes": ["BF13"]}'}}])
    assert [(c["id"], c["function"]["name"], c["function"]["arguments"]) for c in acc.values()] == [
        ("a", "ui_set_view", "{}"), ("b", "ui_highlight", '{"pcodes": ["BF13"]}')]
    # OpenAI style: the id comes once, then pieces of arguments under the same index
    acc = {}
    llm.merge_tool_deltas(acc, [{"index": 0, "id": "c", "function": {"name": "forecast", "arguments": '{"pc'}}])
    llm.merge_tool_deltas(acc, [{"index": 0, "function": {"arguments": 'ode": "BF13"}'}}])
    assert len(acc) == 1 and acc[0]["function"]["arguments"] == '{"pcode": "BF13"}'


# --------------------------------------------------------------------------- failures found in review


def _broken_stream(cut: bool):
    """A 200 whose stream sends a start of text, then the connection drops (cut) or ends cleanly
    before message_delta / message_stop (no stop reason)."""
    head = sse([{"type": "text", "text": "Le taux est de"}]).split(b"event: content_block_stop")[0]

    class Body(httpx2.AsyncByteStream):
        async def __aiter__(self):
            yield head
            if cut:
                raise httpx2.ReadError("connexion coupée")

    return httpx2.Response(200, headers={"content-type": "text/event-stream"}, stream=Body())


def _gemini_ok(hits: list[str]):
    def handler(request: httpx.Request) -> httpx.Response:
        hits.append(request.url.host)
        return httpx.Response(200, content=b'data: {"choices": [{"delta": {"content": "Gemini"}, '
                                           b'"finish_reason": "stop"}]}\n\ndata: [DONE]\n\n')
    return handler


@pytest.mark.parametrize("cut", [True, False])
def test_a_cut_or_unfinished_stream_moves_on_to_gemini(cut, caplog):
    s = Script(_broken_stream(cut))
    with pytest.raises(ProviderError) as exc:
        run(AnthropicAdapter(claude(), s.transport).complete([{"role": "user", "content": "x"}], None, 700))
    assert exc.value.code == "provider"
    hits: list[str] = []
    provs = [claude(), Provider("gemini", "https://gemini.invalid/v1", "g", "kg")]
    with caplog.at_level(logging.DEBUG):
        r = run(LLMChain(provs, httpx.MockTransport(_gemini_ok(hits)), Script(_broken_stream(cut)).transport)
                .complete([{"role": "user", "content": "x"}], None, 10))
    assert r.provider == "gemini" and r.content == "Gemini" and hits == ["gemini.invalid"]
    assert FAKE_KEY not in caplog.text


def test_claude_round_is_priced_with_cache_reads_at_their_rate():
    from api.agent.llm_anthropic import usage_cost

    class U:
        input_tokens, output_tokens = 600, 300
        cache_read_input_tokens, cache_creation_input_tokens = 7500, 0
        iterations = None

    # 600 x 4 + 300 x 20 + 7 500 x 0.20 per million: 0.0099 $, not 8 400 fresh tokens
    assert abs(usage_cost(U(), "claude-opus-5-5") - 0.0099) < 1e-9
    per_question = 5 * usage_cost(U(), "claude-opus-5-5")
    assert 8 / per_question > 150  # default cap of 8 $ a day: well over a hundred questions

    class Attempt:
        def __init__(self, model):
            self.model = model
            self.input_tokens, self.output_tokens = 1000, 100
            self.cache_read_input_tokens = self.cache_creation_input_tokens = 0

    class Fallback:
        iterations = [Attempt("claude-opus-5-5"), Attempt("claude-opus-5")]

    # each attempt at its own model's rates
    assert abs(usage_cost(Fallback(), "claude-opus-5") - (0.006 + 0.0075)) < 1e-9


def test_claude_over_its_daily_cap_leaves_gemini_to_answer(client, monkeypatch):
    from api.agent import ratelimit

    monkeypatch.setenv("ANTHROPIC_DAILY_USD", "1")
    ratelimit.spend(9_000_000, "anthropic", 1.5)  # millions of cached tokens count only by their price
    assert not ratelimit.budget_left("anthropic") and ratelimit.budget_left("gemini")
    hits: list[str] = []
    s = Script()  # Claude is never called
    provs = [claude(), Provider("gemini", "https://gemini.invalid/v1", "g", "kg")]
    use_chain(LLMChain(provs, httpx.MockTransport(_gemini_ok(hits)), s.transport))
    _, evs = chat(client, "Que montre la carte ?")
    assert evs[0]["mode"] == "llm" and evs[0]["provider"] == "gemini" and not s.bodies
    assert not any(e["event"] == "error" for e in evs)
    # every provider over its cap: guided mode
    monkeypatch.setenv("AGENT_DAILY_TOKENS", "5")
    ratelimit.spend(10, "gemini")
    _, evs = chat(client, "Que montre la carte de Nabri ?")
    assert evs[0]["mode"] == "guide" and next(e for e in evs if e["event"] == "error")["code"] == "quota"


def test_one_sdk_client_for_every_round(monkeypatch):
    import anthropic

    made = []
    real = anthropic.AsyncAnthropic.__init__

    def counting(self, *a, **k):
        made.append(1)
        real(self, *a, **k)

    monkeypatch.setattr(anthropic.AsyncAnthropic, "__init__", counting)
    s = Script(ok(sse([{"type": "text", "text": "Un."}])), ok(sse([{"type": "text", "text": "Deux."}])))
    chain = LLMChain([claude()], None, s.transport)

    async def two():
        await chain.complete([{"role": "user", "content": "x"}], None, 10)
        await chain.complete([{"role": "user", "content": "y"}], None, 10)

    run(two())
    assert len(made) == 1 and len(s.bodies) == 2


def test_claude_hanging_leaves_the_fallback_time_and_is_kept_aside(monkeypatch):
    async def hang(request: httpx2.Request) -> httpx2.Response:
        await asyncio.sleep(30)
        return ok(sse([{"type": "text", "text": "trop tard"}]))

    provs = [claude(), Provider("gemini", "https://gemini.invalid/v1", "g", "kg")]
    hits: list[str] = []
    # Default delay of 20 s, but the answer is cut in 3 s and Gemini needs its 2.5 s: Claude gets 1 s.
    monkeypatch.setenv("AGENT_FALLBACK_RESERVE_S", "2.5")
    chain = LLMChain(provs, httpx.MockTransport(_gemini_ok(hits)), httpx2.MockTransport(hang))
    chain.deadline = time.monotonic() + 3
    t0 = time.monotonic()
    r = run(chain.complete([{"role": "user", "content": "x"}], None, 10))
    assert r.provider == "gemini" and time.monotonic() - t0 < 2.5
    assert "anthropic" not in llm._cooldown  # a delay cut by the deadline says nothing of Claude
    # its whole delay spent: kept aside, the next questions go to Gemini at once
    monkeypatch.setenv("ANTHROPIC_TIMEOUT_S", "0.3")
    chain = LLMChain(provs, httpx.MockTransport(_gemini_ok(hits)), httpx2.MockTransport(hang))
    assert run(chain.complete([{"role": "user", "content": "x"}], None, 10)).provider == "gemini"
    assert llm._cooldown["anthropic"] - time.monotonic() > llm.TIMEOUT_COOLDOWN_S - 10


def test_a_400_later_in_the_answer_does_not_keep_claude_aside():
    s = Script(err(400, "invalid_request_error", "messages: invalides"))
    msgs = [{"role": "user", "content": "x"},
            {"role": "assistant", "content": "", "tool_calls": [
                {"id": "t1", "type": "function", "function": {"name": "forecast", "arguments": "{}"}}]},
            {"role": "tool", "tool_call_id": "t1", "content": "{}"}]
    with pytest.raises(ProviderError) as exc:
        run(AnthropicAdapter(claude(), s.transport, declared=TOOLS).complete(msgs, TOOLS, 700))
    assert exc.value.retry_after is None
