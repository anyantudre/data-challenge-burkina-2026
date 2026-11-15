"use client";

// Ranking of units for the year shown (direction A): answers "where is dropout highest?".
// Contract owned by Atlas.tsx. STUB from the foundation: lane 3 replaces the body.
import { fmt, LEVEL_LABEL_PLURAL, schoolYear } from "@/lib/format";
import type { RankedUnit } from "@/lib/ranking";
import type { Indicator, Level } from "@/lib/types";

export interface RankingProps {
  ranked: RankedUnit[];
  /** Units at this level (denominator "sur 47"). */
  total: number;
  indicator: Indicator | null;
  level: Level;
  year: number | null;
  hovered: string | null;
  onHover: (pcode: string | null) => void;
  onSelect: (pcode: string) => void;
}

export default function Ranking({ ranked, total, indicator, level, year, onHover, onSelect }: RankingProps) {
  return (
    <section aria-labelledby="ranking-title">
      <h2 id="ranking-title">{LEVEL_LABEL_PLURAL[level]} les plus touchées</h2>
      <p>
        {indicator?.label}, {schoolYear(year)}. {ranked.length} sur {total} renseignées.
      </p>
      <ol>
        {ranked.slice(0, 10).map((r) => (
          <li key={r.pcode} onMouseEnter={() => onHover(r.pcode)} onMouseLeave={() => onHover(null)}>
            <button type="button" onClick={() => onSelect(r.pcode)}>
              {r.rank}. {r.name} {fmt(r.value, indicator?.unit)}
            </button>
          </li>
        ))}
      </ol>
    </section>
  );
}
