import { describe, expect, it } from "vitest";
import type { ScreenTable } from "../screen";
import { expectedDropouts, median, quadrantOf, targetSim } from "../volume";

const t: ScreenTable = {
  BF0001: {
    abandon_primaire: { "2023": { v: 10 }, "2024": { v: 20, kind: "forecast" } },
    effectif_primaire: { "2022": { v: 5000 }, "2023": { v: 4000 } },
    pop_5_14: { "2024": { v: 90000 } },
  },
  BF0002: {
    abandon_primaire: { "2024": { v: 10, kind: "forecast", est: true } },
    pop_5_14: { "2023": { v: 1000 }, "2024": { v: 3000 } },
  },
  BF0003: {
    abandon_primaire: { "2024": { v: 5, kind: "forecast" } },
    effectif_primaire: { "2023": { v: 100000 } },
  },
  BF0004: { abandon_primaire: { "2023": { v: 8 } }, effectif_primaire: { "2023": { v: 100 } } },
};

describe("volume", () => {
  it("rate x enrolment of the latest year, with the year returned", () => {
    const r1 = expectedDropouts(t, 2024).find((r) => r.pcode === "BF0001")!;
    expect(r1).toMatchObject({ base: "effectif", baseYear: 2023, baseValue: 4000, estime: false, volume: 800 });
  });

  it("falls back to pop_5_14 converted into an expected enrolment, and marks the volume estimated", () => {
    const r2 = expectedDropouts(t, 2024).find((r) => r.pcode === "BF0002")!;
    // Ratio enrolment / population of the provinces that have both: BF0001, 4000 / 90000.
    expect(r2).toMatchObject({ base: "pop_5_14", baseYear: 2024, estime: true, tauxEstime: true });
    expect(r2.ratio).toBeCloseTo(4000 / 90000);
    expect(r2.volume).toBeCloseTo(0.1 * 3000 * (4000 / 90000));
  });

  it("treats an enrolment more than a year older than the latest observed year as absent", () => {
    // Like Yagha: enrolment of 2020/21 only, forecast 2024/25 (latest observed 2023/24).
    const old: ScreenTable = {
      ...t,
      BF0005: {
        abandon_primaire: { "2023": { v: 30 }, "2024": { v: 37.5, kind: "forecast" } },
        effectif_primaire: { "2019": { v: 5935 }, "2020": { v: 2373 } },
        pop_5_14: { "2024": { v: 54124 } },
      },
    };
    const r = expectedDropouts(old, 2024).find((x) => x.pcode === "BF0005")!;
    expect(r).toMatchObject({ base: "pop_5_14", estime: true, effectifAncien: 2020, baseValue: 54124 });
    expect(r.ratio).toBeCloseTo(4000 / 90000); // the old enrolment does not enter the ratio either
    expect(r.volume).toBeCloseTo(0.375 * 54124 * (4000 / 90000));
    // An enrolment of 2022/23 (one year before 2023/24) is still a base.
    const r1 = expectedDropouts({ BF0001: { ...t.BF0001, effectif_primaire: { "2022": { v: 5000 } } } }, 2024)[0];
    expect(r1).toMatchObject({ base: "effectif", baseYear: 2022, estime: false });
  });

  it("leaves out provinces without forecast", () => {
    expect(expectedDropouts(t, 2024).map((r) => r.pcode)).toEqual(["BF0001", "BF0002", "BF0003"]);
  });

  it("quadrants and median", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
    expect(quadrantOf({ taux: 12, volume: 900 }, 10, 500)).toBe("urgence");
    expect(quadrantOf({ taux: 12, volume: 100 }, 10, 500)).toBe("poche");
    expect(quadrantOf({ taux: 4, volume: 900 }, 10, 500)).toBe("masse");
    expect(quadrantOf({ taux: 4, volume: 100 }, 10, 500)).toBe("veille");
  });

  it("target simulator: top k by rate against top k by volume", () => {
    const rows = expectedDropouts(t, 2024);
    const s = targetSim(rows, 1);
    expect(s.byRate).toEqual(["BF0001"]);
    expect(s.byVolume).toEqual(["BF0003"]);
    expect(s.both).toEqual([]);
    const v2 = 0.1 * 3000 * (4000 / 90000);
    expect(s.total).toBeCloseTo(800 + v2 + 5000);
    expect(s.shareVolume).toBeCloseTo(5000 / (5800 + v2));
    expect(targetSim(rows, 3).both).toEqual(["BF0001", "BF0002", "BF0003"]);
  });
});
