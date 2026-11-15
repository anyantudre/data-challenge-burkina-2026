// Mini-maps of the year strip: GeoJSON geometry projected to SVG paths, without any dependency.
// Equirectangular projection corrected by cos(mid latitude), then a light Douglas-Peucker
// simplification tuned for thumbnails about 100 px wide. Memoized per geometry object
// (Atlas caches one geometry object per level, so this is one computation per level).
import type { Position } from "geojson";
import type { GeoLevel } from "./types";

export interface MiniUnit {
  pcode: string;
  d: string;
}

export interface MiniMap {
  /** SVG viewBox, "0 0 W H" with W = 1000. */
  viewBox: string;
  width: number;
  height: number;
  units: MiniUnit[];
}

const W = 1000;
/** Tolerance in viewBox units: 3 units is about 0.3 px on a 100 px wide thumbnail. Small units
 * (communes) are a few pixels wide there, so they take a coarser tolerance. */
const TOLERANCE = 3;
const TOLERANCE_MANY = 7;
/** Rings smaller than this (both sides, viewBox units) vanish at thumbnail size. */
const MIN_RING = 6;

const cache = new WeakMap<GeoLevel, MiniMap>();

function polygonsOf(g: GeoLevel["features"][number]["geometry"]): Position[][][] {
  if (!g) return [];
  if (g.type === "Polygon") return [g.coordinates];
  if (g.type === "MultiPolygon") return g.coordinates;
  return [];
}

/** Iterative Douglas-Peucker on flat [x0, y0, x1, y1, ...] coordinates; keeps both ends. */
function simplify(xs: number[], ys: number[], tol: number): number[] {
  const n = xs.length;
  if (n <= 4) return xs.map((_, i) => i);
  const keep = new Uint8Array(n);
  keep[0] = 1;
  keep[n - 1] = 1;
  const stack: [number, number][] = [[0, n - 1]];
  const tol2 = tol * tol;
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const ax = xs[a];
    const ay = ys[a];
    const dx = xs[b] - ax;
    const dy = ys[b] - ay;
    const len2 = dx * dx + dy * dy;
    let best = -1;
    let bestD = tol2;
    for (let i = a + 1; i < b; i++) {
      let px = xs[i] - ax;
      let py = ys[i] - ay;
      if (len2 > 0) {
        const t = Math.max(0, Math.min(1, (px * dx + py * dy) / len2));
        px -= t * dx;
        py -= t * dy;
      }
      const d2 = px * px + py * py;
      if (d2 > bestD) {
        bestD = d2;
        best = i;
      }
    }
    if (best > 0) {
      keep[best] = 1;
      stack.push([a, best], [best, b]);
    }
  }
  const out: number[] = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(i);
  return out;
}

export function miniMap(geo: GeoLevel): MiniMap {
  const hit = cache.get(geo);
  if (hit) return hit;

  // bounding box in degrees
  let minLon = Infinity;
  let maxLon = -Infinity;
  let minLat = Infinity;
  let maxLat = -Infinity;
  for (const f of geo.features) {
    for (const poly of polygonsOf(f.geometry)) {
      for (const [lon, lat] of poly[0] ?? []) {
        if (lon < minLon) minLon = lon;
        if (lon > maxLon) maxLon = lon;
        if (lat < minLat) minLat = lat;
        if (lat > maxLat) maxLat = lat;
      }
    }
  }
  if (!Number.isFinite(minLon)) {
    const empty = { viewBox: `0 0 ${W} ${W}`, width: W, height: W, units: [] };
    cache.set(geo, empty);
    return empty;
  }
  const k = Math.cos((((minLat + maxLat) / 2) * Math.PI) / 180);
  const scale = W / ((maxLon - minLon) * k);
  const height = Math.ceil((maxLat - minLat) * scale);

  const units: MiniUnit[] = [];
  for (const f of geo.features) {
    let d = "";
    for (const poly of polygonsOf(f.geometry)) {
      for (const ring of poly) {
        const xs: number[] = [];
        const ys: number[] = [];
        let x0 = Infinity;
        let x1 = -Infinity;
        let y0 = Infinity;
        let y1 = -Infinity;
        for (const [lon, lat] of ring) {
          const x = (lon - minLon) * k * scale;
          const y = (maxLat - lat) * scale;
          xs.push(x);
          ys.push(y);
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
        if (x1 - x0 < MIN_RING && y1 - y0 < MIN_RING) continue;
        const idx = simplify(xs, ys, geo.features.length > 100 ? TOLERANCE_MANY : TOLERANCE);
        if (idx.length < 3) continue;
        d += "M" + idx.map((i) => `${Math.round(xs[i])} ${Math.round(ys[i])}`).join("L") + "Z";
      }
    }
    if (d) units.push({ pcode: f.properties.pcode, d });
  }

  const out = { viewBox: `0 0 ${W} ${height}`, width: W, height, units };
  cache.set(geo, out);
  return out;
}
