// Class breaks for the choropleth.
// - Dropout rates (abandon_primaire*): the four risk classes (below 5 %, 5 to 10, 10 to 20, 20 and
//   above) in observed years as in the forecast year, so a colour means the same thing everywhere.
//   The class is read on the rate rounded to one decimal, the figure the reader sees, the same rule
//   as the API's risk_class (api/main.py, _risk).
// - Other indicators: quantiles over the OBSERVED values of every year at a given level, so colours
//   mean the same thing from one year to the next (forecasts never move them).

// Palette P3 (tokens of globals.css, so the map follows the theme): the hue says the nature of
// the figure, blue for observed values, orange-red for the forecast; the lightness says the class.
/** Observed ramp, light to dark (four steps). */
export const OBSERVED_PALETTE = ["var(--obs-1)", "var(--obs-2)", "var(--obs-3)", "var(--obs-4)"];
/** Forecast ramp, light to dark (four steps): the forecast year and its risk classes. */
export const FORECAST_PALETTE = ["var(--fc-1)", "var(--fc-2)", "var(--fc-3)", "var(--fc-4)"];
/** Five quantile classes of the other indicators: the observed ramp with its midpoint. */
export const PALETTE = ["var(--obs-1)", "var(--obs-2)", "var(--obs-mid)", "var(--obs-3)", "var(--obs-4)"];
/** Four risk classes of an observed year. */
export const RISK_PALETTE = OBSERVED_PALETTE;
/** Lower bounds of the classes modéré, élevé, très élevé (dropout rate, %). */
export const RISK_THRESHOLDS = [5, 10, 20];
/** Keys of the risk classes, in order (labels in the i18n catalogue, common:risque.*). */
export const RISK_KEYS = ["faible", "modere", "eleve", "tres_eleve"] as const;
export type RiskKey = (typeof RISK_KEYS)[number];

export const NO_DATA_FILL = "url(#nodata-hatch)";
/** Value carrying a note (clipped to 0, exceptional), hatched unless the reader asks to see it. */
export const FLAGGED_FILL = "url(#flagged-hatch)";
/** Unit the active filter cannot evaluate (missing or flagged value): flat tint, dotted ink outline. */
export const UNEVALUABLE_FILL = "var(--surface-2)";
/** Values not arrived yet: flat tint, no hatch (never « no data » while loading). */
export const PENDING_FILL = "var(--surface-2)";

export interface Classes {
  breaks: number[]; // inner thresholds, length palette.length - 1
  min: number;
  max: number;
  /** Colours, light to dark; PALETTE when absent. */
  palette?: string[];
  /**
   * "quantile": v goes to class i when breaks[i-1] < v <= breaks[i].
   * "risk": v goes to class i when breaks[i-1] <= v < breaks[i] (5 is modéré, 20 is très élevé).
   */
  kind?: "quantile" | "risk";
}

function quantile(sorted: number[], p: number): number {
  const idx = (sorted.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
}

export function quantileClasses(values: number[], k = PALETTE.length): Classes | null {
  const xs = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (xs.length === 0) return null;
  const breaks: number[] = [];
  for (let i = 1; i < k; i++) breaks.push(quantile(xs, i / k));
  return { breaks, min: xs[0], max: xs[xs.length - 1], palette: PALETTE, kind: "quantile" };
}

/** The four risk classes of a dropout rate. `values` only set min and max. */
export function riskClasses(values: number[] = [], palette: string[] = RISK_PALETTE): Classes {
  const xs = values.filter((v) => Number.isFinite(v));
  return {
    breaks: [...RISK_THRESHOLDS],
    min: xs.length ? Math.min(...xs) : 0,
    max: xs.length ? Math.max(...xs) : RISK_THRESHOLDS[RISK_THRESHOLDS.length - 1],
    palette,
    kind: "risk",
  };
}

/** Indicators classed with the four risk classes (dropout rates, observed and forecast). */
export const isRiskIndicator = (id: string | null | undefined): boolean => !!id && id.startsWith("abandon_primaire");

/**
 * Rate rounded to one decimal as fmt() displays it: half up on the shortest decimal form of the
 * number (9.95 shows "10,0", like Intl.NumberFormat and the API's Decimal(repr(v))).
 */
export function round1(v: number): number {
  const a = Math.abs(v);
  const s = String(a);
  const r = s.includes("e") ? Math.round(a * 10) / 10 : Math.round(Number(`${s}e1`)) / 10;
  return v < 0 ? -r : r;
}

/** Risk class index (0 faible to 3 très élevé) of a rate, read on the displayed value; -1 when unknown. */
export function riskIndexOf(v: number | null | undefined): number {
  if (v == null || !Number.isFinite(v)) return -1;
  const shown = round1(v);
  let i = 0;
  while (i < RISK_THRESHOLDS.length && shown >= RISK_THRESHOLDS[i]) i++;
  return i;
}

export function classOf(v: number, c: Classes): number {
  let i = 0;
  if (c.kind === "risk") {
    const shown = round1(v);
    while (i < c.breaks.length && shown >= c.breaks[i]) i++;
  } else {
    while (i < c.breaks.length && v > c.breaks[i]) i++;
  }
  return i;
}

export function colorFor(v: number | null | undefined, c: Classes | null): string | null {
  if (v == null || !Number.isFinite(v) || !c) return null;
  return (c.palette ?? PALETTE)[classOf(v, c)];
}

/** Labels of the risk classes sent by the API (risk_class), in the order of RISK_KEYS. */
export const RISK_LABELS = ["faible", "modéré", "élevé", "très élevé"] as const;

const norm = (v: string) =>
  v
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[_-]+/g, " ")
    .trim()
    .toLowerCase();

/** Index of an API risk label (accents, case and "_" ignored), -1 when unknown. */
export function riskIndex(label: string | null | undefined): number {
  if (!label) return -1;
  const k = norm(label);
  return RISK_LABELS.findIndex((l) => norm(l) === k);
}

/**
 * Risk class of a row: the API label when it sends one (forecasts), else the class of the value
 * shown (observed dropout rates, which the API does not class). -1 when unknown.
 */
export function riskOfRow(row: { value: number | null | undefined; risk_class?: string | null } | null | undefined): number {
  if (!row) return -1;
  const k = riskIndex(row.risk_class);
  return k >= 0 ? k : riskIndexOf(row.value);
}
