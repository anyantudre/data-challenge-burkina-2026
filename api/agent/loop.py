"""Agent loop: at most 5 tool rounds, max_tokens 700, the last 8 messages, tool outputs cut to about
1 500 tokens; the final text is checked by the guard (one new attempt at most) before it is sent.

`run_chat` yields contract events (api/agent/schemas.py). The router adds the SSE framing, the
15 s ping and the 45 s total deadline. Without a provider, or when every provider failed before
the first answer, or above the daily token cap, the guided mode answers instead. So does it when
the model's final text is unreadable (JSON or markup residue, technical keys, no sentence), with
a notice of its own.
"""

from __future__ import annotations

import json
import logging
import re
import time
from dataclasses import dataclass, field
from typing import Any, AsyncIterator

from pydantic import BaseModel, ValidationError

from api.agent import schemas as S
from api.agent.guard import (
    allowed_numbers, citations, plain_names, plain_text, residue, strip_quotes, tool_strings, trim_tail, typo_fr,
    unusable, unverified, wrong_counts,
)
from api.agent.llm import STABLE_CHARS, LLMChain, ProviderError
from api.agent.prompts import RETRY, stable_prompt, system_prompt
from api.agent.ratelimit import any_budget_left, seconds_to_tomorrow, spend
from api.agent.tools_data import DATA_TOOLS, ToolError, clean, indicators, units
from api.agent.tools_ui import UI_TOOLS

log = logging.getLogger("api.agent.loop")

MAX_TOKENS = 700
TOOL_OUTPUT_CHARS = 6000  # about 1 500 tokens
MAX_CALLS_PER_ROUND = 8
UNUSABLE_PREFIX = "Réponse du modèle inutilisable\u00a0: réponse en mode guidé. "


class UnusableAnswer(Exception):
    """The model's final text is not readable (JSON or markup residue, technical keys, no
    sentence): nothing was sent yet, the guided mode answers instead."""

    def __init__(self, reasons: list[str]):
        super().__init__(", ".join(reasons))
        self.reasons = reasons


# translate_moore is not offered: the model never writes or relays Mooré (POST /agent/translate).
OFFERED = [n for n in S.TOOL_ARGS if n != "translate_moore"]


def compact_tools(defs: list[dict]) -> list[dict]:
    """Tool definitions without the JSON Schema `title` keys: a third fewer tokens per round,
    which matters under the per-minute token caps of the free tiers."""

    def walk(node: Any) -> Any:
        if isinstance(node, dict):
            return {k: walk(v) for k, v in node.items()
                    if not (k == "title" and isinstance(v, str) and "properties" not in node.get(k, {}))}
        if isinstance(node, list):
            return [walk(x) for x in node]
        return node

    return [{"type": d["type"], "function": {**d["function"], "parameters": walk(d["function"]["parameters"])}}
            for d in defs]


@dataclass
class ToolRun:
    name: str
    ok: bool
    events: list[BaseModel]
    result: dict  # what the model reads
    full: dict = field(default_factory=dict)  # complete output, for the number check
    sources: list[str] = field(default_factory=list)
    args: dict = field(default_factory=dict)  # validated arguments


def _summary(name: str, out: dict) -> str:
    nb = "\u00a0"
    try:
        if name == "find_units":
            return f"{out['n']} unité(s) trouvée(s) pour «{nb}{out['requete']}{nb}»"
        if name == "unit_profile":
            u = out["unite"]
            s = f"{u['nom']}, {u['niveau']}{nb}: {len(out['indicateurs'])} indicateur(s)"
            if out.get("fiche_prevision"):
                s += f", prévision {out['fiche_prevision']['annee']}/{(out['fiche_prevision']['annee'] + 1) % 100:02d}"
            return s
        if name == "rank_units":
            n, total = out["stats"]["n"], out.get("n_total") or 0
            base = f"données pour {n} sur {total}" if total > n else f"sur {n}"
            return (f"{len(out['unites'])} unité(s) {base}, "
                    f"{out['indicateur']['libelle']}, {out['annee_scolaire']}")
        if name == "compare_units":
            return f"{len(out['unites'])} unités, {len(out['comparaison'])} indicateur(s)"
        if name == "screen_units":
            return (f"{len(out['retenues'])} province(s) retenue(s), "
                    f"{len(out['non_evaluables'])} non évaluable(s)")
        if name == "forecast":
            return f"Prévision {out['annee_scolaire']}{nb}: {len(out['previsions'])} unité(s)"
        if name == "search_docs":
            return f"{len(out['passages'])} passage(s) de la méthode"
    except (KeyError, TypeError):
        pass
    return S.TOOL_LABELS_FR[name]


