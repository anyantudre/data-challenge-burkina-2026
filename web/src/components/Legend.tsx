"use client";

// Map legend as a cartouche in cells (title, classes, marks, most affected units, flagged values
// and notes), laid out by its own width: one row of cells under a wide map, two columns or one
// stack when narrow. Classes: the four classes of the dropout rates on the two ramps (blue
// observed, orange-red forecast, the ramp of the other kind of year in retreat) or the five
// quantile classes of the other indicators. Marks: only those present on the map shown (no data,
// flagged value, filter cannot evaluate, estimated units, dimmed units).
import { FORECAST_PALETTE, isRiskIndicator, OBSERVED_PALETTE, PALETTE, RISK_KEYS, type Classes } from "@/lib/classify";
import { fmt, numberFormat } from "@/lib/format";
import { useT, type Translator } from "@/lib/i18n";
import { genderOf } from "@/lib/indicators";
import type { Indicator, Level } from "@/lib/types";
import s from "./legend.module.css";

interface Props {
  indicator: Indicator | null;
  classes: Classes | null;
  /** Level shown: estimated units are provinces, or regions holding such provinces. */
  level?: Level;
  /** The year shown is a forecast: the classes are risk classes. */
  forecastView?: boolean;
  /** Some units of the map shown are estimated. */
  hasEstimated: boolean;
  /** Some units of the map shown have no value. */
  hasNoData?: boolean;
  /** Some values of the year shown carry a note and are hatched. */
  hasFlagged?: boolean;
  /** Some values of the year shown carry a note and are drawn in colour, with a mark. */
  flaggedShown?: boolean;
  /** The active filter cannot evaluate some units. */
  hasUnevaluable?: boolean;
  /** Units outside the selection or the filter are dimmed. */
  hasDimmed?: boolean;
  /** Highest value of the year shown, flagged values left out. */
  maxShown?: number | null;
  /** School year shown (« 2023/24 »). */
  yearLabel?: string;
  /** The indicator has a forecast year at this level: its ramp is shown, in retreat. */
  hasForecast?: boolean;
  /** Most affected units of the year shown (the ranking's first rows), with their marks. */
  top?: LegendTop[];
  /** Opens a unit of the most affected list. */
  onPick?: (pcode: string) => void;
  /** Hover of a unit of that list (the map outlines it). */
  onHover?: (pcode: string | null) => void;
  /** Flagged values drawn in colour; with onShowFlagged, the checkbox is in the cartouche. */
  showFlagged?: boolean;
  onShowFlagged?: (show: boolean) => void;
}

export interface LegendTop {
  pcode: string;
  name: string;
  value: number;
  estimated?: boolean;
  instable?: boolean;
  flagged?: boolean;
}

/** Counts read "en nombre d'élèves" rather than "en élèves". */
const COUNT_UNITS = new Set(["écoles", "élèves", "enfants", "habitants", "personnes"]);

function unitPhrase(unit: string | undefined, label: string, t: Translator): string | null {
  const u = unit?.trim();
  if (!u || u === "indice") return null;
  if (u === "%") return t("legende.en_pourcent");
  if (COUNT_UNITS.has(u)) return t(/^[aeiouyéèêh]/i.test(u) ? "legende.en_nombre_voyelle" : "legende.en_nombre", { unite: u });
  // "élèves/enseignant" reads "élèves par enseignant"; abbreviations such as "hab./km²" stay as they are.
  const words = u.includes(".") ? u : u.replace("/", " par ");
  return label.toLowerCase().includes(words.toLowerCase()) ? null : t("legende.en_unite", { unite: words });
}

/**
 * Formatter shared by the four breaks: one fixed decimal so the column lines up ("7,1 à 9,0"),
 * none for counts and large values, two only when one decimal would make two different breaks
 * look equal (parity indices around 1).
 */
function breakFormat(breaks: number[]): (v: number) => string {
  const make = (d: number) => numberFormat({ minimumFractionDigits: d, maximumFractionDigits: d });
  if (breaks.every((b) => Math.abs(b) >= 100 || Number.isInteger(b))) return make(0).format;
  const one = make(1);
  const collide = breaks.some((b, i) => i > 0 && b !== breaks[i - 1] && one.format(b) === one.format(breaks[i - 1]));
  return (collide ? make(2) : one).format;
}

