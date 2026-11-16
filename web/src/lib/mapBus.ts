// Map action bus: one store shared by clicks, decision tools and the assistant (UiAction events).
// Compatible with useSyncExternalStore, no Leaflet dependency. The view itself (indicator, level,
// year, unit) stays owned by the atlas: the bus only carries a `pendingView` request that the
// atlas applies then clears with consumeView(). See docs/agent-contract.md, section "Bus de carte".
import { useEffect, useSyncExternalStore } from "react";
import {
  CLEAR_TARGETS,
  FILTER_PRESETS,
  LEVELS,
  LIMITS,
  ONGLETS,
  OUTILS,
  isIndicatorId,
  isPcode,
  type AgentLevel,
  type Critere,
  type FilterSpec,
  type Onglet,
  type Outil,
  type UiAction,
} from "./agentTypes";

export interface PendingView {
  ind?: string;
  level?: AgentLevel;
  year?: number;
  unit?: string;
}

export interface MapState {
  /** Units drawn on the highlight pane (assistant or tools), at most LIMITS.sel. */
  highlighted: string[];
  highlightLabel: string | null;
  /** The map should fit its bounds to `highlighted` (set by the last highlight action). */
  highlightFit: boolean;
  /** Comparison basket, at most LIMITS.basket units. */
  basket: string[];
  filter: FilterSpec | null;
  onglet: Onglet;
  outil: Outil | null;
  /** View change requested by the assistant or a tool, applied then cleared by the atlas. */
  pendingView: PendingView | null;
  /** Unit hovered in a chart or the matrix, synchronised with the map (not undoable). */
  hover: string | null;
  canUndo: boolean;
  /** Incremented on every change. */
  rev: number;
}

/** Actions that only the front emits (tabs, tools, basket edits). */
export type LocalAction =
  | { type: "set_onglet"; onglet: Onglet }
  | { type: "set_outil"; outil: Outil | null }
  | { type: "toggle_basket"; pcode: string }
  | { type: "remove_from_basket"; pcode: string };

export type MapAction = UiAction | LocalAction;

export interface ApplyResult {
  /** false when the action was invalid or did not change anything. */
  changed: boolean;
  /** Some units were dropped by a cap (LIMITS.sel or LIMITS.basket). */
  truncated: boolean;
}

export const DEFAULT_ONGLET: Onglet = "classement";

export const INITIAL_STATE: MapState = Object.freeze({
  highlighted: [],
  highlightLabel: null,
  highlightFit: false,
  basket: [],
  filter: null,
  onglet: DEFAULT_ONGLET,
  outil: null,
  pendingView: null,
  hover: null,
  canUndo: false,
  rev: 0,
}) as MapState;

// The part of the state restored by undo(): what the user and the assistant change on the map.
type Undoable = Pick<MapState, "highlighted" | "highlightLabel" | "highlightFit" | "basket" | "filter">;

const pick = (s: MapState): Undoable => ({
  highlighted: s.highlighted,
  highlightLabel: s.highlightLabel,
  highlightFit: s.highlightFit,
  basket: s.basket,
  filter: s.filter,
});

function uniqPcodes(xs: readonly unknown[]): string[] {
  const out: string[] = [];
  for (const x of xs) if (isPcode(x) && !out.includes(x)) out.push(x);
  return out;
}

function capped(xs: string[], max: number): { list: string[]; truncated: boolean } {
  return xs.length > max ? { list: xs.slice(0, max), truncated: true } : { list: xs, truncated: false };
}

