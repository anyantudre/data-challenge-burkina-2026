import { describe, expect, it } from "vitest";
import type { Indicator, UnitProperties, ValueRow } from "@/lib/types";
import { observedRank } from "../ficheRank";

const IND = { id: "abandon_primaire", higher_is_worse: true } as Indicator;

const row = (pcode: string, value: number, note: string | null = null, year = 2023): ValueRow => ({
  pcode,
  year,
  value,
  lo: null,
  hi: null,
  kind: "observed",
  note,
});

// 47 units: P01 is the highest, P47 is clipped to 0 (flagged), the others decrease.
const units: UnitProperties[] = Array.from({ length: 47 }, (_, i) => ({ pcode: `P${String(i + 1).padStart(2, "0")}`, name: `U${i + 1}` }));
const rows: ValueRow[] = units.map((u, i) => (i === 46 ? row(u.pcode, 0, "Taux publié à 0") : row(u.pcode, 50 - i)));

describe("observedRank", () => {
  it("ranks among the 46 units without a note, like the atlas", () => {
    const r = observedRank(units, rows, 2023, "P01", IND)!;
    expect(r.rank).toBe(1);
    expect(r.n).toBe(46);
    expect(r.flagged).toBe(1);
  });

  it("leaves a flagged unit unranked, never with a rank", () => {
    const r = observedRank(units, rows, 2023, "P47", IND)!;
    expect(r.rank).toBeNull();
    expect(r.n).toBe(46);
  });

  it("takes the median over the ranked values only", () => {
    // 46 values 50 down to 5: median (28 + 27) / 2
    expect(observedRank(units, rows, 2023, "P02", IND)!.median).toBe(27.5);
  });

  it("returns null without a value for the year", () => {
    expect(observedRank(units, rows, 2022, "P01", IND)).toBeNull();
  });
});
