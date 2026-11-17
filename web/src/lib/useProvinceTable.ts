"use client";
// Province table of the decision tools: the values of the filter indicators at province level,
// loaded in parallel with api.values and cached for the session, as a ScreenTable (lib/screen.ts).
// Also: province names and regions (GET /geo/province), indicator metadata, and the model summary
// (GET /model) for the rank intervals. Closed schools are read in t-1 by the filter rules;
// poverty is a single dated value (2019), shown as a calendar year.
import { useEffect, useMemo, useState } from "react";
import { api, API_URL, type Source } from "./api";
import { numberFormat, schoolYear } from "./format";
import { DROPOUT, evaluate, latestObservedYear, type Cell, type ScreenResult, type ScreenTable } from "./screen";
import { residualsFromModel, type RankItem, type ResidualQuantiles } from "./uncertainty";
import type { FilterSpec } from "./agentTypes";
import type { GeoLevel, Indicator, IndicatorValues } from "./types";

/** Indicators loaded by the table (filter criteria, plus the bases of the volume). */
export const TABLE_INDICATORS = [
  "abandon_primaire",
  "redoublement_primaire",
  "taux_achevement_primaire",
  "eleves_par_maitre_primaire",
  "incidence_pauvrete",
  "pdi_total",
  "pop_5_14",
  "effectif_primaire",
  "ecoles_fermees_primaire_province",
] as const;

/** Indicators dated by a calendar year (a survey), not a school year. */
const CALENDAR_YEAR = new Set(["incidence_pauvrete"]);

/** "2023/24", or "2019" for an indicator dated by a calendar year. */
export function yearLabel(ind: string, y: number | null | undefined): string {
  if (y == null) return "n.d.";
  return CALENDAR_YEAR.has(ind) ? String(y) : schoolYear(y);
}

export interface ProvinceMeta {
  pcode: string;
  name: string;
  region: string | null;
  regionName: string | null;
}

export interface ProvinceTableData {
  table: ScreenTable;
  provinces: ProvinceMeta[];
  /** Sorted pcodes of the 47 provinces (from the map layer). */
  pcodes: string[];
  byPcode: Record<string, ProvinceMeta>;
  indicators: Record<string, Indicator>;
  /** Latest forecast year of the dropout rate (2024 = 2024/25). */
  forecastYear: number;
  source: Source;
}

export type ProvinceTableState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; data: ProvinceTableData };

// ---------- cache ----------

const valuesCache = new Map<string, Promise<{ data: IndicatorValues; source: Source } | null>>();
let geoCache: Promise<{ data: GeoLevel; source: Source }> | null = null;
let indicatorsCache: Promise<Indicator[]> | null = null;

function loadValues(id: string) {
  let p = valuesCache.get(id);
  if (!p) {
    // a missing indicator leaves an empty column, it never fails the whole table
    p = api.values(id, "province").catch(() => null);
    valuesCache.set(id, p);
  }
  return p;
}

function loadGeo() {
  geoCache ??= api.geo("province").catch((e) => {
    geoCache = null;
    throw e;
  });
  return geoCache;
}

function loadIndicators() {
  indicatorsCache ??= api
    .indicators()
    .then((r) => r.data)
    .catch(() => {
      indicatorsCache = null;
      return [] as Indicator[];
    });
  return indicatorsCache;
}

function addRows(table: ScreenTable, v: IndicatorValues) {
  for (const r of v.rows) {
    const unit = (table[r.pcode] ??= {});
    const col = (unit[v.indicator] ??= {});
    const cell: Cell = { v: r.value, kind: r.kind, note: r.note ?? null, lo: r.lo, hi: r.hi };
    if (r.is_estimated) cell.est = true;
    if (r.instable) cell.instable = true;
    col[String(r.year)] = cell;
  }
}

async function loadTable(ids: readonly string[]): Promise<ProvinceTableData> {
  const [geo, indicators, ...values] = await Promise.all([
    loadGeo(),
    loadIndicators(),
    ...ids.map((id) => loadValues(id)),
  ]);
  const provinces: ProvinceMeta[] = geo.data.features
    .map((f) => ({
      pcode: f.properties.pcode,
      name: f.properties.name,
      region: f.properties.adm1_pcode ?? null,
      regionName: f.properties.adm1_name ?? null,
    }))
    .sort((a, b) => a.pcode.localeCompare(b.pcode));
  const pcodes = provinces.map((p) => p.pcode);
  const table: ScreenTable = Object.fromEntries(pcodes.map((p) => [p, {}]));
  let source: Source = geo.source;
  for (const v of values) {
    if (!v) continue;
    if (v.source === "demo") source = "demo";
    addRows(table, v.data);
  }
  let forecastYear = -Infinity;
  for (const p of pcodes) {
    for (const [y, c] of Object.entries(table[p]?.[DROPOUT] ?? {})) {
      if (c.kind === "forecast") forecastYear = Math.max(forecastYear, Number(y));
    }
  }
  if (!Number.isFinite(forecastYear)) {
    const obs = pcodes.map((p) => latestObservedYear(table, p, DROPOUT) ?? -Infinity);
    forecastYear = Math.max(...obs) + 1;
  }
  return {
    table,
    provinces,
    pcodes,
    byPcode: Object.fromEntries(provinces.map((p) => [p.pcode, p])),
    indicators: Object.fromEntries(indicators.map((i) => [i.id, i])),
    forecastYear,
    source,
  };
}

