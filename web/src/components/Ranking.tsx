"use client";

// Ranking of units for the year shown: answers "where is dropout highest?".
// Contract owned by Atlas.tsx. Hover is linked both ways with the map through `hovered` / `onHover`.
// Ties share their rank (« 3 (ex aequo) »): the two halves of a split province carry the same
// estimated value, so they are marked « estimée » and explained under the list.
import { useState } from "react";
import { riskIndex } from "@/lib/classify";
import { fmt, schoolYear } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { isNeutral, joinNames, sharedEstimates, type RankedUnit } from "@/lib/ranking";
import type { Indicator, Level } from "@/lib/types";
import { RISK_LEVELS } from "./ForecastSlot";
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
  /** Observed view of a forecast indicator: forecast rank and risk class per unit; null hides the column. */
  forecast?: Map<string, { rank: number; tie: boolean; risk: string | null }> | null;
  forecastYear?: number | null;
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

function RiskBoxes({ risk }: { risk: string | null }) {
  const k = riskIndex(risk);
  return (
    <span className={`${s.risk} ${s.riskReady}`} title={risk ?? undefined}>
      {RISK_LEVELS.map((l, i) => (
        <i key={l} className={i <= k ? s.riskOn : undefined} />
      ))}
    </span>
  );
}

export default function Ranking({
  ranked,
  indicator,
  level,
  year,
  hovered,
  onHover,
  onSelect,
  forecast = null,
  forecastYear = null,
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
  const worseFirst = neutral || indicator?.higher_is_worse !== false;
  const extraCol = isForecastView || !!forecast;

  // Bar scale: values with a note (exceptional years) do not squash the others.
  const plain = ranked.filter((r) => !r.row.note).map((r) => r.value);
  const scale = Math.max(...(plain.length ? plain : ranked.map((r) => r.value)), 0);
  const width = (v: number) => (scale > 0 ? Math.max(0, Math.min(100, (v / scale) * 100)) : 0);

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

  const lastCell = (r: RankedUnit) => {
    if (isForecastView) {
      return (
        <>
          <span className={s.fc} aria-hidden="true">
            <RiskBoxes risk={r.row.risk_class ?? null} />
          </span>
          <span className="visually-hidden">. {t("classement.sr_risque", { classe: r.row.risk_class ?? "n.d." })}</span>
        </>
      );
    }
    if (!forecast) return null;
    const f = forecast.get(r.pcode);
    return (
      <>
        <span className={s.fc} aria-hidden="true">
          <span className={`${s.slot} ${s.slotOn}`}>{f ? f.rank : "n.d."}</span>
          <RiskBoxes risk={f?.risk ?? null} />
        </span>
        <span className="visually-hidden">
          {f
            ? `. ${t("classement.sr_prevision", { annee: schoolYear(forecastYear), rang: f.rank, classe: f.risk ?? "n.d." })}`
            : ". n.d."}
        </span>
      </>
    );
  };

  const row = (r: RankedUnit, isExtra = false) => {
    const note = r.row.note;
    const hl = r.pcode === hovered;
    const range = isForecastView ? rankRanges?.get(r.pcode) : undefined;
    const parent = r.parent && level !== "region" && level !== "region13" ? r.parent : null;
    return (
      <button
        type="button"
        className={`${s.row} ${s.grid} ${extraCol ? "" : s.noExtra} ${hl ? s.hl : ""}`}
        onClick={() => onSelect(r.pcode)}
        onMouseEnter={() => !isExtra && onHover(r.pcode)}
        onMouseLeave={() => !isExtra && onHover(null)}
        onFocus={() => onHover(r.pcode)}
        onBlur={() => onHover(null)}
      >
        <span className={s.rank}>
          {r.unranked ? (
            <span aria-hidden="true">–</span>
          ) : (
            <>
              <span className="visually-hidden">{t("classement.rang")} </span>
              {r.rank}
              {r.tie ? <span className="visually-hidden"> {t("rang.ex_aequo")}</span> : null}
            </>
          )}
        </span>
        <span className={s.name}>
          {r.name}
          {r.row.is_estimated ? (
            <>
              {" "}
              <span className="badge-estime">{tc("mention.estimee")}</span>
            </>
          ) : null}
          {r.row.instable ? (
            <>
              {" "}
              <span className="badge-instable" title={t("classement.instable_titre")}>
                {tc("mention.instable")}
              </span>
            </>
          ) : null}
          {parent || r.tie || range ? (
            <small>
              {[
                parent,
                r.tie ? t("classement.ex_aequo_ligne", { rang: r.rank }) : null,
                range ? t("rang.probable", { lo: range.lo, hi: range.hi }) : null,
              ]
                .filter(Boolean)
                .join(", ")}
            </small>
          ) : null}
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
              <span className="visually-hidden">. {t("classement.sr_note", { note })}</span>
            </>
          ) : null}
        </span>
        {lastCell(r)}
      </button>
    );
  };

  return (
    <section className={s.ranking} aria-labelledby="ranking-title">
      <header className={s.head}>
        <h2 id="ranking-title" className={s.title}>
          {t(neutral ? "classement.titre_neutre" : "classement.titre", { niveau: plural })}
        </h2>
        {indicator && !pending ? (
          <p className={s.sub}>
            {t(isForecastView ? "classement.sous_titre_prevision" : "classement.sous_titre", {
              indicateur: indicator.label,
              annee: schoolYear(year),
            })}{" "}
            {t(worseFirst ? "classement.ordre_desc" : "classement.ordre_asc")}{" "}
            {rankedOnly.length > 0 ? t("classement.classees", { count: rankedOnly.length, niveau: word }) : null}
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
          <div className={`${s.cols} ${s.grid} ${extraCol ? "" : s.noExtra}`} aria-hidden="true">
            <span className={s.r}>{t("classement.col_rang")}</span>
            <span>{tc(`niveau.${level}`)}</span>
            <span />
            <span className={s.r}>
              {isForecastView ? t("classement.col_prevu") : unit === "%" ? t("classement.col_taux") : t("classement.col_valeur")}
            </span>
            {isForecastView ? (
              <span className={s.fch}>{tc("risque.titre")}</span>
            ) : forecast ? (
              <span className={s.fch}>
                {t("classement.col_prevision")}
                <em>{schoolYear(forecastYear)}</em>
              </span>
            ) : null}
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
          {isForecastView && rankedOnly.some((r) => r.row.instable) ? (
            <p className={s.note}>
              <span className="badge-instable">{tc("mention.instable")}</span> {t("classement.note_instable")}
            </p>
          ) : null}
          {shared.map((g) => (
            <p key={g.pcodes.join(",")} className={s.note}>
              <span className="badge-estime">{tc("mention.estimee")}</span>{" "}
              {t("classement.note_estimee", { noms: joinNames(g.names) })}
            </p>
          ))}
          {[...notes].map(([note, names]) => (
            <p key={note} className={s.note}>
              <sup aria-hidden="true">*</sup> {names.join(", ")} ({schoolYear(year)})&nbsp;: {note}
            </p>
          ))}
          {isForecastView ? (
            <p className={s.note}>{t("classement.note_risque")}</p>
          ) : forecast ? (
            <p className={s.note}>{t("classement.note_colonne_prevision", { annee: schoolYear(forecastYear) })}</p>
          ) : null}
        </>
      )}
    </section>
  );
}