/**
 * One row per colour. A middle class whose two breaks are equal can hold no value
 * (classOf puts v in class i when breaks[i-1] < v <= breaks[i]): it is left out.
 */
function quantileRows(c: Classes, t: Translator): { color: string; label: string }[] {
  const f = breakFormat(c.breaks);
  const b = c.breaks;
  const last = b.length;
  const rows: { color: string; label: string }[] = [];
  (c.palette ?? PALETTE).forEach((color, i) => {
    let label: string;
    if (i === 0) label = f(b[0]) === f(c.min) ? f(b[0]) : t("legende.moins_de", { v: f(b[0]) });
    else if (i === last) label = f(b[last - 1]) === f(c.max) ? f(c.max) : t("legende.et_plus", { v: f(b[last - 1]) });
    else if (b[i - 1] === b[i]) return;
    else label = f(b[i - 1]) === f(b[i]) ? f(b[i]) : t("legende.de_a", { a: f(b[i - 1]), b: f(b[i]) });
    rows.push({ color, label });
  });
  return rows;
}

/** The top class is "stretched" when it spans more than twice the three middle classes together. */
function stretchedTop(c: Classes): boolean {
  const b = c.breaks;
  const middle = b[b.length - 1] - b[0];
  return middle > 0 && c.max - b[b.length - 1] > 2 * middle;
}

