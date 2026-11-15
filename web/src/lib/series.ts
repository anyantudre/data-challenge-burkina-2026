import { numberFormat } from "./format";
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

export const nfAxis = numberFormat({ notation: "compact", maximumFractionDigits: 1 });

export interface ChartScale {
  min: number;
  max: number;
  ticks: number[];
}

/** Round step (1, 2, 2.5, 5 x 10^k) giving about `count` intervals over `range`. */
function niceStep(range: number, count = 4): number {
  const raw = range / count;
  if (!(raw > 0)) return 1;
  const p = 10 ** Math.floor(Math.log10(raw));
  const f = raw / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
}

/**
 * Y scale of a unit's curve. It starts at 0 unless that would squash the curve (every value far
 * above 0), and always keeps 0 when a value is at or below 0. `cap` cuts the scale below an
 * exceptional value (the caller draws that point at the top edge with its real value).
 */
export function chartScale(values: number[], cap?: number | null): ChartScale {
  const xs = values.filter((v) => Number.isFinite(v));
  if (xs.length === 0) return { min: 0, max: 1, ticks: [0, 1] };
  const lo = Math.min(...xs);
  let hi = cap != null && Number.isFinite(cap) ? cap : Math.max(...xs);
  const fromZero = lo <= 0 || lo < 0.45 * hi;
  const bottom = fromZero ? Math.min(0, lo) : lo - 0.15 * (hi - lo);
  if (hi <= bottom) hi = bottom + 1;
  const step = niceStep(hi - bottom);
  const min = fromZero && lo >= 0 ? 0 : Math.floor(bottom / step) * step;
  const top = Math.ceil(hi / step - 1e-9) * step;
  const ticks: number[] = [];
  for (let t = min; t <= top + step / 2; t += step) ticks.push(Math.round(t * 1e6) / 1e6);
  return { min, max: ticks[ticks.length - 1], ticks };
}
