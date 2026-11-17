"""Limits of the assistant: a token bucket per client IP and a cap of LLM tokens per day.

- AGENT_RATE_BURST (default 8) requests at once, refilled at AGENT_RATE_PER_MIN (default 6) per
  minute, per IP. X-Forwarded-For is read only behind a proxy (AGENT_TRUSTED_HOPS, default 0 in
  local runs, 1 on the host): the address added by the last trusted proxy, never the first
  address, which the client writes itself.
- A daily cap per provider, until the next UTC day: ANTHROPIC_DAILY_USD (default 8) dollars for
  Claude, priced from its usage (a cache read costs 0.05 times a fresh input token, so tokens alone
  would stop it after a few questions); AGENT_DAILY_TOKENS (default 300000) tokens for each other
  provider. A provider over its cap is skipped by the chain; the assistant answers in guided mode
  only when every provider of the chain is over its cap.
In memory, per process: enough for one small instance; a restart resets the counters.
"""

from __future__ import annotations

import os
import time
from datetime import datetime, timezone
from threading import Lock

from starlette.requests import Request

_lock = Lock()
_buckets: dict[str, tuple[float, float]] = {}  # ip -> (tokens, last refill)
_day: dict = {"day": 0, "tokens": {}, "usd": {}}  # provider -> tokens, provider -> dollars
MAX_IPS = 10000


def _num(name: str, default: float) -> float:
    try:
        return float(os.environ.get(name, default))
    except ValueError:
        return default


def client_ip(request: Request) -> str:
    peer = request.client.host if request.client else "inconnu"
    hops = int(_num("AGENT_TRUSTED_HOPS", 0))
    fwd = request.headers.get("x-forwarded-for")
    if hops <= 0 or not fwd:
        return peer[:64]
    chain = [a.strip() for a in fwd.split(",") if a.strip()]
    # Each trusted proxy appends the address it saw: the hops-th entry from the end is the client.
    return (chain[-hops] if len(chain) >= hops else chain[0])[:64]


def take(ip: str, burst_factor: float = 1.0) -> int | None:
    """None when the request may go, else the seconds to wait."""
    burst = _num("AGENT_RATE_BURST", 8) * burst_factor
    rate = _num("AGENT_RATE_PER_MIN", 6) * burst_factor / 60.0
    now = time.monotonic()
    with _lock:
        tokens, last = _buckets.get(ip, (burst, now))
        tokens = min(burst, tokens + (now - last) * rate)
        if tokens < 1:
            _buckets[ip] = (tokens, now)
            return max(1, int((1 - tokens) / rate) + 1) if rate > 0 else 3600
        _buckets[ip] = (tokens - 1, now)
        if len(_buckets) > MAX_IPS:  # forget the oldest clients
            for k in sorted(_buckets, key=lambda k: _buckets[k][1])[: MAX_IPS // 10]:
                _buckets.pop(k, None)
    return None


def _today() -> int:
    return int(datetime.now(timezone.utc).strftime("%Y%m%d"))


def _roll() -> None:
    if _day["day"] != _today():
        _day.update(day=_today(), tokens={}, usd={})


def budget_left(provider: str = "") -> bool:
    """The provider is under its daily cap (dollars for Claude, tokens for the others)."""
    with _lock:
        _roll()
        if provider == "anthropic":
            return _day["usd"].get(provider, 0.0) < _num("ANTHROPIC_DAILY_USD", 8)
        return _day["tokens"].get(provider, 0) < _num("AGENT_DAILY_TOKENS", 300000)


def any_budget_left(providers: list[str]) -> bool:
    return any(budget_left(p) for p in providers)


def spend(tokens: int, provider: str = "", usd: float = 0.0) -> None:
    with _lock:
        _roll()
        _day["tokens"][provider] = _day["tokens"].get(provider, 0) + max(0, int(tokens))
        _day["usd"][provider] = _day["usd"].get(provider, 0.0) + max(0.0, float(usd))


def seconds_to_tomorrow() -> int:
    now = datetime.now(timezone.utc)
    return int(86400 - (now.hour * 3600 + now.minute * 60 + now.second))


def reset() -> None:
    """Tests only."""
    with _lock:
        _buckets.clear()
        _day.update(day=0, tokens={}, usd={})
