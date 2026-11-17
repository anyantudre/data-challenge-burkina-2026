"use client";
// Assistant tab of the right column. Self-contained: the host passes the current view of the
// atlas (indicator, level, year, unit clicked and its names); the map highlight, basket, filter and
// active tab are read from mapBus, and every `ui` event of an answer goes through mapBus.apply,
// the same bus as the clicks. Fills its container in height (desktop column or mobile sheet), with
// the question field pinned at the bottom.
// The map follows the figures of an answer: when a data tool worked on another indicator or year
// than the map shows (the forecast 2024/25 over the observed 2023/24), the view is set to that
// indicator and year before the highlight, unless the answer already set the view itself. Annuler
// gives the previous view back with the highlight.
import Honest from "@/components/Honest";
import { buttonClass } from "@/components/ui/Button";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  EMPTY_TURN,
  buildMessages,
  dataViewOf,
  isThinAnswer,
  type DataView,
  fetchStatus,
  isFakeAgent,
  isUndoable,
  newSessionId,
  reduceTurn,
  streamChat,
  tidyDashes,
  translateText,
  type ClientErrorCode,
  type HistoryItem,
  type ServiceState,
} from "@/lib/agent";
import type { AgentLevel, ChatContext, ChatRequest, UiAction } from "@/lib/agentTypes";
import { api } from "@/lib/api";
import { schoolYear, yearLabel } from "@/lib/format";
import { useLang, useT } from "@/lib/i18n";
import { mapBus as defaultBus, useMapState, type MapBus, type MapState } from "@/lib/mapBus";
import { useProvinceTable } from "@/lib/useProvinceTable";
import Composer, { type ComposerHandle, type ContextChip } from "./Composer";
import { AnswerView, ERROR_KEYS, QuestionView, RetryButton, type AssistantMessage, type Message } from "./MessageView";
import { Icon } from "@/components/shell/icons";
import { Mark } from "./marks";
import SuggestedQuestions, { type QuestionTarget } from "./SuggestedQuestions";
import s from "./assistant.module.css";

// Below this height (pixels) the thread shows the start of a long answer once it is over.
const SHORT_THREAD = 240;

/** What the atlas shows when the question is asked (owned by the atlas, read here). */
export interface AssistantView {
  ind?: string | null;
  level?: AgentLevel | null;
  year?: number | null;
  /** The year shown is the forecast year. */
  forecast?: boolean;
  /** Zone clicked on the map (pcode) and its display names. */
  unit?: string | null;
  unitName?: string | null;
  unitLevel?: AgentLevel | null;
  /** Name of the region containing the zone, for a province. */
  regionName?: string | null;
}

interface Props {
  view: AssistantView;
  bus?: MapBus;
  /** Focus the question field when the panel mounts (the tab was opened by the reader). */
  autoFocus?: boolean;
  className?: string;
}

/** Signature of the undoable part of the map state, to know whether an answer can still be undone. */
const undoSig = (st: MapState) => JSON.stringify([st.highlighted, st.highlightLabel, st.basket, st.filter]);

let seq = 0;
const nextId = () => `m${++seq}`;

/** A fine pointer (mouse, trackpad): the question field can take the focus without a keyboard popping up. */
const finePointer = () => typeof window !== "undefined" && !!window.matchMedia?.("(pointer: fine)").matches;

/** Unit an answer is about: the panel it opened, or its single highlighted unit. */
function answerUnit(m: AssistantMessage): string | null {
  for (const c of m.turn.ui) if (c.action.type === "select_unit") return c.action.pcode;
  const hl = m.turn.ui.filter((c) => c.action.type === "highlight");
  const last = hl[hl.length - 1]?.action;
  return last && last.type === "highlight" && last.pcodes.length === 1 ? last.pcodes[0] : null;
}

/** Name of a unit from the trace of an answer (« Nahouri, province : ... ») or a highlight label. */
function unitName(m: AssistantMessage, pcode: string): string | null {
  const prof = m.turn.tools.find((x) => x.name === "unit_profile" && x.status === "ok" && x.summary);
  if (prof?.summary) return prof.summary.split(",")[0].trim() || null;
  for (const c of m.turn.ui)
    if (c.action.type === "highlight" && c.action.pcodes.length === 1 && c.action.pcodes[0] === pcode && c.action.label)
      return c.action.label;
  return null;
}