def run_tool(name: str, raw: Any, call_id: str) -> ToolRun:
    """Validate the arguments, run one tool, give its events (tool_start, outputs, tool_end)."""
    t0 = time.perf_counter()
    events: list[BaseModel] = []
    shown: dict = {}
    try:
        args = S.TOOL_ARGS[name].model_validate(raw if isinstance(raw, dict) else {})
        shown = args.model_dump(exclude_defaults=True, mode="json")
    except ValidationError as exc:
        args = None
        msg = "; ".join(f"{'.'.join(map(str, e['loc']))}: {e['msg']}" for e in exc.errors()[:4])
        err = clean(f"arguments refusés ({msg})", 200)
    start = S.EvToolStart(id=call_id, name=name, label_fr=S.TOOL_LABELS_FR[name], args=shown)
    full: dict = {}
    sources: list[str] = []
    if args is None:
        ok, result, summary = False, {"ok": False, "erreur": err}, "Arguments refusés"
    else:
        try:
            if name in DATA_TOOLS:
                full = DATA_TOOLS[name](args)
                result, summary = full, _summary(name, full)
                sources = list(full.get("sources", []))
            else:
                o = UI_TOOLS[name](args)
                events, result, summary = o.events, o.result, o.summary
                full = {"result": o.result}
                sources = list(o.result.get("sources", []))
            ok = True
        except ToolError as exc:
            ok, result, summary = False, {"ok": False, "erreur": clean(str(exc), 200)}, clean(str(exc), 200)
        except Exception:  # noqa: BLE001 - a tool bug must not break the stream
            log.exception("outil %s en échec", name)
            ok, result, summary = False, {"ok": False, "erreur": "erreur interne de l'outil"}, "Erreur interne"
    end = S.EvToolEnd(id=call_id, name=name, ok=ok, duration_ms=int((time.perf_counter() - t0) * 1000),
                      summary_fr=(summary or "")[:200] or None)
    return ToolRun(name=name, ok=ok, events=[start, *events, end], result=result, full=full, sources=sources,
                   args=shown)


def data_view(run: ToolRun) -> dict | None:
    """Indicator, level and year of the figures a data tool returned: the view the map must show
    before the units of the answer are highlighted (same rule as the guided answers)."""
    if not run.ok:
        return None
    if run.name == "rank_units":
        ind = (run.full.get("indicateur") or {}).get("id")
        return {"ind": ind, "level": run.full.get("niveau"), "year": run.full.get("annee")} if ind else None
    if run.name == "forecast":
        return {"ind": run.full.get("indicateur"), "level": run.full.get("niveau"), "year": run.full.get("annee")}
    if run.name == "screen_units":
        from api.agent.tools_data import CLOSED_PREFIX, forecast_year

        filtre = run.args.get("filtre") or {}
        crit = filtre.get("criteres") or []
        fy = forecast_year("abandon_primaire")
        # Only a preset or a criterion on the forecast dropout puts the map on the forecast.
        if filtre.get("preset") or any(c.get("indicateur") == "abandon_primaire" and c.get("annee") == fy
                                       for c in crit):
            return {"ind": "abandon_primaire", "level": "province", "year": fy}
        if crit:  # the indicator and the year of the first criterion (null: latest observed year)
            c = crit[0]
            year = c.get("annee")
            if year is not None and c["indicateur"].startswith(CLOSED_PREFIX):
                year -= 1  # year A of a closure criterion reads the value of A-1
            return {"ind": c["indicateur"], "level": "province", "year": year}
    return None


