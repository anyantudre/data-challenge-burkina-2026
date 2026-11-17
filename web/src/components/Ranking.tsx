"use client";

// Ranking of units for the year shown: answers "where is dropout highest?".
// Contract owned by Atlas.tsx. Hover is linked both ways with the map through `hovered` / `onHover`.
// One line per unit: rank, name (badges right after it, on a short second line when needed),
// value, then the risk class of that value in words (forecast view: also the probable rank range).
// Ties share their rank.
import { useState } from "react";
import { RISK_LABELS, isRiskIndicator, riskIndexOf, riskOfRow } from "@/lib/classify";
import { fmt, schoolYear } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { isNeutral, joinNames, sharedEstimates, type RankedUnit } from "@/lib/ranking";
import type { Indicator, Level } from "@/lib/types";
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
}: RankingProps) {
  const t = useT("atlas");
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

  // Flagged values (not ranked) come after the list, in their own group.
  const unranked = ranked.filter((r) => r.unranked);
  const rankedOnly = unranked.length ? ranked.filter((r) => !r.unranked) : ranked;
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
    if (isForecastView) {
      const k = riskOfRow(r.row);
      const label = k >= 0 ? RISK_LABELS[k] : tc("mention.nd");
      return (
        <span className={s.cls}>
          <span aria-hidden="true">{label}</span>
          <span className="visually-hidden">, {t("classement.sr_risque", { classe: label })}</span>
        </span>
      );
    }
    if (!classCol) return null;
    // A flagged value never gets a class.
    const k = r.row.note ? -1 : riskIndexOf(r.value);
    return (
      <span className={s.cls}>
        {k >= 0 ? (
          <>
            <span aria-hidden="true">{RISK_LABELS[k]}</span>
            <span className="visually-hidden">, {t("classement.sr_risque", { classe: RISK_LABELS[k] })}</span>
          </>
        ) : null}
      </span>
    );
  };

  const row = (r: RankedUnit, isExtra = false) => {
    const note = r.row.note;
    const hl = r.pcode === hovered;
    const range = hasRange ? rankRanges?.get(r.pcode) : undefined;
    const badges = r.row.is_estimated || r.row.instable;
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
              {r.tie ? <span className="visually-hidden"> {t("rang.ex_aequo")}</span> : null}
            </>
          )}
        </span>
        <span className={s.name}>{r.name}</span>
        {/* Badges right under the name, on a second line that spans the value columns. */}
        {badges ? (
          <span className={s.badges}>
            <span className="visually-hidden">, </span>
            {r.row.is_estimated ? <span className="badge-estime">{tc("mention.estimee")}</span> : null}
            {r.row.instable ? (
              <span className="badge-instable" title={t("classement.instable_titre")}>
                {tc("mention.instable")}
              </span>
            ) : null}
          </span>
        ) : null}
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
        {hasRange ? (
          <span className={s.range}>
            {range ? (
              <>
                <span className="visually-hidden">, {t("classement.sr_rang_probable")} </span>
                <span className={s.rangeLabel} aria-hidden="true">
                  {t("classement.sr_rang_probable")}{" "}
                </span>
                {t("classement.rang_de_a", { lo: range.lo, hi: range.hi })}
              </>
            ) : (
              ""
            )}
          </span>
        ) : null}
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
              count: rankedOnly.length,
              niveau: word,
            })}
          </p>
        ) : null}
      </header>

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
            <span className={s.r}>{t("classement.col_rang")}</span>
            <span>{tc(`niveau.${level}`)}</span>
            {showParent ? <span className={s.parent}>{tc("niveau.region")}</span> : null}
            <span className={s.r}>
              {isForecastView ? t("classement.col_prevu") : unit === "%" ? t("classement.col_taux") : t("classement.col_valeur")}
            </span>
            {classCol ? <span>{t("classement.col_classe")}</span> : null}
            {hasRange ? <span>{t("classement.col_rang_probable")}</span> : null}
          </div>
          <ol className={s.list}>
            {shown.map((r) => (
              <li key={r.pcode}>{row(r)}</li>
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
              className={s.more}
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
          {hasRange ? <p className={s.note}>{t("classement.note_rang_probable")}</p> : null}
          {rangeNote ? <p className={s.note}>{rangeNote}</p> : null}
          {isForecastView && rankedOnly.some((r) => r.row.instable) ? (
            <p className={s.note}>
              <span className="badge-instable">{tc("mention.instable")}</span> {t("classement.note_instable")}
            </p>
          ) : null}
          {shared.length > 0 ? (
            <p className={s.note}>
              <span className="badge-estime">{tc("mention.estimee")}</span>{" "}
              {t("classement.note_estimee", { noms: shared.map((g) => joinNames(g.names)).join("\u00a0; ") })}
            </p>
          ) : null}
          {[...notes].map(([note, names]) => (
            <p key={note} className={s.note}>
              <sup aria-hidden="true">*</sup> {names.join(", ")} ({schoolYear(year)})&nbsp;: {note}
            </p>
          ))}
        </>
      )}
    </section>
  );
}
