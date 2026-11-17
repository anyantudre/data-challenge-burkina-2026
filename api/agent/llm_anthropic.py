"""Claude adapter (official `anthropic` SDK, streamed): same interface as OpenAICompat.

The loop speaks the OpenAI chat format; this module converts it to the Messages API and back:
- the system message becomes the `system` parameter. Its stable head (rules and catalog: the
  first `_stable_chars` characters) carries a cache breakpoint, the view of the map follows it,
  so nothing that changes between requests sits before the breakpoint. The growing tail of one
  answer (tool rounds) is cached by the request-level `cache_control`;
- an assistant message with tool_calls becomes tool_use blocks. When Claude wrote it, its own
  content blocks (thinking blocks included) are kept under the private key `_anthropic_content`
  and passed back unchanged, as the API requires within one conversation;
- consecutive `tool` messages become one user message of tool_result blocks;
- tools {type: function, function: {name, description, parameters}} become {name, description,
  input_schema}. A round without tools whose history holds tool calls still declares them, with
  tool_choice none (the API refuses tool blocks without declared tools).

Claude Opus 5.5 always thinks: no `thinking` parameter, no temperature (both are refused), depth
set by `output_config.effort` (ANTHROPIC_EFFORT: medium by default, low or high; in the trials
of November 2026, low wrote false starts such as a wrong interval corrected in the same sentence,
for 0.011 $ less per question). The thinking
counts in max_tokens, hence a floor above the loop's 700 tokens. Server-side fallback (beta) lets
the API rerun a request its classifiers decline on the model it recommends; a refusal that still
comes back is a provider failure, and the chain moves on to Gemini then Groq. So is a stream
that ends without a stop reason (cut connection): its text is incomplete.

One SDK client per key and event loop, kept for the life of the process (one connection pool,
no new TLS handshake per round); the delay is set per request (ANTHROPIC_TIMEOUT_S, 20 s by
default, shortened by the chain near the deadline of the answer). The cost of each round is
priced from its usage (PRICES) for the daily cap in dollars (api/agent/ratelimit.py).

Settings: ANTHROPIC_API_KEY, ANTHROPIC_MODEL (default claude-opus-5-5), ANTHROPIC_EFFORT,
ANTHROPIC_TIMEOUT_S, ANTHROPIC_BASE_URL (optional, the SDK default otherwise). The key never reaches a log, an error
message or a response.
"""

from __future__ import annotations

import asyncio
import hashlib
import json
import logging
import re
from collections import OrderedDict
from typing import Any

import anthropic
import httpx2

from api.agent.llm import ANTHROPIC_CONTENT, STABLE_CHARS, Provider, ProviderError, Reply, setting

log = logging.getLogger("api.agent.llm_anthropic")

EFFORTS = ("low", "medium", "high")
# Thinking counts in max_tokens: at effort low it stays short, but a 700-token cap sized for a
# model without thinking would cut the reply. Four times the loop's budget, at least 4 096 tokens
# (the loop's second try at 1 400 then gets 5 600). Only the tokens produced are billed.
MIN_MAX_TOKENS = 4096
# Credit used up, invalid key, unknown model: kept aside 30 min, so the chain goes straight to the
# next provider instead of paying one failed round trip per question.
LONG_COOLDOWN_S = 1800
# A 400 on the first round of a one-message question is not caused by a long history: likely the
# account (credit expired with a new wording). Kept aside 5 min.
FIRST_ROUND_400_COOLDOWN_S = 300
DEFAULT_TIMEOUT_S = 20.0
# Stop reasons of a complete answer; any other (None after a cut stream, pause_turn) is a failure.
COMPLETE = ("end_turn", "tool_use", "stop_sequence")
LENGTH = ("max_tokens", "model_context_window_exceeded")
# Dollars per million tokens: input, output, cache read, cache write (5 min). Claude Opus 5.5 from
# shared/models.md; a server-side fallback bills at the fallback model's rates (Claude Opus 5,
# Opus 4.8). An unknown model is priced like the dearest one.
PRICES = {
    "claude-opus-5-5": (4.0, 20.0, 0.20, 5.0),
    "claude-opus-5": (5.0, 25.0, 0.50, 6.25),
    "claude-opus-4-8": (5.0, 25.0, 0.50, 6.25),
}
DEAREST = (5.0, 25.0, 0.50, 6.25)
FALLBACK_BETA = "server-side-fallback-2026-07-01"
_ID = re.compile(r"[^A-Za-z0-9_-]")


def effort() -> str:
    v = setting("ANTHROPIC_EFFORT", "medium").strip().lower()
    return v if v in EFFORTS else "medium"


