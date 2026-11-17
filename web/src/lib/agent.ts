// Client of the assistant (docs/agent-contract.md): SSE over a POST fetch, status, translation.
// It does not reuse lib/api.ts, whose 4 s timeout would cut a streamed answer. With `agent=fake`
// in the URL, every call goes to lib/agentFake.ts, which replays streams of the contract through
// the same parser (development without the assistant back end).
import { API_URL } from "./api";
import {
  CONTRACT_VERSION,
  EVENT_NAMES,
  LIMITS,
  type AgentEvent,
  type AgentStatus,
  type ChartSpec,
  type ChatRequest,
  type Citation,
  type AudioSpec,
  type CheckStatus,
  type DoneReason,
  type ErrorCode,
  type EvMeta,
  type ReportSpec,
  type TranslateResponse,
  type UiAction,
} from "./agentTypes";

// ---------- SSE parser ----------

export interface SseParser {
  /** Feeds a chunk of text; complete frames are dispatched at once. */
  push(chunk: string): void;
  /** Flushes a last frame left without its blank line. */
  end(): void;
}

const EVENT_SET = new Set<string>(EVENT_NAMES);

/**
 * Incremental parser of a text/event-stream (WHATWG rules that the contract uses): lines
 * `event:` and `data:` (several data lines are joined by a newline), comments starting with `:`
 * (the `: ping` keep-alive) ignored, a blank line ends a frame. CR, LF and CRLF all end a line,
 * a CRLF split between two chunks included. A frame whose JSON is invalid or whose event is
 * unknown goes to `onInvalid` and is otherwise dropped.
 */
export function createSseParser(onEvent: (ev: AgentEvent) => void, onInvalid?: (raw: string) => void): SseParser {
  let buf = "";
  let eventName = "";
  let data: string[] = [];
  let pendingCR = false;

  const dispatch = () => {
    if (!data.length) {
      eventName = "";
      return;
    }
    const raw = data.join("\n");
    const name = eventName;
    eventName = "";
    data = [];
    let obj: unknown;
    try {
      obj = JSON.parse(raw);
    } catch {
      onInvalid?.(raw);
      return;
    }
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) {
      onInvalid?.(raw);
      return;
    }
    const rec = obj as Record<string, unknown>;
    const ev = typeof rec.event === "string" ? rec.event : name;
    if (!EVENT_SET.has(ev) || (name && rec.event !== undefined && name !== rec.event)) {
      onInvalid?.(raw);
      return;
    }
    onEvent({ ...rec, event: ev } as AgentEvent);
  };

  const line = (l: string) => {
    if (l === "") return dispatch();
    if (l.startsWith(":")) return; // comment (": ping")
    const i = l.indexOf(":");
    const field = i === -1 ? l : l.slice(0, i);
    let value = i === -1 ? "" : l.slice(i + 1);
    if (value.startsWith(" ")) value = value.slice(1);
    if (field === "event") eventName = value;
    else if (field === "data") data.push(value);
    // id and retry are not used by the contract.
  };

  return {
    push(chunk: string) {
      let s = chunk;
      if (pendingCR) {
        pendingCR = false;
        if (s.startsWith("\n")) s = s.slice(1);
      }
      buf += s;
      let start = 0;
      for (let i = 0; i < buf.length; i++) {
        const c = buf[i];
        if (c !== "\n" && c !== "\r") continue;
        line(buf.slice(start, i));
        if (c === "\r") {
          if (i + 1 < buf.length) {
            if (buf[i + 1] === "\n") i++;
          } else pendingCR = true;
        }
        start = i + 1;
      }
      buf = buf.slice(start);
    },
    end() {
      if (buf) line(buf);
      buf = "";
      dispatch();
    },
  };
}

// ---------- transport ----------

/** `agent=fake` in the URL: the fake back end of lib/agentFake.ts answers every call. */
export function isFakeAgent(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return new URLSearchParams(window.location.search).get("agent") === "fake";
  } catch {
    return false;
  }
}

type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

let fakeFetch: Promise<FetchLike> | null = null;

