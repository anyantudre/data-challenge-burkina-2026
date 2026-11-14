// Chart rows for an observed + forecast series with a prediction interval (Recharts).
import type { SeriesPoint } from "./types";

export interface ChartRow {
  year: number;
  obs: number | null;
  fc: number | null;
  band: [number, number] | null;
  point: SeriesPoint;
}

export function toChartRows(series: SeriesPoint[]): ChartRow[] {
  const sorted = [...series].sort((a, b) => a.year - b.year);
  const lastObsYear = Math.max(-Infinity, ...sorted.filter((p) => p.kind === "observed").map((p) => p.year));
  return sorted.map((p) => {
    const isFc = p.kind === "forecast";
    return {
      year: p.year,
      obs: !isFc ? p.value : null,
      // the forecast line starts at the last observed point so the two lines join
      fc: isFc || p.year === lastObsYear ? p.value : null,
      band:
        p.lo != null && p.hi != null
          ? [p.lo, p.hi]
          : p.year === lastObsYear && p.value != null
            ? [p.value, p.value]
            : null,
      point: p,
    };
  });
}

export const nfAxis = new Intl.NumberFormat("fr-FR", { notation: "compact", maximumFractionDigits: 1 });