const sameList = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/** Keeps a well formed filter, or null when it is empty or invalid. */
export function cleanFilter(f: FilterSpec | null | undefined): FilterSpec | null {
  if (!f || typeof f !== "object") return null;
  const criteres: Critere[] = [];
  for (const c of Array.isArray(f.criteres) ? f.criteres : []) {
    if (!c || !isIndicatorId(c.indicateur) || (c.op !== ">=" && c.op !== "<=")) return null;
    if (typeof c.seuil !== "number" || !Number.isFinite(c.seuil)) return null;
    const annee = c.annee == null ? null : c.annee;
    if (annee !== null && !Number.isInteger(annee)) return null;
    criteres.push({ indicateur: c.indicateur, op: c.op, seuil: c.seuil, annee });
  }
  const preset = f.preset && (FILTER_PRESETS as readonly string[]).includes(f.preset) ? f.preset : null;
  if (criteres.length > LIMITS.criteria) return null;
  if (!criteres.length && !preset) return null;
  return { criteres, preset };
}

export interface MapBus {
  getSnapshot(): MapState;
  getServerSnapshot(): MapState;
  subscribe(listener: () => void): () => void;
  apply(action: MapAction): ApplyResult;
  /** Restores the map state before the last undoable action (20 levels). */
  undo(): boolean;
  /** Sets fields without touching the undo stack (initial state read from the URL). */
  hydrate(partial: Partial<MapState>): void;
  /** Returns the pending view request and clears it. */
  consumeView(): PendingView | null;
  setHover(pcode: string | null): void;
  reset(): void;
}

