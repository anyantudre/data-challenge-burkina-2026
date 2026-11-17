"use client";

// Ranking of units for the year shown: answers "where is dropout highest?".
// Contract owned by Atlas.tsx. Hover is linked both ways with the map through `hovered` / `onHover`.
// One line per unit: rank (ties « 5= »), name with its badges, value, then the risk class of that
// value as a swatch of the map ramp and a word (forecast view: also the probable rank range, as a
// bar from rank 1 to the last and « a à b »). Rows slide to their new place when the order changes.
import { motion } from "motion/react";
import type { CSSProperties } from "react";
import { useState } from "react";
import { FORECAST_PALETTE, OBSERVED_PALETTE, RISK_LABELS, isRiskIndicator, riskIndexOf, riskOfRow } from "@/lib/classify";
import { fmt, schoolYear } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { isNeutral, joinNames, sharedEstimates, type RankedUnit } from "@/lib/ranking";
import type { Indicator, Level } from "@/lib/types";
import { buttonClass } from "./ui/Button";
import Segmented from "./ui/Segmented";
import s from "./ranking.module.css";

export interface RankingProps {
  /** Ranked units (the denominator is their number, not the number of units of the level). */
  ranked: RankedUnit[];
  indicator: Indicator | null;
  level: Level;
  year: number | null;
  hovered: string | null;
  onHover: (pcode: string | null) => void;
  onSelect: (pcode: string) => void;
  /** The year shown is the forecast year: values are forecasts, the last column is the risk class. */
  isForecastView?: boolean;
  /** Probable rank interval (80 %) per unit, forecast view only. */
  rankRanges?: ReadonlyMap<string, { lo: number; hi: number }> | null;
  /** The indicator is not published at this level (message instead of an empty list). */
  unpublished?: boolean;
  /** Values not arrived yet: a loading line, no empty state. */
  pending?: boolean;
  /**
   * Observed or forecast switch above the list (optional): the atlas owns the year, the ranking
   * only asks for the change.
   */
  modeSwitch?: { observedYear: number; forecastYear: number; onChange: (forecast: boolean) => void } | null;
}

const LIMIT = 10;

