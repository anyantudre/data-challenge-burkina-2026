// Fit of the country in the map box: the largest zoom at which the whole country stays inside the
// box with a margin and clear of the controls laid over the map (legend, zoom buttons), with the
// country as close to the centre as those allow. Pure: the shape comes projected in pixels at a
// reference zoom (Web Mercator, so one zoom level doubles every distance), the result is a zoom
// and the place of the country's top left corner in the box.

export interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Units (features) as rings of x, y pairs, in pixels at zoom `z0`. */
export interface FitShape {
  z0: number;
  polys: Float64Array[][];
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** Occupancy grid: 1 where the shape covers the cell, cells of `cell` pixels. */
export interface Grid {
  cols: number;
  rows: number;
  cell: number;
  data: Uint8Array;
}

/** Draws the shape at `scale` (pixels per pixel at z0), its top left corner at the origin. */
export type Rasterize = (shape: FitShape, scale: number, cell: number) => Grid;

export interface FitInput {
  shape: FitShape;
  width: number;
  height: number;
  /** Space kept between the country and the edges of the box. */
  margin: number;
  /** Space kept between the country and an obstacle. */
  gap: number;
  /** Never covered (legend). In box pixels. */
  hard: Rect[];
  /** Avoided when it costs at most `softLoss` of zoom (zoom buttons). */
  soft: Rect[];
  softLoss: number;
  /**
   * Space wanted on the left and on the right of the country: when an obstacle pushes it against
   * one edge, up to `sideLoss` of zoom is given up for it (the first zoom from the top that leaves
   * `side` pixels on both sides). None by default.
   */
  side?: number;
  sideLoss?: number;
  /** Left and right margin when larger than `margin` (set by the fit itself, see balance). */
  marginX?: number;
  minZoom: number;
  maxZoom: number;
  /** Zoom snap: candidate zooms are multiples of it. */
  step: number;
  rasterize: Rasterize;
  /** Cell of the occupancy grid, in pixels. */
  cell?: number;
}

export interface FitResult {
  zoom: number;
  /** Top left corner of the country's bounding box, in box pixels. */
  x: number;
  y: number;
  /** False when no zoom keeps the country clear of the hard obstacles (centred fit, overlap). */
  clear: boolean;
}

export function shapeFrom(polys: Float64Array[][], z0: number): FitShape {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const rings of polys)
    for (const r of rings)
      for (let i = 0; i < r.length; i += 2) {
        if (r[i] < minX) minX = r[i];
        if (r[i] > maxX) maxX = r[i];
        if (r[i + 1] < minY) minY = r[i + 1];
        if (r[i + 1] > maxY) maxY = r[i + 1];
      }
  return { z0, polys, minX, minY, maxX, maxY };
}

/** Scanline fill, even-odd per unit (no canvas: tests, and browsers without one). */
export const scanRasterize: Rasterize = (shape, scale, cell) => {
  const s = scale / cell;
  const cols = Math.ceil((shape.maxX - shape.minX) * s) + 1;
  const rows = Math.ceil((shape.maxY - shape.minY) * s) + 1;
  const data = new Uint8Array(cols * rows);
  for (const rings of shape.polys) {
    for (let row = 0; row < rows; row++) {
      // Two sample lines per row (top and bottom of the cell): a thin part is not missed.
      for (const fy of [0.05, 0.95]) {
        const y = row + fy;
        const xs: number[] = [];
        for (const r of rings) {
          const n = r.length / 2;
          for (let i = 0, j = n - 1; i < n; j = i++) {
            const xi = (r[2 * i] - shape.minX) * s;
            const yi = (r[2 * i + 1] - shape.minY) * s;
            const xj = (r[2 * j] - shape.minX) * s;
            const yj = (r[2 * j + 1] - shape.minY) * s;
            if (yi > y !== yj > y) xs.push(xi + ((y - yi) * (xj - xi)) / (yj - yi));
          }
        }
        xs.sort((a, b) => a - b);
        for (let k = 0; k + 1 < xs.length; k += 2) {
          const c0 = Math.max(0, Math.floor(xs[k]));
          const c1 = Math.min(cols - 1, Math.floor(xs[k + 1]));
          for (let c = c0; c <= c1; c++) data[row * cols + c] = 1;
        }
      }
    }
  }
  return { cols, rows, cell, data };
};

/** Summed-area table of a grid: the count of covered cells in any rectangle in four reads. */
function integral(g: Grid): Int32Array {
  const w = g.cols + 1;
  const sat = new Int32Array(w * (g.rows + 1));
  for (let r = 0; r < g.rows; r++) {
    let line = 0;
    for (let c = 0; c < g.cols; c++) {
      line += g.data[r * g.cols + c];
      sat[(r + 1) * w + c + 1] = sat[r * w + c + 1] + line;
    }
  }
  return sat;
}

interface Placed {
  w: number;
  h: number;
  grid: Grid;
  sat: Int32Array;
}

function covers(p: Placed, r: Rect): boolean {
  const { cols, rows, cell } = p.grid;
  const c0 = Math.max(0, Math.floor(r.x0 / cell));
  const c1 = Math.min(cols, Math.ceil(r.x1 / cell));
  const r0 = Math.max(0, Math.floor(r.y0 / cell));
  const r1 = Math.min(rows, Math.ceil(r.y1 / cell));
  if (c0 >= c1 || r0 >= r1) return false;
  const w = cols + 1;
  return p.sat[r1 * w + c1] - p.sat[r0 * w + c1] - p.sat[r1 * w + c0] + p.sat[r0 * w + c0] > 0;
}

