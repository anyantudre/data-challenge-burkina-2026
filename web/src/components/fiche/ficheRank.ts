// Observed rank of the printable fiche, computed like the atlas (lib/ranking.ts): values with a
// note are left out of the ranking and of the denominator, so a fiche and the Unité panel of the
// atlas give the same "1er sur 46" for the same unit and year.
import { isFlagged, rankIndex, rankUnits } from "@/lib/ranking";
import type { Indicator, UnitProperties, ValueRow } from "@/lib/types";

export interface ObservedRank {
  /** Rank of the unit, or null when its own value is flagged (not ranked). */
  rank: number | null;
  tie: boolean;
  /** Number of ranked units (the denominator shown). */
  n: number;
  /** Units of the level whose value carries a note, listed apart. */
  flagged: number;
  /** Median of the ranked values (the same units as the denominator). */
  median: number | null;
}

function median(xs: number[]): number | null {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Observed rank of `pcode` among `units` for the observed rows of `year`, or null without a value. */
export function observedRank(
  units: UnitProperties[],
  rows: ValueRow[],
  year: number,
  pcode: string,
  indicator: Indicator | null,
): ObservedRank | null {
  const byPcode = new Map<string, ValueRow>();
  for (const r of rows) if (r.year === year && r.kind === "observed") byPcode.set(r.pcode, r);
  const mine = byPcode.get(pcode);
  if (mine?.value == null || !Number.isFinite(mine.value)) return null;
  const ranked = rankUnits(units, byPcode, indicator, { flaggedLast: true });
  const idx = rankIndex(ranked);
  const own = idx.byPcode.get(pcode);
  return {
    rank: own && !isFlagged(mine) ? own.rank : null,
    tie: !!own?.tie,
    n: idx.n,
    flagged: ranked.filter((r) => r.unranked).length,
    median: median(ranked.filter((r) => !r.unranked).map((r) => r.value)),
  };
}
