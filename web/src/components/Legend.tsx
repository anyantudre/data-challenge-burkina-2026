// Map legend (direction C): title with the unit, five fixed quantile classes, no data,
// estimated provinces, the forecast slot waiting for the model, and how the classes are built.
import { PALETTE, type Classes } from "@/lib/classify";
import { fmt, schoolYear } from "@/lib/format";
import type { Indicator } from "@/lib/types";
import s from "./legend.module.css";

interface Props {
  indicator: Indicator | null;
  classes: Classes | null;
  hasEstimated: boolean;
  /** School year of the model's forecast slot (Atlas `forecastYear`); defaults to the year after the indicator's last one. */
  forecastYear?: number | null;
  /** true once forecast rows exist for this indicator and level: the "waiting" line is dropped. */
  forecastReady?: boolean;
}

/** Counts read "en nombre d'élèves" rather than "en élèves". */
const COUNT_UNITS = new Set(["écoles", "élèves", "enfants", "habitants", "personnes"]);

function unitPhrase(unit: string | undefined, label: string): string | null {
  const u = unit?.trim();
  if (!u || u === "indice") return null;
  if (u === "%") return "en %";
  if (COUNT_UNITS.has(u)) return `en nombre ${/^[aeiouyéèêh]/i.test(u) ? "d'" : "de "}${u}`;
  // "élèves/enseignant" reads "élèves par enseignant"; abbreviations such as "hab./km²" stay as they are.
  const words = u.includes(".") ? u : u.replace("/", " par ");
  return label.toLowerCase().includes(words.toLowerCase()) ? null : `en ${words}`;
}

/**
 * Formatter shared by the four breaks: one fixed decimal so the column lines up ("7,1 à 9,0"),
 * none for counts and large values, two only when one decimal would make two different breaks
 * look equal (parity indices around 1).
 */
function breakFormat(breaks: number[]): (v: number) => string {
  const make = (d: number) =>
    new Intl.NumberFormat("fr-FR", { minimumFractionDigits: d, maximumFractionDigits: d });
  if (breaks.every((b) => Math.abs(b) >= 100 || Number.isInteger(b))) return make(0).format;
  const one = make(1);
  const collide = breaks.some((b, i) => i > 0 && b !== breaks[i - 1] && one.format(b) === one.format(breaks[i - 1]));
  return (collide ? make(2) : one).format;
}

/**
 * One row per colour. A middle class whose two breaks are equal can hold no value
 * (classOf puts v in class i when breaks[i-1] < v <= breaks[i]): it is left out.
 */
function classRows(c: Classes): { color: string; label: string }[] {
  const f = breakFormat(c.breaks);
  const b = c.breaks;
  const last = b.length;
  const rows: { color: string; label: string }[] = [];
  PALETTE.forEach((color, i) => {
    let label: string;
    if (i === 0) label = f(b[0]) === f(c.min) ? f(b[0]) : `moins de ${f(b[0])}`;
    else if (i === last) label = f(b[last - 1]) === f(c.max) ? f(c.max) : `${f(b[last - 1])} et plus`;
    else if (b[i - 1] === b[i]) return;
    else label = f(b[i - 1]) === f(b[i]) ? f(b[i]) : `${f(b[i - 1])} à ${f(b[i])}`;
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

export default function Legend({ indicator, classes, hasEstimated, forecastYear, forecastReady = false }: Props) {
  const phrase = indicator ? unitPhrase(indicator.unit, indicator.label) : null;
  const rows = classes ? classRows(classes) : null;
  const lastYear = indicator?.years.length ? Math.max(...indicator.years) : null;
  // null = no forecast for this view (the model only covers some indicators and levels).
  const fcYear = forecastYear === undefined ? (lastYear != null ? lastYear + 1 : null) : forecastYear;

  return (
    <div className={s.legend}>
      <p className={s.title}>
        {indicator ? indicator.label : "Indicateur"}
        {phrase ? `, ${phrase}` : null}
      </p>
      <ul className={s.list}>
        {rows?.map((r) => (
          <li key={r.color}>
            <span className={s.swatch} style={{ background: r.color }} aria-hidden="true" />
            <span>{r.label}</span>
          </li>
        ))}
        <li>
          <span className={`${s.swatch} ${s.noData}`} aria-hidden="true" />
          <span>pas de donnée</span>
        </li>
        {hasEstimated && (
          <li>
            <span className={`${s.swatch} ${s.estimated}`} aria-hidden="true" />
            <span>province estimée (créée en 2025, valeur de l&apos;ancienne province)</span>
          </li>
        )}
        {!forecastReady && (
          <li>
            <span className={`${s.swatch} ${s.waiting}`} aria-hidden="true" />
            <span>Prévision {fcYear != null ? `${schoolYear(fcYear)} ` : ""}: en attente du modèle</span>
          </li>
        )}
      </ul>
      {classes && stretchedTop(classes) && (
        <p className={s.extreme}>Valeur la plus haute : {fmt(classes.max, indicator?.unit)}</p>
      )}
      {classes && (
        <p className={s.note}>
          Classes par quantiles, fixes sur toutes les années, pour comparer les cartes d&apos;une année à
          l&apos;autre.
        </p>
      )}
    </div>
  );
}
