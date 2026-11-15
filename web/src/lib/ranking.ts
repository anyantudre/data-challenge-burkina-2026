// Observed ranking of units for one indicator, level and year (where to act first).
import type { Indicator, UnitProperties, ValueRow } from "./types";

export interface RankedUnit {
  pcode: string;
  name: string;
  /** Parent region name, when the level has one. */
  parent: string | null;
  value: number;
  rank: number;
  row: ValueRow;
}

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
 * (dropout: higher is worse). Ties share the same rank (1, 2, 2, 4).
 */
export function rankUnits(
  units: UnitProperties[],
  rowsForYear: Map<string, ValueRow>,
  indicator: Indicator | null,
): RankedUnit[] {
  const worseFirst = isNeutral(indicator) || indicator?.higher_is_worse !== false;
  const list = units
    .map((u) => ({ u, row: rowsForYear.get(u.pcode) }))
    .filter((x): x is { u: UnitProperties; row: ValueRow } => x.row?.value != null && Number.isFinite(x.row.value))
    .sort((a, b) => (worseFirst ? b.row.value! - a.row.value! : a.row.value! - b.row.value!) || a.u.name.localeCompare(b.u.name, "fr"));
  const out: RankedUnit[] = [];
  list.forEach(({ u, row }, i) => {
    const prev = out[i - 1];
    const rank = prev && prev.value === row.value ? prev.rank : i + 1;
    out.push({ pcode: u.pcode, name: u.name, parent: u.adm1_name ?? null, value: row.value!, rank, row });
  });
  return out;
}
