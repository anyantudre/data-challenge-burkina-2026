// Observed ranking of units for one indicator, level and year (where to act first).
import { round1 } from "./classify";
import type { Indicator, UnitProperties, ValueRow } from "./types";

export interface RankedUnit {
  pcode: string;
  name: string;
  /** Parent region name, when the level has one. */
  parent: string | null;
  value: number;
  rank: number;
  /** true when another unit shares this rank (shown « 3 (ex aequo) »). */
  tie: boolean;
  row: ValueRow;
  /**
   * Observed value with a note (clipped to 0, exceptional) left out of the ranking: listed after
   * the ranked units, rank 0. Only when `flaggedLast` is asked.
   */
  unranked?: boolean;
}

export interface RankOptions {
  /** Values with a note go after the ranked units, without a rank (the map hatches them). */
  flaggedLast?: boolean;
}

/** Observed row whose value carries a note. */
export const isFlagged = (row: ValueRow | undefined): boolean => !!row && row.kind === "observed" && !!row.note;

/**
 * Indicators with no "better" or "worse" direction (population, enrolment, number of schools...):
 * ranked from the highest value, without speaking of units "les plus touchées".
 */
const NEUTRAL = /^(pop_|wp_|density|share_girls|part_filles|effectif|nouveaux_inscrits|ecoles_primaire$)/;

export function isNeutral(indicator: Indicator | null): boolean {
  return !!indicator && NEUTRAL.test(indicator.id);
}

/**
 * Units with a value for `year`, worst first (highest first for neutral indicators). "Worst" follows `higher_is_worse`
 * (dropout: higher is worse). Ties share the same rank (1, 2, 2, 4), read on the value rounded to
 * one decimal as the atlas displays it (round1, like the API's _ranks): two units shown at « 27,3 % »
 * share their rank even when the stored rates differ.
 */
export function rankUnits(
  units: UnitProperties[],
  rowsForYear: Map<string, ValueRow>,
  indicator: Indicator | null,
  opts: RankOptions = {},
): RankedUnit[] {
  const worseFirst = isNeutral(indicator) || indicator?.higher_is_worse !== false;
  const all = units
    .map((u) => ({ u, row: rowsForYear.get(u.pcode) }))
    .filter((x): x is { u: UnitProperties; row: ValueRow } => x.row?.value != null && Number.isFinite(x.row.value))
    .sort((a, b) => (worseFirst ? b.row.value! - a.row.value! : a.row.value! - b.row.value!) || a.u.name.localeCompare(b.u.name, "fr"));
  const list = opts.flaggedLast ? all.filter((x) => !isFlagged(x.row)) : all;
  const out: RankedUnit[] = [];
  list.forEach(({ u, row }, i) => {
    const prev = out[i - 1];
    const rank = prev && round1(prev.value) === round1(row.value!) ? prev.rank : i + 1;
    out.push({ pcode: u.pcode, name: u.name, parent: u.adm1_name ?? null, value: row.value!, rank, tie: false, row });
  });
  const count = new Map<number, number>();
  for (const r of out) count.set(r.rank, (count.get(r.rank) ?? 0) + 1);
  for (const r of out) r.tie = count.get(r.rank)! > 1;
  if (opts.flaggedLast) {
    for (const { u, row } of all) {
      if (isFlagged(row)) {
        out.push({ pcode: u.pcode, name: u.name, parent: u.adm1_name ?? null, value: row.value!, rank: 0, tie: false, row, unranked: true });
      }
    }
  }
  return out;
}

/** Ranked units by pcode, and the denominator: the number of ranked units (never the units of the level). */
export function rankIndex(ranked: RankedUnit[]): { n: number; byPcode: Map<string, RankedUnit> } {
  const kept = ranked.filter((r) => !r.unranked);
  return { n: kept.length, byPcode: new Map(kept.map((r) => [r.pcode, r])) };
}

/**
 * Estimated units sharing the same value (provinces created in 2025 take the rate of their former
 * province), in rank order. Units alone are left out.
 */
export function sharedEstimates(ranked: RankedUnit[]): { pcodes: string[]; names: string[] }[] {
  const groups = new Map<number, RankedUnit[]>();
  for (const r of ranked) {
    if (!r.row.is_estimated) continue;
    groups.set(r.value, [...(groups.get(r.value) ?? []), r]);
  }
  return [...groups.values()].filter((g) => g.length > 1).map((g) => ({ pcodes: g.map((r) => r.pcode), names: g.map((r) => r.name) }));
}

/** French list: "A et B", "A, B et C". */
export function joinNames(names: string[]): string {
  if (names.length < 2) return names.join("");
  return `${names.slice(0, -1).join(", ")} et ${names[names.length - 1]}`;
}
