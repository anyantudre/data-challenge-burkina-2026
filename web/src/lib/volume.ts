// Expected dropouts and targeting rules (pure, no React).
// Expected dropouts of a province = forecast rate x primary enrolment of the latest observed year
// (year returned). Without enrolment, the 5 to 14 population is converted into an expected
// enrolment with the median enrolment / population ratio of the provinces that have both (about
// 0.47), so the two bases stay comparable; the volume is then marked estimated. An enrolment more
// than ENROLMENT_MAX_GAP years older than the latest observed school year (y - 1) is not a base:
// the province is treated as without enrolment (Yagha, 2020/21 only, would else drop out of the top).
import { cellValue, DROPOUT, latestObservedYear, POP, type ScreenTable } from "./screen";

export const ENROLMENT = "effectif_primaire";
/** Largest gap, in years, between the enrolment used and the latest observed year (y - 1). */
export const ENROLMENT_MAX_GAP = 1;

export interface VolumeRow {
  pcode: string;
  /** Forecast dropout rate (%) at the forecast year. */
  taux: number;
  /** Expected dropouts (pupils). */
  volume: number;
  base: "effectif" | "pop_5_14";
  baseValue: number;
  baseYear: number;
  /** true when the base is the 5 to 14 population (no enrolment figure). */
  estime: boolean;
  /** Enrolment / population ratio applied to the population (estimated rows only). */
  ratio?: number;
  /** The forecast itself is an estimate (province created in 2025). */
  tauxEstime: boolean;
  /** Year of an enrolment left aside because too old (the base is then the population). */
  effectifAncien?: number;
}

function latest(table: ScreenTable, pcode: string, ind: string): { v: number; y: number } | null {
  const y = latestObservedYear(table, pcode, ind);
  if (y === null) return null;
  const v = cellValue(table, pcode, ind, y);
  return v === null ? null : { v, y };
}

/** Enrolment recent enough for the forecast year `y`, else null (`old`: the year left aside). */
function recentEnrolment(table: ScreenTable, pcode: string, y: number): { eff: { v: number; y: number } | null; old?: number } {
  const eff = latest(table, pcode, ENROLMENT);
  if (eff && y - 1 - eff.y > ENROLMENT_MAX_GAP) return { eff: null, old: eff.y };
  return { eff };
}

/** One row per province with a forecast and a base; others are left out. */
export function expectedDropouts(table: ScreenTable, y: number, pcodes?: readonly string[]): VolumeRow[] {
  const out: VolumeRow[] = [];
  const all = [...(pcodes ?? Object.keys(table))].sort();
  const ratio = enrolmentRatio(table, all, y);
  for (const pcode of all) {
    const taux = cellValue(table, pcode, DROPOUT, y);
    if (taux === null) continue;
    const tauxEstime = !!table[pcode]?.[DROPOUT]?.[String(y)]?.est;
    const { eff, old } = recentEnrolment(table, pcode, y);
    if (eff) {
      out.push({ pcode, taux, volume: (taux / 100) * eff.v, base: "effectif", baseValue: eff.v, baseYear: eff.y, estime: false, tauxEstime });
      continue;
    }
    const pop = latest(table, pcode, POP);
    if (pop && ratio !== null) {
      out.push({
        pcode,
        taux,
        volume: (taux / 100) * pop.v * ratio,
        base: "pop_5_14",
        baseValue: pop.v,
        baseYear: pop.y,
        estime: true,
        ratio,
        tauxEstime,
        ...(old !== undefined ? { effectifAncien: old } : {}),
      });
    }
  }
  return out;
}

/** Median enrolment / population 5 to 14 ratio of the provinces that have both (a recent enrolment
 * when the forecast year `y` is given), else null. */
export function enrolmentRatio(table: ScreenTable, pcodes: readonly string[], y?: number): number | null {
  const rs: number[] = [];
  for (const p of pcodes) {
    const eff = y === undefined ? latest(table, p, ENROLMENT) : recentEnrolment(table, p, y).eff;
    const pop = latest(table, p, POP);
    if (eff && pop && pop.v > 0) rs.push(eff.v / pop.v);
  }
  return median(rs);
}

export function median(xs: readonly number[]): number | null {
  const s = xs.filter(Number.isFinite).sort((a, b) => a - b);
  if (!s.length) return null;
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export type Quadrant = "urgence" | "poche" | "masse" | "veille";

/** Rate at or above `tx` and volume at or above `vy`: urgence; rate only: poche aiguë; volume only: masse diffuse. */
export function quadrantOf(r: Pick<VolumeRow, "taux" | "volume">, tx: number, vy: number): Quadrant {
  const hiRate = r.taux >= tx;
  const hiVol = r.volume >= vy;
  return hiRate ? (hiVol ? "urgence" : "poche") : hiVol ? "masse" : "veille";
}

export interface TargetSimResult {
  k: number;
  byRate: string[];
  byVolume: string[];
  both: string[];
  /** Share of all expected dropouts covered by each rule (0 to 1). */
  shareRate: number;
  shareVolume: number;
  total: number;
}

/** Top k of a ranking, ties broken by pcode so the result is stable. */
function topK(rows: readonly VolumeRow[], key: "taux" | "volume", k: number): string[] {
  return [...rows]
    .sort((a, b) => b[key] - a[key] || a.pcode.localeCompare(b.pcode))
    .slice(0, k)
    .map((r) => r.pcode);
}

/** Fixed envelope of k provinces: top k by rate against top k by expected dropouts. */
export function targetSim(rows: readonly VolumeRow[], k: number): TargetSimResult {
  const kk = Math.max(0, Math.min(rows.length, Math.floor(k)));
  const byRate = topK(rows, "taux", kk);
  const byVolume = topK(rows, "volume", kk);
  const vol = new Map(rows.map((r) => [r.pcode, r.volume]));
  const total = rows.reduce((s, r) => s + r.volume, 0);
  const sum = (ps: string[]) => ps.reduce((s, p) => s + (vol.get(p) ?? 0), 0);
  const both = byRate.filter((p) => byVolume.includes(p)).sort();
  return {
    k: kk,
    byRate,
    byVolume,
    both,
    shareRate: total > 0 ? sum(byRate) / total : 0,
    shareVolume: total > 0 ? sum(byVolume) / total : 0,
    total,
  };
}
