import { describe, expect, it } from "vitest";
import { coveredBottom, fitPadding, revealDelta, sheetCover, sheetRestTop, sheetShown, translateYOf } from "../sheet";

const SIZES = { peek: 108, midMin: 380, highGap: 48 };

describe("sheetShown", () => {
  it("shows the peek, half the sheet or all of it but the high gap", () => {
    expect(sheetShown("basse", 840, SIZES)).toBe(108);
    expect(sheetShown("moitie", 840, SIZES)).toBe(420);
    expect(sheetShown("haute", 740, SIZES)).toBe(692);
  });
  it("shows at least midMin at mid height on a short screen, never more than at high height", () => {
    // 360x640 phone: sheet 640 - 56 - 48.
    expect(sheetShown("moitie", 536, SIZES)).toBe(380);
    // Landscape 844x390: mid and high heights are the same.
    expect(sheetShown("moitie", 286, SIZES)).toBe(238);
    expect(sheetShown("haute", 286, SIZES)).toBe(238);
  });
  it("treats an unknown state as the low one and never shows more than the sheet", () => {
    expect(sheetShown(undefined, 740, SIZES)).toBe(108);
    expect(sheetShown("basse", 80, SIZES)).toBe(80);
  });
});

describe("coveredBottom", () => {
  it("is the part of the box below the sheet's top edge", () => {
    expect(coveredBottom(280, 788, 418)).toBe(370);
  });
  it("is zero when the sheet starts below the box", () => {
    expect(coveredBottom(100, 500, 680)).toBe(0);
  });
  it("is the whole box when the sheet starts above it", () => {
    expect(coveredBottom(300, 500, 120)).toBe(200);
  });
});

describe("fitPadding", () => {
  it("adds the hidden part to the base padding", () => {
    expect(fitPadding(500, 64, 24, 200, 96)).toEqual({ top: 64, bottom: 224 });
  });
  it("keeps the paddings without a sheet (wide screens)", () => {
    expect(fitPadding(500, 64, 24, 0, 96)).toEqual({ top: 64, bottom: 24 });
  });
  it("gives way at the top first, so the framing stays out of the sheet", () => {
    // 281 px map, 151 hidden: 64 + 175 would leave 42 px; the top padding shrinks to 58.
    const p = fitPadding(281, 64, 24, 151, 48);
    expect(p.bottom).toBe(175);
    expect(281 - p.top - p.bottom).toBe(48);
  });
  it("caps the bottom padding only when even the smallest top padding is not enough", () => {
    // Limit: the framing then reaches under the sheet; the page scroll (revealDelta) avoids it.
    const p = fitPadding(500, 64, 24, 480, 96);
    expect(p.top).toBe(8);
    expect(500 - p.top - p.bottom).toBe(96);
  });
  it("never goes below the base padding in a tiny box", () => {
    expect(fitPadding(100, 64, 24, 50, 96).bottom).toBe(24);
  });
});

describe("revealDelta", () => {
  it("is zero when enough of the box is seen above the sheet", () => {
    expect(revealDelta(100, 380, 600, 0, 184)).toBe(0);
  });
  it("brings the whole box just above the sheet when it fits", () => {
    // 390x844, sheet at mid height: map 278-559, sheet top 408.
    expect(revealDelta(278, 559, 408, 0, 184)).toBe(151);
  });
  it("puts the top of a box taller than the strip at the top of the strip", () => {
    // 360x640: map 330-590, sheet top 204.
    expect(revealDelta(330, 590, 204, 0, 184)).toBe(330);
  });
  it("scrolls back up when the box is above the strip", () => {
    expect(revealDelta(-300, -20, 400, 0, 184)).toBe(-300 - 120);
  });
});

describe("translateYOf", () => {
  it("reads the vertical shift of a matrix", () => {
    expect(translateYOf("matrix(1, 0, 0, 1, 0, 370)")).toBe(370);
    expect(translateYOf("matrix3d(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, -12.5, 0, 1)")).toBe(-12.5);
  });
  it("is zero without a transform", () => {
    expect(translateYOf("none")).toBe(0);
    expect(translateYOf(undefined)).toBe(0);
  });
});

// A document reduced to what sheetRestTop reads.
function fakeDoc(opts: { position?: string; sheet?: string; rect?: { top: number; height: number }; transform?: string; rects?: number }) {
  const rect = opts.rect ?? { top: 408, height: 740 };
  const el = {
    dataset: { sheet: opts.sheet ?? "moitie" },
    getBoundingClientRect: () => ({ top: rect.top, height: rect.height, bottom: rect.top + rect.height }),
    getClientRects: () => ({ length: opts.rects ?? 1 }),
  };
  const vars: Record<string, string> = { "--sheet-peek": "108px", "--sheet-mid-min": " 380px", "--sheet-high-gap": "48px" };
  const cs = {
    position: opts.position ?? "fixed",
    display: "flex",
    transform: opts.transform ?? "matrix(1, 0, 0, 1, 0, 360)",
    getPropertyValue: (n: string) => vars[n] ?? "",
  };
  return {
    querySelector: () => el,
    defaultView: { getComputedStyle: () => cs },
  } as unknown as Document;
}

describe("sheetRestTop and sheetCover", () => {
  it("finds the resting top edge from the rectangle and the transform", () => {
    // 390x844 at mid height: sheet 48-788 untranslated, 380 px shown (shifted 360): top 408.
    expect(sheetRestTop(fakeDoc({}))).toBe(408);
    expect(sheetCover({ top: 278, bottom: 559 }, fakeDoc({}))).toBe(151);
  });
  it("uses where the sheet comes to rest during a transition", () => {
    // Half way from high to mid height: the attribute already says mid.
    expect(sheetRestTop(fakeDoc({ rect: { top: 228, height: 740 }, transform: "matrix(1, 0, 0, 1, 0, 180)" }))).toBe(408);
  });
  it("is nothing on wide screens and for a sheet not laid out", () => {
    expect(sheetRestTop(fakeDoc({ position: "static" }))).toBeNull();
    expect(sheetCover({ top: 0, bottom: 500 }, fakeDoc({ rect: { top: 0, height: 0 } }))).toBe(0);
    expect(sheetCover({ top: 0, bottom: 500 }, fakeDoc({ rects: 0 }))).toBe(0);
  });
});
