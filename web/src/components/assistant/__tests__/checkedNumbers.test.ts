import { describe, expect, it } from "vitest";
import { numbersChecked, parseInline } from "@/lib/agent";

describe("checked numbers", () => {
  it("marks the numbers found once the check came back, years left aside like the server", () => {
    const text = "En 2024/25, Loroum (27,9 %) devant Yatenga (14,0 %) ; 1 234 élèves en 2023.";
    expect(parseInline(text, ["14,0"]).some((n) => n.kind === "verified")).toBe(false);
    const inline = parseInline(text, ["14,0"], true);
    expect(inline.flatMap((n) => (n.kind === "verified" ? [n.text] : []))).toEqual(["27,9", "1 234"]);
    expect(inline.filter((n) => n.kind === "unverified")).toHaveLength(1);
  });

  it("marks numbers inside bold text too", () => {
    const inline = parseInline("Prévu **33,3 %** pour Séno", [], true);
    expect(inline[1]).toEqual({ kind: "bold", children: [{ kind: "verified", text: "33,3" }, { kind: "text", text: " %" }] });
  });

  it("trusts only a full check", () => {
    expect(numbersChecked({ status: "ok", unverified: [] })).toBe(true);
    expect(numbersChecked({ status: "unverified", unverified: ["14,0"] })).toBe(true);
    expect(numbersChecked({ status: "retry", unverified: ["1"] })).toBe(false);
    expect(numbersChecked({ status: "unverified", unverified: Array.from({ length: 20 }, (_, i) => String(i)) })).toBe(false);
    expect(numbersChecked(null)).toBe(false);
  });
});
