import { describe, expect, it } from "vitest";
import {
  competitionRanks,
  fallbackQuantiles,
  quantileAt,
  rankRanges,
  residualsFromModel,
  type RankItem,
} from "../uncertainty";

const RES = {
  probs: [0, 0.1, 0.5, 0.9, 1],
  quantiles: [-2, -1.37, 0.07, 1.02, 2.8],
};

const items: RankItem[] = [
  { pcode: "BF0001", value: 37.5 },
  { pcode: "BF0002", value: 27.9 },
  { pcode: "BF0003", value: 27.2, group: "old-A" },
  { pcode: "BF0004", value: 27.2, group: "old-A" },
  { pcode: "BF0005", value: 9.5 },
  { pcode: "BF0006", value: 6.1 },
  { pcode: "BF0007", value: 5.0 },
];

describe("uncertainty", () => {
  it("competition ranks share ties", () => {
    expect(competitionRanks([5, 9, 9, 1])).toEqual([3, 1, 1, 4]);
  });

  it("quantile function interpolates linearly and is flat beyond the ends", () => {
    expect(quantileAt(RES.probs, RES.quantiles, 0.1)).toBeCloseTo(-1.37);
    expect(quantileAt(RES.probs, RES.quantiles, 0.3)).toBeCloseTo((-1.37 + 0.07) / 2);
    expect(quantileAt([0.1, 0.9], [-1, 1], 0)).toBe(-1);
  });

  it("ranks the forecast itself on the displayed value", () => {
    const r = rankRanges(
      [
        { pcode: "A", value: 27.3 },
        { pcode: "B", value: 27.25 },
        { pcode: "C", value: 9.5 },
      ],
      RES,
      200,
      3,
    );
    expect([r.A.rank, r.B.rank, r.C.rank]).toEqual([1, 1, 3]);
    expect(r.B.p10).toBeLessThanOrEqual(1);
  });

  it("same seed, same ranges", () => {
    expect(rankRanges(items, RES, 1000, 7)).toEqual(rankRanges(items, RES, 1000, 7));
  });

  it("ranks lie in [1, n] with p10 <= p90", () => {
    for (const x of Object.values(rankRanges(items, RES))) {
      expect(x.p10).toBeGreaterThanOrEqual(1);
      expect(x.p90).toBeLessThanOrEqual(items.length);
      expect(x.p10).toBeLessThanOrEqual(x.p90);
    }
  });

  it("a province whose interval dominates every other one has p10 <= its rank", () => {
    const dom: RankItem[] = [
      { pcode: "BF0100", value: 60, lo: 50, hi: 70 },
      { pcode: "BF0101", value: 10, lo: 5, hi: 20 },
      { pcode: "BF0102", value: 8, lo: 4, hi: 16 },
    ];
    const r = rankRanges(dom, null);
    expect(r.BF0100.rank).toBe(1);
    expect(r.BF0100.p10).toBeLessThanOrEqual(r.BF0100.rank);
    expect(r.BF0100.p90).toBe(1);
  });

  it("estimated duplicates are drawn together and share their rank", () => {
    const r = rankRanges(items, RES);
    expect(r.BF0003.rank).toBe(r.BF0004.rank);
    expect(r.BF0003.p10).toBe(r.BF0004.p10);
    expect(r.BF0003.p90).toBe(r.BF0004.p90);
  });

  it("every rank lies inside its own interval, the ends of a long ranking included", () => {
    // 47 provinces, a dense cluster of low rates (as in 2024/25) and residuals with a heavy left
    // tail: without the widening, the lowest provinces drew p90 below their own rank (46, 17 to 44).
    const heavy = {
      probs: [0, 0.05, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 0.95, 1],
      quantiles: [-4, -2.1, -1.4, -0.4, -0.16, -0.02, 0.07, 0.18, 0.33, 0.52, 1.02, 1.44, 2.8],
    };
    const many: RankItem[] = Array.from({ length: 47 }, (_, i) => ({ pcode: `BF${String(1000 + i)}`, value: 5 + i * i * 0.016 }));
    for (const x of Object.values(rankRanges(many, heavy))) {
      expect(x.p10).toBeLessThanOrEqual(x.rank);
      expect(x.rank).toBeLessThanOrEqual(x.p90);
    }
  });

  it("fallback quantiles come from lo and hi", () => {
    const q = fallbackQuantiles(10, 2, 30);
    expect(quantileAt(q.probs, q.quantiles, 0.1)).toBeCloseTo(Math.log1p(2) - Math.log1p(10));
    expect(quantileAt(q.probs, q.quantiles, 0.5)).toBe(0);
    expect(quantileAt(q.probs, q.quantiles, 0.9)).toBeCloseTo(Math.log1p(30) - Math.log1p(10));
  });

  it("reads residual quantiles from a /model body", () => {
    expect(residualsFromModel({ residus: { echelle: "log1p", ...RES } })).toEqual(RES);
    expect(residualsFromModel({ residus: null })).toBeNull();
    expect(residualsFromModel({})).toBeNull();
  });
});