def request_timeout() -> float:
    try:
        v = float(setting("ANTHROPIC_TIMEOUT_S", str(DEFAULT_TIMEOUT_S)))
    except ValueError:
        return DEFAULT_TIMEOUT_S
    return v if v > 0 else DEFAULT_TIMEOUT_S


def output_budget(max_tokens: int) -> int:
    return max(MIN_MAX_TOKENS, 4 * max_tokens)


def _tool_id(raw: Any, fallback: str) -> str:
    """tool_use ids accept [A-Za-z0-9_-] only; ids from another provider are cleaned the same way
    on the tool_use and on its tool_result."""
    s = _ID.sub("_", str(raw or ""))
    return s or fallback


def convert_tools(tools: list[dict] | None) -> list[dict]:
    out = []
    for t in tools or []:
        fn = t.get("function") or {}
        if not fn.get("name"):
            continue
        d: dict[str, Any] = {"name": fn["name"]}
        if fn.get("description"):
            d["description"] = fn["description"]
        d["input_schema"] = fn.get("parameters") or {"type": "object", "properties": {}}
        out.append(d)
    return out


def _text_blocks(content: Any) -> list[dict]:
    if isinstance(content, str):
        return [{"type": "text", "text": content}] if content.strip() else []
    out = []
    for part in content or []:
        if isinstance(part, dict) and part.get("type") == "text" and str(part.get("text") or "").strip():
            out.append({"type": "text", "text": part["text"]})
    return out


def _arguments(raw: Any) -> dict:
    if isinstance(raw, dict):
        return raw
    try:
        v = json.loads(raw) if isinstance(raw, str) and raw.strip() else {}
    except json.JSONDecodeError:
        v = {}
    return v if isinstance(v, dict) else {}


def convert_messages(messages: list[dict]) -> tuple[list[dict], list[dict]]:
    """(system blocks, messages) of the Messages API from the loop's OpenAI-style history."""
    system: list[dict] = []
    out: list[dict] = []

    def push(role: str, blocks: list[dict]) -> None:
        if not blocks:
            return
        if out and out[-1]["role"] == role:  # consecutive tool results or user texts: one turn
            out[-1]["content"].extend(blocks)
        else:
            out.append({"role": role, "content": list(blocks)})

    for k, m in enumerate(messages):
        role = m.get("role")
        if role == "system":
            text = m.get("content") if isinstance(m.get("content"), str) else ""
            n = m.get(STABLE_CHARS)
            if not system and isinstance(n, int) and 0 < n <= len(text):
                system.append({"type": "text", "text": text[:n], "cache_control": {"type": "ephemeral"}})
                if text[n:].strip():
                    system.append({"type": "text", "text": text[n:]})
            elif text.strip():
                system.append({"type": "text", "text": text})
        elif role == "user":
            push("user", _text_blocks(m.get("content")))
        elif role == "assistant":
            raw = m.get(ANTHROPIC_CONTENT)
            if raw:  # Claude's own blocks, thinking included: passed back unchanged
                push("assistant", [dict(b) for b in raw])
                continue
            blocks = _text_blocks(m.get("content"))
            for i, c in enumerate(m.get("tool_calls") or []):
                fn = c.get("function") or {}
                if not fn.get("name"):
                    continue
                blocks.append({"type": "tool_use", "id": _tool_id(c.get("id"), f"call_{k}_{i}"),
                               "name": fn["name"], "input": _arguments(fn.get("arguments"))})
            push("assistant", blocks)
        elif role == "tool":
            block: dict[str, Any] = {"type": "tool_result",
                                     "tool_use_id": _tool_id(m.get("tool_call_id"), f"call_{k}")}
            content = m.get("content")
            if isinstance(content, str) and content:
                block["content"] = content
            push("user", [block])
    while out and out[0]["role"] != "user":  # the oldest answer of a cut history: dropped
        out.pop(0)
    if not out:
        raise ProviderError("provider", "anthropic: aucun message", None, "anthropic")
    if out[-1]["role"] != "user":  # an assistant turn last would be a prefill, refused
        raise ProviderError("provider", "anthropic: le dernier message n'est pas de l'utilisateur", None,
                            "anthropic")
    return system, out


def _uses_tools(msgs: list[dict]) -> list[str]:
    """Names of the tools called in the history (empty: no tool block)."""
    names: list[str] = []
    seen = False
    for m in msgs:
        for b in m["content"]:
            if b.get("type") in ("tool_use", "tool_result"):
                seen = True
            if b.get("type") == "tool_use" and b.get("name") not in names:
                names.append(b["name"])
    return names if seen else []