export default function Legend({
  indicator,
  classes,
  level = "province",
  forecastView = false,
  hasEstimated,
  hasNoData = false,
  hasFlagged,
  flaggedShown = false,
  hasUnevaluable,
  hasDimmed,
  maxShown,
  yearLabel,
  hasForecast = false,
  top,
  onPick,
  onHover,
  showFlagged = false,
  onShowFlagged,
}: Props) {
  const t = useT("atlas");
  const tc = useT("common");
  const risk = classes?.kind === "risk";
  // An observed rate is a measure, not a risk: same four thresholds, another title.
  const gender = indicator ? genderOf(indicator.id) : "";
  const title = risk
    ? forecastView
      ? isRiskIndicator(indicator?.id)
        ? t("legende.titre_prevu")
        : tc("risque.titre")
      : t(gender === "filles" ? "legende.titre_observe_filles" : gender === "garcons" ? "legende.titre_observe_garcons" : "legende.titre_observe")
    : indicator
      ? indicator.label
      : t("legende.indicateur");
  const estimatedKey =
    level === "region" ? "legende.estimee_region" : indicator?.unit === "%" ? "legende.estimee" : "legende.estimee_compte";
  const phrase = indicator && !risk ? unitPhrase(indicator.unit, indicator.label, t) : null;
  // Ramps of the risk classes: observed for the dropout rates, forecast when the indicator has one;
  // the ramp of the other kind of year stays in retreat.
  const ramps: { key: string; label: string; palette: string[]; active: boolean }[] = [];
  if (risk && isRiskIndicator(indicator?.id)) ramps.push({ key: "obs", label: t("legende.observe"), palette: OBSERVED_PALETTE, active: !forecastView });
  if (risk && (forecastView || hasForecast)) ramps.push({ key: "fc", label: t("legende.prevu"), palette: FORECAST_PALETTE, active: forecastView });
  if (risk && ramps.length === 0) ramps.push({ key: "obs", label: t("legende.observe"), palette: classes?.palette ?? OBSERVED_PALETTE, active: true });
  const rows = classes && !risk ? quantileRows(classes, t) : null;
  const marks = [
    hasEstimated ? { cls: s.estimated, label: t(estimatedKey) } : null,
    hasFlagged ? { cls: s.flagged, label: t("legende.signalee") } : null,
    flaggedShown ? { cls: s.flaggedShown, label: t("legende.signalee_affichee") } : null,
    hasNoData ? { cls: s.noData, label: t("legende.pas_de_donnee") } : null,
    hasUnevaluable ? { cls: s.uneval, label: tc("carte.non_evaluable") } : null,
    hasDimmed ? { cls: s.dimmed, label: t("legende.estompee") } : null,
  ].filter((m): m is { cls: string; label: string } => !!m);
  const unit = indicator?.unit;
  const sub = [t(`niveaux.${level}`), yearLabel ? t(forecastView ? "legende.vue_prevue" : "legende.vue_observee", { annee: yearLabel }) : null]
    .filter(Boolean)
    .join(", ");
  const canFlag = !!onShowFlagged && (!!hasFlagged || flaggedShown);
  const topTitle = forecastView ? "legende.top_prevision" : isRiskIndicator(indicator?.id) ? "legende.top_touchees" : "legende.top_neutre";

  return (
    <div className={`${s.legend} ${forecastView ? s.forecast : ""}`}>
      <div className={s.grid}>
        <div className={`${s.cell} ${s.head}`}>
          <p className={s.title}>
            {title}
            {phrase ? `, ${phrase}` : null}
          </p>
          {sub && <p className={s.sub}>{sub}</p>}
        </div>

        {classes && (
          <div className={`${s.cell} ${s.classes}`}>
            <p className={s.h}>{risk && forecastView ? tc("risque.titre") : t("legende.classes")}</p>
            {risk ? (
              <div className={s.ramps}>
                {ramps.map((r) => (
                  <div key={r.key} className={`${s.ramp} ${r.active ? "" : s.idle}`}>
                    <span className={s.rl}>{r.label}</span>
                    {r.palette.map((c) => (
                      <i key={c} style={{ background: c }} aria-hidden="true" />
                    ))}
                  </div>
                ))}
                <ul className={s.words}>
                  {RISK_KEYS.map((k) => (
                    <li key={k}>
                      <span className={s.word}>{tc(`risque.${k}`)}</span>
                      <span className={s.range}>{t(`legende.risque_${k}`)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <ul className={s.list}>
                {rows?.map((r) => (
                  <li key={r.color}>
                    <span className={s.swatch} style={{ background: r.color }} aria-hidden="true" />
                    <span>{r.label}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {marks.length > 0 && (
          <div className={s.cell}>
            <p className={s.h}>{t("legende.motifs")}</p>
            <ul className={s.list}>
              {marks.map((m) => (
                <li key={m.label}>
                  <span className={`${s.swatch} ${m.cls}`} aria-hidden="true" />
                  <span>{m.label}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {top && top.length > 0 && (
          <div className={`${s.cell} ${s.topCell}`}>
            <p className={s.h}>{t(topTitle)}</p>
            <ol className={s.top}>
              {top.map((r) => (
                <li key={r.pcode}>
                  {onPick ? (
                    <button
                      type="button"
                      className={s.pick}
                      onClick={() => onPick(r.pcode)}
                      onMouseEnter={() => onHover?.(r.pcode)}
                      onMouseLeave={() => onHover?.(null)}
                    >
                      {r.name}
                    </button>
                  ) : (
                    <span className={s.pickText}>{r.name}</span>
                  )}
                  <span className={s.topValue}>
                    {fmt(r.value, unit)}
                    {r.flagged ? <span className={s.mark}>{t("top.signalee")}</span> : null}
                  </span>
                  {r.estimated || r.instable ? (
                    <span className={s.topMarks}>
                      {r.estimated ? <span className="badge-estime">{tc("mention.estimee")}</span> : null}
                      {r.instable ? <span className="badge-instable">{tc("mention.instable")}</span> : null}
                    </span>
                  ) : null}
                </li>
              ))}
            </ol>
          </div>
        )}

        {(classes || canFlag) && (
          <div className={`${s.cell} ${s.foot}`}>
            {canFlag && (
              <label className={s.check}>
                <input type="checkbox" checked={showFlagged} onChange={(e) => onShowFlagged?.(e.target.checked)} />
                <span>{t("frise.afficher_signalees")}</span>
              </label>
            )}
            {classes && (
              <details className={s.about}>
                <summary>{t("legende.apropos")}</summary>
                {!risk && stretchedTop(classes) && maxShown != null && (
                  <p className={s.extreme}>{t("legende.max_annee", { v: fmt(maxShown, unit), annee: yearLabel ?? "" })}</p>
                )}
                <p className={s.note}>{t(risk ? (forecastView ? "legende.note_risque" : "legende.note_seuils") : "legende.note_quantiles")}</p>
              </details>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
