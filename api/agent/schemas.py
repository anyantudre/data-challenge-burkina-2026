"""Contract of the assistant (source of truth). Mirrored in web/src/lib/agentTypes.ts.

Checked by scripts/check_agent_contract.py (enums, field names, limits, docs up to date) and
described in docs/agent-contract.md. Any change here goes through the orchestrator first.

Conventions:
- a year is the first calendar year of the school year: 2023 means 2023/24;
- a pcode matches PCODE_PATTERN (R13_ prefix for the 13 former regions);
- every model forbids unknown fields, so a tool call with an invented argument is `invalid`;
- the server checks at run time what a schema cannot: pcode and indicator exist, year available.
"""

from __future__ import annotations

import math
from typing import Annotated, Any, Literal, Union
from urllib.parse import quote

from pydantic import BaseModel, ConfigDict, Field, TypeAdapter, field_validator, model_validator

CONTRACT_VERSION = "1.0.0"

# ---------- limits (mirrored as LIMITS in agentTypes.ts) ----------

LIMITS: dict[str, int] = {
    "messages": 8,  # last messages sent with a chat request
    "message_chars": 4000,
    "sel": 60,  # highlighted units
    "basket": 4,  # units in the comparison basket
    "criteria": 8,  # criteria of a filter
    "label_chars": 120,  # labels, names, titles
    "translate_chars": 600,
    "chart_series": 20,
    "chart_points": 20,
    "report_units": 4,
    "report_inds": 8,
    "citations": 8,
    "undo": 20,  # undo stack of the map bus (front only)
    "tool_rounds": 5,
}

PCODE_PATTERN = r"^(R13_)?BF\d{2,6}$"
INDICATOR_PATTERN = r"^[a-z][a-z0-9_]{1,63}$"
SESSION_PATTERN = r"^[A-Za-z0-9_-]{8,64}$"
# One line of text: no control character (they are stripped from tool outputs as well).
LINE_PATTERN = r"^[^\x00-\x1f\x7f]*$"
# Internal links only (no scheme, no host).
HREF_PATTERN = r"^/[A-Za-z0-9/_#.?=&%,:-]*$"
# Precomputed audio file, with an optional version (`?v=`, changes when the file is regenerated).
AUDIO_URL_PATTERN = r"^/audio/[A-Za-z0-9_.-]+(\?v=[0-9a-f]{8,64})?$"
MT_MENTION = "traduction automatique, non relue"

Pcode = Annotated[str, Field(pattern=PCODE_PATTERN)]
IndicatorId = Annotated[str, Field(pattern=INDICATOR_PATTERN)]
Year = Annotated[int, Field(ge=2000, le=2100)]
Label = Annotated[str, Field(min_length=1, max_length=LIMITS["label_chars"], pattern=LINE_PATTERN)]

# ---------- enums (mirrored as const arrays in agentTypes.ts) ----------

Lang = Literal["fr", "mos"]
Level = Literal["region", "region13", "province", "commune"]
Onglet = Literal["classement", "unite", "selection", "assistant"]
Outil = Literal["filtre", "comparer", "matrice", "simuler"]
Role = Literal["user", "assistant"]
Kind = Literal["observed", "forecast"]
FilterOp = Literal[">=", "<="]
FilterPreset = Literal["vigilance", "priorite"]
HighlightMode = Literal["replace", "add"]
ClearTarget = Literal["highlight", "filter", "basket", "all"]
ChartKind = Literal["line", "bar", "range"]
SortOrder = Literal["desc", "asc"]
AgentMode = Literal["llm", "guide"]
ProviderName = Literal["free", "groq", "gemini", "anthropic"]
CheckStatus = Literal["ok", "retry", "unverified"]
DoneReason = Literal["end", "tool_limit", "timeout", "error"]
TranslateSource = Literal["service", "precomputed", "none"]
ErrorCode = Literal["no_key", "quota", "timeout", "provider", "invalid"]
UiActionType = Literal["set_view", "highlight", "select_unit", "set_filter", "add_to_basket", "clear"]
EventName = Literal[
    "meta", "delta", "tool_start", "tool_end", "ui", "chart",
    "report", "audio", "citations", "check", "error", "done",
]
ToolName = Literal[
    "find_units", "unit_profile", "rank_units", "compare_units", "screen_units", "forecast",
    "search_docs", "ui_set_view", "ui_highlight", "ui_select_unit", "ui_set_filter",
    "ui_add_to_basket", "ui_clear", "make_chart", "make_report", "moore_audio", "translate_moore",
]


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