export function createMapBus(initial: Partial<MapState> = {}): MapBus {
  let state: MapState = { ...INITIAL_STATE, ...initial };
  let stack: Undoable[] = [];
  const listeners = new Set<() => void>();

  const commit = (next: Partial<MapState>, undoable: boolean) => {
    if (undoable) {
      stack.push(pick(state));
      if (stack.length > LIMITS.undo) stack = stack.slice(-LIMITS.undo);
    }
    state = { ...state, ...next, canUndo: stack.length > 0, rev: state.rev + 1 };
    listeners.forEach((l) => l());
  };

  const NO: ApplyResult = { changed: false, truncated: false };

  function apply(a: MapAction): ApplyResult {
    switch (a?.type) {
      case "highlight": {
        const incoming = uniqPcodes(a.pcodes ?? []);
        if (!incoming.length) return NO;
        const add = a.mode === "add";
        const merged = add ? uniqPcodes([...state.highlighted, ...incoming]) : incoming;
        const { list, truncated } = capped(merged, LIMITS.sel);
        const label = a.label?.slice(0, LIMITS.label_chars) || (add ? state.highlightLabel : null);
        commit({ highlighted: list, highlightLabel: label, highlightFit: a.recadrer ?? true }, true);
        return { changed: true, truncated };
      }
      case "add_to_basket": {
        const merged = uniqPcodes([...state.basket, ...(a.pcodes ?? [])]);
        const { list, truncated } = capped(merged, LIMITS.basket);
        if (sameList(list, state.basket)) return { changed: false, truncated };
        commit({ basket: list }, true);
        return { changed: true, truncated };
      }
      case "toggle_basket": {
        if (!isPcode(a.pcode)) return NO;
        if (state.basket.includes(a.pcode)) {
          commit({ basket: state.basket.filter((p) => p !== a.pcode) }, true);
          return { changed: true, truncated: false };
        }
        if (state.basket.length >= LIMITS.basket) return { changed: false, truncated: true };
        commit({ basket: [...state.basket, a.pcode] }, true);
        return { changed: true, truncated: false };
      }
      case "remove_from_basket": {
        if (!state.basket.includes(a.pcode)) return NO;
        commit({ basket: state.basket.filter((p) => p !== a.pcode) }, true);
        return { changed: true, truncated: false };
      }
      case "set_filter": {
        const f = a.filtre === null ? null : cleanFilter(a.filtre);
        if (a.filtre !== null && f === null) return NO;
        if (JSON.stringify(f) === JSON.stringify(state.filter)) return NO;
        commit({ filter: f }, true);
        return { changed: true, truncated: false };
      }
      case "clear": {
        const cible = (CLEAR_TARGETS as readonly string[]).includes(a.cible ?? "all") ? (a.cible ?? "all") : "all";
        const next: Partial<MapState> = {};
        if (cible === "highlight" || cible === "all") {
          if (state.highlighted.length || state.highlightLabel) {
            Object.assign(next, { highlighted: [], highlightLabel: null, highlightFit: false });
          }
        }
        if ((cible === "filter" || cible === "all") && state.filter) next.filter = null;
        if ((cible === "basket" || cible === "all") && state.basket.length) next.basket = [];
        if (!Object.keys(next).length) return NO;
        commit(next, true);
        return { changed: true, truncated: false };
      }
      case "set_view": {
        const v: PendingView = {};
        if (isIndicatorId(a.ind)) v.ind = a.ind;
        if (a.level && (LEVELS as readonly string[]).includes(a.level)) v.level = a.level;
        if (typeof a.year === "number" && Number.isInteger(a.year)) v.year = a.year;
        if (isPcode(a.unit)) v.unit = a.unit;
        if (!Object.keys(v).length) return NO;
        commit({ pendingView: { ...state.pendingView, ...v } }, false);
        return { changed: true, truncated: false };
      }
      case "select_unit": {
        if (!isPcode(a.pcode)) return NO;
        commit({ pendingView: { ...state.pendingView, unit: a.pcode } }, false);
        return { changed: true, truncated: false };
      }
      case "set_onglet": {
        if (!(ONGLETS as readonly string[]).includes(a.onglet) || a.onglet === state.onglet) return NO;
        commit({ onglet: a.onglet }, false);
        return { changed: true, truncated: false };
      }
      case "set_outil": {
        if (a.outil !== null && !(OUTILS as readonly string[]).includes(a.outil)) return NO;
        if (a.outil === state.outil) return NO;
        commit({ outil: a.outil }, false);
        return { changed: true, truncated: false };
      }
      default:
        return NO;
    }
  }

  return {
    getSnapshot: () => state,
    getServerSnapshot: () => INITIAL_STATE,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    apply,
    undo() {
      const prev = stack.pop();
      if (!prev) return false;
      commit(prev, false);
      return true;
    },
    hydrate(partial) {
      const { rev: _rev, canUndo: _canUndo, ...rest } = partial;
      void _rev;
      void _canUndo;
      if (!Object.keys(rest).length) return;
      commit(rest, false);
    },
    consumeView() {
      const v = state.pendingView;
      if (v) commit({ pendingView: null }, false);
      return v;
    },
    setHover(pcode) {
      const h = isPcode(pcode) ? pcode : null;
      if (h !== state.hover) commit({ hover: h }, false);
    },
    reset() {
      stack = [];
      commit({ ...INITIAL_STATE, rev: state.rev }, false);
    },
  };
}

/** The bus of the page. Tests build their own with createMapBus(). */
export const mapBus: MapBus = createMapBus();

export function useMapState(bus: MapBus = mapBus): MapState {
  return useSyncExternalStore(bus.subscribe, bus.getSnapshot, bus.getServerSnapshot);
}

// ---------- URL ----------
// sel=BF5401,BF6403  sel_label=...  panier=BF5401,BF5902  onglet=selection  outil=filtre
// filtre=priorite,abandon_primaire:2024:ge:10,redoublement_primaire::le:5
// (preset first, then indicator:year:op:threshold, empty year = latest observed year).

export const QUERY_KEYS = ["sel", "sel_label", "panier", "filtre", "onglet", "outil"] as const;

export function encodeFilter(f: FilterSpec | null): string {
  const clean = cleanFilter(f);
  if (!clean) return "";
  const parts: string[] = clean.preset ? [clean.preset] : [];
  for (const c of clean.criteres) {
    parts.push(`${c.indicateur}:${c.annee ?? ""}:${c.op === ">=" ? "ge" : "le"}:${c.seuil}`);
  }
  return parts.join(",");
}

