// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { LIMITS } from "../agentTypes";
import {
  INITIAL_STATE,
  createMapBus,
  decodeFilter,
  encodeFilter,
  formatQuery,
  fromQuery,
  toQuery,
  useMapState,
  useMapUrlSync,
  writeQuery,
  type MapBus,
} from "../mapBus";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const provinces = (n: number, start = 1) => Array.from({ length: n }, (_, i) => `BF${String(start + i).padStart(4, "0")}`);

describe("highlight", () => {
  it("replaces the highlighted units and their label", () => {
    const bus = createMapBus();
    bus.apply({ type: "highlight", pcodes: ["BF5401", "BF6403"], label: "Premier essai" });
    const r = bus.apply({ type: "highlight", pcodes: ["BF5902"], mode: "replace" });
    expect(r).toEqual({ changed: true, truncated: false });
    const s = bus.getSnapshot();
    expect(s.highlighted).toEqual(["BF5902"]);
    expect(s.highlightLabel).toBeNull();
    expect(s.highlightFit).toBe(true);
  });

  it("adds without duplicates and keeps the label when none is given", () => {
    const bus = createMapBus();
    bus.apply({ type: "highlight", pcodes: ["BF5401", "BF6403"], label: "Nord" });
    bus.apply({ type: "highlight", pcodes: ["BF6403", "BF5902"], mode: "add", recadrer: false });
    const s = bus.getSnapshot();
    expect(s.highlighted).toEqual(["BF5401", "BF6403", "BF5902"]);
    expect(s.highlightLabel).toBe("Nord");
    expect(s.highlightFit).toBe(false);
  });

  it("drops malformed pcodes and ignores an empty request", () => {
    const bus = createMapBus();
    expect(bus.apply({ type: "highlight", pcodes: ["nope", "BFX"] }).changed).toBe(false);
    bus.apply({ type: "highlight", pcodes: ["BF54", "R13_BF05", "<script>"] });
    expect(bus.getSnapshot().highlighted).toEqual(["BF54", "R13_BF05"]);
  });

  it("caps the highlight at 60 units, in replace and add modes", () => {
    const bus = createMapBus();
    const r1 = bus.apply({ type: "highlight", pcodes: provinces(70) });
    expect(r1.truncated).toBe(true);
    expect(bus.getSnapshot().highlighted).toHaveLength(LIMITS.sel);
    expect(LIMITS.sel).toBe(60);

    const bus2 = createMapBus();
    bus2.apply({ type: "highlight", pcodes: provinces(50) });
    const r2 = bus2.apply({ type: "highlight", pcodes: provinces(20, 100), mode: "add" });
    expect(r2.truncated).toBe(true);
    const hl = bus2.getSnapshot().highlighted;
    expect(hl).toHaveLength(60);
    expect(hl.slice(0, 50)).toEqual(provinces(50));
  });
});

describe("basket, filter, clear", () => {
  it("keeps at most 4 units in the basket", () => {
    const bus = createMapBus();
    const r = bus.apply({ type: "add_to_basket", pcodes: provinces(4) });
    expect(r.changed).toBe(true);
    expect(bus.apply({ type: "toggle_basket", pcode: "BF0099" })).toEqual({ changed: false, truncated: true });
    bus.apply({ type: "toggle_basket", pcode: "BF0001" });
    expect(bus.getSnapshot().basket).toEqual(["BF0002", "BF0003", "BF0004"]);
  });

  it("sets, rejects and clears a filter", () => {
    const bus = createMapBus();
    expect(bus.apply({ type: "set_filter", filtre: { criteres: [] } }).changed).toBe(false);
    bus.apply({ type: "set_filter", filtre: { criteres: [{ indicateur: "abandon_primaire", op: ">=", seuil: 10, annee: 2024 }] } });
    expect(bus.getSnapshot().filter?.criteres[0].seuil).toBe(10);
    bus.apply({ type: "clear", cible: "filter" });
    expect(bus.getSnapshot().filter).toBeNull();
  });

  it("clears everything at once", () => {
    const bus = createMapBus();
    bus.apply({ type: "highlight", pcodes: ["BF5401"], label: "x" });
    bus.apply({ type: "add_to_basket", pcodes: ["BF5401"] });
    bus.apply({ type: "set_filter", filtre: { criteres: [], preset: "vigilance" } });
    bus.apply({ type: "clear" });
    const s = bus.getSnapshot();
    expect([s.highlighted, s.basket, s.filter, s.highlightLabel]).toEqual([[], [], null, null]);
    expect(bus.apply({ type: "clear" }).changed).toBe(false);
  });
});