# ---------- shared specs ----------


class Critere(_Strict):
    """One criterion: value of `indicateur` at `annee` compared to `seuil`.

    `annee` null means the latest observed year. For an indicator whose id starts with
    `ecoles_fermees`, year A reads the value of A-1, the latest known at the start of A.
    """

    indicateur: IndicatorId
    op: FilterOp
    seuil: float
    annee: Year | None = None

    @field_validator("seuil")
    @classmethod
    def _finite(cls, v: float) -> float:
        if not math.isfinite(v):
            raise ValueError("seuil non fini")
        return v


class FilterSpec(_Strict):
    """Multi-criteria filter over provinces: every criterion and the preset must hold (AND)."""

    criteres: list[Critere] = Field(default_factory=list, max_length=LIMITS["criteria"])
    preset: FilterPreset | None = None

    @model_validator(mode="after")
    def _not_empty(self) -> FilterSpec:
        if not self.criteres and self.preset is None:
            raise ValueError("filtre vide : au moins un critère ou un preset")
        return self


class ChartPoint(_Strict):
    year: Year
    value: float | None
    lo: float | None = None
    hi: float | None = None
    kind: Kind
    # true when the value carries a note (clipped to 0, exceptional): drawn as a hollow point.
    signale: bool = False


class ChartSeries(_Strict):
    pcode: Pcode
    name: Label
    points: list[ChartPoint] = Field(min_length=1, max_length=LIMITS["chart_points"])


class ChartSpec(_Strict):
    """Chart drawn by the front. Every value comes from the server, never from the model."""

    kind: ChartKind
    title: Label
    unit: Annotated[str, Field(max_length=20, pattern=LINE_PATTERN)]
    series: list[ChartSeries] = Field(min_length=1, max_length=LIMITS["chart_series"])
    source: Annotated[str, Field(min_length=1, max_length=200, pattern=LINE_PATTERN)]


class ReportSpec(_Strict):
    """Link to the printable comparison report built by the front from the API."""

    title: Label
    href: Annotated[str, Field(pattern=r"^/rapport\?u=[A-Za-z0-9_,%]+&i=[a-z0-9_,%]+(&t=[^\s]*)?$")]
    pcodes: list[Pcode] = Field(min_length=1, max_length=LIMITS["report_units"])
    inds: list[IndicatorId] = Field(min_length=1, max_length=LIMITS["report_inds"])


def report_href(pcodes: list[str], inds: list[str], title: str | None = None) -> str:
    """`/rapport?u=BF5401,BF6403&i=abandon_primaire&t=Titre` (u, i comma separated; t optional)."""
    href = f"/rapport?u={','.join(pcodes)}&i={','.join(inds)}"
    if title:
        href += "&t=" + quote(title, safe="")
    return href


class AudioSpec(_Strict):
    """Precomputed audio summary in Mooré: synthetic voice over a machine translation."""

    pcode: Pcode
    url: Annotated[str, Field(pattern=AUDIO_URL_PATTERN)]
    lang: Literal["mos"] = "mos"
    text_fr: str | None = None
    text_mos: str | None = None
    voix_synthese: Literal[True] = True
    traduction_auto: Literal[True] = True


class Citation(_Strict):
    id: Annotated[str, Field(min_length=1, max_length=40, pattern=r"^[a-z0-9_:-]+$")]
    title: Label
    href: Annotated[str, Field(pattern=HREF_PATTERN, max_length=200)]
    excerpt: Annotated[str, Field(max_length=300)] | None = None


# ---------- chat request ----------


