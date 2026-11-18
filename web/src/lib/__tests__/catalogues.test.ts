import { describe, expect, it } from "vitest";
import { FR, MOS } from "@/messages/catalog";

// Honesty mentions and pure number templates stay in French: the Mooré of a mention would itself
// be machine-translated, the very thing it warns about, and a template such as « {a} à {b} » loses its separator.
const KEEP_FRENCH = [/mention/, /\.audio_detail$/, /^traduction\.mention$/, /^legende\.de_a$/, /^unite\.intervalle_valeur$/];

describe("Mooré catalogues", () => {
  it("never translate the mentions nor the range templates", () => {
    const bad: string[] = [];
    for (const [ns, msgs] of Object.entries(MOS)) {
      for (const k of Object.keys(msgs ?? {})) if (KEEP_FRENCH.some((re) => re.test(k))) bad.push(`${ns}:${k}`);
    }
    expect(bad).toEqual([]);
  });

  it("keep the numbers of the French value", () => {
    const nums = (s: string) => (s.replace(/\{\w+\}/g, " ").match(/\d+(?:[.,/]\d+)*/g) ?? []).sort();
    const bad: string[] = [];
    for (const [ns, msgs] of Object.entries(MOS)) {
      const fr = FR[ns as keyof typeof FR] ?? {};
      for (const [k, v] of Object.entries(msgs ?? {})) {
        if (fr[k] !== undefined && JSON.stringify(nums(v)) !== JSON.stringify(nums(fr[k]))) bad.push(`${ns}:${k}`);
      }
    }
    expect(bad).toEqual([]);
  });
});
