// Multi-criteria filter over provinces (pure, no React). Same rules as the server tool
// `screen_units`; the shared cases live in docs/agent-contract-cases.json (key `screen`) and are
// replayed by lib/__tests__/screen.test.ts. Rules, in short:
// - a province is kept when every criterion and the preset hold (AND);
// - a criterion reads the row (pcode, indicator, year); year null = the latest observed year;
// - an indicator whose id starts with `ecoles_fermees` reads year A-1 for year A (closures of the
//   previous year); year null reads the latest observed year, without shift;
// - a value that is absent, null or flagged (it carries a note) is missing, with no fallback year;
// - a failed criterion excludes the province, else a missing one makes it "non evaluable";
// - vigilance: forecast >= 10; priorite: forecast >= 20, or >= 10 with an observed rise from Y-3
//   to Y-1 (strict), a missing year making the province non evaluable.
import type { Critere, FilterPreset, FilterSpec } from "./agentTypes";

export const DROPOUT = "abandon_primaire";
export const POP = "pop_5_14";
export const VIGILANCE_MIN = 10;
export const PRIORITE_MIN = 20;

/** One row of the table: value, kind, note (any truthy note flags the value). */
export interface Cell {
  v: number | null;
  kind?: "observed" | "forecast";
  note?: string | boolean | null;
  lo?: number | null;
  hi?: number | null;
  /** Value moved from the former division (province created in 2025). */
  est?: boolean;
  /** Forecast resting on a series with at least 2 flagged years. */
  instable?: boolean;
}

/** pcode -> indicator -> year (as a string, like the shared cases) -> cell. */
export type ScreenTable = Record<string, Record<string, Record<string, Cell>>>;

export interface NonEvaluable {
  pcode: string;
  criteresManquants: string[];
}

export interface ScreenResult {
  retenues: string[];
  exclues: string[];
  nonEvaluables: NonEvaluable[];
  /** Sum of pop_5_14 (latest observed year) over the kept provinces, missing values ignored. */
  enfants5_14: number;
}

export type ScreenStatus = "retenue" | "exclue" | "non_evaluable";

/** The two preset queries as filters (no criterion of their own). */
export const PRESET_FILTERS: Record<FilterPreset, FilterSpec> = {
  vigilance: { criteres: [], preset: "vigilance" },
  priorite: { criteres: [], preset: "priorite" },
};

/** Usable value of a row: null when absent, null or flagged. */
export function cellValue(table: ScreenTable, pcode: string, ind: string, year: number): number | null {
  const cell = table[pcode]?.[ind]?.[String(year)];
  if (!cell || cell.v == null || !Number.isFinite(cell.v) || cell.note) return null;
  return cell.v;
}

/** Latest year with an observed row (whatever its value), or null. */
export function latestObservedYear(table: ScreenTable, pcode: string, ind: string): number | null {
  const rows = table[pcode]?.[ind];
  if (!rows) return null;
  let best: number | null = null;
  for (const [y, c] of Object.entries(rows)) {
    if ((c.kind ?? "observed") !== "observed") continue;
    const n = Number(y);
    if (best === null || n > best) best = n;
  }
  return best;
}

/** Year actually read by a criterion: null = latest observed; closed schools read A-1. */
export function readYear(table: ScreenTable, pcode: string, ind: string, annee: number | null | undefined): number | null {
  if (annee == null) return latestObservedYear(table, pcode, ind);
  return ind.startsWith("ecoles_fermees") ? annee - 1 : annee;
}

export function criterionValue(table: ScreenTable, pcode: string, c: Pick<Critere, "indicateur" | "annee">): number | null {
  const y = readYear(table, pcode, c.indicateur, c.annee);
  return y === null ? null : cellValue(table, pcode, c.indicateur, y);
}

/** true, false, or null when the forecast (or a year the rule needs) is missing. */
export function presetOutcome(table: ScreenTable, pcode: string, preset: FilterPreset, y: number): boolean | null {
  const fc = cellValue(table, pcode, DROPOUT, y);
  if (fc === null) return null;
  if (preset === "vigilance") return fc >= VIGILANCE_MIN;
  if (fc >= PRIORITE_MIN) return true;
  if (fc < VIGILANCE_MIN) return false;
  const a = cellValue(table, pcode, DROPOUT, y - 1);
  const b = cellValue(table, pcode, DROPOUT, y - 3);
  if (a === null || b === null) return null;
  return a > b;
}

function holds(v: number, c: Critere): boolean {
  return c.op === ">=" ? v >= c.seuil : v <= c.seuil;
}

/**
 * Applies `filter` to the provinces of `pcodes` (default: every pcode of the table), with `y`
 * the forecast year used by the presets. Lists are sorted by pcode.
 */
export function evaluate(table: ScreenTable, filter: FilterSpec, y: number, pcodes?: readonly string[]): ScreenResult {
  const out: ScreenResult = { retenues: [], exclues: [], nonEvaluables: [], enfants5_14: 0 };
  const units = [...(pcodes ?? Object.keys(table))].sort();
  for (const pcode of units) {
    const checks: [string, boolean | null][] = [];
    if (filter.preset) checks.push([DROPOUT, presetOutcome(table, pcode, filter.preset, y)]);
    for (const c of filter.criteres ?? []) {
      const v = criterionValue(table, pcode, c);
      checks.push([c.indicateur, v === null ? null : holds(v, c)]);
    }
    let failed = false;
    const missing: string[] = [];
    for (const [ind, ok] of checks) {
      if (ok === false) failed = true;
      else if (ok === null && !missing.includes(ind)) missing.push(ind);
    }
    if (failed) out.exclues.push(pcode);
    else if (missing.length) out.nonEvaluables.push({ pcode, criteresManquants: missing });
    else {
      out.retenues.push(pcode);
      const py = latestObservedYear(table, pcode, POP);
      out.enfants5_14 += (py === null ? null : cellValue(table, pcode, POP, py)) ?? 0;
    }
  }
  return out;
}

/** Status of each evaluated province (for the map: dim the excluded, hatch the non evaluable). */
export function statusMap(r: ScreenResult): Record<string, ScreenStatus> {
  const m: Record<string, ScreenStatus> = {};
  for (const p of r.retenues) m[p] = "retenue";
  for (const p of r.exclues) m[p] = "exclue";
  for (const n of r.nonEvaluables) m[n.pcode] = "non_evaluable";
  return m;
}

export interface Coverage {
  /** Provinces with a usable value for the criterion. */
  n: number;
  total: number;
  /** Distinct years read, ascending. */
  years: number[];
  min: number | null;
  max: number | null;
}

/** How many provinces a criterion can be evaluated on, and the years it reads. */
export function coverage(
  table: ScreenTable,
  c: Pick<Critere, "indicateur" | "annee">,
  pcodes: readonly string[],
): Coverage {
  const years = new Set<number>();
  let n = 0;
  let min: number | null = null;
  let max: number | null = null;
  for (const p of pcodes) {
    const y = readYear(table, p, c.indicateur, c.annee);
    if (y === null) continue;
    const v = cellValue(table, p, c.indicateur, y);
    if (v === null) continue;
    n++;
    years.add(y);
    min = min === null ? v : Math.min(min, v);
    max = max === null ? v : Math.max(max, v);
  }
  return { n, total: pcodes.length, years: [...years].sort((a, b) => a - b), min, max };
}