class ChatMessage(_Strict):
    role: Role
    content: Annotated[str, Field(min_length=1, max_length=LIMITS["message_chars"])]


class ChatContext(_Strict):
    """What the user sees: current view, highlighted units and their label, active tab."""

    ind: IndicatorId | None = None
    level: Level | None = None
    year: Year | None = None
    unit: Pcode | None = None
    sel: list[Pcode] = Field(default_factory=list, max_length=LIMITS["sel"])
    sel_label: Label | None = None
    onglet: Onglet | None = None


class ChatRequest(_Strict):
    session_id: Annotated[str, Field(pattern=SESSION_PATTERN)]
    lang: Lang = "fr"
    messages: list[ChatMessage] = Field(min_length=1, max_length=LIMITS["messages"])
    context: ChatContext = Field(default_factory=ChatContext)

    @model_validator(mode="after")
    def _last_is_user(self) -> ChatRequest:
        if self.messages[-1].role != "user":
            raise ValueError("le dernier message doit venir de l'utilisateur")
        return self


# ---------- tool arguments ----------


class FindUnitsArgs(_Strict):
    """Approximate name search, accents ignored."""

    query: Annotated[str, Field(min_length=1, max_length=80, pattern=LINE_PATTERN)]
    level: Level | None = None
    limit: Annotated[int, Field(ge=1, le=10)] = 5


class UnitProfileArgs(_Strict):
    """Series, deltas (n.d. when a value carries a note), forecast, class, rank, estimated flag."""

    pcode: Pcode
    inds: list[IndicatorId] = Field(default_factory=list, max_length=8)  # empty: main indicators


class RankUnitsArgs(_Strict):
    """Ranking with n, median and quartiles. `parent` keeps the units of one region."""

    ind: IndicatorId
    level: Level = "province"
    year: Year | None = None  # null: latest year (the forecast year when there is one)
    order: SortOrder = "desc"
    n: Annotated[int, Field(ge=1, le=LIMITS["sel"])] = 10
    parent: Pcode | None = None


class CompareUnitsArgs(_Strict):
    pcodes: list[Pcode] = Field(min_length=2, max_length=LIMITS["basket"])
    inds: list[IndicatorId] = Field(min_length=1, max_length=8)
    year: Year | None = None


class ScreenUnitsArgs(_Strict):
    """Same rules as web/src/lib/screen.ts (shared cases in docs/agent-contract-cases.json)."""

    filtre: FilterSpec
    parent: Pcode | None = None


class ForecastArgs(_Strict):
    """Forecast with its 80 % interval, risk class and model quality."""

    pcodes: list[Pcode] = Field(default_factory=list, max_length=LIMITS["sel"])  # empty: all units
    level: Literal["province", "region"] = "province"


class SearchDocsArgs(_Strict):
    query: Annotated[str, Field(min_length=1, max_length=200, pattern=LINE_PATTERN)]
    k: Annotated[int, Field(ge=1, le=4)] = 4


class UiSetViewArgs(_Strict):
    ind: IndicatorId | None = None
    level: Level | None = None
    year: Year | None = None
    unit: Pcode | None = None

    @model_validator(mode="after")
    def _something(self) -> UiSetViewArgs:
        if self.ind is None and self.level is None and self.year is None and self.unit is None:
            raise ValueError("vue vide")
        return self


class UiHighlightArgs(_Strict):
    pcodes: list[Pcode] = Field(min_length=1, max_length=LIMITS["sel"])
    mode: HighlightMode = "replace"
    label: Label | None = None
    recadrer: bool = True  # fit the map to the highlighted units


class UiSelectUnitArgs(_Strict):
    pcode: Pcode


class UiSetFilterArgs(_Strict):
    filtre: FilterSpec | None  # null removes the filter


class UiAddToBasketArgs(_Strict):
    pcodes: list[Pcode] = Field(min_length=1, max_length=LIMITS["basket"])


class UiClearArgs(_Strict):
    cible: ClearTarget = "all"


