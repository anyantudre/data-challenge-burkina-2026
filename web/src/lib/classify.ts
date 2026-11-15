// Fixed class breaks for a choropleth: quantiles computed over every year of an
// indicator at a given level, so colours mean the same thing from one year to the next.

// Sequential single-hue blue, light to dark (5 classes).
export const PALETTE = ["#dbe5ef", "#a9c0d8", "#6f94ba", "#3f6d99", "#1f4466"];
export const NO_DATA_FILL = "url(#nodata-hatch)";
export const NO_DATA_SWATCH = "#ececec";

export interface Classes {
  breaks: number[]; // inner thresholds, length PALETTE.length - 1
  min: number;
  max: number;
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
  return { breaks, min: xs[0], max: xs[xs.length - 1] };
}

export function classOf(v: number, c: Classes): number {
  let i = 0;
  while (i < c.breaks.length && v > c.breaks[i]) i++;
  return i;
}

export function colorFor(v: number | null | undefined, c: Classes | null): string | null {
  if (v == null || !Number.isFinite(v) || !c) return null;
  return PALETTE[classOf(v, c)];
}
