import { describe, expect, it } from "vitest";
import { fold, matchVia, searchUnits } from "../../components/UnitSearch";
import { fmt } from "../format";

const units = [
  { pcode: "BF6201", name: "Balé", adm1_name: "Bankui" },
  { pcode: "BF6403", name: "Yagha", adm1_name: "Liptako" },
  { pcode: "BF5901", name: "Djelgodji", adm1_name: "Djôrô" },
  { pcode: "BF5902", name: "Karo-Peli", adm1_name: "Djôrô" },
];

describe("searchUnits", () => {
  it("ignores accents and case", () => {
    expect(fold("Balé")).toBe("bale");
    expect(searchUnits(units, "BALE").map((u) => u.pcode)).toEqual(["BF6201"]);
  });

  it("puts names starting with the query first, then words, then parents", () => {
    expect(searchUnits(units, "peli").map((u) => u.pcode)).toEqual(["BF5902"]);
    expect(searchUnits(units, "djoro").map((u) => u.pcode)).toEqual(["BF5901", "BF5902"]);
    expect(searchUnits(units, "")).toEqual([]);
  });
});

describe("fmt", () => {
  it("writes rates with one decimal and a no-break space", () => {
    expect(fmt(13, "%")).toBe("13,0\u00a0%");
    expect(fmt(37.48, "%")).toBe("37,5\u00a0%");
    expect(fmt(null, "%")).toBe("n.d.");
  });
});

describe("search aliases", () => {
  const regions = [
    { pcode: "BF54", name: "Yaadga", former: "Nord", communes: ["Ouahigouya"] },
    { pcode: "BF49", name: "Koulsé", former: "Centre-Nord", communes: ["Kaya"] },
    { pcode: "BF13", name: "Kadiogo", former: "Centre", communes: ["Ouagadougou", "Komsilga"] },
  ];
  it("finds a 2025 region by its former name, the exact former name first", () => {
    expect(searchUnits(regions, "nord").map((u) => u.pcode)).toEqual(["BF54", "BF49"]);
    expect(matchVia(regions[0], "nord")).toEqual({ kind: "former", text: "Nord" });
  });
  it("finds the unit of a commune (the capital)", () => {
    expect(searchUnits(regions, "ouaga").map((u) => u.pcode)).toEqual(["BF13"]);
    expect(matchVia(regions[2], "ouaga")).toEqual({ kind: "commune", text: "Ouagadougou" });
    expect(matchVia(regions[2], "kadi")).toBeNull();
  });
});
