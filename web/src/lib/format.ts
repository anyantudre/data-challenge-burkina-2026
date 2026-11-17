/**
 * French number formatter. Intl separates thousands with a narrow no-break space (U+202F);
 * the atlas uses the ordinary no-break space (U+00A0) everywhere, as typed French text does.
 */
export function numberFormat(opts: Intl.NumberFormatOptions): { format: (v: number) => string } {
  const nf = new Intl.NumberFormat("fr-FR", opts);
  return { format: (v: number) => nf.format(v).replace(/\u202f/g, "\u00a0") };
}

const nf0 = numberFormat({ maximumFractionDigits: 0 });
const nf1 = numberFormat({ maximumFractionDigits: 1 });
const nf2 = numberFormat({ maximumFractionDigits: 2 });
/** Rates always carry one decimal (charter): "13,0 %", never "13 %". */
const nfRate = numberFormat({ minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** French number: no-break space for thousands, comma decimals; rates in % with exactly one decimal. */
export function fmt(v: number | null | undefined, unit?: string): string {
  if (v == null || Number.isNaN(v)) return "n.d.";
  const a = Math.abs(v);
  const s = unit === "%" ? nfRate.format(v) : a >= 1000 ? nf0.format(v) : a >= 100 ? nf1.format(v) : nf2.format(v);
  if (!unit) return s;
  return unit === "%" ? `${s}\u00a0%` : `${s} ${unit}`;
}

/** Number with at most one decimal (legend breaks, axis labels). */
export function fmt1(v: number | null | undefined): string {
  return v == null || Number.isNaN(v) ? "n.d." : nf1.format(v);
}

/**
 * Data year t is the school year t/t+1 (pupils leave during that year; published in the
 * yearbook of t+1/t+2). Always display "2023/24", never "2023" alone.
 */
export function schoolYear(y: number | null | undefined): string {
  if (y == null || !Number.isFinite(y)) return "n.d.";
  return `${y}/${String((y + 1) % 100).padStart(2, "0")}`;
}

/** Ordinal for ranks: 1er, 2e, 3e... */
export function ordinal(n: number): string {
  return n === 1 ? "1er" : `${n}e`;
}

export const LEVEL_LABEL: Record<string, string> = {
  region: "Région",
  region13: "Ancienne région",
  province: "Province",
  commune: "Commune",
};

export const LEVEL_LABEL_PLURAL: Record<string, string> = {
  region: "Régions",
  region13: "Anciennes régions",
  province: "Provinces",
  commune: "Communes",
};

/** Labels of the level selector (official unit counts). */
export const LEVEL_OPTION_LABEL: Record<string, string> = {
  region: "Régions 2025",
  region13: "Régions avant 2025",
  province: "Provinces",
  commune: "Communes",
};

/** Official unit counts per level (shown next to the level options). */
export const LEVEL_COUNT: Record<string, number> = {
  region: 17,
  region13: 13,
  province: 47,
  commune: 351,
};

/**
 * Indicators dated by a calendar year (poverty survey, COD-PS and WorldPop population), not by a
 * school year. WorldPop years from 2025 on are projections.
 */
const CALENDAR = /^(incidence_pauvrete|pop_5_14|density_5_14|share_girls_5_14|wp_.+)$/;
const PROJECTION_FROM = 2025;

/** "2023/24" for a school year, "2019" for a calendar year, "2026 (projection)" for WorldPop ahead. */
export function yearLabel(ind: string | null | undefined, y: number | null | undefined): string {
  if (y == null) return "n.d.";
  if (!ind || !CALENDAR.test(ind)) return schoolYear(y);
  return ind.startsWith("wp_") && y >= PROJECTION_FROM ? `${y} (projection)` : String(y);
}

const nfDelta1 = numberFormat({ minimumFractionDigits: 1, maximumFractionDigits: 1, signDisplay: "exceptZero" });
const nfDeltaN = numberFormat({ maximumFractionDigits: 1, signDisplay: "exceptZero" });

/**
 * Signed change for display: « +2,9 », « −1,8 » with the true minus sign (U+2212, read « moins »
 * by screen readers, never « tiret »). `unit` "pt" (rate points) gives one fixed decimal.
 * Display only: the CSV keeps the ASCII hyphen.
 */
export function fmtDelta(v: number | null | undefined, unit?: string): string {
  if (v == null || Number.isNaN(v)) return "n.d.";
  const s = (unit === "pt" ? nfDelta1 : nfDeltaN).format(v).replace(/^[-\u2212]/, "\u2212");
  return unit ? `${s}\u00a0${unit}` : s;
}