def tool_message(result: dict) -> str:
    s = json.dumps(result, ensure_ascii=False, separators=(",", ":"), default=str)
    if len(s) > TOOL_OUTPUT_CHARS:
        s = s[:TOOL_OUTPUT_CHARS] + " [sortie tronquée]"
    return s


def chunks(text: str, size: int = 160) -> list[str]:
    """Pieces of the answer for the `delta` events, cut after a sentence or a space."""
    parts = re.findall(r"[^.!?\n]*[.!?\n]+\s*|[^.!?\n]+$", text) or [text]
    out, cur = [], ""
    for p in parts:
        if cur and len(cur) + len(p) > size:
            out.append(cur)
            cur = ""
        cur += p
    if cur:
        out.append(cur)
    return [c for c in out if c]


class Turn:
    """What the tools of the turn produced: numbers, sources, flagged values, document hits."""

    def __init__(self, req: S.ChatRequest):
        # Numbers written by the user (or carried by a shared link, sel_label) prove nothing:
        # only the years of the question and the size of the current selection are allowed.
        years = [float(y) for m in req.messages if m.role == "user"
                 for y in re.findall(r"\b(?:19|20)\d{2}\b", m.content)]
        ctx = req.context
        self.allowed = allowed_numbers(years, ctx.year, len(ctx.sel or []))
        # Thresholds of the question (« dépassent 10 % ») and of the filters: right only where the
        # answer speaks of a threshold (see check).
        self.thresholds: set[float] = {float(t.group(1).replace(",", ".")) for m in req.messages[-1:]
                                       if m.role == "user" for t in _USER_THRESHOLD.finditer(m.content)}
        self.texts: list[str] = []  # strings of the tool outputs (quotations check)
        self.screen: tuple[int, int, str] | None = None  # kept, not evaluable, reading of the filter
        self.sources: list[str] = []
        self.docs: dict[str, S.Citation] = {}
        self.flagged = False
        self.calls = 0
        self.ui = False  # a map action was emitted
        self.listed: tuple[list[str], str] | None = None  # units of the last list tool
        self.view: dict | None = None  # view of the figures of the last data tool
        self.model_view = False  # the model chose the indicator of the map itself (ui_set_view)
        # View the map shows now: the context, then every ui_set_view of the turn.
        self.shown: dict = {"ind": ctx.ind, "level": ctx.level, "year": ctx.year}

    def add(self, run: ToolRun) -> None:
        self.calls += 1
        if run.ok and run.name in S.UI_TOOL_ACTION:
            self.ui = True
        if run.ok and run.name == "screen_units" and run.full.get("retenues"):
            self.listed = ([r["pcode"] for r in run.full["retenues"]], "Sélection de l'assistant")
        elif run.ok and run.name == "rank_units" and run.full.get("unites"):
            self.listed = ([u["pcode"] for u in run.full["unites"]], "Classement de l'assistant")
        if not run.ok:
            return
        if (v := data_view(run)) is not None:
            self.view = v
        if run.name == "ui_set_view":
            start = run.events[0] if run.events else None
            if isinstance(start, S.EvToolStart) and start.id != "auto_view" and "ind" in run.args:
                self.model_view = True
            # An indicator or a level alone sends the map back to the latest observed year.
            new = {k: v for k, v in run.args.items() if k in ("ind", "level", "year")}
            if "year" not in new and ("ind" in new or "level" in new):
                new["year"] = None
            self.shown.update(new)
        if run.name == "screen_units":
            for c in (run.args.get("filtre") or {}).get("criteres") or []:
                if isinstance(c.get("seuil"), (int, float)):
                    self.thresholds.add(abs(float(c["seuil"])))
        if run.name == "screen_units" and "n_retenues" in run.full:
            self.screen = (run.full["n_retenues"], run.full.get("n_non_evaluables", 0),
                           run.full.get("lecture", ""))
        self.texts += tool_strings(run.full)
        self.allowed |= allowed_numbers(run.full)
        self.sources += [s for s in run.sources if s not in self.sources]
        if '"signalee": true' in json.dumps(run.full, ensure_ascii=False):
            self.flagged = True
        if run.name == "search_docs":
            from api.agent.docsearch import citation

            for h in run.full.get("passages", []):
                self.docs[h["id"]] = citation(h)

    def citations(self) -> S.EvCitations:
        labels = {k: clean(v["label"]) or k for k, v in indicators().items()} if any(
            s.startswith("fct_indicator:") for s in self.sources) else {}
        return S.EvCitations(citations=citations(self.sources, self.docs, labels, self.flagged))


