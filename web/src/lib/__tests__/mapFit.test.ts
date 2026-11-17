import { describe, expect, it } from "vitest";
import { fitCountry, scanRasterize, shapeFrom, type FitInput, type Rect } from "../mapFit";

// An L-shaped country, 200 x 100 px at z0 = 0: a full-height block on the right half and a
// low strip on the left half (its top left quarter is empty, like the north west of the country).
const L_SHAPE = shapeFrom(
  [
    [new Float64Array([100, 0, 200, 0, 200, 100, 100, 100])],
    [new Float64Array([0, 50, 100, 50, 100, 100, 0, 100])],
  ],
  0,
);

const base = (over: Partial<FitInput> = {}): FitInput => ({
  shape: L_SHAPE,
  width: 400,
  height: 200,
  margin: 0,
  gap: 0,
  hard: [],
  soft: [],
  softLoss: 0.2,
  minZoom: -4,
  maxZoom: 4,
  step: 0.1,
  rasterize: scanRasterize,
  ...over,
});

const size = (z: number) => ({ w: 200 * 2 ** z, h: 100 * 2 ** z });
const inside = (r: { x: number; y: number }, z: number, W: number, H: number, m: number) => {
  const { w, h } = size(z);
  return r.x >= m - 0.01 && r.y >= m - 0.01 && r.x + w <= W - m + 0.01 && r.y + h <= H - m + 0.01;
};

describe("fitCountry", () => {
  it("takes the largest zoom that fits the box with its margin, centred", () => {
    const r = fitCountry(base({ margin: 10 }));
    // (200 - 20) / 100 = 1.8 -> log2 = 0.847 -> 0.8 on the 0.1 grid.
    expect(r.zoom).toBeCloseTo(0.8, 6);
    expect(inside(r, r.zoom, 400, 200, 10)).toBe(true);
    const { w, h } = size(r.zoom);
    expect(r.x).toBeCloseTo((400 - w) / 2, 6);
    expect(r.y).toBeCloseTo((200 - h) / 2, 6);
    expect(r.clear).toBe(true);
  });

  it("keeps the scale when an obstacle sits in an empty corner of the shape", () => {
    // Top left obstacle over the empty quarter: the country moves, it does not shrink.
    const hard: Rect[] = [{ x0: 0, y0: 0, x1: 150, y1: 80 }];
    const free = fitCountry(base({ width: 300, height: 160 }));
    const r = fitCountry(base({ width: 300, height: 160, hard }));
    expect(r.zoom).toBeCloseTo(free.zoom, 6);
    expect(r.clear).toBe(true);
  });

  it("shrinks rather than let the shape pass under a hard obstacle", () => {
    // Bottom left obstacle: the low strip is there, at any shift.
    const hard: Rect[] = [{ x0: 0, y0: 100, x1: 120, y1: 160 }];
    const free = fitCountry(base({ width: 300, height: 160 }));
    const r = fitCountry(base({ width: 300, height: 160, hard, gap: 4 }));
    expect(r.zoom).toBeLessThan(free.zoom);
    expect(r.clear).toBe(true);
    // The obstacle grown by the gap (x < 124, y > 96) holds no covered cell of the shape at that
    // place (1 px of tolerance: a cell is covered as soon as the shape touches it).
    const g = scanRasterize(L_SHAPE, 2 ** r.zoom, 1);
    for (let row = 0; row < g.rows; row++)
      for (let col = 0; col < g.cols; col++) {
        if (!g.data[row * g.cols + col]) continue;
        expect(r.x + col >= 123 || r.y + row + 1 <= 97).toBe(true);
      }
  });

  it("avoids a soft obstacle only when it costs little zoom", () => {
    const W = 300;
    const H = 160;
    const free = fitCountry(base({ width: W, height: H }));
    // A huge soft obstacle would cost a lot: ignored.
    const big: Rect[] = [{ x0: 0, y0: 0, x1: 300, y1: 120 }];
    expect(fitCountry(base({ width: W, height: H, soft: big })).zoom).toBeCloseTo(free.zoom, 6);
    // A small one in a corner the shape can leave: avoided at the same scale.
    const small: Rect[] = [{ x0: 0, y0: 0, x1: 20, y1: 20 }];
    const r = fitCountry(base({ width: W, height: H, soft: small }));
    expect(r.zoom).toBeCloseTo(free.zoom, 6);
  });

  it("falls back to the plain fit when nothing clears a hard obstacle", () => {
    const hard: Rect[] = [{ x0: 0, y0: 0, x1: 400, y1: 200 }];
    const r = fitCountry(base({ hard, minZoom: 0 }));
    expect(r.clear).toBe(false);
    expect(inside(r, r.zoom, 400, 200, 0)).toBe(true);
  });

  it("gives up a little zoom rather than leave the country against one edge", () => {
    // A tall obstacle on the left: at the largest clear zoom the country is pushed to the right
    // edge. With `side`, a slightly smaller zoom leaves 24 px on each side.
    const W = 300;
    const H = 160;
    const hard: Rect[] = [{ x0: 0, y0: 0, x1: 40, y1: 160 }];
    const tight = fitCountry(base({ width: W, height: H, hard, margin: 6 }));
    const right = (r: { x: number; zoom: number }) => W - r.x - size(r.zoom).w;
    expect(Math.min(tight.x, right(tight))).toBeLessThan(24);
    const r = fitCountry(base({ width: W, height: H, hard, margin: 6, side: 24, sideLoss: 0.3 }));
    expect(r.zoom).toBeLessThan(tight.zoom);
    expect(r.zoom).toBeGreaterThanOrEqual(tight.zoom - 0.3 - 1e-6);
    expect(Math.min(r.x, right(r))).toBeGreaterThanOrEqual(23.5);
    expect(r.clear).toBe(true);
  });

  it("takes the side room as a lateral margin when a little zoom is not enough", () => {
    const W = 300;
    const H = 160;
    const hard: Rect[] = [{ x0: 0, y0: 0, x1: 40, y1: 160 }];
    const tight = fitCountry(base({ width: W, height: H, hard, margin: 6 }));
    const r = fitCountry(base({ width: W, height: H, hard, margin: 6, side: 60, sideLoss: 0.1 }));
    expect(r.zoom).toBeLessThan(tight.zoom - 0.1);
    expect(Math.min(r.x, W - r.x - size(r.zoom).w)).toBeGreaterThanOrEqual(59.5);
    expect(r.clear).toBe(true);
  });

  it("ignores obstacles outside the box", () => {
    const hard: Rect[] = [{ x0: 0, y0: 220, x1: 400, y1: 400 }];
    expect(fitCountry(base({ hard })).zoom).toBeCloseTo(fitCountry(base()).zoom, 6);
  });
});
