import { describe, expect, it } from "vitest";
import { classOf, colorFor, quantileClasses, RISK_LABELS, RISK_PALETTE, riskClasses, riskIndex, riskIndexOf, riskOfRow, round1 } from "../classify";
import { fmt } from "../format";

describe("riskClasses", () => {
  const c = riskClasses([1, 40]);

  it("puts the thresholds in the upper class, on the value shown with one decimal", () => {
    expect(classOf(4.94, c)).toBe(0);
    expect(classOf(4.99, c)).toBe(1); // shown 5,0 %
    expect(classOf(5, c)).toBe(1);
    expect(classOf(9.94, c)).toBe(1);
    expect(classOf(9.95, c)).toBe(2); // shown 10,0 %
    expect(classOf(9.99, c)).toBe(2);
    expect(classOf(10, c)).toBe(2);
    expect(classOf(19.99, c)).toBe(3);
    expect(classOf(20, c)).toBe(3);
    expect(classOf(100, c)).toBe(3);
  });

  it("colours with the four risk colours", () => {
    expect(colorFor(4.94, c)).toBe(RISK_PALETTE[0]);
    expect(colorFor(20, c)).toBe(RISK_PALETTE[3]);
    expect(colorFor(null, c)).toBeNull();
  });

  it("matches riskIndexOf", () => {
    for (const v of [0, 4.99, 5, 9.95, 10, 19.95, 20, 37.5]) expect(riskIndexOf(v)).toBe(classOf(v, c));
    expect(riskIndexOf(null)).toBe(-1);
  });

  it("gives the class of the rate printed by fmt", () => {
    const shown = (v: number) => Number(fmt(v, "%").replace(/\u00a0%$/, "").replace(",", "."));
    for (let k = 0; k <= 3000; k++) {
      const v = k / 100 + 0.005 * (k % 3);
      expect(riskIndexOf(v)).toBe(riskIndexOf(shown(v)));
    }
  });

  it("agrees with the API labels (api/main.py _risk, same table in tests/test_api.py)", () => {
    const api: [number, string][] = [
      [4.94, "faible"],
      [4.99, "modéré"],
      [9.94, "modéré"],
      [9.95, "élevé"],
      [19.95, "très élevé"],
    ];
    for (const [v, label] of api) expect(RISK_LABELS[riskIndexOf(v)]).toBe(label);
  });

  it("reads the API label first, the value otherwise", () => {
    expect(riskOfRow({ value: 9.95, risk_class: "élevé" })).toBe(riskIndex("élevé"));
    expect(riskOfRow({ value: 9.95, risk_class: null })).toBe(2);
    expect(riskOfRow({ value: null })).toBe(-1);
  });

  it("rounds like the display", () => {
    expect(round1(9.95)).toBe(10);
    expect(round1(4.949)).toBe(4.9);
    expect(round1(-1.25)).toBe(-1.3);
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
