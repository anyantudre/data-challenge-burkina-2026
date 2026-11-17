"use client";

// Map legend, laid over the map (top left): title with the unit, then either the four classes
// of the dropout rates (blue in observed years, orange-red in the forecast year) or the five quantile classes of the
// other indicators, then only the marks present on the map shown (no data, flagged value, filter
// cannot evaluate, estimated units, dimmed units).
import { PALETTE, RISK_KEYS, RISK_PALETTE, type Classes } from "@/lib/classify";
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
}: Props) {
  const t = useT("atlas");
  const tc = useT("common");
  const risk = classes?.kind === "risk";
  // An observed rate is a measure, not a risk: same four thresholds, another title.
  const gender = indicator ? genderOf(indicator.id) : "";
  const title = risk
    ? forecastView
      ? tc("risque.titre")
      : t(gender === "filles" ? "legende.titre_observe_filles" : gender === "garcons" ? "legende.titre_observe_garcons" : "legende.titre_observe")
    : indicator
      ? indicator.label
      : t("legende.indicateur");
  const estimatedKey =
    level === "region" ? "legende.estimee_region" : indicator?.unit === "%" ? "legende.estimee" : "legende.estimee_compte";
  const phrase = indicator && !risk ? unitPhrase(indicator.unit, indicator.label, t) : null;
  const rows: { color: string; label: string; range?: string }[] | null = classes
    ? risk
      ? RISK_KEYS.map((k, i) => ({ color: (classes.palette ?? RISK_PALETTE)[i], label: tc(`risque.${k}`), range: t(`legende.risque_${k}`) }))
      : quantileRows(classes, t)
    : null;

  return (
    <div className={`${s.legend} ${forecastView ? s.forecast : ""}`}>
      <p className={s.title}>
        {title}
        {phrase ? `, ${phrase}` : null}
      </p>
      <ul className={`${s.list} ${risk ? s.riskList : ""}`}>
        {rows?.map((r) => (
          <li key={r.color} className={risk ? s.riskItem : undefined}>
            <span className={s.swatch} style={{ background: r.color }} aria-hidden="true" />
            {r.range ? (
              <span>
                {r.label}
                <span className={s.sep}>{"\u00a0: "}</span>
                <span className={s.range}>{r.range}</span>
              </span>
            ) : (
              <span>{r.label}</span>
            )}
          </li>
        ))}
        {hasNoData && (
          <li>
            <span className={`${s.swatch} ${s.noData}`} aria-hidden="true" />
            <span>{t("legende.pas_de_donnee")}</span>
          </li>
        )}
        {hasFlagged && (
          <li>
            <span className={`${s.swatch} ${s.flagged}`} aria-hidden="true" />
            <span>{t("legende.signalee")}</span>
          </li>
        )}
        {flaggedShown && (
          <li>
            <span className={`${s.swatch} ${s.flaggedShown}`} aria-hidden="true" />
            <span>{t("legende.signalee_affichee")}</span>
          </li>
        )}
        {hasUnevaluable && (
          <li>
            <span className={`${s.swatch} ${s.uneval}`} aria-hidden="true" />
            <span>{tc("carte.non_evaluable")}</span>
          </li>
        )}
        {hasEstimated && (
          <li>
            <span className={`${s.swatch} ${s.estimated}`} aria-hidden="true" />
            <span>{t(estimatedKey)}</span>
          </li>
        )}
        {hasDimmed && (
          <li>
            <span className={`${s.swatch} ${s.dimmed}`} aria-hidden="true" />
            <span>{t("legende.estompee")}</span>
          </li>
        )}
      </ul>
      {classes && (
        <details className={s.about}>
          <summary>{t("legende.apropos")}</summary>
          {!risk && stretchedTop(classes) && maxShown != null && (
            <p className={s.extreme}>{t("legende.max_annee", { v: fmt(maxShown, indicator?.unit), annee: yearLabel ?? "" })}</p>
          )}
          <p className={s.note}>{t(risk ? (forecastView ? "legende.note_risque" : "legende.note_seuils") : "legende.note_quantiles")}</p>
        </details>
      )}
    </div>
  );
}
