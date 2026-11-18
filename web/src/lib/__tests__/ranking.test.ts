import { describe, expect, it } from "vitest";
import { joinNames, rankIndex, rankUnits, sharedEstimates } from "../ranking";
import type { Indicator, UnitProperties, ValueRow } from "../types";

const ind: Indicator = {
  id: "abandon_primaire",
  label: "Taux d'abandon",
  unit: "%",
  levels: ["province"],
  years: [2023],
  source: "test",
  higher_is_worse: true,
};
const units: UnitProperties[] = [
  { pcode: "BF01", name: "Alpha" },
  { pcode: "BF02", name: "Soum" },
  { pcode: "BF03", name: "Djelgodji" },
  { pcode: "BF04", name: "Delta" },
  { pcode: "BF05", name: "Sans valeur" },
];
const row = (pcode: string, value: number | null, est = false): ValueRow => ({
  pcode,
  year: 2023,
  value,
  lo: null,
  hi: null,
  kind: "observed",
  is_estimated: est,
});
const rows = new Map<string, ValueRow>([
  ["BF01", row("BF01", 30)],
  ["BF02", row("BF02", 24.68, true)],
  ["BF03", row("BF03", 24.68, true)],
  ["BF04", row("BF04", 10)],
  ["BF05", row("BF05", null)],
]);

describe("rankUnits", () => {
  const ranked = rankUnits(units, rows, ind);

  it("shares the rank of equal values and marks the tie", () => {
    expect(ranked.map((r) => [r.name, r.rank, r.tie])).toEqual([
      ["Alpha", 1, false],
      ["Djelgodji", 2, true],
      ["Soum", 2, true],
      ["Delta", 4, false],
    ]);
  });

  it("ranks on the displayed value: 27.25 and 27.3 both show 27,3 and share the rank", () => {
    const close = new Map<string, ValueRow>([
      ["BF01", row("BF01", 27.3)],
      ["BF02", row("BF02", 27.25)],
      ["BF03", row("BF03", 9.04)],
      ["BF04", row("BF04", 9.0)],
    ]);
    expect(rankUnits(units, close, ind).map((r) => [r.pcode, r.rank, r.tie])).toEqual([
      ["BF01", 1, true],
      ["BF02", 1, true],
      ["BF03", 3, true],
      ["BF04", 3, true],
    ]);
  });

  it("counts the ranked units as denominator", () => {
    expect(rankIndex(ranked).n).toBe(4);
    expect(units.length).toBe(5);
  });

  it("groups the estimated units with a common value", () => {
    expect(sharedEstimates(ranked)).toEqual([{ pcodes: ["BF03", "BF02"], names: ["Djelgodji", "Soum"] }]);
    expect(joinNames(["Djelgodji", "Soum"])).toBe("Djelgodji et Soum");
    expect(joinNames(["A", "B", "C"])).toBe("A, B et C");
  });
});

describe("flagged values", () => {
  it("go after the ranked units, without a rank, when flaggedLast is asked", () => {
    const flagged = new Map<string, ValueRow>([
      ["BF01", { ...row("BF01", 100), note: "Valeur exceptionnelle" }],
      ["BF02", row("BF02", 20)],
      ["BF03", row("BF03", 10)],
    ]);
    const r = rankUnits(units, flagged, ind, { flaggedLast: true });
    expect(r.map((x) => [x.pcode, x.rank, !!x.unranked])).toEqual([
      ["BF02", 1, false],
      ["BF03", 2, false],
      ["BF01", 0, true],
    ]);
    expect(rankIndex(r).n).toBe(2);
    expect(rankUnits(units, flagged, ind)[0].pcode).toBe("BF01");
  });
});