/** Best place of the country at zoom z clear of `obstacles`, or null. */
function placeAt(input: FitInput, z: number, obstacles: Rect[], cache: Map<number, Placed>): FitResult | null {
  const { shape, width: W, height: H, margin: m, gap } = input;
  const k = 2 ** (z - shape.z0);
  const w = (shape.maxX - shape.minX) * k;
  const h = (shape.maxY - shape.minY) * k;
  const mx = Math.max(m, input.marginX ?? 0);
  const xLo = mx;
  const xHi = W - mx - w;
  const yLo = m;
  const yHi = H - m - h;
  if (xHi < xLo - 0.5 || yHi < yLo - 0.5) return null;
  const xc = Math.min(Math.max((W - w) / 2, xLo), Math.max(xLo, xHi));
  const yc = Math.min(Math.max((H - h) / 2, yLo), Math.max(yLo, yHi));
  if (!obstacles.length) return { zoom: z, x: xc, y: yc, clear: true };
  let p = cache.get(z);
  if (!p) {
    const grid = input.rasterize(shape, k, input.cell ?? 2);
    p = { w, h, grid, sat: integral(grid) };
    cache.set(z, p);
  }
  const grow = obstacles.map((r) => ({ x0: r.x0 - gap, y0: r.y0 - gap, x1: r.x1 + gap, y1: r.y1 + gap }));
  const xs = steps(xLo, Math.max(xLo, xHi), xc);
  const ys = steps(yLo, Math.max(yLo, yHi), yc);
  let best: FitResult | null = null;
  let bestCost = Infinity;
  for (const y of ys)
    for (const x of xs) {
      const cost = (x - xc) ** 2 + (y - yc) ** 2;
      if (cost >= bestCost) continue;
      const hit = grow.some((r) => covers(p, { x0: r.x0 - x, y0: r.y0 - y, x1: r.x1 - x, y1: r.y1 - y }));
      if (!hit) {
        best = { zoom: z, x, y, clear: true };
        bestCost = cost;
      }
    }
  return best;
}

/** Positions from lo to hi every 2 px, the preferred one included. */
function steps(lo: number, hi: number, pref: number): number[] {
  const out = [pref];
  for (let v = lo; v <= hi + 1e-6; v += 2) out.push(v);
  return out;
}

const snap = (z: number, step: number) => Math.round(z / step) * step;

/** Highest candidate zoom in [lo, hi] at which `ok` holds, assuming it holds below a threshold. */
function highest(lo: number, hi: number, step: number, ok: (z: number) => FitResult | null): FitResult | null {
  let a = Math.round(lo / step);
  let b = Math.round(hi / step);
  const top = ok(snap(b * step, step));
  if (top) return top;
  let found: FitResult | null = null;
  // Invariant: b fails; search the highest a <= z < b that works.
  while (a < b) {
    const mid = Math.floor((a + b) / 2);
    const r = ok(snap(mid * step, step));
    if (r) {
      found = r;
      a = mid + 1;
    } else b = mid;
  }
  return found;
}

export function fitCountry(input: FitInput): FitResult {
  const { shape, width: W, height: H, margin: m, step } = input;
  const cw = shape.maxX - shape.minX;
  const ch = shape.maxY - shape.minY;
  // Largest zoom without obstacles: the bounding box inside the box less the margins.
  const free = shape.z0 + Math.log2(Math.max(1e-6, Math.min((W - 2 * m) / cw, (H - 2 * m) / ch)));
  const zTop = Math.min(input.maxZoom, Math.floor(free / step + 1e-9) * step);
  const zMin = Math.min(input.minZoom, zTop);
  const cache = new Map<number, Placed>();
  const inBox = (r: Rect) => r.x1 > 0 && r.y1 > 0 && r.x0 < W && r.y0 < H && r.x1 > r.x0 && r.y1 > r.y0;
  const hard = input.hard.filter(inBox);
  const soft = input.soft.filter(inBox);
  const plain = placeAt(input, zTop, [], cache) ?? { zoom: zTop, x: (W - cw * 2 ** (zTop - shape.z0)) / 2, y: m, clear: true };
  const withHard = hard.length ? highest(zMin, zTop, step, (z) => placeAt(input, z, hard, cache)) : plain;
  if (!withHard) return { ...plain, clear: false };
  if (!soft.length) return balance(input, withHard, hard, hard, zMin, cache);
  const lo = Math.max(zMin, withHard.zoom - input.softLoss);
  const withSoft = highest(lo, withHard.zoom, step, (z) => placeAt(input, z, [...hard, ...soft], cache));
  return withSoft
    ? balance(input, withSoft, [...hard, ...soft], hard, zMin, cache)
    : balance(input, withHard, hard, hard, zMin, cache);
}

/**
 * The fit with `side` pixels left and right of the country: the first zoom within `sideLoss` of the
 * best one that leaves them, else the largest zoom with `side` as the lateral margin. The country is
 * never left against one edge because the legend sits near the other one.
 */
function balance(input: FitInput, res: FitResult, obstacles: Rect[], hard: Rect[], zMin: number, cache: Map<number, Placed>): FitResult {
  const { shape, width: W, step } = input;
  const side = input.side ?? 0;
  const loss = input.sideLoss ?? 0;
  const cw = shape.maxX - shape.minX;
  const room = (r: FitResult) => Math.min(r.x, W - r.x - cw * 2 ** (r.zoom - shape.z0));
  if (side <= 0 || loss <= 0 || room(res) >= side - 0.5) return res;
  const n = Math.round(loss / step);
  for (let i = 1; i <= n; i++) {
    const z = snap(res.zoom - i * step, step);
    if (z < zMin - 1e-9) break;
    const r = placeAt(input, z, obstacles, cache);
    if (r && room(r) >= side - 0.5) return r;
  }
  const wide = { ...input, marginX: side };
  return highest(zMin, res.zoom, step, (z) => placeAt(wide, z, hard, cache)) ?? res;
}
