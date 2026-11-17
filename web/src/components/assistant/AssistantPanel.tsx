"use client";
// Assistant tab of the right column. Self-contained: the host passes the current view of the
// atlas (indicator, level, year, unit clicked and its names); the map highlight, basket, filter and
// active tab are read from mapBus, and every `ui` event of an answer goes through mapBus.apply,
// the same bus as the clicks. Fills its container in height (desktop column or mobile sheet), with
// the question field pinned at the bottom.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  EMPTY_TURN,
  buildMessages,
  fetchStatus,
  isFakeAgent,
  isUndoable,
  newSessionId,
  reduceTurn,
  streamChat,
  tidyDashes,
  translateText,
  type HistoryItem,
  type ServiceState,
} from "@/lib/agent";
import type { AgentLevel, ChatContext, ChatRequest } from "@/lib/agentTypes";
import { useLang, useT } from "@/lib/i18n";
import { mapBus as defaultBus, useMapState, type MapBus, type MapState } from "@/lib/mapBus";
import Composer, { type ComposerHandle, type ContextChip } from "./Composer";
import { AnswerView, QuestionView, type AssistantMessage, type Message } from "./MessageView";
import SuggestedQuestions, { type QuestionTarget } from "./SuggestedQuestions";
import s from "./assistant.module.css";

/** What the atlas shows when the question is asked (owned by the atlas, read here). */
export interface AssistantView {
  ind?: string | null;
  level?: AgentLevel | null;
  year?: number | null;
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

export default function AssistantPanel({ view, bus = defaultBus, autoFocus, className }: Props) {
  const t = useT("assistant");
  const tc = useT("common");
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
  const said = useRef(new Map<string, { text: string; zones: number }>());
  // Zone of the last question: its guided questions are not offered again.
  const [askedFor, setAskedFor] = useState<string | null>(null);

  // ---------- service status ----------
  const checkStatus = useCallback((signal?: AbortSignal) => {
    setService({ kind: "checking" });
    fetchStatus({ signal, onWaking: () => setService((cur) => (cur.kind === "checking" ? { kind: "waking" } : cur)) }).then((st) => {
      if (!signal?.aborted) setService(st);
    });
  }, []);

  useEffect(() => {
    setFake(isFakeAgent());
    const ctrl = new AbortController();
    checkStatus(ctrl.signal);
    return () => ctrl.abort();
  }, [checkStatus]);

  useEffect(() => {
    if (autoFocus) composer.current?.focus();
  }, [autoFocus]);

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
      return {
        key,
        label: map.highlightLabel || t("contexte.zones", { count: map.highlighted.length }),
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

  const ask = (question: string, history: Message[] = messages) => {
    const q = question.trim();
    if (!q || streamingId) return;
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    const userMsg: Message = { id: nextId(), role: "user", text: q };
    const id = nextId();
    const answer: AssistantMessage = {
      id,
      role: "assistant",
      question: q,
      turn: EMPTY_TURN,
      undo: { count: 0, sig: "", undone: false },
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

    said.current.set(id, { text: "", zones: 0 });
    streamChat(req, {
      signal: ctrl.signal,
      onEvent: (ev) => {
        const acc = said.current.get(id);
        if (acc && ev.event === "delta") acc.text += ev.text;
        if (acc && ev.event === "ui" && ev.action.type === "highlight") acc.zones = ev.action.pcodes.length;
        if (acc && ev.event === "done") {
          const text = acc.text.trim();
          setAnnounce(
            [
              text ? `${t("annonce.reponse")}\u00a0: ${text.length > 200 ? `${text.slice(0, 200)}…` : text}` : t("annonce.fin"),
              acc.zones ? t("annonce.carte", { count: acc.zones }) : "",
            ]
              .filter(Boolean)
              .join(" "),
          );
          said.current.delete(id);
        }
        if (ev.event === "ui") {
          // Applied once, outside the state updater (which React may call twice).
          const action = ev.action.type === "highlight" && ev.action.label ? { ...ev.action, label: tidyDashes(ev.action.label) } : ev.action;
          const applied = bus.apply(action);
          const counts = applied.changed && isUndoable(action);
          const sig = undoSig(bus.getSnapshot());
          update(id, (m) => ({
            ...m,
            turn: reduceTurn(m.turn, ev, applied),
            undo: { count: m.undo.count + (counts ? 1 : 0), sig: counts ? sig : m.undo.sig, undone: false },
          }));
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
    if (undoSig(bus.getSnapshot()) !== m.undo.sig) return;
    for (let i = 0; i < m.undo.count; i++) bus.undo();
    update(m.id, (x) => ({ ...x, undo: { ...x.undo, undone: true } }));
  };

  const retry = (m: AssistantMessage) => {
    // Ask again with the history before that question.
    const idx = messages.findIndex((x) => x.id === m.id);
    const before = messages.slice(0, Math.max(0, idx - 1));
    ask(m.question, before);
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

  // ---------- render ----------
  const streaming = streamingId !== null;
  const status = service.kind;
  const statusKey =
    status === "online" ? "etat.en_ligne" : status === "waking" ? "etat.reveil" : status === "checking" ? "etat.verification" : "etat.guide";
  const unreachable = service.kind === "guide" && service.reason === "unreachable";
  const showUnitQuestions = !!target && !streaming && askedFor !== view.unit;

  return (
    <section className={`${s.panel} ${className ?? ""}`} aria-label={t("titre")}>
      <header className={s.head}>
        <div className={s.headMain}>
          <h2 className={s.title}>{t("titre")}</h2>
          <p className={s.status} data-state={status} role="status">
            <span className={s.statusMark} aria-hidden="true" />
            {t(statusKey)}
            {fake && <span className={s.fakeTag}>{t("etat.simulation")}</span>}
          </p>
        </div>
        {messages.length > 0 && (
          <button type="button" className={s.headBtn} onClick={reset} title={t("nouvelle")}>
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="M3 3.5v3.5h3.5M3.4 7A5 5 0 1 1 4 10.8" />
            </svg>
            <span>{t("nouvelle_court")}</span>
            <span className="visually-hidden"> {t("nouvelle_suite")}</span>
          </button>
        )}
      </header>

      <div className={s.thread} ref={threadRef} onScroll={onScroll}>
        {unreachable && (
          <div className={s.notice}>
            <p>{t("injoignable.texte")}</p>
            <button type="button" className={s.linkBtn} onClick={() => checkStatus()}>
              {tc("action.reessayer")}
            </button>
          </div>
        )}
        {service.kind === "guide" && service.reason === "no_llm" && messages.length === 0 && (
          <p className={s.notice}>{t("guide.texte")}</p>
        )}

        {messages.length === 0 && (
          <div className={s.intro}>
            <p>{t("intro")}</p>
          </div>
        )}

        {messages.map((m) =>
          m.role === "user" ? (
            <QuestionView key={m.id} message={m} />
          ) : (
            <AnswerView
              key={m.id}
              message={m}
              streaming={m.id === streamingId}
              canUndo={!m.undo.undone && m.undo.count > 0 && undoSig(map) === m.undo.sig}
              onUndo={() => undo(m)}
              onRetry={() => retry(m)}
              onTranslate={() => translate(m)}
              canTranslate={(service.kind === "online" || service.kind === "guide") && !!service.status?.translate}
            />
          ),
        )}

        {showUnitQuestions && <SuggestedQuestions target={target} onAsk={(q) => ask(q)} disabled={streaming} />}
        {messages.length === 0 && <SuggestedQuestions target={null} onAsk={(q) => ask(q)} disabled={streaming} />}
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
