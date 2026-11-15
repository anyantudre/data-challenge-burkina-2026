"use client";

// Ranking of units for the year shown (direction A): answers "where is dropout highest?".
// Contract owned by Atlas.tsx. Hover is linked both ways with the map through `hovered` / `onHover`.
import { useState } from "react";
import { fmt, LEVEL_LABEL, LEVEL_LABEL_PLURAL, schoolYear } from "@/lib/format";
import { isNeutral, type RankedUnit } from "@/lib/ranking";
import type { Indicator, Level } from "@/lib/types";
import { riskIndex, RISK_LEVELS } from "./ForecastSlot";
import s from "./ranking.module.css";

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
  /** Forecast rank and risk class per unit, null until the model has delivered (or for views without forecast). */
  forecast?: Map<string, { rank: number; risk: string | null }> | null;
  forecastYear?: number | null;
}

const LIMIT = 10;

export default function Ranking({
  ranked,
  total,
  indicator,
  level,
  year,
  hovered,
  onHover,
  onSelect,
  forecast = null,
  forecastYear = null,
}: RankingProps) {
  // The list folds back to the top 10 whenever the level or the indicator changes.
  const viewKey = `${level}:${indicator?.id ?? ""}`;
  const [expandedFor, setExpandedFor] = useState<string | null>(null);
  const expanded = expandedFor === viewKey;

  const plural = LEVEL_LABEL_PLURAL[level];
  const word = plural.toLowerCase();
  const unit = indicator?.unit;
  const neutral = isNeutral(indicator);
  const worseFirst = neutral || indicator?.higher_is_worse !== false;
  const isForecast = ranked.length > 0 && ranked.every((r) => r.row.kind === "forecast");

  // Bar scale: values with a note (exceptional years) do not squash the others.
  const plain = ranked.filter((r) => !r.row.note).map((r) => r.value);
  const scale = Math.max(...(plain.length ? plain : ranked.map((r) => r.value)), 0);
  const width = (v: number) => (scale > 0 ? Math.max(0, Math.min(100, (v / scale) * 100)) : 0);

  const shown = expanded ? ranked : ranked.slice(0, LIMIT);
  const extra = hovered && !shown.some((r) => r.pcode === hovered) ? ranked.find((r) => r.pcode === hovered) : undefined;
  // Notes of the rows shown, grouped when several units share the same explanation.
  const notes = new Map<string, string[]>();
  for (const r of shown) {
    if (r.row.note) notes.set(r.row.note, [...(notes.get(r.row.note) ?? []), r.name]);
  }

  // Forecast column: predicted rank and risk class (4 boxes, the class filled), or empty boxes.
  const fcCell = (pcode: string) => {
    const f = forecast?.get(pcode);
    if (!forecast) {
      return (
        <>
          <span className={s.fc} aria-hidden="true">
            <span className={s.slot} />
            <span className={s.risk}>
              <i />
              <i />
              <i />
              <i />
            </span>
          </span>
          <span className="visually-hidden">. Rang prévu et classe de risque en attente du modèle.</span>
        </>
      );
    }
    const k = riskIndex(f?.risk);
    return (
      <>
        <span className={s.fc} aria-hidden="true">
          <span className={`${s.slot} ${s.slotOn}`}>{f ? f.rank : "n.d."}</span>
          <span className={`${s.risk} ${s.riskReady}`} title={f?.risk ?? undefined}>
            {RISK_LEVELS.map((l, i) => (
              <i key={l} className={i <= k ? s.riskOn : undefined} />
            ))}
          </span>
        </span>
        <span className="visually-hidden">
          {f ? `. Prévision ${schoolYear(forecastYear)} : rang ${f.rank}, risque ${f.risk ?? "non classé"}.` : ". Pas de prévision."}
        </span>
      </>
    );
  };

  const row = (r: RankedUnit, isExtra = false) => {
    const note = r.row.note;
    const hl = r.pcode === hovered;
    return (
      <button
        type="button"
        className={`${s.row} ${s.grid} ${hl ? s.hl : ""}`}
        onClick={() => onSelect(r.pcode)}
        onMouseEnter={() => !isExtra && onHover(r.pcode)}
        onMouseLeave={() => !isExtra && onHover(null)}
        onFocus={() => onHover(r.pcode)}
        onBlur={() => onHover(null)}
      >
        <span className={s.rank}>
          <span className="visually-hidden">Rang </span>
          {r.rank}
        </span>
        <span className={s.name}>
          {r.name}
          {r.parent && level !== "region" && level !== "region13" ? <small>{r.parent}</small> : null}
        </span>
        <span className={s.bar} aria-hidden="true">
          <i style={{ transform: `scaleX(${width(r.value) / 100})` }} />
        </span>
        <span className={s.val}>
          {fmt(r.value, unit)}
          {note ? (
            <>
              <sup className={s.star} title={note} aria-hidden="true">
                *
              </sup>
              <span className="visually-hidden">. Note : {note}</span>
            </>
          ) : null}
        </span>
        {fcCell(r.pcode)}
      </button>
    );
  };

  return (
    <section className={s.ranking} aria-labelledby="ranking-title">
      <header className={s.head}>
        <h2 id="ranking-title" className={s.title}>
          {neutral ? `${plural} : valeurs les plus élevées` : `${plural} les plus touchées`}
        </h2>
        <p className={s.sub}>
          {indicator ? indicator.label : "Indicateur"}, {schoolYear(year)}
          {isForecast ? " (prévision)" : ""}, du plus {worseFirst ? "élevé au plus faible" : "faible au plus élevé"}.
          {ranked.length > 0 && ranked.length < total ? ` ${ranked.length} ${word} renseignées sur ${total}.` : ""}
        </p>
      </header>

      {ranked.length === 0 ? (
        <p className={s.empty}>
          {indicator
            ? `Aucune valeur pour ${schoolYear(year)} à ce niveau. Choisissez une autre année ou un autre niveau.`
            : "Chargement du classement..."}
        </p>
      ) : (
        <>
          <div className={`${s.cols} ${s.grid}`} aria-hidden="true">
            <span className={s.r}>Rang</span>
            <span>{LEVEL_LABEL[level]}</span>
            <span />
            <span className={s.r}>{unit === "%" ? "Taux" : "Valeur"}</span>
            <span className={s.fch}>
              Prévision<em>{forecast ? schoolYear(forecastYear) : "en attente"}</em>
            </span>
          </div>
          <ol className={s.list}>
            {shown.map((r) => (
              <li key={r.pcode}>{row(r)}</li>
            ))}
          </ol>
          {!expanded && ranked.length > LIMIT && (
            <div className={s.extra} aria-live="polite">
              {extra ? (
                <>
                  <span className={s.gap} aria-hidden="true" />
                  {row(extra, true)}
                </>
              ) : null}
            </div>
          )}
          {ranked.length > LIMIT && (
            <button
              type="button"
              className={s.more}
              aria-expanded={expanded}
              onClick={() => setExpandedFor(expanded ? null : viewKey)}
            >
              {expanded ? `Afficher les ${LIMIT} premières` : `Afficher les ${ranked.length} ${word}`}
            </button>
          )}
          {[...notes].map(([note, names]) => (
            <p key={note} className={s.note}>
              <sup aria-hidden="true">*</sup> {names.join(", ")} ({schoolYear(year)}) : {note}
            </p>
          ))}
          {forecast ? (
            <p className={s.note}>
              Colonne « Prévision » : rang prévu pour {schoolYear(forecastYear)} et classe de risque, de faible
              (moins de 5&nbsp;%) à très élevé (20&nbsp;% et plus), en passant par modéré (5 à 10&nbsp;%) et élevé (10
              à 20&nbsp;%).
            </p>
          ) : (
            <p className={s.note}>
              La colonne « Prévision » recevra le rang prévu et la classe de risque (faible, modéré, élevé, très
              élevé) quand le modèle sera livré.
            </p>
          )}
        </>
      )}
    </section>
  );
}