export default function Ranking({
  ranked,
  indicator,
  level,
  year,
  hovered,
  onHover,
  onSelect,
  isForecastView = false,
  rankRanges = null,
  unpublished = false,
  pending = false,
  modeSwitch = null,
}: RankingProps) {
  const t = useT("atlas");
  const td = useT("decision");
  const tc = useT("common");
  // The list folds back to the top 10 whenever the level or the indicator changes.
  const viewKey = `${level}:${indicator?.id ?? ""}`;
  const [expandedFor, setExpandedFor] = useState<string | null>(null);
  const expanded = expandedFor === viewKey;

  const plural = t(`niveaux.${level}`);
  const word = plural.toLowerCase();
  const unit = indicator?.unit;
  const neutral = isNeutral(indicator);
  const hasRange = isForecastView && !!rankRanges && ranked.some((r) => rankRanges.has(r.pcode));
  // Forecast view without intervals at this level (regions) or for this indicator (girls, boys).
  const rangeNote =
    isForecastView && !hasRange && isRiskIndicator(indicator?.id)
      ? t(level === "region" || level === "region13" ? "classement.rang_probable_regions" : "classement.rang_probable_ensemble")
      : null;
  // Last column: risk class of the value shown (observed or forecast), never another year's.
  const classCol = isForecastView || isRiskIndicator(indicator?.id);
  const showParent = level === "province" || level === "commune";
  const palette = isForecastView ? FORECAST_PALETTE : OBSERVED_PALETTE;

  // Flagged values (not ranked) come after the list, in their own group.
  const unranked = ranked.filter((r) => r.unranked);
  const rankedOnly = unranked.length ? ranked.filter((r) => !r.unranked) : ranked;
  const n = rankedOnly.length;
  const shown = expanded ? rankedOnly : rankedOnly.slice(0, LIMIT);
  const extra = hovered && !shown.some((r) => r.pcode === hovered) ? ranked.find((r) => r.pcode === hovered) : undefined;
  // Notes of the rows shown, grouped when several units share the same explanation.
  const notes = new Map<string, string[]>();
  for (const r of [...shown, ...unranked]) {
    if (r.row.note) notes.set(r.row.note, [...(notes.get(r.row.note) ?? []), r.name]);
  }
  const shownSet = new Set(shown.map((r) => r.pcode));
  const shared = sharedEstimates(ranked).filter((g) => g.pcodes.some((p) => shownSet.has(p)));

  const gridClass = [s.grid, classCol ? "" : s.noClass, hasRange ? s.withRange : "", showParent ? s.withParent : ""].join(" ");

  const classCell = (r: RankedUnit) => {
    if (!classCol) return null;
    // A flagged observed value never gets a class.
    const k = isForecastView ? riskOfRow(r.row) : r.row.note ? -1 : riskIndexOf(r.value);
    const label = k >= 0 ? RISK_LABELS[k] : isForecastView ? tc("mention.nd") : null;
    return (
      <span className={s.cls}>
        {label ? (
          <>
            {k >= 0 ? <span className={s.sw} style={{ background: palette[k] }} aria-hidden="true" /> : null}
            <span aria-hidden="true">{label}</span>
            <span className="visually-hidden">, {t("classement.sr_risque", { classe: label })}</span>
          </>
        ) : null}
      </span>
    );
  };

  const rangeCell = (r: RankedUnit) => {
    const range = rankRanges?.get(r.pcode);
    if (!range || r.unranked) return <span className={s.range} />;
    const pos = (x: number) => `${(((x - 1) / Math.max(1, n)) * 100).toFixed(2)}%`;
    const width = `${(((range.hi - range.lo + 1) / Math.max(1, n)) * 100).toFixed(2)}%`;
    // The span grows from the forecast rank (transform origin inside the span).
    const origin = range.hi > range.lo ? ((r.rank - range.lo) / (range.hi - range.lo)) * 100 : 50;
    return (
      <span className={s.range}>
        <span className="visually-hidden">, {t("classement.sr_rang_probable")} </span>
        <span className={s.rangeLabel} aria-hidden="true">
          {t("classement.sr_rang_probable")}
        </span>
        <span className={s.rbar} aria-hidden="true">
          <i key={`${year}`} style={{ left: pos(range.lo), width, "--o": `${origin.toFixed(0)}%` } as CSSProperties} />
          <b style={{ left: `calc(${pos(r.rank)} + ${(50 / Math.max(1, n)).toFixed(2)}%)` }} />
        </span>
        <span className={s.rangeText}>{t("classement.rang_de_a", { lo: range.lo, hi: range.hi })}</span>
      </span>
    );
  };

  const row = (r: RankedUnit, isExtra = false) => {
    const note = r.row.note;
    const hl = r.pcode === hovered;
    return (
      <button
        type="button"
        className={`${s.row} ${gridClass} ${hl ? s.hl : ""}`}
        onClick={() => onSelect(r.pcode)}
        onMouseEnter={() => !isExtra && onHover(r.pcode)}
        onMouseLeave={() => !isExtra && onHover(null)}
        onFocus={() => onHover(r.pcode)}
        onBlur={() => onHover(null)}
      >
        <span className={s.rank}>
          {r.unranked ? (
            <span aria-hidden="true">·</span>
          ) : (
            <>
              <span className="visually-hidden">{t("classement.rang")} </span>
              {r.rank}
              {r.tie ? (
                <>
                  <span aria-hidden="true">=</span>
                  <span className="visually-hidden"> {t("rang.ex_aequo")}</span>
                </>
              ) : null}
            </>
          )}
        </span>
        <span className={s.name}>
          <span className={s.nameText}>{r.name}</span>
          {r.row.is_estimated ? (
            <span className="badge-estime">
              <span className="visually-hidden">, </span>
              {tc("mention.estimee")}
            </span>
          ) : null}
          {r.row.instable ? (
            <span className="badge-instable" title={t("classement.instable_titre")}>
              <span className="visually-hidden">, </span>
              {tc("mention.instable")}
            </span>
          ) : null}
        </span>
        {showParent ? (
          <span className={s.parent}>
            {r.parent ? (
              <>
                <span className="visually-hidden">, </span>
                {r.parent}
              </>
            ) : null}
          </span>
        ) : null}
        <span className={s.val}>
          <span className="visually-hidden">, </span>
          {fmt(r.value, unit)}
          {note ? (
            <>
              <sup className={s.star} title={note} aria-hidden="true">
                *
              </sup>
              <span className="visually-hidden">, {t("classement.sr_note", { note })}</span>
            </>
          ) : null}
        </span>
        {classCell(r)}
        {hasRange ? rangeCell(r) : null}
      </button>
    );
  };

  return (
    <section className={s.ranking} aria-labelledby="ranking-title">
      <header className={s.head}>
        <h2 id="ranking-title" className={s.title}>
          {t(neutral ? "classement.titre_neutre" : isForecastView ? "classement.titre_prevu" : "classement.titre", {
            niveau: plural,
            annee: schoolYear(year),
          })}
        </h2>
        {indicator && !pending ? (
          <p className={s.sub}>
            {t(isForecastView ? "classement.contexte_prevu" : "classement.contexte_observe", {
              annee: schoolYear(year),
              count: n,
              niveau: word,
            })}
            {hasRange ? `, ${td("classement.rang_probable_chances")}` : ""}
          </p>
        ) : null}
      </header>

      {modeSwitch ? (
        <Segmented
          className={s.mode}
          variant="raised"
          label={td("classement.mode")}
          value={isForecastView ? "forecast" : "observed"}
          onChange={(v) => modeSwitch.onChange(v === "forecast")}
          options={[
            {
              value: "observed",
              label: (
                <>
                  <span className={s.dot} aria-hidden="true" />
                  {td("classement.mode_observe", { annee: schoolYear(modeSwitch.observedYear) })}
                </>
              ),
            },
            {
              value: "forecast",
              forecast: true,
              label: (
                <>
                  <span className={`${s.dot} ${s.dotFc}`} aria-hidden="true" />
                  {td("classement.mode_prevu", { annee: schoolYear(modeSwitch.forecastYear) })}
                </>
              ),
            },
          ]}
        />
      ) : null}

      {pending || (!indicator && !unpublished) ? (
        <p className={s.empty} role="status">
          {tc("etat.chargement")}
        </p>
      ) : ranked.length === 0 ? (
        <p className={s.empty}>
          {unpublished ? t("classement.non_publie") : t("classement.vide", { annee: schoolYear(year) })}
        </p>
      ) : (
        <>
          <div className={`${s.cols} ${gridClass}`} aria-hidden="true">
            <span>{t("classement.col_rang")}</span>
            <span>{tc(`niveau.${level}`)}</span>
            {showParent ? <span className={s.parent}>{tc("niveau.region")}</span> : null}
            <span className={s.r}>
              {isForecastView ? t("classement.col_prevu") : unit === "%" ? t("classement.col_taux") : t("classement.col_valeur")}
            </span>
            {classCol ? <span>{isForecastView ? td("classement.col_classe_prevue") : t("classement.col_classe")}</span> : null}
            {hasRange ? <span className={s.rangeHead}>{t("classement.col_rang_probable")}</span> : null}
          </div>
          <ol className={s.list}>
            {shown.map((r) => (
              <motion.li key={r.pcode} layout="position" layoutDependency={ranked} transition={{ duration: 0.42, ease: [0.16, 1, 0.3, 1] }}>
                {row(r)}
              </motion.li>
            ))}
          </ol>
          {!expanded && rankedOnly.length > LIMIT && (
            <div className={s.extra} aria-live="polite">
              {extra ? (
                <>
                  <span className={s.gap} aria-hidden="true" />
                  {row(extra, true)}
                </>
              ) : null}
            </div>
          )}
          {rankedOnly.length > LIMIT && (
            <button
              type="button"
              className={buttonClass({ size: "sm", className: s.more })}
              aria-expanded={expanded}
              onClick={() => setExpandedFor(expanded ? null : viewKey)}
            >
              {expanded ? t("classement.moins", { n: LIMIT }) : t("classement.plus", { n: rankedOnly.length, niveau: word })}
            </button>
          )}
          {unranked.length > 0 && (
            <>
              <h3 className={s.groupTitle}>{t("classement.non_classees", { count: unranked.length })}</h3>
              <ol className={s.list}>
                {unranked.map((r) => (
                  <li key={r.pcode}>{row(r)}</li>
                ))}
              </ol>
            </>
          )}
          <div className={s.notes}>
            {shared.length > 0 ? (
              <p className={s.note}>
                <span className="badge-estime">{tc("mention.estimee")}</span>{" "}
                {t("classement.note_estimee", { noms: shared.map((g) => joinNames(g.names)).join("\u00a0; ") })}
              </p>
            ) : null}
            {isForecastView && rankedOnly.some((r) => r.row.instable) ? (
              <p className={s.note}>
                <span className="badge-instable">{tc("mention.instable")}</span> {t("classement.note_instable")}
              </p>
            ) : null}
            {hasRange ? (
              <p className={s.note}>
                {t("classement.note_rang_probable")} {td("classement.legende_barre", { n })}
              </p>
            ) : null}
            {rangeNote ? <p className={s.note}>{rangeNote}</p> : null}
            {[...notes].map(([note, names]) => (
              <p key={note} className={s.note}>
                <sup aria-hidden="true">*</sup> {names.join(", ")} ({schoolYear(year)})&nbsp;: {note}
              </p>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
