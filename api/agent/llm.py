"""The ordered chain of providers, one OpenAI compatible adapter (httpx, streamed) and the
Claude adapter (official SDK, api/agent/llm_anthropic.py).

Providers, in the order of AGENT_PROVIDERS (comma separated, default "anthropic,gemini,groq":
Claude first, Gemini then Groq as fallbacks; a provider without its key is skipped):
- anthropic: key ANTHROPIC_API_KEY, model ANTHROPIC_MODEL (default claude-opus-5-5), effort
  ANTHROPIC_EFFORT (medium by default), ANTHROPIC_BASE_URL optional;
- free: FREE_LLM_BASE_URL (default http://127.0.0.1:3001/v1), key FREE_LLM_API, model
  FREE_LLM_MODEL (default "auto"). A local relay to free third-party services: local tests only,
  never in production;
- groq: GROQ_BASE_URL, key GROQ_API_KEY, model GROQ_MODEL;
- gemini: GEMINI_BASE_URL, key GEMINI_API_KEY, model GEMINI_MODEL, only when AGENT_GEMINI=1.
  Default gemini-3.1-flash-lite: gemini-2.5-flash is closed to new keys, the free tier of
  gemini-3-flash-preview allows 20 requests a day (about five answers), and the reasoning level
  "minimal" sent to Gemini 3 is refused by gemini-3.5-flash and later. Gemini 3 needs the thought
  signature of its function calls back (`extra_content` of the tool call, see `outgoing`).

Keys are read on the server (environment, then the git-ignored .env for local runs) and never
written to a log, an error message or a response. A 429 or a 5xx moves to the next provider
(a Retry-After keeps the provider aside for that long; Claude's used-up credit or refused key,
30 min; a provider that let its whole delay pass, 2 min). A provider over its daily cap
(api/agent/ratelimit.py) is skipped. Each request gets the delay of its provider (Claude
ANTHROPIC_TIMEOUT_S, 20 s by default), cut so that a fallback still has AGENT_FALLBACK_RESERVE_S
(10 s) before the deadline of the answer. When every provider failed the caller switches to the
guided mode.

Messages follow the OpenAI chat format. Keys starting with "_" are private to one adapter (the
cached head of the system prompt, Claude's own content blocks): OpenAICompat removes them.
"""

from __future__ import annotations

import asyncio
import json
import logging
import os
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import httpx

log = logging.getLogger("api.agent.llm")

ROOT = Path(__file__).resolve().parents[2]
KNOWN = ("free", "groq", "gemini", "anthropic")
DEFAULT_ORDER = "anthropic,gemini,groq"
# Private message keys (removed before an OpenAI-compatible request).
STABLE_CHARS = "_stable_chars"  # system message: length of its head that never changes
ANTHROPIC_CONTENT = "_anthropic_content"  # assistant message: Claude's blocks, thinking included
DEFAULTS: dict[str, dict[str, str]] = {
    "free": {"base": "http://127.0.0.1:3001/v1", "model": "auto", "key": "FREE_LLM_API",
             "base_var": "FREE_LLM_BASE_URL", "model_var": "FREE_LLM_MODEL"},
    "groq": {"base": "https://api.groq.com/openai/v1", "model": "openai/gpt-oss-120b",
             "key": "GROQ_API_KEY", "base_var": "GROQ_BASE_URL", "model_var": "GROQ_MODEL"},
    "gemini": {"base": "https://generativelanguage.googleapis.com/v1beta/openai",
               "model": "gemini-3.1-flash-lite", "key": "GEMINI_API_KEY", "base_var": "GEMINI_BASE_URL",
               "model_var": "GEMINI_MODEL"},
    # base "": the SDK default (it also reads ANTHROPIC_BASE_URL itself).
    "anthropic": {"base": "", "model": "claude-opus-5-5", "key": "ANTHROPIC_API_KEY",
                  "base_var": "ANTHROPIC_BASE_URL", "model_var": "ANTHROPIC_MODEL"},
}

_dotenv_cache: dict[str, dict[str, str]] = {}


def _dotenv() -> dict[str, str]:
    """Variables of the local .env (AGENT_ENV_FILE, empty to disable). Values stay in memory."""
    path = os.environ.get("AGENT_ENV_FILE", str(ROOT / ".env"))
    if not path:
        return {}
    if path not in _dotenv_cache:
        out: dict[str, str] = {}
        p = Path(path)
        if p.is_file():
            for line in p.read_text(encoding="utf-8", errors="ignore").splitlines():
                line = line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                k, v = line.split("=", 1)
                out[k.strip()] = v.strip().strip('"').strip("'")
        _dotenv_cache[path] = out
    return _dotenv_cache[path]