class MakeChartArgs(_Strict):
    """The server fetches the values itself; the model only names what to draw."""

    kind: ChartKind
    ind: IndicatorId
    pcodes: list[Pcode] = Field(min_length=1, max_length=LIMITS["chart_series"])
    year_from: Year | None = None
    year_to: Year | None = None
    title: Label | None = None

    @model_validator(mode="after")
    def _few_lines(self) -> MakeChartArgs:
        if self.kind != "bar" and len(self.pcodes) > LIMITS["basket"]:
            raise ValueError("4 séries au plus pour une courbe ou une plage")
        return self


class MakeReportArgs(_Strict):
    pcodes: list[Pcode] = Field(min_length=1, max_length=LIMITS["report_units"])
    inds: list[IndicatorId] = Field(min_length=1, max_length=LIMITS["report_inds"])
    title: Label | None = None


class MooreAudioArgs(_Strict):
    pcode: Pcode


class TranslateMooreArgs(_Strict):
    text: Annotated[str, Field(min_length=1, max_length=LIMITS["translate_chars"])]


TOOL_ARGS: dict[str, type[BaseModel]] = {
    "find_units": FindUnitsArgs,
    "unit_profile": UnitProfileArgs,
    "rank_units": RankUnitsArgs,
    "compare_units": CompareUnitsArgs,
    "screen_units": ScreenUnitsArgs,
    "forecast": ForecastArgs,
    "search_docs": SearchDocsArgs,
    "ui_set_view": UiSetViewArgs,
    "ui_highlight": UiHighlightArgs,
    "ui_select_unit": UiSelectUnitArgs,
    "ui_set_filter": UiSetFilterArgs,
    "ui_add_to_basket": UiAddToBasketArgs,
    "ui_clear": UiClearArgs,
    "make_chart": MakeChartArgs,
    "make_report": MakeReportArgs,
    "moore_audio": MooreAudioArgs,
    "translate_moore": TranslateMooreArgs,
}

# data: read only, result goes back to the model; ui: validated then sent as a `ui` event, the
# model gets {ok, applied}; output: builds a chart, report, audio or translation event.
TOOL_KIND: dict[str, Literal["data", "ui", "output"]] = {
    "find_units": "data", "unit_profile": "data", "rank_units": "data", "compare_units": "data",
    "screen_units": "data", "forecast": "data", "search_docs": "data",
    "ui_set_view": "ui", "ui_highlight": "ui", "ui_select_unit": "ui", "ui_set_filter": "ui",
    "ui_add_to_basket": "ui", "ui_clear": "ui",
    "make_chart": "output", "make_report": "output", "moore_audio": "output",
    "translate_moore": "output",
}

# Visible in the tool trace of the front.
TOOL_LABELS_FR: dict[str, str] = {
    "find_units": "Recherche d'unités",
    "unit_profile": "Profil d'une unité",
    "rank_units": "Classement",
    "compare_units": "Comparaison",
    "screen_units": "Filtre multicritère",
    "forecast": "Prévision 2024/25",
    "search_docs": "Recherche dans la méthode",
    "ui_set_view": "Changement de vue",
    "ui_highlight": "Surbrillance sur la carte",
    "ui_select_unit": "Sélection d'une unité",
    "ui_set_filter": "Filtre sur la carte",
    "ui_add_to_basket": "Ajout à la sélection",
    "ui_clear": "Effacement",
    "make_chart": "Graphique",
    "make_report": "Rapport",
    "moore_audio": "Audio en mooré",
    "translate_moore": "Traduction en mooré",
}

# ---------- UI actions (discriminated on `type`) ----------


class UiSetView(UiSetViewArgs):
    type: Literal["set_view"] = "set_view"


class UiHighlight(UiHighlightArgs):
    type: Literal["highlight"] = "highlight"


class UiSelectUnit(UiSelectUnitArgs):
    type: Literal["select_unit"] = "select_unit"


class UiSetFilter(UiSetFilterArgs):
    type: Literal["set_filter"] = "set_filter"


class UiAddToBasket(UiAddToBasketArgs):
    type: Literal["add_to_basket"] = "add_to_basket"


class UiClear(UiClearArgs):
    type: Literal["clear"] = "clear"