def view_runs(turn: Turn) -> list[ToolRun]:
    """Before a highlight: put the map on the indicator and year of the figures quoted, when the
    model did not. Returns the ui_set_view run (already added to the turn), or nothing."""
    v = turn.view
    if not v or turn.model_view:  # never undo a view the model chose in this turn
        return []
    want = {k: x for k, x in v.items() if x is not None}
    if all(turn.shown.get(k) == x for k, x in want.items()) and ("year" in want or turn.shown.get("year") is None):
        return []
    run = run_tool("ui_set_view", want, "auto_view")
    turn.add(run)
    return [run]


# Numbers right in a sentence of a given kind only: the level of the forecast interval (the prompt
# asks for « intervalle de prévision à 80 % »), and the thresholds the user gave or the filter used.
_INTERVAL_WORDS = re.compile(r"intervalle|fourchette", re.I)
_THRESHOLD_WORDS = re.compile(
    r"seuil|dépass|au-?\s?dessus|en dessous|au-?\s?delà|plus de|moins de|supérieur|"
    r"inférieur|excèd|franchi|atteign|atteint", re.I)
_USER_THRESHOLD = re.compile(r"(?<![\d,.])(\d{1,3}(?:[,.]\d+)?)[ \u00a0\u202f]*(?:%|pour ?cent|points?)", re.I)
INTERVAL_LEVEL = 80.0


def _in_sentences(text: str, words: re.Pattern, values: set[float]) -> set[str]:
    """Raw numbers of `text` that are one of `values` in a sentence matching `words`."""
    from api.agent.guard import _SENTENCE, matches, numbers_in

    out: set[str] = set()
    if not values:
        return out
    for sent in _SENTENCE.findall(text):
        if words.search(sent):
            out |= {raw for raw, v, d in numbers_in(sent) if matches(v, d, values)}
    return out


def check(text: str, turn: Turn) -> list[str]:
    """Numbers no tool explains, and filter counts that are not the filter's result."""
    bad = unverified(text, turn.allowed)
    if bad:
        ok = _in_sentences(text, _INTERVAL_WORDS, {INTERVAL_LEVEL}) | _in_sentences(
            text, _THRESHOLD_WORDS, turn.thresholds)
        bad = [b for b in bad if b not in ok]
    if turn.screen:
        bad += [c for c in wrong_counts(text, turn.screen[0], turn.screen[1]) if c not in bad]
    return bad


def polish(text: str, turn: Turn) -> str:
    """Last pass on the model's text: quotations no tool gave, technical ids, wrong filter counts."""
    text, _ = strip_quotes(plain_text(text), turn.texts)
    try:
        names = {p: clean(u["name"]) or p for p, u in units().items()}
        labels = {k: clean(v["label"]) or k for k, v in indicators().items()}
        text = plain_names(text, names, labels)
    except Exception:  # noqa: BLE001 - names are a nicety, never a failure
        log.exception("noms des unités indisponibles")
    if turn.screen and wrong_counts(text, turn.screen[0], turn.screen[1]):
        from api.agent.guard import _SENTENCE

        keep = [s for s in _SENTENCE.findall(text) if not wrong_counts(s, turn.screen[0], turn.screen[1])]
        text = (turn.screen[2] + ". " + "".join(keep)).strip()
    if not text.strip():
        text = ("Je m'en tiens aux données de l'atlas et à sa méthode. Posez une question sur une "
                "province, une région ou un indicateur.")
    return text