def setting(name: str, default: str = "") -> str:
    v = os.environ.get(name)
    if v is None:
        v = _dotenv().get(name, default)
    return v


@dataclass
class Provider:
    name: str
    base_url: str
    model: str
    key: str = field(repr=False)  # never printed

    @property
    def configured(self) -> bool:
        return bool(self.key)


def _production() -> bool:
    return bool(os.environ.get("RENDER")) or setting("ENV").lower() in ("production", "prod")


def _local(url: str) -> bool:
    from urllib.parse import urlparse

    host = (urlparse(url).hostname or "").lower()
    return host in ("localhost", "127.0.0.1", "::1") or host.endswith(".localhost")


def provider_order() -> list[str]:
    raw = setting("AGENT_PROVIDERS", DEFAULT_ORDER)
    names = [n.strip().lower() for n in raw.split(",") if n.strip()]
    out = []
    for n in names:
        if n not in KNOWN or n in out:
            continue
        if n == "gemini" and setting("AGENT_GEMINI") != "1":
            continue
        if n == "free":
            # A relay to free third-party services: local tests only, never in production.
            base = setting(DEFAULTS["free"]["base_var"], DEFAULTS["free"]["base"])
            if _production() or not _local(base):
                log.warning("fournisseur free ignoré : usage local seulement")
                continue
        out.append(n)
    return out


def make_provider(name: str) -> Provider:
    d = DEFAULTS[name]
    return Provider(name=name, base_url=setting(d["base_var"], d["base"]).rstrip("/"),
                    model=setting(d["model_var"], d["model"]), key=setting(d["key"]))


def providers() -> list[Provider]:
    """Configured providers (a key is present), in order."""
    return [p for p in (make_provider(n) for n in provider_order()) if p.configured]


class ProviderError(Exception):
    """A provider failed. `code` is a contract error code; the message never holds a key."""

    def __init__(self, code: str, detail: str, retry_after: int | None = None, provider: str = ""):
        super().__init__(detail)
        self.code = code
        self.retry_after = retry_after
        self.provider = provider


@dataclass
class Reply:
    """Assistant message of one round, as returned by the provider."""

    content: str
    tool_calls: list[dict[str, Any]]
    provider: str
    model: str
    tokens: int = 0
    finish_reason: str | None = None  # "length": cut by max_tokens
    cost_usd: float = 0.0  # priced from the usage (Claude only; the free tiers count tokens)
    # Claude's content blocks (thinking included), passed back unchanged on the next round.
    raw_content: list[dict[str, Any]] | None = field(default=None, repr=False)

    def message(self) -> dict[str, Any]:
        """Message to append to the conversation: content empty when it carries tool calls."""
        msg: dict[str, Any] = {"role": "assistant", "content": "" if self.tool_calls else self.content}
        if self.tool_calls:
            msg["tool_calls"] = self.tool_calls
        if self.raw_content:
            msg[ANTHROPIC_CONTENT] = self.raw_content
        return msg


def public(msg: dict[str, Any]) -> dict[str, Any]:
    """The message without its private keys: Groq and Gemini refuse an unknown field."""
    return {k: v for k, v in msg.items() if not k.startswith("_")}


def _retry_after(resp: httpx.Response) -> int | None:
    v = resp.headers.get("retry-after")
    if not v:
        return None
    try:
        return max(0, int(float(v)))
    except ValueError:
        return None


def merge_tool_deltas(acc: dict[int, dict[str, Any]], deltas: list[dict[str, Any]]) -> None:
    """Assemble streamed tool_calls by index (id and name arrive once, arguments in pieces).
    Gemini sends each call whole, without index: a new id under a used index is a new call."""
    for i, d in enumerate(deltas):
        idx = d.get("index", i)
        if d.get("id") and acc.get(idx, {}).get("id") not in (None, "", d["id"]):
            idx = max(acc) + 1
        cur = acc.setdefault(idx, {"id": "", "type": "function", "function": {"name": "", "arguments": ""}})
        if d.get("id"):
            cur["id"] = d["id"]
        fn = d.get("function") or {}
        if fn.get("name") and not cur["function"]["name"]:  # sent once, with the first piece
            cur["function"]["name"] = fn["name"]
        if fn.get("arguments"):
            cur["function"]["arguments"] += fn["arguments"]
        if d.get("extra_content"):  # Gemini 3: thought signature, to be passed back as is
            cur["extra_content"] = d["extra_content"]