UiAction = Annotated[
    Union[UiSetView, UiHighlight, UiSelectUnit, UiSetFilter, UiAddToBasket, UiClear],
    Field(discriminator="type"),
]
UI_ACTION_ADAPTER: TypeAdapter[Any] = TypeAdapter(UiAction)

# ui_* tool name -> UI action type.
UI_TOOL_ACTION: dict[str, str] = {
    "ui_set_view": "set_view", "ui_highlight": "highlight", "ui_select_unit": "select_unit",
    "ui_set_filter": "set_filter", "ui_add_to_basket": "add_to_basket", "ui_clear": "clear",
}

# ---------- SSE events (discriminated on `event`) ----------


class EvMeta(_Strict):
    event: Literal["meta"] = "meta"
    session_id: Annotated[str, Field(pattern=SESSION_PATTERN)]
    mode: AgentMode
    provider: ProviderName | None = None  # null in guided mode
    model: str | None = None
    lang: Lang = "fr"
    contract: str = CONTRACT_VERSION


class EvDelta(_Strict):
    event: Literal["delta"] = "delta"
    text: str


class EvToolStart(_Strict):
    event: Literal["tool_start"] = "tool_start"
    id: Annotated[str, Field(min_length=1, max_length=64)]
    name: ToolName
    label_fr: str
    args: dict[str, Any] = Field(default_factory=dict)


class EvToolEnd(_Strict):
    event: Literal["tool_end"] = "tool_end"
    id: Annotated[str, Field(min_length=1, max_length=64)]
    name: ToolName
    ok: bool
    duration_ms: Annotated[int, Field(ge=0)]
    summary_fr: Annotated[str, Field(max_length=200)] | None = None


class EvUi(_Strict):
    event: Literal["ui"] = "ui"
    action: UiAction


class EvChart(_Strict):
    event: Literal["chart"] = "chart"
    chart: ChartSpec


class EvReport(_Strict):
    event: Literal["report"] = "report"
    report: ReportSpec


class EvAudio(_Strict):
    event: Literal["audio"] = "audio"
    audio: AudioSpec


class EvCitations(_Strict):
    event: Literal["citations"] = "citations"
    citations: list[Citation] = Field(max_length=LIMITS["citations"])


class EvCheck(_Strict):
    """`retry`: numbers not found in the tool outputs, one new attempt follows; `unverified`:
    still not found after it, the front underlines them."""

    event: Literal["check"] = "check"
    status: CheckStatus
    unverified: list[str] = Field(default_factory=list, max_length=20)


class EvError(_Strict):
    event: Literal["error"] = "error"
    code: ErrorCode
    message: str
    retry_after: Annotated[int, Field(ge=0)] | None = None


class EvDone(_Strict):
    event: Literal["done"] = "done"
    reason: DoneReason


AgentEvent = Annotated[
    Union[EvMeta, EvDelta, EvToolStart, EvToolEnd, EvUi, EvChart, EvReport, EvAudio,
          EvCitations, EvCheck, EvError, EvDone],
    Field(discriminator="event"),
]
AGENT_EVENT_ADAPTER: TypeAdapter[Any] = TypeAdapter(AgentEvent)

# Default French messages of the error codes (the front may use its own).
ERROR_MESSAGES_FR: dict[str, str] = {
    "no_key": "Assistant sans fournisseur configuré : mode guidé.",
    "quota": "Limite d'utilisation atteinte. Réessayez plus tard ou utilisez le mode guidé.",
    "timeout": "Le service a mis trop de temps à répondre.",
    "provider": "Le fournisseur du modèle de langage est indisponible.",
    "invalid": "Requête ou appel d'outil invalide.",
}

PING = ": ping\n\n"


def sse(ev: BaseModel) -> str:
    """One SSE frame: `event: <name>` then `data: <json>` (the JSON repeats `event`)."""
    return f"event: {ev.event}\ndata: {ev.model_dump_json()}\n\n"  # type: ignore[attr-defined]


# ---------- other endpoints ----------


