// Mirror of api/agent/schemas.py (source of truth), described in docs/agent-contract.md.
// scripts/check_agent_contract.py compares the const arrays, LIMITS and the field names of every
// interface below with the Python models: keep one field per line, no inline object types.
// Years are the first calendar year of the school year (2023 means 2023/24).

export const CONTRACT_VERSION = "1.0.0";

export const LIMITS = {
  messages: 8,
  message_chars: 4000,
  sel: 60,
  basket: 4,
  criteria: 8,
  label_chars: 120,
  translate_chars: 600,
  chart_series: 20,
  chart_points: 20,
  report_units: 4,
  report_inds: 8,
  citations: 8,
  undo: 20,
  tool_rounds: 5,
} as const;

export const PCODE_RE = /^(R13_)?BF\d{2,6}$/;
export const INDICATOR_RE = /^[a-z][a-z0-9_]{1,63}$/;
export const MT_MENTION = "traduction automatique, non relue";

export const isPcode = (s: unknown): s is string => typeof s === "string" && PCODE_RE.test(s);
export const isIndicatorId = (s: unknown): s is string => typeof s === "string" && INDICATOR_RE.test(s);

// ---------- enums ----------

export const LANGS = ["fr", "mos"] as const;
export const LEVELS = ["region", "region13", "province", "commune"] as const;
export const ONGLETS = ["classement", "unite", "selection", "assistant"] as const;
export const OUTILS = ["filtre", "comparer", "matrice", "simuler"] as const;
export const ROLES = ["user", "assistant"] as const;
export const KINDS = ["observed", "forecast"] as const;
export const FILTER_OPS = [">=", "<="] as const;
export const FILTER_PRESETS = ["vigilance", "priorite"] as const;
export const HIGHLIGHT_MODES = ["replace", "add"] as const;
export const CLEAR_TARGETS = ["highlight", "filter", "basket", "all"] as const;
export const CHART_KINDS = ["line", "bar", "range"] as const;
export const SORT_ORDERS = ["desc", "asc"] as const;
export const AGENT_MODES = ["llm", "guide"] as const;
export const PROVIDER_NAMES = ["free", "groq", "gemini", "anthropic"] as const;
export const CHECK_STATUSES = ["ok", "retry", "unverified"] as const;
export const DONE_REASONS = ["end", "tool_limit", "timeout", "error"] as const;
export const TRANSLATE_SOURCES = ["service", "precomputed", "none"] as const;
export const ERROR_CODES = ["no_key", "quota", "timeout", "provider", "invalid"] as const;
export const UI_ACTION_TYPES = ["set_view", "highlight", "select_unit", "set_filter", "add_to_basket", "clear"] as const;
export const EVENT_NAMES = [
  "meta",
  "delta",
  "tool_start",
  "tool_end",
  "ui",
  "chart",
  "report",
  "audio",
  "citations",
  "check",
  "error",
  "done",
] as const;
export const TOOL_NAMES = [
  "find_units",
  "unit_profile",
  "rank_units",
  "compare_units",
  "screen_units",
  "forecast",
  "search_docs",
  "ui_set_view",
  "ui_highlight",
  "ui_select_unit",
  "ui_set_filter",
  "ui_add_to_basket",
  "ui_clear",
  "make_chart",
  "make_report",
  "moore_audio",
  "translate_moore",
] as const;

