import { describe, expect, it } from "vitest";
import cases from "../../../../docs/agent-contract-cases.json";
import type { FilterSpec } from "../agentTypes";
import { coverage, evaluate, PRESET_FILTERS, readYear, statusMap, type ScreenTable } from "../screen";

const table = cases.screen.table as unknown as ScreenTable;
const Y = cases.screen.annee_prevision;

describe("screen: shared cases with the server tool screen_units", () => {
  for (const c of cases.screen.cas) {
    it(c.nom, () => {
      const got = evaluate(table, c.filtre as FilterSpec, Y);
      expect({
        retenues: got.retenues,
        exclues: got.exclues,
        non_evaluables: got.nonEvaluables.map((n) => ({ pcode: n.pcode, criteres_manquants: n.criteresManquants })),
        enfants5_14: got.enfants5_14,
      }).toEqual(c.attendu);
    });
  }
});

// Synthetic table: BF0101 high forecast, BF0102 forecast 15 with a rise, BF0103 forecast 15
// without a rise, BF0104 no forecast, BF0105 flagged Y-1.
const syn: ScreenTable = {
  BF0101: {
    abandon_primaire: { "2021": { v: 5 }, "2023": { v: 9 }, "2024": { v: 24, kind: "forecast" } },
    pop_5_14: { "2024": { v: 100 } },
  },
  BF0102: {
    abandon_primaire: { "2021": { v: 5 }, "2023": { v: 9 }, "2024": { v: 15, kind: "forecast" } },
    pop_5_14: { "2023": { v: 10 }, "2024": { v: 200 } },
  },
  BF0103: {
    abandon_primaire: { "2021": { v: 9 }, "2023": { v: 5 }, "2024": { v: 15, kind: "forecast" } },
    pop_5_14: { "2024": { v: 300 } },
  },
  BF0104: {
    abandon_primaire: { "2021": { v: 9 }, "2023": { v: 5 } },
    pop_5_14: { "2024": { v: 400 } },
    incidence_pauvrete: { "2019": { v: 40 } },
  },
  BF0105: {
    abandon_primaire: {
      "2021": { v: 2 },
      "2023": { v: 60, note: "valeur exceptionnelle" },
      "2024": { v: 12, kind: "forecast" },
    },
  },
};

describe("screen: presets on a synthetic table", () => {
  it("vigilance keeps every forecast at 10 or more", () => {
    const r = evaluate(syn, PRESET_FILTERS.vigilance, 2024);
    expect(r.retenues).toEqual(["BF0101", "BF0102", "BF0103", "BF0105"]);
    expect(r.nonEvaluables).toEqual([{ pcode: "BF0104", criteresManquants: ["abandon_primaire"] }]);
  });

  it("priorite: 20 and more, or 10 and more with a rise; a flagged year is missing", () => {
    const r = evaluate(syn, PRESET_FILTERS.priorite, 2024);
    expect(r.retenues).toEqual(["BF0101", "BF0102"]);
    expect(r.exclues).toEqual(["BF0103"]);
    expect(r.nonEvaluables.map((n) => n.pcode)).toEqual(["BF0104", "BF0105"]);
  });

  it("a missing criterion makes the province non evaluable, never excluded", () => {
    const f: FilterSpec = {
      criteres: [{ indicateur: "incidence_pauvrete", op: ">=", seuil: 0, annee: null }],
      preset: null,
    };
    const r = evaluate(syn, f, 2024);
    expect(r.retenues).toEqual(["BF0104"]);
    expect(r.exclues).toEqual([]);
    expect(r.nonEvaluables).toHaveLength(4);
    expect(r.nonEvaluables.every((n) => n.criteresManquants.join() === "incidence_pauvrete")).toBe(true);
  });

  it("children count is the sum of the latest pop_5_14 of the kept provinces", () => {
    const r = evaluate(syn, PRESET_FILTERS.priorite, 2024);
    expect(r.enfants5_14).toBe(100 + 200);
  });

  it("status map and coverage", () => {
    const r = evaluate(syn, PRESET_FILTERS.priorite, 2024);
    expect(statusMap(r)).toMatchObject({ BF0101: "retenue", BF0103: "exclue", BF0105: "non_evaluable" });
    const cov = coverage(syn, { indicateur: "incidence_pauvrete", annee: null }, Object.keys(syn));
    expect(cov).toEqual({ n: 1, total: 5, years: [2019], min: 40, max: 40 });
  });

  it("closed schools read the previous year", () => {
    expect(readYear(syn, "BF0101", "ecoles_fermees_primaire_province", 2024)).toBe(2023);
    expect(readYear(syn, "BF0101", "abandon_primaire", 2024)).toBe(2024);
  });
});