def build_params(provider: Provider, messages: list[dict], tools: list[dict] | None, max_tokens: int,
                 declared: list[dict] | None = None) -> dict:
    system, msgs = convert_messages(messages)
    params: dict[str, Any] = {
        "model": provider.model, "max_tokens": output_budget(max_tokens), "messages": msgs,
        "output_config": {"effort": effort()}, "cache_control": {"type": "ephemeral"},
        "betas": [FALLBACK_BETA], "fallbacks": "default",
    }
    if system:
        params["system"] = system
    if tools:
        params["tools"] = convert_tools(tools)
        params["tool_choice"] = {"type": "auto"}
    else:
        called = _uses_tools(msgs)
        if called or any(b.get("type") == "tool_result" for m in msgs for b in m["content"]):
            decl = convert_tools(declared) or [
                {"name": n, "input_schema": {"type": "object", "properties": {}}} for n in called]
            if decl:
                params["tools"] = decl
                params["tool_choice"] = {"type": "none"}
    return params


def _block(b: Any) -> dict:
    d = b.to_dict(mode="json", exclude_none=True) if hasattr(b, "to_dict") else dict(b)
    d.pop("parsed_output", None)  # SDK helper field, not part of the API block
    return d


def echo_ready(blocks: list[dict]) -> list[dict]:
    """After a fallback inside the answer, the blocks of the declining model before the last
    `fallback` block are not passed back, except text; the `fallback` block stays in place."""
    last = max((i for i, b in enumerate(blocks) if b.get("type") == "fallback"), default=None)
    if last is None:
        return blocks
    return [b for i, b in enumerate(blocks) if i >= last or b.get("type") in ("text", "fallback")]


def _count(u: Any) -> int:
    return sum(int(getattr(u, k, 0) or 0) for k in
               ("input_tokens", "output_tokens", "cache_creation_input_tokens", "cache_read_input_tokens"))


def usage_tokens(usage: Any) -> int:
    """Input + output + cache tokens; every attempt when the server ran a fallback."""
    its = getattr(usage, "iterations", None) or []
    return sum(_count(i) for i in its) if its else _count(usage)


def _price(u: Any, model: str) -> float:
    pin, pout, pread, pwrite = PRICES.get(model, DEAREST)
    n = {k: int(getattr(u, k, 0) or 0) for k in
         ("input_tokens", "output_tokens", "cache_read_input_tokens", "cache_creation_input_tokens")}
    return (n["input_tokens"] * pin + n["output_tokens"] * pout + n["cache_read_input_tokens"] * pread
            + n["cache_creation_input_tokens"] * pwrite) / 1e6


def usage_cost(usage: Any, model: str) -> float:
    """Dollars of one round; every attempt when the server ran a fallback (`usage.iterations` is
    the per-attempt source of truth, each at its own model's rates)."""
    its = getattr(usage, "iterations", None) or []
    if not its:
        return _price(usage, model)
    return sum(_price(i, getattr(i, "model", None) or model) for i in its)


def to_reply(msg: Any, provider: str) -> Reply:
    stop = msg.stop_reason
    if stop == "refusal":  # classifiers (or the fallback model too) declined: next provider
        raise ProviderError("provider", f"{provider}: refus du modèle", None, provider)
    if stop not in COMPLETE and stop not in LENGTH:  # stream cut before message_delta, pause_turn
        raise ProviderError("provider", f"{provider}: réponse incomplète ({stop})", None, provider)
    blocks = echo_ready([_block(b) for b in msg.content])
    text = "".join(b.get("text", "") for b in blocks if b.get("type") == "text")
    calls = [{"id": b["id"], "type": "function",
              "function": {"name": b["name"], "arguments": json.dumps(b.get("input") or {}, ensure_ascii=False)}}
             for b in blocks if b.get("type") == "tool_use"]
    length = stop in LENGTH
    if length:
        calls = []  # a tool input cut by max_tokens is never run
    finish = "length" if length else ("tool_calls" if calls else "stop")
    u = msg.usage
    log.info("%s %s : %s, entrée %s, cache lu %s, cache écrit %s, sortie %s", provider, msg.model, stop,
             getattr(u, "input_tokens", 0), getattr(u, "cache_read_input_tokens", 0),
             getattr(u, "cache_creation_input_tokens", 0), getattr(u, "output_tokens", 0))
    return Reply(content=text, tool_calls=calls, provider=provider, model=msg.model or "",
                 tokens=usage_tokens(u), finish_reason=finish, raw_content=blocks if calls else None,
                 cost_usd=usage_cost(u, msg.model or ""))


def _retry_after(exc: anthropic.APIStatusError) -> int | None:
    try:
        v = exc.response.headers.get("retry-after")
    except AttributeError:
        return None
    try:
        return max(0, int(float(v))) if v else None
    except ValueError:
        return None


