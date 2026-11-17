// Forecast pieces of the unit panel. Shown only for the dropout rates (the indicators the model
// forecasts); never a placeholder, never an invented number.
import type { CSSProperties, ReactNode } from "react";
import { FORECAST_PALETTE, OBSERVED_PALETTE, RISK_THRESHOLDS, riskIndex as riskIndexOfLabel } from "@/lib/classify";
import s from "./unitPanel.module.css";

export function ForecastSlot({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div className={s.slot}>
      <span className={s.slotLabel}>{label}</span>
      <span className={s.slotValue}>{children}</span>
    </div>
  );
}

export const RISK_LEVELS = ["faible", "modéré", "élevé", "très élevé"] as const;

/** Index of a risk class in RISK_LEVELS (accents, case and "_" ignored), or -1. */
export const riskIndex = riskIndexOfLabel;

/** A risk class as a swatch of the map ramp (blue observed, orange forecast) and the word. */
export function RiskChip({ k, label, forecast = false }: { k: number; label: string; forecast?: boolean }) {
  if (k < 0) return null;
  const ramp = forecast ? FORECAST_PALETTE : OBSERVED_PALETTE;
  return (
    <span className={s.riskChip}>
      <span className={s.sw} style={{ background: ramp[k] }} aria-hidden="true" />
      {label}
    </span>
  );
}

/**
 * The forecast interval laid on the four class bands (0 to 5, 5 to 10, 10 to 20, 20 % and more):
 * the outlined span runs from the low to the high bound, the tick is the forecast. The axis stops
 * at `max`; a higher bound runs off the right edge and the last label says « + ».
 */
export function IntervalBands({
  value,
  lo,
  hi,
  label,
  max = 60,
}: {
  value: number;
  lo: number | null;
  hi: number | null;
  label: string;
  max?: number;
}) {
  const p = (x: number) => `${((Math.min(Math.max(x, 0), max) / max) * 100).toFixed(2)}%`;
  const edges = [0, ...RISK_THRESHOLDS, max];
  const hasSpan = lo != null && hi != null;
  // The span grows from the forecast (transform origin inside the span).
  const origin = hasSpan && Math.min(hi, max) > lo ? ((value - lo) / (Math.min(hi, max) - lo)) * 100 : 50;
  return (
    <div className={s.ivlBox}>
      <div className={s.ivl} role="img" aria-label={label}>
        <div className={s.bands}>
          {FORECAST_PALETTE.map((c, i) => (
            <span key={c} style={{ width: `${((edges[i + 1] - edges[i]) / max) * 100}%`, background: c }} />
          ))}
        </div>
        {hasSpan ? (
          <div
            className={s.ivlSpan}
            style={{ left: p(lo), width: `calc(${p(hi)} - ${p(lo)})`, "--o": `${origin.toFixed(0)}%` } as CSSProperties}
          />
        ) : null}
        <div className={s.ivlPt} style={{ left: p(value) }} />
      </div>
      <div className={s.ivlScale} aria-hidden="true">
        {edges.slice(0, -1).map((x) => (
          <span key={x} style={{ left: p(x) }}>
            {x}
          </span>
        ))}
        <span style={{ left: "100%" }}>
          {max}
          {hi != null && hi > max ? "+" : ""}
          {"\u00a0%"}
        </span>
      </div>
    </div>
  );
}