# Gemini 3 refuses (400) a function call of the history without its thought signature. A call
# written by another provider (Claude, Groq) has none: the value documented by Google for such
# traces skips the check, on the first call of the turn (the only one that carries a signature).
SKIP_SIGNATURE = {"google": {"thought_signature": "skip_thought_signature_validator"}}


def outgoing(msg: dict[str, Any], provider: str) -> dict[str, Any]:
    """The message as sent to an OpenAI-compatible provider: private keys removed; thought
    signatures for Gemini only (Groq refuses an unknown field)."""
    m = public(msg)
    calls = m.get("tool_calls")
    if not calls:
        return m
    if provider != "gemini":
        m["tool_calls"] = [{k: v for k, v in c.items() if k != "extra_content"} for c in calls]
    elif not any(c.get("extra_content") for c in calls):
        m["tool_calls"] = [{**c, "extra_content": SKIP_SIGNATURE} if i == 0 else c for i, c in enumerate(calls)]
    return m


class OpenAICompat:
    """Chat completions of one provider, streamed, with tool calls assembled by index."""

    def __init__(self, provider: Provider, transport: httpx.AsyncBaseTransport | None = None,
                 timeout: float = 40.0):
        self.provider = provider
        self.transport = transport
        self.timeout = timeout

    def _body(self, messages: list[dict], tools: list[dict] | None, max_tokens: int) -> dict:
        body: dict[str, Any] = {"model": self.provider.model,
                                "messages": [outgoing(m, self.provider.name) for m in messages],
                                "max_tokens": max_tokens, "stream": True, "temperature": 0.2}
        if tools:
            body["tools"] = tools
            body["tool_choice"] = "auto"
        if self.provider.name == "gemini" and self.provider.model.startswith("gemini-3"):
            body["reasoning_effort"] = "minimal"
        if self.provider.name in ("groq", "free"):
            body["stream_options"] = {"include_usage": True}
        return body

    async def complete(self, messages: list[dict], tools: list[dict] | None, max_tokens: int) -> Reply:
        p = self.provider
        headers = {"Authorization": f"Bearer {p.key}", "Content-Type": "application/json"}
        text: list[str] = []
        calls: dict[int, dict[str, Any]] = {}
        tokens = 0
        finish = None
        model = p.model
        try:
            async with httpx.AsyncClient(transport=self.transport, timeout=self.timeout) as client:
                async with client.stream("POST", f"{p.base_url}/chat/completions", headers=headers,
                                         json=self._body(messages, tools, max_tokens)) as resp:
                    if resp.status_code == 429:
                        raise ProviderError("quota", f"{p.name}: 429", _retry_after(resp), p.name)
                    if resp.status_code in (401, 403):
                        raise ProviderError("provider", f"{p.name}: {resp.status_code}", None, p.name)
                    if resp.status_code >= 400:
                        raise ProviderError("provider", f"{p.name}: {resp.status_code}",
                                            _retry_after(resp), p.name)
                    async for line in resp.aiter_lines():
                        line = line.strip()
                        if not line.startswith("data:"):
                            continue
                        data = line[5:].strip()
                        if data == "[DONE]":
                            break
                        try:
                            chunk = json.loads(data)
                        except json.JSONDecodeError:
                            continue
                        if chunk.get("error"):
                            raise ProviderError("provider", f"{p.name}: erreur dans le flux", None, p.name)
                        model = chunk.get("model") or model
                        usage = chunk.get("usage") or {}
                        tokens = usage.get("total_tokens") or tokens
                        for choice in chunk.get("choices") or []:
                            finish = choice.get("finish_reason") or finish
                            delta = choice.get("delta") or {}
                            if delta.get("content"):
                                text.append(delta["content"])
                            if delta.get("tool_calls"):
                                merge_tool_deltas(calls, delta["tool_calls"])
        except ProviderError:
            raise
        except httpx.TimeoutException:
            raise ProviderError("timeout", f"{p.name}: délai dépassé", None, p.name) from None
        except httpx.HTTPError as exc:  # connection refused, protocol error: no header in the text
            raise ProviderError("provider", f"{p.name}: {type(exc).__name__}", None, p.name) from None
        tool_calls = []
        for idx in sorted(calls):
            c = calls[idx]
            if not c["function"]["name"]:
                continue
            c["id"] = c["id"] or f"call_{idx}"
            tool_calls.append(c)
        content = "".join(text)
        if not tokens:
            tokens = (sum(len(m.get("content") or "") for m in messages) + len(content)) // 4
        return Reply(content=content, tool_calls=tool_calls, provider=p.name, model=model, tokens=tokens,
                     finish_reason=finish)