export type Lang = (typeof LANGS)[number];
export type AgentLevel = (typeof LEVELS)[number];
export type Onglet = (typeof ONGLETS)[number];
export type Outil = (typeof OUTILS)[number];
export type Role = (typeof ROLES)[number];
export type Kind = (typeof KINDS)[number];
export type FilterOp = (typeof FILTER_OPS)[number];
export type FilterPreset = (typeof FILTER_PRESETS)[number];
export type HighlightMode = (typeof HIGHLIGHT_MODES)[number];
export type ClearTarget = (typeof CLEAR_TARGETS)[number];
export type ChartKind = (typeof CHART_KINDS)[number];
export type SortOrder = (typeof SORT_ORDERS)[number];
export type AgentMode = (typeof AGENT_MODES)[number];
export type ProviderName = (typeof PROVIDER_NAMES)[number];
export type CheckStatus = (typeof CHECK_STATUSES)[number];
export type DoneReason = (typeof DONE_REASONS)[number];
export type TranslateSource = (typeof TRANSLATE_SOURCES)[number];
export type ErrorCode = (typeof ERROR_CODES)[number];
export type UiActionType = (typeof UI_ACTION_TYPES)[number];
export type EventName = (typeof EVENT_NAMES)[number];
export type ToolName = (typeof TOOL_NAMES)[number];

// ---------- shared specs ----------

/** Value of `indicateur` at `annee` compared to `seuil`. `annee` null: latest observed year. */
export interface Critere {
  indicateur: string;
  op: FilterOp;
  seuil: number;
  annee?: number | null;
}

/** Every criterion and the preset must hold (AND). Never empty. */
export interface FilterSpec {
  criteres: Critere[];
  preset?: FilterPreset | null;
}

export interface ChartPoint {
  year: number;
  value: number | null;
  lo?: number | null;
  hi?: number | null;
  kind: Kind;
  /** Value carrying a note (clipped to 0, exceptional): hollow point. */
  signale?: boolean;
}

export interface ChartSeries {
  pcode: string;
  name: string;
  points: ChartPoint[];
}

export interface ChartSpec {
  kind: ChartKind;
  title: string;
  unit: string;
  series: ChartSeries[];
  source: string;
}

/** `href` is `/rapport?u=<pcodes>&i=<indicators>[&t=<title>]`, lists comma separated. */
export interface ReportSpec {
  title: string;
  href: string;
  pcodes: string[];
  inds: string[];
}

/** Synthetic voice over a machine translation: both mentions are always shown. */
export interface AudioSpec {
  pcode: string;
  url: string;
  lang: "mos";
  text_fr?: string | null;
  text_mos?: string | null;
  voix_synthese: true;
  traduction_auto: true;
}

export interface Citation {
  id: string;
  title: string;
  href: string;
  excerpt?: string | null;
}

// ---------- chat request ----------

export interface ChatMessage {
  role: Role;
  content: string;
}

export interface ChatContext {
  ind?: string | null;
  level?: AgentLevel | null;
  year?: number | null;
  unit?: string | null;
  sel?: string[];
  sel_label?: string | null;
  onglet?: Onglet | null;
}

export interface ChatRequest {
  session_id: string;
  lang?: Lang;
  messages: ChatMessage[];
  context?: ChatContext;
}

// ---------- tool arguments ----------

export interface FindUnitsArgs {
  query: string;
  level?: AgentLevel | null;
  limit?: number;
}

export interface UnitProfileArgs {
  pcode: string;
  inds?: string[];
}

export interface RankUnitsArgs {
  ind: string;
  level?: AgentLevel;
  year?: number | null;
  order?: SortOrder;
  n?: number;
  parent?: string | null;
}

export interface CompareUnitsArgs {
  pcodes: string[];
  inds: string[];
  year?: number | null;
}

export interface ScreenUnitsArgs {
  filtre: FilterSpec;
  parent?: string | null;
}

export interface ForecastArgs {
  pcodes?: string[];
  level?: "province" | "region";
}

export interface SearchDocsArgs {
  query: string;
  k?: number;
}

export interface UiSetViewArgs {
  ind?: string | null;
  level?: AgentLevel | null;
  year?: number | null;
  unit?: string | null;
}

export interface UiHighlightArgs {
  pcodes: string[];
  mode?: HighlightMode;
  label?: string | null;
  recadrer?: boolean;
}

export interface UiSelectUnitArgs {
  pcode: string;
}

export interface UiSetFilterArgs {
  filtre: FilterSpec | null;
}

export interface UiAddToBasketArgs {
  pcodes: string[];
}

