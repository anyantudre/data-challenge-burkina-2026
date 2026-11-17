// Rank intervals of the forecast (pure, no React).
// Each draw adds a residual to every forecast on the log1p scale, then ranks the provinces
// (highest rate first). Residuals come from the backtest quantiles exposed by GET /model
// (`residus.probs`, `residus.quantiles`, log1p(observed) - log1p(forecast)); without them, each
// province's own interval gives q_lo = log1p(lo) - log1p(v) at 10 % and q_hi at 90 %, with the
// quantile function linear through (0.1, q_lo), (0.5, 0) and (0.9, q_hi).
// Provinces split in 2025 carry the same estimated forecast as their former province: they form
// one group, drawn once, and share their rank. The draws assume independent errors between
// groups; the uncertainty is the model's average error applied to every province.
import { round1 } from "./classify";

export interface ResidualQuantiles {
  /** Ascending probabilities in [0, 1]. */
  probs: number[];
  /** Residual quantiles on the log1p scale, same length as `probs`. */
  quantiles: number[];
}

export interface RankItem {
  pcode: string;
  value: number;
  lo?: number | null;
  hi?: number | null;
  /** Items with the same group are drawn together (estimated copies of one former province). */
  group?: string | null;
}

export interface RankRangeResult {
  pcode: string;
  /** Rank of the forecast itself (1 = highest displayed rate; ties on the rounded value share the rank). */
  rank: number;
  /** 10th and 90th percentiles of the drawn ranks, widened to contain the rank: p10 <= rank <= p90. */
  p10: number;
  p90: number;
  /** Number of ranked units. */
  n: number;
}

export const DEFAULT_DRAWS = 1000;
export const DEFAULT_SEED = 20242025;
const RATE_MAX = 100;

/** Small seeded generator (mulberry32): same seed, same draws. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Piecewise linear quantile function through (probs[i], qs[i]), flat beyond the ends. */
export function quantileAt(probs: readonly number[], qs: readonly number[], u: number): number {
  const n = Math.min(probs.length, qs.length);
  if (n === 0) return 0;
  if (u <= probs[0]) return qs[0];
  if (u >= probs[n - 1]) return qs[n - 1];
  let i = 1;
  while (i < n - 1 && probs[i] < u) i++;
  const p0 = probs[i - 1];
  const p1 = probs[i];
  const t = p1 > p0 ? (u - p0) / (p1 - p0) : 0;
  return qs[i - 1] + t * (qs[i] - qs[i - 1]);
}

/**
 * Quantile function of one province from its 80 % interval: q_lo at 0.1, 0 at 0.5, q_hi at 0.9,
 * extended linearly to 0 and 1.
 */
export function fallbackQuantiles(value: number, lo: number, hi: number): ResidualQuantiles {
  const qLo = Math.log1p(Math.max(0, lo)) - Math.log1p(value);
  const qHi = Math.log1p(Math.max(0, hi)) - Math.log1p(value);
  const slopeLo = (0 - qLo) / 0.4;
  const slopeHi = (qHi - 0) / 0.4;
  return {
    probs: [0, 0.1, 0.5, 0.9, 1],
    quantiles: [qLo - 0.1 * slopeLo, qLo, 0, qHi, qHi + 0.1 * slopeHi],
  };
}

/** Competition ranks, highest first: rank = 1 + number of strictly greater values. */
export function competitionRanks(values: readonly number[]): number[] {
  const order = values.map((v, i) => [v, i] as const).sort((a, b) => b[0] - a[0]);
  const ranks = new Array<number>(values.length);
  for (let k = 0; k < order.length; k++) {
    ranks[order[k][1]] = k > 0 && order[k][0] === order[k - 1][0] ? ranks[order[k - 1][1]] : k + 1;
  }
  return ranks;
}

function percentile(sorted: readonly number[], p: number): number {
  if (!sorted.length) return NaN;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.round((sorted.length - 1) * p)));
  return sorted[idx];
}

const isUsable = (q: ResidualQuantiles | null | undefined): q is ResidualQuantiles =>
  !!q &&
  Array.isArray(q.probs) &&
  Array.isArray(q.quantiles) &&
  q.probs.length >= 2 &&
  q.probs.length === q.quantiles.length &&
  q.probs.every((p) => Number.isFinite(p)) &&
  q.quantiles.every((x) => Number.isFinite(x));

/**
 * Rank, p10 and p90 of each item over `n` seeded draws. `residuals` null: per item fallback from
 * lo and hi (an item without lo and hi is then drawn without error).
 */
export function rankRanges(
  items: readonly RankItem[],
  residuals: ResidualQuantiles | null,
  n: number = DEFAULT_DRAWS,
  seed: number = DEFAULT_SEED,
): Record<string, RankRangeResult> {
  const valid = items.filter((it) => Number.isFinite(it.value));
  const out: Record<string, RankRangeResult> = {};
  if (!valid.length) return out;

  // groups: one draw per group, stable order (first appearance)
  const groupOf = valid.map((it) => it.group ?? `#${it.pcode}`);
  const groups = [...new Set(groupOf)];
  const gIndex = new Map(groups.map((g, i) => [g, i]));
  const shared = isUsable(residuals) ? residuals : null;
  const own = valid.map((it) =>
    shared || it.lo == null || it.hi == null ? null : fallbackQuantiles(it.value, it.lo, it.hi),
  );

  // Rank of the forecast itself on the displayed value (round1), as the ranking list shows it.
  const point = competitionRanks(valid.map((it) => round1(it.value)));
  const drawn: number[][] = valid.map(() => []);
  const rand = mulberry32(seed);
  const draws = Math.max(1, Math.floor(n));
  const u = new Array<number>(groups.length);
  const sim = new Array<number>(valid.length);
  for (let d = 0; d < draws; d++) {
    for (let g = 0; g < groups.length; g++) u[g] = rand();
    for (let i = 0; i < valid.length; i++) {
      const ug = u[gIndex.get(groupOf[i])!];
      const q = shared ?? own[i];
      const r = q ? quantileAt(q.probs, q.quantiles, ug) : 0;
      sim[i] = Math.min(RATE_MAX, Math.max(0, Math.expm1(Math.log1p(valid[i].value) + r)));
    }
    const ranks = competitionRanks(sim);
    for (let i = 0; i < valid.length; i++) drawn[i].push(ranks[i]);
  }
  valid.forEach((it, i) => {
    const s = drawn[i].sort((a, b) => a - b);
    // The interval is widened to contain the rank of the forecast itself. Under independent draws
    // with a heavy left tail of residuals, the provinces at the ends of the ranking regress towards
    // the middle: on the 2024/25 forecast, the three lowest provinces (about 5 to 6 %) drew ranks
    // whose p90 stayed below their own rank (Kadiogo: rank 46, drawn 17 to 44). Centring the
    // residuals does not change it; the rank shown must lie inside its own interval.
    const p10 = percentile(s, 0.1);
    const p90 = percentile(s, 0.9);
    out[it.pcode] = { pcode: it.pcode, rank: point[i], p10: Math.min(p10, point[i]), p90: Math.max(p90, point[i]), n: valid.length };
  });
  return out;
}

/** Residual quantiles of a GET /model body, or null when absent or malformed. */
export function residualsFromModel(body: unknown): ResidualQuantiles | null {
  const res = (body as { residus?: { echelle?: string; probs?: unknown; quantiles?: unknown } | null })?.residus;
  if (!res || (res.echelle && res.echelle !== "log1p")) return null;
  const q = { probs: res.probs as number[], quantiles: res.quantiles as number[] };
  return isUsable(q) ? q : null;
}
