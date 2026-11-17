"""Routes of the assistant, included by api.main when this package imports.

- POST /agent/chat: ChatRequest -> text/event-stream (Cache-Control no-cache,
  X-Accel-Buffering no; Starlette's gzip leaves text/event-stream alone). `: ping` every
  AGENT_PING_S seconds (15) while waiting, total deadline AGENT_TIMEOUT_S (45);
- GET /agent/status: mode, providers (configured or not, never the key), translation service;
- POST /agent/translate: French to Mooré (service, else precomputed sentences, else nothing).
"""

from __future__ import annotations

import asyncio
import hashlib
import json
import logging
import os
import time
from collections import OrderedDict
from typing import AsyncIterator

from fastapi import APIRouter, Depends, Request
from fastapi.responses import StreamingResponse

from api.agent import schemas as S
from api.agent.llm import KNOWN, LLMChain, make_provider, provider_order
from api.agent.loop import UNUSABLE_PREFIX, run_chat
from api.agent.ratelimit import budget_left, client_ip, take
from api.agent.tools_ui import service_up, translate as mt_translate

log = logging.getLogger("api.agent.router")
router = APIRouter(prefix="/agent", tags=["assistant"])

SSE_HEADERS = {"Cache-Control": "no-cache", "X-Accel-Buffering": "no", "Connection": "keep-alive"}
_answers: OrderedDict[str, list[str]] = OrderedDict()  # LRU of complete answers to one-message chats
ANSWERS_MAX = 128


def _seconds(name: str, default: float) -> float:
    try:
        return float(os.environ.get(name, default))
    except ValueError:
        return default


def get_chain() -> LLMChain:
    """Providers of this request; tests override it with a scripted model."""
    return LLMChain()


def _cache_key(req: S.ChatRequest) -> str | None:
    if len(req.messages) != 1:
        return None
    body = json.dumps({"q": " ".join(req.messages[0].content.lower().split()), "lang": req.lang,
                       "ctx": req.context.model_dump(mode="json")}, sort_keys=True, ensure_ascii=False)
    return hashlib.sha256(body.encode()).hexdigest()


def _with_session(frame: str, session_id: str) -> str:
    """Cached frames carry the session of the first request; meta gets the new one."""
    if frame.startswith("event: meta"):
        head, _, data = frame.partition("data: ")
        d = json.loads(data)
        d["session_id"] = session_id
        return f"{head}data: {json.dumps(d, ensure_ascii=False, separators=(',', ':'))}\n\n"
    return frame


TIMEOUT_PREFIX = "Le service de langage a mis trop de temps\u00a0: réponse en mode guidé. "


async def _timed_out(req: S.ChatRequest, queue: asyncio.Queue, sent: list[str]) -> AsyncIterator[str]:
    """Past the deadline: the frames already produced, then, when no text reached the reader yet,
    the guided answer (figures from the warehouse, under a second) with its notice, then the
    timeout error. The reader never leaves with tools run and no answer."""
    while not queue.empty():
        f = queue.get_nowait()
        if f is None or f.startswith(("event: done", "event: error")):
            continue
        sent.append(f)
        yield f
    meta = any(f.startswith("event: meta") for f in sent)
    texted = any(f.startswith("event: delta") for f in sent)
    answered = False
    if not texted:
        from api.agent import guided

        if meta:
            yield S.sse(S.EvDelta(text=TIMEOUT_PREFIX))
        try:
            async for ev in guided.answer(req):
                if ev.event == "meta":  # one meta per answer, the notice right after it
                    if not meta:
                        meta = True
                        yield S.sse(ev)
                        yield S.sse(S.EvDelta(text=TIMEOUT_PREFIX))
                    continue
                yield S.sse(ev)
            answered = True
        except Exception:  # noqa: BLE001 - the timeout error is still sent
            log.exception("mode guidé en échec après le délai")
    if not meta:
        yield S.sse(S.EvMeta(session_id=req.session_id, mode="guide", lang=req.lang))
    yield S.sse(S.EvError(code="timeout", message=S.ERROR_MESSAGES_FR["timeout"]))
    yield S.sse(S.EvDone(reason="end" if answered else "timeout"))