class ProviderStatus(_Strict):
    name: ProviderName
    configured: bool  # never the key itself
    model: str | None = None


class AgentStatus(_Strict):
    """GET /agent/status."""

    mode: AgentMode
    providers: list[ProviderStatus]
    translate: bool  # a Mooré translation service answers (else precomputed sentences only)
    contract: str = CONTRACT_VERSION


class TranslateRequest(_Strict):
    """POST /agent/translate."""

    text: Annotated[str, Field(min_length=1, max_length=LIMITS["translate_chars"])]


class TranslateResponse(_Strict):
    text_mos: str | None
    source: TranslateSource
    mention: Literal["traduction automatique, non relue"] = MT_MENTION


# ---------- registries used by the checker and the docs ----------

ENUMS: dict[str, Any] = {
    "LANGS": Lang, "LEVELS": Level, "ONGLETS": Onglet, "OUTILS": Outil, "ROLES": Role,
    "KINDS": Kind, "FILTER_OPS": FilterOp, "FILTER_PRESETS": FilterPreset,
    "HIGHLIGHT_MODES": HighlightMode, "CLEAR_TARGETS": ClearTarget, "CHART_KINDS": ChartKind,
    "SORT_ORDERS": SortOrder, "AGENT_MODES": AgentMode, "PROVIDER_NAMES": ProviderName,
    "CHECK_STATUSES": CheckStatus, "DONE_REASONS": DoneReason,
    "TRANSLATE_SOURCES": TranslateSource, "ERROR_CODES": ErrorCode,
    "UI_ACTION_TYPES": UiActionType, "EVENT_NAMES": EventName, "TOOL_NAMES": ToolName,
}

MODELS: list[type[BaseModel]] = [
    Critere, FilterSpec, ChartPoint, ChartSeries, ChartSpec, ReportSpec, AudioSpec, Citation,
    ChatMessage, ChatContext, ChatRequest,
    *TOOL_ARGS.values(),
    UiSetView, UiHighlight, UiSelectUnit, UiSetFilter, UiAddToBasket, UiClear,
    EvMeta, EvDelta, EvToolStart, EvToolEnd, EvUi, EvChart, EvReport, EvAudio, EvCitations,
    EvCheck, EvError, EvDone,
    ProviderStatus, AgentStatus, TranslateRequest, TranslateResponse,
]


def _inline_refs(schema: dict[str, Any]) -> dict[str, Any]:
    """Replace local `$ref`s by their definition: some OpenAI compatible APIs reject `$defs`."""
    defs = schema.get("$defs", {})

    def walk(node: Any) -> Any:
        if isinstance(node, dict):
            if "$ref" in node:
                return walk(defs[node["$ref"].split("/")[-1]])
            return {k: walk(v) for k, v in node.items() if k != "$defs"}
        if isinstance(node, list):
            return [walk(x) for x in node]
        return node

    return walk(schema)


def tool_definitions(names: list[str] | None = None) -> list[dict[str, Any]]:
    """Tools in the OpenAI format (`tools=[...]`), description = docstring + French label."""
    out = []
    for name in names or list(TOOL_ARGS):
        model = TOOL_ARGS[name]
        doc = (model.__doc__ or "").strip()
        desc = TOOL_LABELS_FR[name] + (". " + doc if doc else "")
        out.append({"type": "function", "function": {
            "name": name, "description": desc, "parameters": _inline_refs(model.model_json_schema()),
        }})
    return out


def json_schemas() -> dict[str, Any]:
    """Every public schema, for docs/agent-contract.md."""
    return {
        "ChatRequest": ChatRequest.model_json_schema(),
        "UiAction": UI_ACTION_ADAPTER.json_schema(),
        "AgentEvent": AGENT_EVENT_ADAPTER.json_schema(),
        "AgentStatus": AgentStatus.model_json_schema(),
        "TranslateRequest": TranslateRequest.model_json_schema(),
        "TranslateResponse": TranslateResponse.model_json_schema(),
        "tools": {name: TOOL_ARGS[name].model_json_schema() for name in TOOL_ARGS},
    }
