"use client";
// Rank interval of a forecast: "rang 5, probablement entre 2 et 14", with a thin horizontal bar
// (rank 1 on the left, the span in the forecast orange, a tick at the rank). Reusable by the
// atlas (ranking, unit panel). Values come from lib/uncertainty.ts rankRanges(); this component
// does no computation of its own.
import { useT } from "@/lib/i18n";
import s from "./decision.module.css";

export interface RankRangeProps {
  rank: number;
  p10: number;
  p90: number;
  /** Number of ranked units. */
  n: number;
  /** Hide the sentence and keep the bar (the sentence is then the bar's accessible name). */
  barOnly?: boolean;
  /** Hide the bar and keep the sentence. */
  textOnly?: boolean;
  className?: string;
}

export default function RankRange({ rank, p10, p90, n, barOnly, textOnly, className }: RankRangeProps) {
  const t = useT("decision");
  const lo = Math.min(p10, p90);
  const hi = Math.max(p10, p90);
  const text =
    lo === hi && lo === rank
      ? t("rang.texte_fixe", { rang: rank })
      : t("rang.texte", { rang: rank, p10: lo, p90: hi });
  const full = `${text} ${t("rang.sur", { n })}`;
  // Track from rank 1 to rank n, one cell per rank.
  const cells = Math.max(1, n);
  const pos = (r: number) => `${(((r - 1) / cells) * 100).toFixed(2)}%`;
  const span = (a: number, b: number) => `${(((b - a + 1) / cells) * 100).toFixed(2)}%`;
  return (
    <div className={`${s.rank} ${className ?? ""}`}>
      {!barOnly && (
        <span className={s.rankText}>
          {text} <span className={s.muted}>{t("rang.sur", { n })}</span>
        </span>
      )}
      {!textOnly && (
        <span
          className={s.rankBar}
          role={barOnly ? "img" : undefined}
          aria-label={barOnly ? full : undefined}
          aria-hidden={barOnly ? undefined : true}
        >
          <i style={{ left: pos(lo), width: span(lo, hi) }} />
          <b style={{ left: `calc(${pos(rank)} + ${span(rank, rank)} / 2)` }} />
        </span>
      )}
    </div>
  );
}