export function decodeFilter(s: string | null | undefined): FilterSpec | null {
  if (!s) return null;
  let preset: FilterSpec["preset"] = null;
  const criteres: Critere[] = [];
  for (const tok of s.split(",")) {
    const t = tok.trim();
    if ((FILTER_PRESETS as readonly string[]).includes(t)) {
      preset = t as FilterSpec["preset"];
      continue;
    }
    const m = /^([a-z][a-z0-9_]{1,63}):(\d{4})?:(ge|le):(-?\d+(?:\.\d+)?)$/.exec(t);
    if (!m) continue;
    criteres.push({ indicateur: m[1], annee: m[2] ? Number(m[2]) : null, op: m[3] === "ge" ? ">=" : "<=", seuil: Number(m[4]) });
  }
  return cleanFilter({ criteres: criteres.slice(0, LIMITS.criteria), preset });
}

/** Query parameters of the map state; keys at their default value are absent. */
export function toQuery(s: MapState): Record<string, string> {
  const q: Record<string, string> = {};
  if (s.highlighted.length) q.sel = s.highlighted.join(",");
  if (s.highlighted.length && s.highlightLabel) q.sel_label = s.highlightLabel;
  if (s.basket.length) q.panier = s.basket.join(",");
  const f = encodeFilter(s.filter);
  if (f) q.filtre = f;
  if (s.onglet !== DEFAULT_ONGLET) q.onglet = s.onglet;
  if (s.outil) q.outil = s.outil;
  return q;
}

/** Map state read from a query string; invalid values are dropped. */
export function fromQuery(input: URLSearchParams | string): Partial<MapState> {
  const q = typeof input === "string" ? new URLSearchParams(input) : input;
  const out: Partial<MapState> = {};
  const list = (k: string, max: number) => uniqPcodes((q.get(k) ?? "").split(",").map((x) => x.trim())).slice(0, max);
  const sel = list("sel", LIMITS.sel);
  if (sel.length) {
    out.highlighted = sel;
    out.highlightLabel = q.get("sel_label")?.slice(0, LIMITS.label_chars) || null;
    out.highlightFit = true;
  }
  const panier = list("panier", LIMITS.basket);
  if (panier.length) out.basket = panier;
  const f = decodeFilter(q.get("filtre"));
  if (f) out.filter = f;
  const onglet = q.get("onglet");
  if (onglet && (ONGLETS as readonly string[]).includes(onglet)) out.onglet = onglet as Onglet;
  const outil = q.get("outil");
  if (outil && (OUTILS as readonly string[]).includes(outil)) out.outil = outil as Outil;
  return out;
}

/** Sets the map keys of `params` from the state (and deletes those at default), keeps the others. */
export function writeQuery(params: URLSearchParams, s: MapState): URLSearchParams {
  const q = toQuery(s);
  for (const k of QUERY_KEYS) {
    if (q[k]) params.set(k, q[k]);
    else params.delete(k);
  }
  return params;
}

/** Query string with `,` and `:` left readable (both are allowed in a query, RFC 3986). */
export function formatQuery(params: URLSearchParams): string {
  return params.toString().replace(/%2C/gi, ",").replace(/%3A/gi, ":");
}

/**
 * Reads the map state from the URL once, then mirrors every change into it (history.replaceState).
 * Mounted once per page, by the shell.
 */
export function useMapUrlSync(bus: MapBus = mapBus): void {
  useEffect(() => {
    if (typeof window === "undefined") return;
    bus.hydrate(fromQuery(window.location.search));
    return bus.subscribe(() => {
      const params = writeQuery(new URLSearchParams(window.location.search), bus.getSnapshot());
      const qs = formatQuery(params);
      const url = `${window.location.pathname}${qs ? `?${qs}` : ""}${window.location.hash}`;
      const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
      if (url !== current) window.history.replaceState(null, "", url);
    });
  }, [bus]);
}