async function transport(): Promise<FetchLike> {
  if (isFakeAgent()) {
    fakeFetch ??= import("./agentFake").then((m) => m.fakeFetch);
    return fakeFetch;
  }
  return (url, init) => fetch(url, init);
}

/** Front-only failures: the service could not be reached at all, or answered out of contract. */
export type ClientErrorCode = ErrorCode | "network" | "unavailable";

export const STREAM_IDLE_MS = 60_000;

export interface StreamOptions {
  onEvent: (ev: AgentEvent) => void;
  signal?: AbortSignal;
  /** Idle delay: the stream is cut when nothing (not even a ping) arrives for this long. */
  idleMs?: number;
  fetchImpl?: FetchLike;
  baseUrl?: string;
}

/** Synthetic error and done events for failures seen by the client itself. */
function failure(code: ClientErrorCode, retryAfter: number | null = null): AgentEvent[] {
  return [
    { event: "error", code: code as ErrorCode, message: "", retry_after: retryAfter },
    { event: "done", reason: code === "timeout" ? "timeout" : "error" },
  ];
}

function retryAfterOf(res: Response): number | null {
  const v = Number(res.headers.get("Retry-After"));
  return Number.isFinite(v) && v >= 0 ? Math.round(v) : null;
}

/**
 * POST /agent/chat and dispatches every event. Always ends with a `done` event, synthesised when
 * the server could not finish (network failure, HTTP error, stream cut, idle delay); the error
 * code is then one of the contract, or `network` / `unavailable` for the front only. An abort
 * from the caller ends silently. Resolves with the reason of the last `done`.
 */