async def _frames(req: S.ChatRequest, chain: LLMChain) -> AsyncIterator[str]:
    ping, total = _seconds("AGENT_PING_S", 15), _seconds("AGENT_TIMEOUT_S", 45)
    key = _cache_key(req)
    if key and key in _answers:
        _answers.move_to_end(key)
        for f in _answers[key]:
            yield _with_session(f, req.session_id)
        return
    if isinstance(chain, LLMChain):  # a provider that hangs leaves time to the fallback
        chain.deadline = time.monotonic() + total
    queue: asyncio.Queue[str | None] = asyncio.Queue()
    sent: list[str] = []
    state = {"meta": False, "done": False, "ok": True}

    async def produce() -> None:
        try:
            async for ev in run_chat(req, chain):
                if ev.event == "meta":
                    state["meta"] = True
                if ev.event == "done":
                    state["done"] = True
                    state["ok"] = state["ok"] and ev.reason == "end"  # an earlier error stays
                if ev.event in ("error",) or (ev.event == "check" and ev.status != "ok"):
                    state["ok"] = False
                if ev.event == "delta" and ev.text == UNUSABLE_PREFIX:  # a later try may get a model answer
                    state["ok"] = False
                await queue.put(S.sse(ev))
        except Exception:  # noqa: BLE001 - always close the stream with done
            log.exception("assistant en échec")
            if not state["meta"]:
                await queue.put(S.sse(S.EvMeta(session_id=req.session_id, mode="guide", lang=req.lang)))
            await queue.put(S.sse(S.EvError(code="provider", message=S.ERROR_MESSAGES_FR["provider"])))
            await queue.put(S.sse(S.EvDone(reason="error")))
            state["ok"] = False
        finally:
            await queue.put(None)

    loop = asyncio.get_running_loop()
    deadline = loop.time() + total
    task = asyncio.create_task(produce())
    try:
        while True:
            left = deadline - loop.time()
            if left <= 0:
                task.cancel()
                async for f in _timed_out(req, queue, sent):
                    yield f
                return
            try:
                frame = await asyncio.wait_for(queue.get(), timeout=min(ping, left))
            except asyncio.TimeoutError:
                if deadline - loop.time() > 0:
                    yield S.PING
                continue
            if frame is None:
                break
            sent.append(frame)
            yield frame
        if key and state["ok"] and state["done"]:
            _answers[key] = sent
            if len(_answers) > ANSWERS_MAX:
                _answers.popitem(last=False)
    finally:
        if not task.done():
            task.cancel()


@router.post("/chat")
async def chat(req: S.ChatRequest, request: Request, chain: LLMChain = Depends(get_chain)) -> StreamingResponse:
    ip = client_ip(request)
    wait = take(ip)
    if wait is not None:
        # The guided mode costs nothing: it answers, within a wider bucket of its own.
        if take("guide:" + ip, burst_factor=4) is None:
            async def guided_only() -> AsyncIterator[str]:
                from api.agent import guided

                async for ev in guided.answer(req):
                    yield S.sse(ev)
                yield S.sse(S.EvError(code="quota", message=S.ERROR_MESSAGES_FR["quota"], retry_after=wait))
                yield S.sse(S.EvDone(reason="end"))

            return StreamingResponse(guided_only(), media_type="text/event-stream", headers=SSE_HEADERS)

        async def refused() -> AsyncIterator[str]:
            yield S.sse(S.EvMeta(session_id=req.session_id, mode="guide", lang=req.lang))
            yield S.sse(S.EvError(code="quota", message=S.ERROR_MESSAGES_FR["quota"], retry_after=wait))
            yield S.sse(S.EvDone(reason="error"))

        return StreamingResponse(refused(), media_type="text/event-stream", headers=SSE_HEADERS)
    return StreamingResponse(_frames(req, chain), media_type="text/event-stream", headers=SSE_HEADERS)


@router.get("/status", response_model=S.AgentStatus)
def status() -> S.AgentStatus:
    order = provider_order()
    provs = []
    for name in [*order, *[n for n in KNOWN if n not in order]]:
        p = make_provider(name)
        provs.append(S.ProviderStatus(name=name, configured=name in order and p.configured,
                                      model=p.model if name in order and p.configured else None))
    # A provider kept aside after a 429 does not count until its pause is over.
    from api.agent.llm import cooling

    llm = any(p.configured and not cooling(p.name) and budget_left(p.name) for p in provs)
    return S.AgentStatus(mode="llm" if llm else "guide", providers=provs, translate=service_up())


@router.post("/translate", response_model=S.TranslateResponse)
async def translate(req: S.TranslateRequest) -> S.TranslateResponse:
    return await mt_translate(req.text)