/** Province table with the filter indicators, plus `extra` indicators (a criterion set by the assistant). */
export function useProvinceTable(extra: readonly string[] = []): ProvinceTableState {
  const key = [...new Set([...TABLE_INDICATORS, ...extra])].sort().join(",");
  const [state, setState] = useState<{ key: string; s: ProvinceTableState }>({ key: "", s: { status: "loading" } });
  useEffect(() => {
    let alive = true;
    loadTable(key.split(","))
      .then((data) => alive && setState({ key, s: { status: "ready", data } }))
      .catch((e: unknown) => alive && setState({ key, s: { status: "error", message: e instanceof Error ? e.message : String(e) } }));
    return () => {
      alive = false;
    };
  }, [key]);
  // keep the previous table while the extra indicators load
  if (state.key !== key && state.s.status !== "ready") return { status: "loading" };
  return state.s;
}

/** Latest observed value of a province, with its year, note and estimate flag (a flagged value is returned). */
export function latestCell(
  table: ScreenTable,
  pcode: string,
  ind: string,
): { value: number | null; year: number; note: string | null; est: boolean } | null {
  const y = latestObservedYear(table, pcode, ind);
  if (y === null) return null;
  const c = table[pcode]?.[ind]?.[String(y)];
  if (!c) return null;
  return { value: c.v, year: y, note: typeof c.note === "string" ? c.note : c.note ? "valeur signalée" : null, est: !!c.est };
}

/** Result of the active filter on the province table, or null (no filter, table not ready). */
export function useScreen(state: ProvinceTableState, filter: FilterSpec | null): ScreenResult | null {
  return useMemo(() => {
    if (!filter || state.status !== "ready") return null;
    const d = state.data;
    return evaluate(d.table, filter, d.forecastYear, d.pcodes);
  }, [state, filter]);
}

/**
 * Forecast rows for the rank intervals. Provinces created in 2025 carry the forecast of their
 * former province: identical estimated rows form one group (drawn once, rank shared).
 */
export function rankItems(table: ScreenTable, pcodes: readonly string[], y: number): RankItem[] {
  const out: RankItem[] = [];
  for (const p of pcodes) {
    const c = table[p]?.[DROPOUT]?.[String(y)];
    if (!c || c.kind !== "forecast" || c.v == null || !Number.isFinite(c.v)) continue;
    out.push({ pcode: p, value: c.v, lo: c.lo, hi: c.hi, group: c.est ? `est:${c.v}:${c.lo}:${c.hi}` : null });
  }
  return out;
}

// ---------- model summary ----------

export interface ModelInfo {
  residuals: ResidualQuantiles | null;
  /** Share of the true top 10 found by the retained model on the test year, else null. */
  rappelTop10: number | null;
  anneeTest: number | null;
  /** Interval level (0.8). */
  niveau: number | null;
}

let modelCache: Promise<ModelInfo> | null = null;
const NO_MODEL: ModelInfo = { residuals: null, rappelTop10: null, anneeTest: null, niveau: null };

interface ModelBody {
  modele_retenu?: string;
  annee_test?: number | null;
  candidats?: { model: string; retenu?: boolean; test?: { rappel_top10?: number | null } | null }[];
  intervalle?: { niveau?: number | null };
}

export function loadModel(): Promise<ModelInfo> {
  modelCache ??= fetch(`${API_URL}/model`, { headers: { Accept: "application/json" } })
    .then((r) => (r.ok ? (r.json() as Promise<ModelBody>) : null))
    .then((body) => {
      if (!body) return NO_MODEL;
      const kept = body.candidats?.find((c) => c.retenu);
      const rappel = kept?.test?.rappel_top10;
      return {
        residuals: residualsFromModel(body),
        rappelTop10: typeof rappel === "number" && Number.isFinite(rappel) ? rappel : null,
        anneeTest: typeof body.annee_test === "number" ? body.annee_test : null,
        niveau: typeof body.intervalle?.niveau === "number" ? body.intervalle.niveau : null,
      };
    })
    .catch(() => NO_MODEL);
  return modelCache;
}

export function useModelInfo(): ModelInfo | null {
  const [info, setInfo] = useState<ModelInfo | null>(null);
  useEffect(() => {
    let alive = true;
    loadModel().then((m) => alive && setInfo(m));
    return () => {
      alive = false;
    };
  }, []);
  return info;
}

// ---------- formatting ----------

const rateFormat = numberFormat({ minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** Rate with exactly one decimal and a no-break space before %: "21,0 %"; "n.d." when missing. */
export function fmtRate(v: number | null | undefined): string {
  return v == null || !Number.isFinite(v) ? "n.d." : `${rateFormat.format(v)}\u00a0%`;
}