describe("view requests, tabs, hover", () => {
  it("merges view requests until the atlas consumes them, without undo entries", () => {
    const bus = createMapBus();
    bus.apply({ type: "set_view", ind: "abandon_primaire", year: 2024 });
    bus.apply({ type: "select_unit", pcode: "BF5401" });
    expect(bus.getSnapshot().canUndo).toBe(false);
    expect(bus.consumeView()).toEqual({ ind: "abandon_primaire", year: 2024, unit: "BF5401" });
    expect(bus.getSnapshot().pendingView).toBeNull();
    expect(bus.consumeView()).toBeNull();
  });

  it("switches tab and tool, rejects unknown values", () => {
    const bus = createMapBus();
    bus.apply({ type: "set_onglet", onglet: "assistant" });
    bus.apply({ type: "set_outil", outil: "matrice" });
    // @ts-expect-error unknown tab
    expect(bus.apply({ type: "set_onglet", onglet: "autre" }).changed).toBe(false);
    expect(bus.getSnapshot()).toMatchObject({ onglet: "assistant", outil: "matrice" });
  });

  it("notifies subscribers with a new snapshot on every change", () => {
    const bus = createMapBus();
    const spy = vi.fn();
    const off = bus.subscribe(spy);
    const before = bus.getSnapshot();
    bus.setHover("BF5401");
    bus.setHover("BF5401");
    expect(spy).toHaveBeenCalledTimes(1);
    expect(bus.getSnapshot()).not.toBe(before);
    expect(bus.getSnapshot().rev).toBe(before.rev + 1);
    off();
    bus.setHover(null);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it("serves the initial state to the server render", () => {
    const bus = createMapBus();
    bus.apply({ type: "highlight", pcodes: ["BF5401"] });
    expect(bus.getServerSnapshot()).toBe(INITIAL_STATE);
  });
});

describe("undo", () => {
  it("restores the previous map state step by step", () => {
    const bus = createMapBus();
    bus.apply({ type: "highlight", pcodes: ["BF5401"], label: "A" });
    bus.apply({ type: "highlight", pcodes: ["BF6403"], label: "B" });
    bus.apply({ type: "add_to_basket", pcodes: ["BF5902"] });
    expect(bus.undo()).toBe(true);
    expect(bus.getSnapshot().basket).toEqual([]);
    expect(bus.undo()).toBe(true);
    expect(bus.getSnapshot()).toMatchObject({ highlighted: ["BF5401"], highlightLabel: "A" });
    expect(bus.undo()).toBe(true);
    expect(bus.getSnapshot()).toMatchObject({ highlighted: [], canUndo: false });
    expect(bus.undo()).toBe(false);
  });

  it("does not undo tab changes and keeps 20 levels at most", () => {
    const bus = createMapBus();
    for (let i = 1; i <= 25; i++) bus.apply({ type: "highlight", pcodes: [`BF${String(i).padStart(4, "0")}`] });
    bus.apply({ type: "set_onglet", onglet: "selection" });
    let n = 0;
    while (bus.undo()) n++;
    expect(n).toBe(LIMITS.undo);
    expect(bus.getSnapshot().highlighted).toEqual(["BF0005"]);
    expect(bus.getSnapshot().onglet).toBe("selection");
  });

  it("does not record actions that change nothing", () => {
    const bus = createMapBus();
    bus.apply({ type: "clear" });
    bus.apply({ type: "set_filter", filtre: null });
    expect(bus.getSnapshot().canUndo).toBe(false);
  });
});

describe("URL", () => {
  it("round-trips the map state through the query", () => {
    const bus = createMapBus();
    bus.apply({ type: "highlight", pcodes: ["BF5401", "BF6403", "R13_BF05"], label: "Provinces du nord" });
    bus.apply({ type: "add_to_basket", pcodes: ["BF5401", "BF5902"] });
    bus.apply({
      type: "set_filter",
      filtre: {
        preset: "priorite",
        criteres: [
          { indicateur: "abandon_primaire", op: ">=", seuil: 10, annee: 2024 },
          { indicateur: "redoublement_primaire", op: "<=", seuil: 7.5, annee: null },
        ],
      },
    });
    bus.apply({ type: "set_onglet", onglet: "selection" });
    bus.apply({ type: "set_outil", outil: "filtre" });
    const s = bus.getSnapshot();
    const q = toQuery(s);
    expect(q.filtre).toBe("priorite,abandon_primaire:2024:ge:10,redoublement_primaire::le:7.5");
    expect(q.sel).toBe("BF5401,BF6403,R13_BF05");

    const qs = formatQuery(new URLSearchParams(q));
    expect(qs).toContain("sel=BF5401,BF6403,R13_BF05");
    const back = fromQuery(qs);
    expect(back).toMatchObject({
      highlighted: s.highlighted,
      highlightLabel: s.highlightLabel,
      basket: s.basket,
      filter: s.filter,
      onglet: "selection",
      outil: "filtre",
    });
  });

  it("omits defaults and keeps foreign parameters", () => {
    expect(toQuery(INITIAL_STATE)).toEqual({});
    const params = new URLSearchParams("ind=abandon_primaire&sel=BF5401&year=2024");
    writeQuery(params, INITIAL_STATE);
    expect(params.toString()).toBe("ind=abandon_primaire&year=2024");
  });

  it("drops invalid values read from a URL", () => {
    const back = fromQuery("sel=BF5401,javascript:alert(1),BF5401&panier=BF1,BF0001&onglet=x&outil=simuler&filtre=foo,bar:2024:gt:1");
    expect(back.highlighted).toEqual(["BF5401"]);
    expect(back.basket).toEqual(["BF0001"]);
    expect(back.onglet).toBeUndefined();
    expect(back.outil).toBe("simuler");
    expect(back.filter).toBeUndefined();
  });

  it("encodes a filter compactly and decodes it back", () => {
    const f = { criteres: [{ indicateur: "pdi_total", op: "<=" as const, seuil: -1.25, annee: null }], preset: null };
    expect(encodeFilter(f)).toBe("pdi_total::le:-1.25");
    expect(decodeFilter(encodeFilter(f))).toEqual(f);
    expect(decodeFilter("vigilance")).toEqual({ criteres: [], preset: "vigilance" });
  });
});

describe("React binding", () => {
  it("re-renders on change and mirrors the state into the URL, keeping other parameters", async () => {
    window.history.replaceState(null, "", "/?ind=abandon_primaire&sel=BF5401&onglet=assistant");
    const bus = createMapBus();
    const seen: string[] = [];
    function Probe({ b }: { b: MapBus }) {
      useMapUrlSync(b);
      const s = useMapState(b);
      seen.push(s.highlighted.join(","));
      return null;
    }
    const root = createRoot(document.createElement("div"));
    await act(async () => root.render(createElement(Probe, { b: bus })));
    expect(bus.getSnapshot()).toMatchObject({ highlighted: ["BF5401"], onglet: "assistant" });

    await act(async () => {
      bus.apply({ type: "highlight", pcodes: ["BF6403"], mode: "add", label: "Deux provinces" });
    });
    expect(seen.at(-1)).toBe("BF5401,BF6403");
    const q = new URLSearchParams(window.location.search);
    expect(q.get("ind")).toBe("abandon_primaire");
    expect(q.get("sel")).toBe("BF5401,BF6403");
    expect(q.get("sel_label")).toBe("Deux provinces");
    expect(window.location.search).toContain("sel=BF5401,BF6403");

    await act(async () => {
      bus.undo();
    });
    expect(new URLSearchParams(window.location.search).get("sel")).toBe("BF5401");
    await act(async () => root.unmount());
  });
});
