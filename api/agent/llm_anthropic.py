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
set by `output_config.effort` (ANTHROPIC_EFFORT: low by default, medium or high). The thinking
counts in max_tokens, hence a floor above the loop's 700 tokens. Server-side fallback (beta) lets
the API rerun a request its classifiers decline on the model it recommends; a refusal that still
comes back is a provider failure, and the chain moves on to Gemini then Groq.

Settings: ANTHROPIC_API_KEY, ANTHROPIC_MODEL (default claude-opus-5-5), ANTHROPIC_EFFORT,
ANTHROPIC_BASE_URL (optional, the SDK default otherwise). The key never reaches a log, an error
message or a response.
"""

from __future__ import annotations

import asyncio
import json
import logging
import re
from typing import Any

import anthropic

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
FALLBACK_BETA = "server-side-fallback-2026-07-01"
_ID = re.compile(r"[^A-Za-z0-9_-]")


def effort() -> str:
    v = setting("ANTHROPIC_EFFORT", "low").strip().lower()
    return v if v in EFFORTS else "low"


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


def to_reply(msg: Any, provider: str) -> Reply:
    stop = msg.stop_reason
    if stop == "refusal":  # classifiers (or the fallback model too) declined: next provider
        raise ProviderError("provider", f"{provider}: refus du modèle", None, provider)
    blocks = echo_ready([_block(b) for b in msg.content])
    text = "".join(b.get("text", "") for b in blocks if b.get("type") == "text")
    calls = [{"id": b["id"], "type": "function",
              "function": {"name": b["name"], "arguments": json.dumps(b.get("input") or {}, ensure_ascii=False)}}
             for b in blocks if b.get("type") == "tool_use"]
    length = stop in ("max_tokens", "model_context_window_exceeded")
    if length:
        calls = []  # a tool input cut by max_tokens is never run
    finish = "length" if length else ("tool_calls" if calls else "stop")
    u = msg.usage
    log.info("%s %s : %s, entrée %s, cache lu %s, cache écrit %s, sortie %s", provider, msg.model, stop,
             getattr(u, "input_tokens", 0), getattr(u, "cache_read_input_tokens", 0),
             getattr(u, "cache_creation_input_tokens", 0), getattr(u, "output_tokens", 0))
    return Reply(content=text, tool_calls=calls, provider=provider, model=msg.model or "",
                 tokens=usage_tokens(u), finish_reason=finish, raw_content=blocks if calls else None)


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


class AnthropicAdapter:
    """Messages API of Claude through the SDK, streamed (messages.stream + get_final_message)."""

    def __init__(self, provider: Provider, transport: Any = None, timeout: float = 40.0,
                 declared: list[dict] | None = None):
        self.provider = provider
        self.transport = transport  # httpx2 transport, for the tests
        self.timeout = timeout
        self.declared = declared  # tools of the conversation, declared again on a round without tools

    def _client(self) -> anthropic.AsyncAnthropic:
        p = self.provider
        http = anthropic.DefaultAsyncHttpxClient(transport=self.transport) if self.transport else None
        # No retry inside the SDK: the chain moves to the next provider at once.
        return anthropic.AsyncAnthropic(api_key=p.key, base_url=p.base_url or None, max_retries=0,
                                        timeout=self.timeout, http_client=http)

    async def _request(self, params: dict) -> Any:
        async with self._client() as client:
            async with client.beta.messages.stream(**params) as stream:
                return await stream.get_final_message()

    async def complete(self, messages: list[dict], tools: list[dict] | None, max_tokens: int) -> Reply:
        name = self.provider.name
        params = build_params(self.provider, messages, tools, max_tokens, self.declared)
        try:
            msg = await asyncio.wait_for(self._request(params), self.timeout)
        except TimeoutError:
            raise ProviderError("timeout", f"{name}: délai dépassé", None, name) from None
        except anthropic.RateLimitError as exc:
            raise ProviderError("quota", f"{name}: 429", _retry_after(exc), name) from None
        except anthropic.APITimeoutError:
            raise ProviderError("timeout", f"{name}: délai dépassé", None, name) from None
        except anthropic.APIConnectionError as exc:
            raise ProviderError("provider", f"{name}: {type(exc).__name__}", None, name) from None
        except (anthropic.AuthenticationError, anthropic.PermissionDeniedError, anthropic.NotFoundError) as exc:
            raise ProviderError("provider", f"{name}: {exc.status_code}", LONG_COOLDOWN_S, name) from None
        except anthropic.APIStatusError as exc:
            if _billing(exc):
                raise ProviderError("provider", f"{name}: crédit épuisé", LONG_COOLDOWN_S, name) from None
            wait = _retry_after(exc) if exc.status_code >= 500 else None
            raise ProviderError("provider", f"{name}: {exc.status_code}", wait, name) from None
        except (anthropic.AnthropicError, ValueError) as exc:  # unreadable stream, missing credentials
            raise ProviderError("provider", f"{name}: {type(exc).__name__}", None, name) from None
        return to_reply(msg, name)
