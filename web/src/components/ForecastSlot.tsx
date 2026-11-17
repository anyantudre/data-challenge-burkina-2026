// Forecast boxes of the unit panel: a label and a value. Shown only for the dropout rates
// (the indicators the model forecasts); never a placeholder, never an invented number.
import type { ReactNode } from "react";
import { riskIndex as riskIndexOfLabel } from "@/lib/classify";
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

/** Four-level risk scale; the attributed level is filled. */
export function RiskScale({ value, label }: { value: number; label: string }) {
  return (
    <span className={s.risk} role="img" aria-label={label}>
      {RISK_LEVELS.map((l, i) => (
        <span key={l} className={i === value ? s.riskOn : ""} aria-hidden="true">
          {l}
        </span>
      ))}
    </span>
  );
}
