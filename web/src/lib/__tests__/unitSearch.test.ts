import { describe, expect, it } from "vitest";
import { fold, searchUnits } from "../../components/UnitSearch";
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