async def final_events(text: str, turn: Turn, bad: list[str]) -> AsyncIterator[BaseModel]:
    for c in chunks(typo_fr(text)):
        yield S.EvDelta(text=c)
    yield turn.citations()
    yield S.EvCheck(status="unverified" if bad else "ok", unverified=bad)


def _spend(reply: Any) -> None:
    """Daily cap of the provider that answered (dollars for Claude, tokens for the others)."""
    spend(reply.tokens, reply.provider, getattr(reply, "cost_usd", 0.0))


def chain_names(chain: Any) -> list[str]:
    """Providers of the chain (a scripted chain of the tests: its single provider)."""
    provs = getattr(chain, "providers", None)
    if provs is not None:
        return [p.name for p in provs]
    return [chain.provider] if getattr(chain, "provider", None) else []


async def run_llm(req: S.ChatRequest, chain: LLMChain) -> AsyncIterator[BaseModel]:
    """LLM mode. Raises ProviderError before the meta event when the first call fails."""
    # The stable head of the system prompt is marked for the providers that cache it (private
    # key, removed before an OpenAI-compatible request).
    messages: list[dict[str, Any]] = [{"role": "system", "content": system_prompt(req.context),
                                       STABLE_CHARS: len(stable_prompt())}]
    messages += [{"role": m.role, "content": m.content} for m in req.messages[-S.LIMITS["messages"]:]]
    tools = compact_tools(S.tool_definitions(OFFERED))
    turn = Turn(req)
    rounds = S.LIMITS["tool_rounds"]
    text = ""
    for rnd in range(rounds + 1):
        last = rnd == rounds
        reply = await chain.complete(messages, None if last else tools, MAX_TOKENS)
        _spend(reply)
        if rnd == 0:
            yield S.EvMeta(session_id=req.session_id, mode="llm", provider=chain.provider,
                           model=(reply.model or chain.model or "")[:80] or None, lang=req.lang)
        if reply.tool_calls and not last:
            messages.append(reply.message())
            for i, call in enumerate(reply.tool_calls):
                cid = (call.get("id") or f"t{rnd}_{i}")[:64]
                name = call["function"]["name"]
                if i >= MAX_CALLS_PER_ROUND or name not in OFFERED:
                    why = "outil inconnu" if name not in OFFERED else "trop d'appels dans ce tour"
                    messages.append({"role": "tool", "tool_call_id": call.get("id") or cid,
                                     "content": json.dumps({"ok": False, "erreur": why}, ensure_ascii=False)})
                    continue
                try:
                    raw = json.loads(call["function"].get("arguments") or "{}")
                except json.JSONDecodeError:
                    raw = None
                if name == "ui_highlight":
                    for vr in view_runs(turn):
                        for ev in vr.events:
                            yield ev
                run = run_tool(name, raw, cid)
                for ev in run.events:
                    yield ev
                turn.add(run)
                messages.append({"role": "tool", "tool_call_id": call.get("id") or cid,
                                 "content": tool_message(run.result)})
            continue
        text = reply.content.strip()
        if reply.finish_reason == "length":  # reasoning models spend tokens before the text
            again = await chain.complete(messages, None, MAX_TOKENS * 2)
            _spend(again)
            if len(again.content.strip()) > len(text):
                text = again.content.strip()
        break
    if not text:
        yield S.EvDelta(text="Je n'ai pas pu terminer la réponse dans le nombre d'étapes prévu. "
                             "Reformulez la question, plus précise.")
        yield turn.citations()
        yield S.EvCheck(status="ok")
        yield S.EvDone(reason="tool_limit")
        return
    raw, text = text, polish(text, turn)
    # Checked after polish, and on the raw text for JSON or markup that polish would only cut.
    why = unusable(text) or (["résidu de JSON ou de balise"] if residue(raw) else [])
    if why and (cut := trim_tail(raw)) is not None:
        # A residue at the very end only (a tool call written as text): the answer before it stays.
        log.warning("résidu en fin de réponse retiré (%s) : %r", ", ".join(why), raw[len(cut):][:120])
        raw, text = cut, polish(cut, turn)
        why = unusable(text)
    if why:  # nothing sent yet: the guided mode answers, with an honest notice
        log.warning("réponse du modèle inutilisable (%s) : %r", ", ".join(why), raw[:160])
        raise UnusableAnswer(why)
    bad = check(text, turn)
    if bad:
        yield S.EvCheck(status="retry", unverified=bad)
        messages += [{"role": "assistant", "content": text},
                     {"role": "user", "content": RETRY.format(nums=", ".join(bad))}]
        try:
            reply = await chain.complete(messages, None, MAX_TOKENS)
            _spend(reply)
            # An unreadable new attempt keeps the first text (readable, marked unverified).
            again = polish(reply.content.strip(), turn) if reply.content.strip() else ""
            if again and not unusable(again) and not residue(reply.content):
                text = again
        except ProviderError:  # keep the first text, marked unverified
            log.warning("nouvel essai impossible, réponse gardée avec ses nombres non vérifiés")
        bad = check(text, turn)
    if not turn.ui and turn.listed:  # the units of the answer are shown on the map, always
        pcodes, label = turn.listed
        for vr in view_runs(turn):
            for ev in vr.events:
                yield ev
        run = run_tool("ui_highlight", {"pcodes": pcodes[: S.LIMITS["sel"]], "label": label}, "auto_highlight")
        for ev in run.events:
            yield ev
        turn.add(run)
    async for ev in final_events(text, turn, bad):
        yield ev
    yield S.EvDone(reason="end")


