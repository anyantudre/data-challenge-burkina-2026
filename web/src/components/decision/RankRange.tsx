"use client";
// Rank interval of a forecast: "rang 5, probablement entre 2 et 14", with a thin horizontal bar
// (rank 1 on the left). Reusable by the atlas (ranking, unit panel). Values come from
// lib/uncertainty.ts rankRanges(); this component does no computation of its own.
import { useT } from "@/lib/i18n";
import { PALETTE } from "@/lib/classify";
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

const W = 220;
const H = 14;
const PAD = 4;

export default function RankRange({ rank, p10, p90, n, barOnly, textOnly, className }: RankRangeProps) {
  const t = useT("decision");
  const lo = Math.min(p10, p90);
  const hi = Math.max(p10, p90);
  const text =
    lo === hi && lo === rank
      ? t("rang.texte_fixe", { rang: rank })
      : t("rang.texte", { rang: rank, p10: lo, p90: hi });
  const full = `${text} ${t("rang.sur", { n })}`;
  const x = (r: number) => (n <= 1 ? PAD : PAD + ((r - 1) / (n - 1)) * (W - 2 * PAD));
  return (
    <div className={`${s.rank} ${className ?? ""}`}>
      {!barOnly && (
        <span className={s.rankText}>
          {text} <span className={s.muted}>{t("rang.sur", { n })}</span>
        </span>
      )}
      {!textOnly && (
        <svg
          className={s.rankBar}
          viewBox={`0 0 ${W} ${H}`}
          preserveAspectRatio="none"
          role={barOnly ? "img" : undefined}
          aria-label={barOnly ? full : undefined}
          aria-hidden={barOnly ? undefined : true}
          focusable="false"
        >
          <line x1={PAD} x2={W - PAD} y1={H / 2} y2={H / 2} style={{ stroke: "var(--rule-strong)" }} strokeWidth={1} />
          <line x1={PAD} x2={PAD} y1={H / 2 - 3} y2={H / 2 + 3} style={{ stroke: "var(--rule-strong)" }} strokeWidth={1} />
          <line x1={W - PAD} x2={W - PAD} y1={H / 2 - 3} y2={H / 2 + 3} style={{ stroke: "var(--rule-strong)" }} strokeWidth={1} />
          <rect x={x(lo)} y={H / 2 - 3} width={Math.max(2, x(hi) - x(lo))} height={6} fill={PALETTE[2]} />
          <rect x={x(rank) - 1.5} y={0} width={3} height={H} fill={PALETTE[4]} />
        </svg>
      )}
    </div>
  );
}