def _billing(exc: anthropic.APIStatusError) -> bool:
    """Credit used up or spending cap reached: the account will not answer for a while."""
    msg = (exc.api_message or "").lower()
    return (exc.status_code == 402 or exc.type == "billing_error"
            or exc.error_code == "enforced_spend_limit_reached"
            or (exc.status_code == 400 and "credit balance" in msg))


# SDK clients kept for the process: (key digest, base URL, transport, event loop) -> client.
_clients: OrderedDict[tuple, anthropic.AsyncAnthropic] = OrderedDict()
MAX_CLIENTS = 8


def client_for(provider: Provider, transport: Any = None) -> anthropic.AsyncAnthropic:
    """One client (one connection pool) per key, base URL and event loop, made on first use."""
    loop = asyncio.get_running_loop()
    digest = hashlib.sha256(provider.key.encode()).hexdigest()  # the key itself is not a dict key
    k = (digest, provider.base_url or "", transport, loop)
    c = _clients.get(k)
    if c is None:
        http = anthropic.DefaultAsyncHttpxClient(transport=transport) if transport else None
        # No retry inside the SDK: the chain moves to the next provider at once.
        c = anthropic.AsyncAnthropic(api_key=provider.key, base_url=provider.base_url or None, max_retries=0,
                                     timeout=DEFAULT_TIMEOUT_S, http_client=http)
        _clients[k] = c
        while len(_clients) > MAX_CLIENTS:  # an old event loop (tests) or a former key
            _clients.popitem(last=False)
    else:
        _clients.move_to_end(k)
    return c


def _first_round(params: dict) -> bool:
    msgs = params.get("messages") or []
    return len(msgs) == 1 and not any(b.get("type") == "tool_result" for b in msgs[0]["content"])


class AnthropicAdapter:
    """Messages API of Claude through the SDK, streamed (messages.stream + get_final_message)."""

    def __init__(self, provider: Provider, transport: Any = None, timeout: float = DEFAULT_TIMEOUT_S,
                 declared: list[dict] | None = None):
        self.provider = provider
        self.transport = transport  # httpx2 transport, for the tests
        self.timeout = timeout
        self.declared = declared  # tools of the conversation, declared again on a round without tools

    async def _request(self, params: dict) -> Any:
        client = client_for(self.provider, self.transport)
        async with client.beta.messages.stream(**params, timeout=self.timeout) as stream:
            return await stream.get_final_message()

    async def complete(self, messages: list[dict], tools: list[dict] | None, max_tokens: int) -> Reply:
        name = self.provider.name
        params = build_params(self.provider, messages, tools, max_tokens, self.declared)
        try:
            msg = await asyncio.wait_for(self._request(params), self.timeout)
        except TimeoutError:
            raise ProviderError("timeout", f"{name}: délai dépassé", None, name) from None
        except anthropic.RateLimitError as exc:
            if isinstance(exc, anthropic.EnforcedSpendLimitReachedError) or _billing(exc):
                # spending cap of the account: a 429 for the SDK, but it lasts
                raise ProviderError("provider", f"{name}: crédit épuisé", LONG_COOLDOWN_S, name) from None
            raise ProviderError("quota", f"{name}: 429", _retry_after(exc), name) from None
        except anthropic.APITimeoutError:
            raise ProviderError("timeout", f"{name}: délai dépassé", None, name) from None
        except anthropic.APIConnectionError as exc:
            raise ProviderError("provider", f"{name}: {type(exc).__name__}", None, name) from None
        except (anthropic.AuthenticationError, anthropic.PermissionDeniedError, anthropic.NotFoundError) as exc:
            raise ProviderError("provider", f"{name}: {exc.status_code}", LONG_COOLDOWN_S, name) from None
        except anthropic.APIStatusError as exc:
            # status, type and error code only (never the message, never the key)
            log.info("%s : %s %s %s", name, exc.status_code, exc.type, exc.error_code)
            if _billing(exc):
                raise ProviderError("provider", f"{name}: crédit épuisé", LONG_COOLDOWN_S, name) from None
            if exc.status_code >= 500:
                wait = _retry_after(exc)
            elif exc.status_code == 400 and _first_round(params):
                wait = FIRST_ROUND_400_COOLDOWN_S
            else:
                wait = None
            raise ProviderError("provider", f"{name}: {exc.status_code}", wait, name) from None
        except httpx2.TimeoutException:  # read timeout after the 200: the SDK does not wrap it
            raise ProviderError("timeout", f"{name}: délai dépassé", None, name) from None
        except (anthropic.AnthropicError, httpx2.HTTPError, OSError, ValueError) as exc:
            # connection cut in the middle of the stream (raised as is by the SDK), unreadable
            # stream, missing credentials
            raise ProviderError("provider", f"{name}: {type(exc).__name__}", None, name) from None
        return to_reply(msg, name)