export interface UiClearArgs {
  cible?: ClearTarget;
}

export interface MakeChartArgs {
  kind: ChartKind;
  ind: string;
  pcodes: string[];
  year_from?: number | null;
  year_to?: number | null;
  title?: string | null;
}

export interface MakeReportArgs {
  pcodes: string[];
  inds: string[];
  title?: string | null;
}

export interface MooreAudioArgs {
  pcode: string;
}

export interface TranslateMooreArgs {
  text: string;
}

// ---------- UI actions (discriminated on `type`) ----------

export interface UiSetView extends UiSetViewArgs {
  type: "set_view";
}
export interface UiHighlight extends UiHighlightArgs {
  type: "highlight";
}
export interface UiSelectUnit extends UiSelectUnitArgs {
  type: "select_unit";
}
export interface UiSetFilter extends UiSetFilterArgs {
  type: "set_filter";
}
export interface UiAddToBasket extends UiAddToBasketArgs {
  type: "add_to_basket";
}
export interface UiClear extends UiClearArgs {
  type: "clear";
}

export type UiAction = UiSetView | UiHighlight | UiSelectUnit | UiSetFilter | UiAddToBasket | UiClear;

// ---------- SSE events (discriminated on `event`) ----------

export interface EvMeta {
  event: "meta";
  session_id: string;
  mode: AgentMode;
  provider?: ProviderName | null;
  model?: string | null;
  lang: Lang;
  contract: string;
}

export interface EvDelta {
  event: "delta";
  text: string;
}

export interface EvToolStart {
  event: "tool_start";
  id: string;
  name: ToolName;
  label_fr: string;
  args: Record<string, unknown>;
}

export interface EvToolEnd {
  event: "tool_end";
  id: string;
  name: ToolName;
  ok: boolean;
  duration_ms: number;
  summary_fr?: string | null;
}

export interface EvUi {
  event: "ui";
  action: UiAction;
}

export interface EvChart {
  event: "chart";
  chart: ChartSpec;
}

export interface EvReport {
  event: "report";
  report: ReportSpec;
}

export interface EvAudio {
  event: "audio";
  audio: AudioSpec;
}

export interface EvCitations {
  event: "citations";
  citations: Citation[];
}

/** `retry`: numbers not found in the tool outputs, one new attempt follows; `unverified`: still not found. */
export interface EvCheck {
  event: "check";
  status: CheckStatus;
  unverified: string[];
}

export interface EvError {
  event: "error";
  code: ErrorCode;
  message: string;
  retry_after?: number | null;
}

export interface EvDone {
  event: "done";
  reason: DoneReason;
}

export type AgentEvent =
  | EvMeta
  | EvDelta
  | EvToolStart
  | EvToolEnd
  | EvUi
  | EvChart
  | EvReport
  | EvAudio
  | EvCitations
  | EvCheck
  | EvError
  | EvDone;

// ---------- other endpoints ----------

export interface ProviderStatus {
  name: ProviderName;
  configured: boolean;
  model?: string | null;
}

/** GET /agent/status */
export interface AgentStatus {
  mode: AgentMode;
  providers: ProviderStatus[];
  translate: boolean;
  contract: string;
}

/** POST /agent/translate */
export interface TranslateRequest {
  text: string;
}

export interface TranslateResponse {
  text_mos: string | null;
  source: TranslateSource;
  mention: typeof MT_MENTION;
}

// ---------- helpers ----------

/** Reads the query of /rapport (`u`, `i`, `t`), keeping only well formed ids. */
export function parseReportParams(q: URLSearchParams): { pcodes: string[]; inds: string[]; title: string | null } {
  const list = (k: string) =>
    (q.get(k) ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  return {
    pcodes: list("u").filter(isPcode).slice(0, LIMITS.report_units),
    inds: list("i").filter(isIndicatorId).slice(0, LIMITS.report_inds),
    title: q.get("t")?.slice(0, LIMITS.label_chars) || null,
  };
}
