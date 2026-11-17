import { describe, expect, it } from "vitest";
import { classOf, colorFor, quantileClasses, RISK_PALETTE, riskClasses, riskIndexOf } from "../classify";

describe("riskClasses", () => {
  const c = riskClasses([1, 40]);

  it("puts the thresholds in the upper class", () => {
    expect(classOf(4.99, c)).toBe(0);
    expect(classOf(5, c)).toBe(1);
    expect(classOf(9.99, c)).toBe(1);
    expect(classOf(10, c)).toBe(2);
    expect(classOf(19.99, c)).toBe(2);
    expect(classOf(20, c)).toBe(3);
    expect(classOf(100, c)).toBe(3);
  });

  it("colours with the four risk colours", () => {
    expect(colorFor(4.99, c)).toBe(RISK_PALETTE[0]);
    expect(colorFor(20, c)).toBe(RISK_PALETTE[3]);
    expect(colorFor(null, c)).toBeNull();
  });

  it("matches riskIndexOf", () => {
    for (const v of [0, 4.99, 5, 10, 20, 37.5]) expect(riskIndexOf(v)).toBe(classOf(v, c));
    expect(riskIndexOf(null)).toBe(-1);
  });
});

describe("quantileClasses", () => {
  it("keeps the upper bound in the lower class", () => {
    const c = quantileClasses([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])!;
    expect(c.kind).toBe("quantile");
    expect(classOf(c.breaks[0], c)).toBe(0);
    expect(classOf(c.max, c)).toBe(4);
  });

  it("returns null without values", () => {
    expect(quantileClasses([])).toBeNull();
  });
});