def _error(code: str, retry_after: int | None = None) -> S.EvError:
    return S.EvError(code=code, message=S.ERROR_MESSAGES_FR[code], retry_after=retry_after)


async def run_chat(req: S.ChatRequest, chain: LLMChain) -> AsyncIterator[BaseModel]:
    """Every event of one answer, `meta` first and `done` last."""
    from api.agent import guided

    # Guided mode only when every provider is over its daily cap: Claude over its cap leaves
    # Gemini and Groq to answer.
    if not chain.available or not any_budget_left(chain_names(chain)):
        code = "no_key" if not chain.available else "quota"
        async for ev in guided.answer(req):
            yield ev
        yield _error(code, None if code == "no_key" else seconds_to_tomorrow())
        yield S.EvDone(reason="end")
        return
    if guided.is_reliability(req):  # fixed answer from the model quality, never past the delay
        async for ev in guided.answer(req):
            yield ev
        yield S.EvDone(reason="end")
        return
    started = False  # meta sent
    texted = False  # a delta sent
    try:
        async for ev in run_llm(req, chain):
            started = True
            if ev.event == "delta":
                texted = True
            yield ev
    except UnusableAnswer:
        # Raised before any delta: a notice distinct from a provider failure, then the guided
        # answer (its figures come from the warehouse), one meta per answer.
        yield S.EvDelta(text=UNUSABLE_PREFIX)
        async for ev in guided.answer(req):
            if ev.event == "meta":
                continue
            yield ev
        yield S.EvDone(reason="end")
    except ProviderError as exc:
        code = exc.code if exc.code in ("quota", "timeout", "provider") else "provider"
        if not texted:  # no text yet (even after tool calls): the guided mode answers
            if started:
                yield S.EvDelta(text="Le service de langage ne répond plus\u00a0: réponse en mode guidé. ")
            async for ev in guided.answer(req):
                if started and ev.event == "meta":  # one meta per answer
                    continue
                yield ev
            yield _error(code, exc.retry_after)
            yield S.EvDone(reason="end")
        else:
            # Cut in the middle of a sentence: say so, then give the facts of the guided mode
            # (from the warehouse), so the reader never leaves with a half figure only.
            yield S.EvDelta(text=" [réponse interrompue]" + chr(10) + chr(10))
            async for ev in guided.answer(req):
                if ev.event == "meta":
                    continue
                yield ev
            yield _error(code, exc.retry_after)
            yield S.EvDone(reason="end")