export async function streamChat(req: ChatRequest, opts: StreamOptions): Promise<DoneReason | "aborted"> {
  const doFetch = opts.fetchImpl ?? (await transport());
  const base = (opts.baseUrl ?? API_URL).replace(/\/+$/, "");
  const ctrl = new AbortController();
  const idleMs = opts.idleMs ?? STREAM_IDLE_MS;
  let idleTimer: ReturnType<typeof setTimeout> | null = null;
  let timedOut = false;
  const arm = () => {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      timedOut = true;
      ctrl.abort();
    }, idleMs);
  };
  const onAbort = () => ctrl.abort();
  opts.signal?.addEventListener("abort", onAbort);

  let last: DoneReason | null = null;
  let errorSeen = false;
  let received = 0;
  const emit = (ev: AgentEvent) => {
    if (last) return; // nothing after done
    received++;
    if (ev.event === "error") errorSeen = true;
    if (ev.event === "done") last = ev.reason;
    opts.onEvent(ev);
  };
  const fail = (code: ClientErrorCode, retryAfter: number | null = null) => {
    for (const ev of failure(code, retryAfter)) {
      if (ev.event === "error" && errorSeen) continue;
      emit(ev);
    }
  };

  try {
    arm();
    let res: Response;
    try {
      res = await doFetch(`${base}/agent/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
        body: JSON.stringify(req),
        signal: ctrl.signal,
        cache: "no-store",
      });
    } catch {
      if (opts.signal?.aborted) return "aborted";
      fail(timedOut ? "timeout" : "network");
      return last ?? "error";
    }
    if (!res.ok || !res.body) {
      const code: ClientErrorCode =
        res.status === 429 ? "quota" : res.status === 400 || res.status === 422 ? "invalid" : res.status === 404 ? "unavailable" : "provider";
      fail(code, res.status === 429 ? retryAfterOf(res) : null);
      return last ?? "error";
    }
    const parser = createSseParser(emit);
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        arm();
        parser.push(decoder.decode(value, { stream: true }));
        if (last) break;
      }
      parser.push(decoder.decode());
      parser.end();
    } catch {
      if (opts.signal?.aborted) return "aborted";
      // Cut after the service answered: the service is up, the answer failed.
      fail(timedOut ? "timeout" : received ? "provider" : "network");
      return last ?? "error";
    } finally {
      if (last) reader.cancel().catch(() => {});
    }
    if (!last) fail(received ? "provider" : "network");
    return last ?? "error";
  } finally {
    if (idleTimer) clearTimeout(idleTimer);
    opts.signal?.removeEventListener("abort", onAbort);
  }
}

// ---------- status and translation ----------

export type ServiceState =
  | { kind: "checking" }
  | { kind: "waking" }
  | { kind: "online"; status: AgentStatus }
  | { kind: "guide"; status: AgentStatus | null; reason: "no_llm" | "unreachable" };

/** Delay after which a pending status request is shown as « Réveil du service ». */
export const WAKE_HINT_MS = 2500;
const STATUS_TIMEOUT_MS = 25_000;

/**
 * GET /agent/status. `onWaking` fires when the answer takes longer than WAKE_HINT_MS (a hosted
 * service waking up). An unreachable service gives the guided state, never an exception.
 */
export async function fetchStatus(opts: { signal?: AbortSignal; onWaking?: () => void; fetchImpl?: FetchLike; baseUrl?: string } = {}): Promise<ServiceState> {
  const doFetch = opts.fetchImpl ?? (await transport());
  const base = (opts.baseUrl ?? API_URL).replace(/\/+$/, "");
  const ctrl = new AbortController();
  const onAbort = () => ctrl.abort();
  opts.signal?.addEventListener("abort", onAbort);
  const wake = setTimeout(() => opts.onWaking?.(), WAKE_HINT_MS);
  const timeout = setTimeout(() => ctrl.abort(), STATUS_TIMEOUT_MS);
  try {
    const res = await doFetch(`${base}/agent/status`, { headers: { Accept: "application/json" }, signal: ctrl.signal, cache: "no-store" });
    if (!res.ok) return { kind: "guide", status: null, reason: "unreachable" };
    const status = (await res.json()) as AgentStatus;
    if (!status || (status.mode !== "llm" && status.mode !== "guide")) return { kind: "guide", status: null, reason: "unreachable" };
    return status.mode === "llm" ? { kind: "online", status } : { kind: "guide", status, reason: "no_llm" };
  } catch {
    return { kind: "guide", status: null, reason: "unreachable" };
  } finally {
    clearTimeout(wake);
    clearTimeout(timeout);
    opts.signal?.removeEventListener("abort", onAbort);
  }
}

/** Splits a text into pieces of at most `max` characters, at sentence ends when possible. */
export function chunkForTranslation(text: string, max: number = LIMITS.translate_chars): string[] {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return [];
  const sentences = clean.match(/[^.!?]+[.!?]*\s*/g) ?? [clean];
  const out: string[] = [];
  let cur = "";
  const flush = () => {
    if (cur.trim()) out.push(cur.trim());
    cur = "";
  };
  for (const s of sentences) {
    if ((cur + s).length <= max) {
      cur += s;
      continue;
    }
    flush();
    if (s.length <= max) cur = s;
    else for (let i = 0; i < s.length; i += max) out.push(s.slice(i, i + max).trim());
  }
  flush();
  return out.filter(Boolean);
}

/** Cap on translation calls for one message (each call takes up to 20 s on the server). */
export const TRANSLATE_MAX_CALLS = 4;

/**
 * POST /agent/translate for a whole message, piece by piece. Returns the Mooré text (null when no
 * piece could be translated) and whether every piece was.
 */
export async function translateText(
  text: string,
  opts: { signal?: AbortSignal; fetchImpl?: FetchLike; baseUrl?: string } = {},
): Promise<{ text: string | null; complete: boolean }> {
  const doFetch = opts.fetchImpl ?? (await transport());
  const base = (opts.baseUrl ?? API_URL).replace(/\/+$/, "");
  const pieces = chunkForTranslation(text);
  const parts: string[] = [];
  let complete = pieces.length <= TRANSLATE_MAX_CALLS;
  for (const piece of pieces.slice(0, TRANSLATE_MAX_CALLS)) {
    try {
      const res = await doFetch(`${base}/agent/translate`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ text: piece }),
        signal: opts.signal,
        cache: "no-store",
      });
      if (!res.ok) {
        complete = false;
        continue;
      }
      const body = (await res.json()) as TranslateResponse;
      if (body.text_mos && body.source !== "none") parts.push(body.text_mos);
      else complete = false;
    } catch (err) {
      if (opts.signal?.aborted) throw err;
      complete = false;
    }
  }
  return { text: parts.length ? parts.join(" ") : null, complete };
}

// ---------- text hygiene ----------

/**
 * The charter has no long dash: a spaced en or em dash written by the language model becomes a
 * comma, any other one (and the non-breaking hyphen) a plain hyphen. Display only; numbers and
 * their checks are untouched.
 */
export function tidyDashes(s: string): string {
  return s.replace(/[ \t]+[\u2013\u2014][ \t]+/g, ", ").replace(/[\u2013\u2014\u2011]/g, "-");
}

// ---------- one assistant turn ----------

export interface ToolStep {
  id: string;
  name: string;
  label: string;
  summary: string | null;
  status: "running" | "ok" | "error";
  durationMs: number | null;
}

/** Outputs in their order of arrival (charts, reports, audio summaries). */
export type OutputBlock =
  | { kind: "chart"; key: string; chart: ChartSpec }
  | { kind: "report"; key: string; report: ReportSpec }
  | { kind: "audio"; key: string; audio: AudioSpec };

export interface UiChange {
  action: UiAction;
  changed: boolean;
  truncated: boolean;
}

export interface TurnState {
  meta: EvMeta | null;
  text: string;
  tools: ToolStep[];
  outputs: OutputBlock[];
  ui: UiChange[];
  citations: Citation[];
  check: { status: CheckStatus; unverified: string[] } | null;
  error: { code: ClientErrorCode; retryAfter: number | null } | null;
  done: DoneReason | null;
  /** A `check: retry` arrived: the next delta starts the answer again. */
  restart: boolean;
}

export const EMPTY_TURN: TurnState = Object.freeze({
  meta: null,
  text: "",
  tools: [],
  outputs: [],
  ui: [],
  citations: [],
  check: null,
  error: null,
  done: null,
  restart: false,
}) as TurnState;

/** Pure reducer of a turn. `applied` is the result of mapBus.apply for a `ui` event. */
export function reduceTurn(s: TurnState, ev: AgentEvent, applied?: { changed: boolean; truncated: boolean }): TurnState {
  switch (ev.event) {
    case "meta":
      return { ...s, meta: ev };
    case "delta":
      return s.restart ? { ...s, text: tidyDashes(ev.text), restart: false, check: null } : { ...s, text: s.text + tidyDashes(ev.text) };
    case "tool_start":
      if (s.tools.some((t) => t.id === ev.id)) return s;
      return {
        ...s,
        tools: [...s.tools, { id: ev.id, name: ev.name, label: ev.label_fr || ev.name, summary: null, status: "running", durationMs: null }],
      };
    case "tool_end": {
      const known = s.tools.some((t) => t.id === ev.id);
      const step = (t: ToolStep): ToolStep => ({
        ...t,
        status: ev.ok ? "ok" : "error",
        durationMs: Number.isFinite(ev.duration_ms) ? ev.duration_ms : null,
        summary: ev.summary_fr ?? null,
      });
      const tools = known
        ? s.tools.map((t) => (t.id === ev.id ? step(t) : t))
        : [...s.tools, step({ id: ev.id, name: ev.name, label: ev.name, summary: null, status: "running", durationMs: null })];
      return { ...s, tools };
    }
    case "ui":
      return { ...s, ui: [...s.ui, { action: ev.action, changed: applied?.changed ?? false, truncated: applied?.truncated ?? false }] };
    case "chart":
      return { ...s, outputs: [...s.outputs, { kind: "chart", key: `c${s.outputs.length}`, chart: ev.chart }] };
    case "report":
      return { ...s, outputs: [...s.outputs, { kind: "report", key: `r${s.outputs.length}`, report: ev.report }] };
    case "audio":
      return { ...s, outputs: [...s.outputs, { kind: "audio", key: `a${s.outputs.length}`, audio: ev.audio }] };
    case "citations": {
      const seen = new Set(s.citations.map((c) => c.id));
      const add = (ev.citations ?? []).filter((c) => c && isInternalHref(c.href) && !seen.has(c.id));
      return { ...s, citations: [...s.citations, ...add].slice(0, LIMITS.citations) };
    }
    case "check":
      return { ...s, check: { status: ev.status, unverified: ev.unverified ?? [] }, restart: ev.status === "retry" };
    case "error":
      return { ...s, error: { code: ev.code, retryAfter: ev.retry_after ?? null } };
    case "done":
      return {
        ...s,
        done: ev.reason,
        restart: false,
        // A step still running when the stream ends did not finish.
        tools: s.tools.map((t) => (t.status === "running" ? { ...t, status: "error" } : t)),
      };
    default:
      return s;
  }
}

/** Internal links only (citations and reports point inside the atlas). */
export function isInternalHref(href: unknown): href is string {
  return typeof href === "string" && href.startsWith("/") && !href.startsWith("//") && !/[\s\\]/.test(href);
}

/** Total duration of the finished steps of a trace. */
export function traceDuration(tools: ToolStep[]): number {
  return tools.reduce((n, t) => n + (t.durationMs ?? 0), 0);
}

// ---------- map changes ----------

export type UnitKind = "region" | "region13" | "province" | "commune" | "zone";

/** Level of a pcode from its shape: BF54 region, BF5401 province, BF540101 commune. */
export function pcodeLevel(p: string): UnitKind {
  if (p.startsWith("R13_")) return "region13";
  const digits = p.replace(/^BF/, "").length;
  return digits === 2 ? "region" : digits === 4 ? "province" : digits === 6 ? "commune" : "zone";
}

/** Common level of a list of pcodes, "zone" when they differ. */
export function commonLevel(pcodes: readonly string[]): UnitKind {
  const kinds = new Set(pcodes.map(pcodeLevel));
  return kinds.size === 1 ? [...kinds][0] : "zone";
}

/** Message key and variables describing a map change (namespace "assistant"). */
export function describeUi(c: UiChange): { key: string; vars: Record<string, string | number> } {
  const a = c.action;
  switch (a.type) {
    case "highlight":
      return { key: `ui.surbrillance.${commonLevel(a.pcodes)}`, vars: { count: a.pcodes.length } };
    case "add_to_basket":
      return { key: "ui.panier", vars: { count: a.pcodes.length } };
    case "set_filter":
      return { key: a.filtre ? "ui.filtre" : "ui.filtre_retire", vars: {} };
    case "clear":
      return { key: `ui.effacer.${a.cible ?? "all"}`, vars: {} };
    case "set_view":
      return { key: "ui.vue", vars: {} };
    case "select_unit":
      return { key: "ui.unite", vars: {} };
    default:
      return { key: "ui.autre", vars: {} };
  }
}

/** Actions that enter the undo stack of the map bus. */
export function isUndoable(a: UiAction): boolean {
  return a.type === "highlight" || a.type === "add_to_basket" || a.type === "set_filter" || a.type === "clear";
}

// ---------- what the answer speaks of ----------

/** Indicator and year of the figures a data tool returned, to show them on the map. */
export interface DataView {
  ind: string;
  year: number;
}

const SCHOOL_YEAR = /\b(20\d{2})\/\d{2}\b/;

/**
 * Indicator and year used by a data tool, read from its arguments and its summary (« …, 2024/25 »).
 * rank_units and forecast name their year in the summary; screen_units reads the forecast year for a
 * preset or a criterion of that year. Null when the tool says nothing of a year.
 */
export function dataViewOf(
  name: string,
  args: Record<string, unknown> | null | undefined,
  summary: string | null | undefined,
  forecastYear: number | null,
): DataView | null {
  const a = args ?? {};
  const fromSummary = summary ? SCHOOL_YEAR.exec(summary) : null;
  if (name === "rank_units") {
    const ind = typeof a.ind === "string" ? a.ind : null;
    const year = typeof a.year === "number" ? a.year : fromSummary ? Number(fromSummary[1]) : null;
    return ind && year ? { ind, year } : null;
  }
  if (name === "forecast") {
    const year = fromSummary ? Number(fromSummary[1]) : forecastYear;
    return year ? { ind: "abandon_primaire", year } : null;
  }
  if (name === "screen_units") {
    const f = (a.filtre ?? {}) as { preset?: unknown; criteres?: { indicateur?: unknown; annee?: unknown }[] };
    const crit = (f.criteres ?? []).find((c) => c && c.indicateur === "abandon_primaire" && typeof c.annee === "number");
    const year = crit ? (crit.annee as number) : f.preset ? forecastYear : null;
    return year ? { ind: "abandon_primaire", year } : null;
  }
  return null;
}

/** « 6 unité(s) trouvée(s) » -> « 6 unités trouvées », « 1 passage(s) » -> « 1 passage ». */
export function plural(s: string): string {
  let n = 2;
  return s.replace(/(\d[\d\s]*)|\(s\)/g, (m, num: string | undefined) => {
    if (num !== undefined) {
      n = Number(num.replace(/\s/g, ""));
      return m;
    }
    return n > 1 ? "s" : "";
  });
}

/**
 * Sources worth a reader's click: public pages of the atlas only (not the code notes), one entry
 * per page section. Several data sources of /methode#sources become one entry whose `excerpt`
 * lists them.
 */
export function publicCitations(cs: readonly Citation[], sourcesTitle: string): Citation[] {
  const out: Citation[] = [];
  for (const c of cs) {
    if (!isInternalHref(c.href) || /#code$/.test(c.href)) continue;
    const same = out.find((x) => x.href === c.href);
    if (!same) {
      out.push({ ...c });
      continue;
    }
    if (c.href.endsWith("#sources")) {
      same.excerpt = [same.excerpt ?? same.title, c.title].join(", ");
      same.title = sourcesTitle;
    }
  }
  return out;
}

/** An answer with no text, or only a unit name (no figure, no sentence). */
export function isThinAnswer(text: string): boolean {
  const t = text.trim();
  if (!t) return true;
  return t.length <= 40 && !/\d/.test(t) && !/[.!?:]\s*\S/.test(t) && t.split(/\s+/).length <= 4;
}

// ---------- minimal Markdown ----------

export type Inline =
  | { kind: "text"; text: string }
  | { kind: "bold"; children: Inline[] }
  | { kind: "unverified"; text: string }
  | { kind: "verified"; text: string };
export type Block = { kind: "p"; inline: Inline[] } | { kind: "ul" | "ol"; items: Inline[][] };

// Numbers of a French text as the server's guard reads them (api/agent/guard.py, `numbers_in`):
// school years (2023/24) and plain years are left aside.
const SCHOOL_YEAR_RE = /\b(?:19|20)\d{2}\s*[/-]\s*\d{2,4}\b/g;
const YEAR_RE = /(?<![\d,.])(?:19|20)\d{2}(?![\d,]\d)/g;
const NUM_RE = /(?<![\p{L}\p{N}_,./])(?:-?\d{1,3}(?:[   ]\d{3})+|-?\d+)(?:[,.]\d+)?(?![\p{L}\p{N}_/])/gu;
/** Above this many unverified numbers the server's list may be cut: no number is marked checked. */
const UNVERIFIED_CAP = 20;

/** Splits a plain text into text and checked numbers (the numbers the guard looked at). */
function checkedNumbers(text: string): Inline[] {
  const blank = (m: string) => " ".repeat(m.length);
  const masked = text.replace(SCHOOL_YEAR_RE, blank).replace(YEAR_RE, blank);
  const out: Inline[] = [];
  let last = 0;
  for (const m of masked.matchAll(NUM_RE)) {
    const start = m.index ?? 0;
    if (start > last) out.push({ kind: "text", text: text.slice(last, start) });
    out.push({ kind: "verified", text: text.slice(start, start + m[0].length) });
    last = start + m[0].length;
  }
  if (last < text.length) out.push({ kind: "text", text: text.slice(last) });
  return out;
}

/**
 * Whether the numbers of an answer not listed as unverified were found in the tool outputs: the
 * check came back (`ok` or `unverified`) and its list was not cut.
 */
export function numbersChecked(check: { status: CheckStatus; unverified: string[] } | null): boolean {
  return !!check && check.status !== "retry" && check.unverified.length < UNVERIFIED_CAP;
}

function marks(text: string, unverified: readonly string[], checked = false): Inline[] {
  const found = (nodes: Inline[]) => (checked ? nodes.flatMap((n) => (n.kind === "text" ? checkedNumbers(n.text) : [n])) : nodes);
  const needles = [...new Set(unverified.map((u) => u.trim()).filter((u) => u.length > 0))].sort((a, b) => b.length - a.length);
  if (!needles.length) return text ? found([{ kind: "text", text }]) : [];
  const out: Inline[] = [];
  let i = 0;
  let plain = "";
  while (i < text.length) {
    const hit = needles.find((n) => text.startsWith(n, i) && !/[0-9]/.test(text[i - 1] ?? "") && !/[0-9]/.test(text[i + n.length] ?? ""));
    if (hit) {
      if (plain) out.push({ kind: "text", text: plain });
      plain = "";
      out.push({ kind: "unverified", text: hit });
      i += hit.length;
    } else {
      plain += text[i];
      i++;
    }
  }
  if (plain) out.push({ kind: "text", text: plain });
  return found(out);
}

/**
 * Inline content: **bold**, the numbers the server could not verify and, once the check came back
 * (`checked`), the numbers it found in the tool outputs.
 */
export function parseInline(text: string, unverified: readonly string[] = [], checked = false): Inline[] {
  const out: Inline[] = [];
  const re = /\*\*([^*\n]+?)\*\*/g;
  let last = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m.index > last) out.push(...marks(text.slice(last, m.index), unverified, checked));
    out.push({ kind: "bold", children: marks(m[1], unverified, checked) });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(...marks(text.slice(last), unverified, checked));
  return out;
}

/**
 * Minimal Markdown of an answer: paragraphs (blank line), bullet lists (`- ` or `* `), numbered
 * lists (`1. `), bold. Headings and other marks stay plain text. Rendered by React nodes only.
 */
export function parseBlocks(text: string, unverified: readonly string[] = [], checked = false): Block[] {
  const blocks: Block[] = [];
  let para: string[] = [];
  let list: { kind: "ul" | "ol"; items: string[] } | null = null;
  const flushPara = () => {
    if (para.length) blocks.push({ kind: "p", inline: parseInline(para.join(" "), unverified, checked) });
    para = [];
  };
  const flushList = () => {
    if (list) blocks.push({ kind: list.kind, items: list.items.map((it) => parseInline(it, unverified, checked)) });
    list = null;
  };
  for (const raw of text.replace(/\r\n?/g, "\n").split("\n")) {
    const lineText = raw.trim();
    const ul = /^[-*]\s+(.*)$/.exec(lineText);
    const ol = /^\d{1,2}[.)]\s+(.*)$/.exec(lineText);
    if (!lineText) {
      flushPara();
      flushList();
    } else if (ul || ol) {
      flushPara();
      const kind = ul ? "ul" : "ol";
      if (list && list.kind !== kind) flushList();
      list ??= { kind, items: [] };
      list.items.push((ul ?? ol)![1]);
    } else if (list && /^\s{2,}/.test(raw)) {
      list.items[list.items.length - 1] += ` ${lineText}`;
    } else {
      flushList();
      para.push(lineText.replace(/^#{1,6}\s+/, ""));
    }
  }
  flushPara();
  flushList();
  return blocks;
}

// ---------- request ----------

export function newSessionId(): string {
  const rnd =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID().replace(/-/g, "")
      : Math.random().toString(36).slice(2) + Date.now().toString(36);
  return `s_${rnd}`.slice(0, 40);
}

export interface HistoryItem {
  role: "user" | "assistant";
  content: string;
}

/** The last messages sent with a question: at most 8, each cut to the contract limit, the last from the user. */
export function buildMessages(history: readonly HistoryItem[]): HistoryItem[] {
  const kept = history
    .filter((m) => m.content.trim())
    .map((m) => ({ role: m.role, content: m.content.slice(0, LIMITS.message_chars) }));
  while (kept.length && kept[kept.length - 1].role !== "user") kept.pop();
  return kept.slice(-LIMITS.messages);
}

export { CONTRACT_VERSION };
