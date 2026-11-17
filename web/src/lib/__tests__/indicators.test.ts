import { describe, expect, it } from "vitest";
import { closestAtLevel, indicatorAtLevel, isForecastable } from "../indicators";
import type { Indicator } from "../types";

const ind = (id: string, levels: Indicator["levels"]): Indicator => ({
  id,
  label: id,
  unit: "%",
  levels,
  years: [2023],
  source: "test",
  higher_is_worse: true,
});
const abandon = ind("abandon_primaire", ["province", "region"]);
const tbs = ind("tbs_primaire", ["province", "commune"]);
const all = [abandon, tbs, ind("effectif_primaire", ["commune", "province"])];

describe("isForecastable", () => {
  it("covers the dropout rates outside the communes", () => {
    expect(isForecastable(abandon, "province")).toBe(true);
    expect(isForecastable(ind("abandon_primaire_filles", ["region"]), "region")).toBe(true);
    expect(isForecastable(abandon, "commune")).toBe(false);
    expect(isForecastable(tbs, "province")).toBe(false);
    expect(isForecastable(null, "province")).toBe(false);
  });
});

describe("indicatorAtLevel", () => {
  it("never swaps silently for another indicator", () => {
    expect(indicatorAtLevel(abandon, all, "commune")).toBeNull();
    expect(indicatorAtLevel(abandon, all, "province")).toBe(abandon);
    expect(indicatorAtLevel(null, all, "commune")).toBe(tbs);
  });

  it("keeps closestAtLevel as a suggestion", () => {
    expect(closestAtLevel(abandon, all, "commune")).not.toBeNull();
  });
});