# Providers set aside after a 429 with Retry-After: name -> monotonic time when usable again.
_cooldown: dict[str, float] = {}
TIMEOUT_COOLDOWN_S = 120  # a provider that let its whole delay pass: the next questions skip it
OPENAI_TIMEOUT_S = 40.0


def cooling(name: str) -> bool:
    """The provider is kept aside after a 429 or a 5xx (Retry-After not over)."""
    return _cooldown.get(name, 0) > time.monotonic()


class LLMChain:
    """Providers tried in order. `complete` raises ProviderError when every one failed."""

    def __init__(self, provs: list[Provider] | None = None,
                 transport: httpx.AsyncBaseTransport | None = None, anthropic_transport: Any = None):
        self.providers = providers() if provs is None else provs
        self.transport = transport
        self.anthropic_transport = anthropic_transport  # httpx2 transport of the SDK, for the tests
        self.current: Provider | None = self.providers[0] if self.providers else None
        # Tools of the conversation: a round without tools still declares them to Claude when
        # the history holds tool calls.
        self.tools: list[dict] | None = None
        # time.monotonic() at which the answer is cut (set by the router): a provider that hangs
        # must leave a fallback the time to answer.
        self.deadline: float | None = None

    def adapter(self, p: Provider, timeout: float | None = None) -> Any:
        if p.name == "anthropic":
            from api.agent.llm_anthropic import AnthropicAdapter, request_timeout

            return AnthropicAdapter(p, self.anthropic_transport, timeout=timeout or request_timeout(),
                                    declared=self.tools)
        return OpenAICompat(p, self.transport, timeout=timeout or OPENAI_TIMEOUT_S)

    def _timeout(self, p: Provider, has_next: bool) -> tuple[float, bool]:
        """(delay of this request, True when it is the provider's full delay)."""
        if p.name == "anthropic":
            from api.agent.llm_anthropic import request_timeout

            full = request_timeout()
        else:
            full = OPENAI_TIMEOUT_S
        if self.deadline is None:
            return full, True
        left = self.deadline - time.monotonic()
        if has_next:
            left -= float(setting("AGENT_FALLBACK_RESERVE_S", "10"))
        t = max(min(full, 1.0), min(full, left))  # at least one second, never more than the full delay
        return t, t >= full

    @property
    def available(self) -> bool:
        return bool(self.providers)

    @property
    def provider(self) -> str | None:
        return self.current.name if self.current else None

    @property
    def model(self) -> str | None:
        return self.current.model if self.current else None

    async def complete(self, messages: list[dict], tools: list[dict] | None, max_tokens: int) -> Reply:
        last: ProviderError | None = None
        if tools:
            self.tools = tools
        now = time.monotonic()
        from api.agent.ratelimit import budget_left, seconds_to_tomorrow

        order = sorted(self.providers, key=lambda p: (self.current is not None and p is not self.current))
        for i, p in enumerate(order):
            if _cooldown.get(p.name, 0) > now:
                last = ProviderError("quota", f"{p.name}: en attente", int(_cooldown[p.name] - now), p.name)
                continue
            if not budget_left(p.name):
                last = ProviderError("quota", f"{p.name}: plafond du jour atteint", seconds_to_tomorrow(), p.name)
                continue
            timeout, full = self._timeout(p, has_next=i < len(order) - 1)
            try:
                try:
                    reply = await self.adapter(p, timeout).complete(messages, tools, max_tokens)
                except ProviderError as exc:  # a short wait (per-minute cap): wait once, same provider
                    wait = exc.retry_after
                    if exc.code != "quota" or wait is None or wait > float(setting("AGENT_RETRY_WAIT_S", "8")):
                        raise
                    log.info("fournisseur %s : nouvel essai dans %s s", p.name, wait)
                    await asyncio.sleep(wait)
                    reply = await self.adapter(p, timeout).complete(messages, tools, max_tokens)
            except ProviderError as exc:
                log.warning("fournisseur %s indisponible (%s, %s)", p.name, exc.code, exc)
                if exc.retry_after:
                    _cooldown[p.name] = time.monotonic() + exc.retry_after
                elif exc.code == "timeout" and full:
                    _cooldown[p.name] = time.monotonic() + TIMEOUT_COOLDOWN_S
                last = exc
                continue
            self.current = p
            return reply
        if last is None:
            raise ProviderError("no_key", "aucun fournisseur configuré")
        raise last
