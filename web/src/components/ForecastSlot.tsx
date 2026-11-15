// Model slots of the unit panel: a box that keeps its final shape and says
// "En attente du modèle" until the forecast delivers a value. Never shows an invented number.
import type { ReactNode } from "react";
import s from "./unitPanel.module.css";

export const WAITING = "En attente du modèle";

export function ForecastSlot({ label, pending, children }: { label: string; pending: boolean; children: ReactNode }) {
  return (
    <div className={`${s.slot} ${pending ? s.slotPending : ""}`}>
      <span className={s.slotLabel}>{label}</span>
      <span className={s.slotValue}>{children}</span>
      {pending && <span className={s.slotWait}>{WAITING}</span>}
    </div>
  );
}

/** Blank of the final value's width (dashed underline), inside a pending slot. */
export function Blank({ small = false }: { small?: boolean }) {
  return <span className={`${s.blank} ${small ? s.blankSm : ""}`} aria-hidden="true" />;
}

export const RISK_LEVELS = ["faible", "modéré", "élevé", "très élevé"] as const;

const norm = (v: string) =>
  v
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[_-]+/g, " ")
    .trim()
    .toLowerCase();

/** Index of a risk class in RISK_LEVELS (accents, case and "_" ignored), or -1. */
export function riskIndex(v: string | null | undefined): number {
  if (!v) return -1;
  const k = norm(v);
  return RISK_LEVELS.findIndex((l) => norm(l) === k);
}

/** Four-level risk scale; the attributed level is filled, none while the model is pending. */
export function RiskScale({ value }: { value: number }) {
  return (
    <span
      className={s.risk}
      role="img"
      aria-label={value >= 0 ? `Classe de risque : ${RISK_LEVELS[value]}` : "Échelle à 4 niveaux, aucun niveau attribué"}
    >
      {RISK_LEVELS.map((l, i) => (
        <span key={l} className={i === value ? s.riskOn : ""} aria-hidden="true">
          {l}
        </span>
      ))}
    </span>
  );
}