/**
 * Text said once at the end of an answer: whole when short, else cut at the end of a sentence
 * (never in the middle of a word or a number), the rest staying on screen.
 */
function spoken(text: string, max = 600): string {
  if (text.length <= max) return text;
  const head = text.slice(0, max);
  const end = Math.max(head.lastIndexOf(". "), head.lastIndexOf(".\n"), head.lastIndexOf(" ; "));
  if (end > 80) return head.slice(0, end + 1);
  const sp = head.lastIndexOf(" ");
  return `${head.slice(0, sp > 0 ? sp : max)}…`;
}

export default function AssistantPanel({ view, bus = defaultBus, autoFocus, className }: Props) {
  const t = useT("assistant");
  const tc = useT("common");
  const ta = useT("atlas");
  const { lang } = useLang();
  const map = useMapState(bus);
  const [messages, setMessages] = useState<Message[]>([]);
  const [streamingId, setStreamingId] = useState<string | null>(null);
  const [service, setService] = useState<ServiceState>({ kind: "checking" });
  const [sessionId, setSessionId] = useState(newSessionId);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [fake, setFake] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const composer = useRef<ComposerHandle>(null);
  const threadRef = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  // Said once to screen readers at the end of an answer (the thread itself is not live: it
  // would be read token by token).
  const [announce, setAnnounce] = useState("");
  const said = useRef(new Map<string, { text: string; zones: number; error: ClientErrorCode | null }>());
  // Zone of the last question: its guided questions are not offered again.
  const [askedFor, setAskedFor] = useState<string | null>(null);
  // Latest view of the atlas and forecast year, read by the stream callbacks.
  const viewRef = useRef(view);
  const table = useProvinceTable();
  const forecastYear = table.status === "ready" ? table.data.forecastYear : null;
  const fyRef = useRef(forecastYear);
  useEffect(() => {
    viewRef.current = view;
    fyRef.current = forecastYear;
  });
  // Units with a Mooré audio summary (HEAD on the MP3), checked once each.
  const [audio, setAudio] = useState<Record<string, boolean>>({});
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [focusQuestion, setFocusQuestion] = useState<string | null>(null);

  // ---------- service status ----------
  const checkStatus = useCallback((signal?: AbortSignal) => {
    setService({ kind: "checking" });
    fetchStatus({ signal, onWaking: () => setService((cur) => (cur.kind === "checking" ? { kind: "waking" } : cur)) }).then((st) => {
      if (!signal?.aborted) setService(st);
    });
  }, []);

  // « Réessayer » of the out-of-reach notice: the notice stays, its button turning, until the answer.
  const [rechecking, setRechecking] = useState(false);
  const recheck = () => {
    setRechecking(true);
    fetchStatus({ onWaking: () => setService({ kind: "waking" }) }).then((st) => {
      setService(st);
      setRechecking(false);
    });
  };

  useEffect(() => {
    setFake(isFakeAgent());
    const ctrl = new AbortController();
    checkStatus(ctrl.signal);
    return () => ctrl.abort();
  }, [checkStatus]);

  useEffect(() => {
    if (autoFocus) composer.current?.focus();
  }, [autoFocus]);

  // Opening the Assistant tab (navigation link, or a click on the tab) puts the focus in the
  // question field; on a touch screen, on the panel title (no keyboard popping up). Never on the
  // first load, and not when the tab was reached with the arrow keys (the focus stays on the tab).
  const lastKey = useRef(0);
  const lastAct = useRef(0);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      lastAct.current = Date.now();
      if (e.key.startsWith("Arrow") || e.key === "Home" || e.key === "End") lastKey.current = Date.now();
    };
    const onPointer = () => (lastAct.current = Date.now());
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("pointerdown", onPointer, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("pointerdown", onPointer, true);
    };
  }, []);
  const lastOnglet = useRef(map.onglet);
  useEffect(() => {
    const before = lastOnglet.current;
    lastOnglet.current = map.onglet;
    if (map.onglet !== "assistant" || before === "assistant") return;
    // Only after a gesture of the reader (the tab read from a link is not one).
    if (Date.now() - lastAct.current > 1500) return;
    const active = document.activeElement;
    if (active?.getAttribute("role") === "tab" && Date.now() - lastKey.current < 600) return;
    let inner = 0;
    // wait for the tab panel to be shown
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => (finePointer() ? composer.current?.focus() : headingRef.current?.focus()));
    });
    return () => {
      cancelAnimationFrame(outer);
      cancelAnimationFrame(inner);
    };
  }, [map.onglet]);

  // After a suggested question on a touch screen, the focus goes to the question asked.
  useEffect(() => {
    if (!focusQuestion) return;
    document.getElementById(`q-${focusQuestion}`)?.focus();
    setFocusQuestion(null);
  }, [focusQuestion]);

  // Abort a running answer when the panel goes away.
  useEffect(() => () => abortRef.current?.abort(), []);

  // ---------- context chip ----------
  const chip: ContextChip | null = useMemo(() => {
    if (view.unit) {
      const key = `u:${view.unit}`;
      if (dismissed === key) return null;
      const level = view.unitLevel ?? view.level ?? null;
      return { key, label: view.unitName || view.unit, kind: level ? tc(`niveau.${level}`) : t("contexte.zone") };
    }
    if (map.highlighted.length) {
      const key = `s:${map.highlighted.join(",")}`;
      if (dismissed === key) return null;
      const zones = t("contexte.zones", { count: map.highlighted.length });
      return {
        key,
        label: map.highlightLabel ? `${map.highlightLabel}, ${zones}` : zones,
        kind: t("contexte.selection"),
      };
    }
    return null;
  }, [view.unit, view.unitName, view.unitLevel, view.level, map.highlighted, map.highlightLabel, dismissed, t, tc]);

  const target: QuestionTarget | null =
    view.unit && view.unitName ? { name: view.unitName, level: view.unitLevel ?? view.level ?? null, region: view.regionName ?? null } : null;

  const context = (): ChatContext => {
    const withUnit = !!chip && chip.key.startsWith("u:");
    const withSel = !!chip;
    return {
      ind: view.ind ?? null,
      level: view.level ?? null,
      year: view.year ?? null,
      unit: withUnit ? (view.unit ?? null) : null,
      sel: withSel ? map.highlighted.slice(0, 60) : [],
      sel_label: withSel && map.highlighted.length ? (map.highlightLabel ?? null) : null,
      onglet: map.onglet,
    };
  };

  // ---------- asking ----------
  const update = (id: string, f: (m: AssistantMessage) => AssistantMessage) =>
    setMessages((ms) => ms.map((m) => (m.id === id && m.role === "assistant" ? f(m) : m)));

  const ask = (question: string, history: Message[] = messages, shown?: { text: string; lang?: "mos" }) => {
    const q = question.trim();
    if (!q || streamingId) return null;
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    const userMsg: Message = {
      id: nextId(),
      role: "user",
      text: q,
      ...(shown && shown.text !== q ? { shown: shown.text, lang: shown.lang } : {}),
    };
    const id = nextId();
    const answer: AssistantMessage = {
      id,
      role: "assistant",
      question: q,
      turn: EMPTY_TURN,
      undo: { count: 0, sig: "", undone: false, view: null },
      translation: { status: "idle" },
    };
    const base = [...history, userMsg];
    setMessages([...base, answer]);
    setStreamingId(id);
    stick.current = true;
    setAskedFor(view.unit ?? null);

    const req: ChatRequest = {
      session_id: sessionId,
      lang,
      messages: buildMessages(
        base.flatMap((m): HistoryItem[] =>
          m.role === "user" ? [{ role: "user", content: m.text }] : m.turn.text ? [{ role: "assistant", content: m.turn.text }] : [],
        ),
      ),
      context: context(),
    };

    said.current.set(id, { text: "", zones: 0, error: null });
    // What the data tools of this answer worked on, and whether the answer set the view itself.
    const toolArgs = new Map<string, { name: string; args: Record<string, unknown> }>();
    let data: DataView | null = null;
    let viewSet = false;
    let viewBefore: { ind: string | null; year: number | null } | null = null;

    // Applied once, outside the state updater (which React may call twice).
    const applyUi = (action: UiAction) => {
      if (action.type === "set_view" && !viewSet) {
        viewSet = true;
        const v = viewRef.current;
        viewBefore = { ind: v.ind ?? null, year: v.year ?? null };
      }
      const applied = bus.apply(action);
      const counts = applied.changed && isUndoable(action);
      const sig = undoSig(bus.getSnapshot());
      const before = action.type === "set_view" && applied.changed ? viewBefore : null;
      update(id, (m) => ({
        ...m,
        turn: reduceTurn(m.turn, { event: "ui", action }, applied),
        undo: {
          count: m.undo.count + (counts ? 1 : 0),
          sig: counts ? sig : m.undo.sig,
          undone: false,
          view: m.undo.view ?? before,
        },
      }));
    };

    streamChat(req, {
      signal: ctrl.signal,
      onEvent: (ev) => {
        const acc = said.current.get(id);
        if (acc && ev.event === "delta") acc.text += ev.text;
        if (acc && ev.event === "error") acc.error = ev.code;
        if (acc && ev.event === "ui" && ev.action.type === "highlight") acc.zones = ev.action.pcodes.length;
        if (acc && ev.event === "done") {
          // Said once: the error if any, else the answer, and « Réponse terminée » only after a text.
          const text = acc.text.trim();
          const full = !!text && !isThinAnswer(text);
          // A full backup answer is not announced as a failure (same rule as the message view).
          const backup = full && (acc.error === "provider" || acc.error === "timeout" || acc.error === "quota");
          const first = acc.error && acc.error !== "no_key" && !backup ? t(ERROR_KEYS[acc.error] ?? "erreur.provider") : "";
          setAnnounce(
            [
              first,
              full ? `${t("annonce.reponse")}\u00a0: ${spoken(text)}` : first ? "" : t("vide.texte"),
              acc.zones ? t("annonce.carte", { count: acc.zones }) : "",
            ]
              .filter(Boolean)
              .join(" "),
          );
          said.current.delete(id);
        }
        if (ev.event === "tool_start") toolArgs.set(ev.id, { name: ev.name, args: ev.args ?? {} });
        if (ev.event === "tool_end" && ev.ok) {
          data = dataViewOf(ev.name, toolArgs.get(ev.id)?.args, ev.summary_fr, fyRef.current) ?? data;
        }
        if (ev.event === "ui") {
          let action = ev.action;
          if (action.type === "highlight") {
            if (data) {
              // Safety net: the answer cites another indicator or year than the map shows, and did
              // not set the view itself.
              const v = viewRef.current;
              const shown = v.year ?? null;
              const other = data.ind !== (v.ind ?? null) || (shown == null ? data.year === fyRef.current : data.year !== shown);
              if (!viewSet && other) applyUi({ type: "set_view", ind: data.ind, year: data.year });
              // The label names the year of the figures (« Top 5 en 2024/25 (prévision) »).
              const label = action.label ? tidyDashes(action.label) : t("ui.zones_citees");
              const when = schoolYear(data.year);
              // Only the dropout rate has a forecast: closed schools of that year are observed counts.
              const forecast = fyRef.current != null && data.year === fyRef.current && data.ind.startsWith("abandon_primaire");
              action = {
                ...action,
                label: label.includes(when) ? label : t(forecast ? "ui.label_prevision" : "ui.label_annee", { label, annee: when }),
              };
            } else if (action.label) action = { ...action, label: tidyDashes(action.label) };
          }
          applyUi(action);
          return;
        }
        if (ev.event === "error" && ((ev.code as string) === "network" || (ev.code as string) === "unavailable")) {
          setService({ kind: "guide", status: null, reason: "unreachable" });
        }
        update(id, (m) => ({ ...m, turn: reduceTurn(m.turn, ev) }));
      },
    }).finally(() => {
      if (abortRef.current === ctrl) abortRef.current = null;
      setStreamingId((cur) => (cur === id ? null : cur));
    });
    return userMsg.id;
  };

  const stop = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setStreamingId(null);
  };

  const reset = () => {
    stop();
    setMessages([]);
    setSessionId(newSessionId());
    setAskedFor(null);
    composer.current?.focus();
  };

  const undo = (m: AssistantMessage) => {
    if (m.undo.count > 0 && undoSig(bus.getSnapshot()) !== m.undo.sig) return;
    for (let i = 0; i < m.undo.count; i++) bus.undo();
    // The view before the answer: an indicator alone brings the latest observed year back.
    const v = m.undo.view;
    if (v?.ind) bus.apply(v.year != null ? { type: "set_view", ind: v.ind, year: v.year } : { type: "set_view", ind: v.ind });
    update(m.id, (x) => ({ ...x, undo: { ...x.undo, undone: true } }));
  };

  const openUnit = (pcode: string) => {
    bus.apply({ type: "select_unit", pcode });
    bus.apply({ type: "set_onglet", onglet: "unite" });
  };

  // Audio summaries: checked for the unit of each finished answer, in Mooré only.
  useEffect(() => {
    if (lang !== "mos") return;
    const ctrl = new AbortController();
    for (const m of messages) {
      if (m.role !== "assistant" || m.id === streamingId) continue;
      const p = answerUnit(m);
      if (!p || p in audio) continue;
      api.hasAudio(p, ctrl.signal).then((ok) => {
        if (!ctrl.signal.aborted) setAudio((a) => ({ ...a, [p]: ok }));
      });
    }
    return () => ctrl.abort();
  }, [messages, streamingId, lang, audio]);

  const retry = (m: AssistantMessage) => {
    // Ask again with the history before that question.
    const idx = messages.findIndex((x) => x.id === m.id);
    const before = messages.slice(0, Math.max(0, idx - 1));
    const q = messages[idx - 1];
    ask(m.question, before, q?.role === "user" && q.shown ? { text: q.shown, lang: q.lang } : undefined);
  };

  const translate = (m: AssistantMessage) => {
    update(m.id, (x) => ({ ...x, translation: { status: "loading" } }));
    translateText(m.turn.text)
      .then((r) =>
        update(m.id, (x) => ({
          ...x,
          translation: r.text ? { status: "done", text: r.text, complete: r.complete } : { status: "none" },
        })),
      )
      .catch(() => update(m.id, (x) => ({ ...x, translation: { status: "none" } })));
  };

  const askSuggested = (q: string, shown: { text: string; lang?: "mos" }) => {
    const asked = ask(q, messages, shown);
    // Keep the focus out of <body>: the question field, or on a touch screen the question asked.
    if (finePointer()) composer.current?.focus();
    else if (asked) setFocusQuestion(asked);
  };

  // ---------- scrolling ----------
  useEffect(() => {
    const el = threadRef.current;
    if (!el || !stick.current) return;
    el.scrollTop = el.scrollHeight;
  }, [messages]);

  const onScroll = () => {
    const el = threadRef.current;
    if (el) stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
  };

  // A short thread (phone, sheet at mid height): once an answer is over, its start rather than its
  // last lines; the thread also keeps to its bottom when it changes height (sheet moved).
  const streamingNow = streamingId !== null;
  const settle = useCallback(() => {
    const el = threadRef.current;
    if (!el || !stick.current) return;
    const answers = el.querySelectorAll(`.${s.msgAssistant}`);
    const last = answers[answers.length - 1];
    if (!streamingNow && last && el.clientHeight < SHORT_THREAD) {
      const top = el.scrollTop + last.getBoundingClientRect().top - el.getBoundingClientRect().top - 8;
      if (last.getBoundingClientRect().height > el.clientHeight - 16 && top < el.scrollTop) {
        el.scrollTop = top;
        return;
      }
    }
    el.scrollTop = el.scrollHeight;
  }, [streamingNow]);
  useEffect(() => {
    if (!streamingNow) settle();
  }, [streamingNow, settle]);
  useEffect(() => {
    const el = threadRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    let h = el.clientHeight;
    const ro = new ResizeObserver(() => {
      if (el.clientHeight === h) return;
      h = el.clientHeight;
      settle();
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [settle]);

  // ---------- render ----------
  const streaming = streamingId !== null;
  const status = service.kind;
  const statusKey =
    status === "online" ? "etat.en_ligne" : status === "waking" ? "etat.reveil" : status === "checking" ? "etat.verification" : "etat.guide";
  const unreachable = service.kind === "guide" && service.reason === "unreachable";
  // What the assistant sees of the map: the zone and level, the year (observed or forecast).
  const scopeZone = view.level ? t("portee.zone", { niveau: ta(`niveaux.${view.level}`).toLocaleLowerCase("fr") }) : null;
  const scopeYear =
    view.year == null
      ? null
      : view.forecast
        ? tc("annee.prevue", { annee: schoolYear(view.year) })
        : tc("annee.observee", { annee: yearLabel(view.ind, view.year) });
  const showUnitQuestions = !!target && !streaming && askedFor !== view.unit;

  return (
    <section className={`${s.panel} ${className ?? ""}`} aria-label={t("titre")}>
      <header className={s.head}>
        <div className={s.headMain}>
          <h2 className={s.title} ref={headingRef} tabIndex={-1}>
            {t("titre")}
          </h2>
          <p className={s.status} data-state={status} role="status">
            <span className={s.statusMark} aria-hidden="true" />
            {t(statusKey)}
            {fake && <span className={s.fakeTag}>{t("etat.simulation")}</span>}
          </p>
          {/* Same line as under the question field (read there by screen readers), shown here on a sheet. */}
          <p className={s.mentionTop} aria-hidden="true">
            <Honest ns="assistant" k="erreur" />
          </p>
          {(scopeZone || scopeYear) && (
            <ul className={s.scope} aria-label={t("portee.label")}>
              {scopeZone && (
                <li>
                  <Icon name="unite" size="sm" />
                  {scopeZone}
                </li>
              )}
              {scopeYear && (
                <li data-forecast={view.forecast || undefined}>
                  <Icon name="calendar" size="sm" />
                  {scopeYear}
                </li>
              )}
            </ul>
          )}
        </div>
        {messages.length > 0 && (
          <button type="button" className={buttonClass({ variant: "ghost", size: "sm", className: s.headBtn })} onClick={reset} title={t("nouvelle")}>
            <Mark name="plus" />
            <span>
              {t("nouvelle_court")}
              <span className={s.headBtnMore}> {t("nouvelle_suite")}</span>
            </span>
          </button>
        )}
      </header>

      <div className={s.thread} ref={threadRef} onScroll={onScroll}>
        {unreachable && (
          <div className={s.error} data-tone="danger">
            <p>
              <Mark name="offline" className={s.errorIcon} />
              <span>{t("injoignable.texte")}</span>
            </p>
            <RetryButton onClick={recheck} loading={rechecking} label={tc("action.reessayer")} />
          </div>
        )}
        {service.kind === "guide" && service.reason === "no_llm" && messages.length === 0 && (
          <div className={s.guideNote}>
            <p className={s.guideChip}>
              <Mark name="guide" size="sm" />
              {t("etat.guide")}
            </p>
            <p>{t("guide.texte")}</p>
          </div>
        )}

        {messages.map((m) => {
          if (m.role === "user") return <QuestionView key={m.id} message={m} />;
          const p = answerUnit(m);
          const unit = p ? { pcode: p, name: p === view.unit ? (view.unitName ?? null) : unitName(m, p) } : null;
          return (
            <AnswerView
              key={m.id}
              message={m}
              streaming={m.id === streamingId}
              canUndo={!m.undo.undone && m.undo.count > 0 && undoSig(map) === m.undo.sig}
              onUndo={() => undo(m)}
              onRetry={() => retry(m)}
              onTranslate={() => translate(m)}
              onStop={stop}
              canTranslate={(service.kind === "online" || service.kind === "guide") && !!service.status?.translate}
              unit={unit}
              listen={lang === "mos" && !!unit && audio[unit.pcode] === true}
              onOpenUnit={openUnit}
            />
          );
        })}

        {showUnitQuestions && <SuggestedQuestions target={target} onAsk={askSuggested} disabled={streaming} />}
        {messages.length === 0 && <SuggestedQuestions target={null} onAsk={askSuggested} disabled={streaming} />}
      </div>

      <p className="visually-hidden" role="status" aria-live="polite" aria-atomic="true">
        {announce}
      </p>

      <Composer
        ref={composer}
        chip={chip}
        onRemoveChip={() => chip && setDismissed(chip.key)}
        onSend={(q) => ask(q)}
        onStop={stop}
        streaming={streaming}
      />
    </section>
  );
}
