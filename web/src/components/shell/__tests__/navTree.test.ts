import { describe, expect, it } from "vitest";
import { FR } from "@/messages/catalog";
import { BOTTOM_BAR, NAV_TREE, activeEntry, hrefFor, normalisePath, readNavOpen } from "../navTree";

describe("navTree", () => {
  it("has the five sections of the plan, in order", () => {
    expect(NAV_TREE.map((s) => s.id)).toEqual(["atlas", "decider", "assistant", "fiches", "methode"]);
    expect(BOTTOM_BAR.map((b) => b.id)).toEqual(["carte", "decider", "assistant", "fiches", "plus"]);
  });

  it("uses only keys of the French shell catalogue", () => {
    const keys = [
      ...NAV_TREE.flatMap((s) => [s.labelKey, ...s.children.map((c) => c.labelKey)]),
      ...BOTTOM_BAR.map((b) => b.labelKey),
    ];
    for (const k of keys) expect(FR.shell[k], k).toBeTruthy();
  });

  it("has no dead or duplicate atlas entry", () => {
    const targets = [...NAV_TREE.flatMap((s) => [s.target, ...s.children.map((c) => c.target)])];
    for (const t of targets) expect(t.params?.vue ?? null).not.toBe("evolution");
    expect(NAV_TREE[0].children).toEqual([]);
    expect(FR.shell["nav.atlas.prevision"]).toBeUndefined();
    expect(FR.shell["nav.atlas.evolution"]).toBeUndefined();
  });

  it("keeps the indicator of the view on every link to the map", () => {
    const search = "?ind=abandon_primaire_filles&level=region&year=2024&lang=mos";
    const toMap = [NAV_TREE[0].target, ...BOTTOM_BAR.flatMap((b) => ("target" in b && b.target.path === "/" ? [b.target] : []))];
    for (const t of toMap) {
      const q = new URL(hrefFor(t, "/", search), "http://x").searchParams;
      expect(q.get("ind")).toBe("abandon_primaire_filles");
      expect(q.get("level")).toBe("region");
      expect(q.get("lang")).toBe("mos");
      // "Carte" comes back to the observed year; Décider and Assistant keep the year shown.
      expect(q.get("year")).toBe(t.params && "year" in t.params ? null : "2024");
    }
  });

  it("never carries onglet=unite to another link", () => {
    expect(hrefFor(NAV_TREE[0].target, "/", "?onglet=unite&unit=BF5401")).toBe("/?unit=BF5401");
    expect(hrefFor({ path: "/", bus: { outil: "filtre" } }, "/", "?onglet=unite")).toBe("/?outil=filtre");
    expect(hrefFor({ path: "/", bus: { onglet: "assistant" } }, "/", "?onglet=unite")).toBe("/?onglet=assistant");
  });

  it("keeps the current query on the same path and only lang and nav elsewhere", () => {
    expect(hrefFor({ path: "/methode", hash: "limites" }, "/", "?lang=mos&nav=1&ind=x")).toBe("/methode?lang=mos#limites");
    // Bus requests are mirrored in the query so the link works in a new tab.
    expect(hrefFor({ path: "/", bus: { onglet: "assistant" } }, "/fiches", "")).toBe("/?onglet=assistant");
    expect(hrefFor({ path: "/", bus: { onglet: "classement", outil: null } }, "/", "?onglet=unite&outil=filtre")).toBe("/");
  });

  it("computes the active entry from the location and the map bus", () => {
    expect(activeEntry({ path: "/", search: "" })).toEqual({ section: "atlas", leaf: null });
    expect(activeEntry({ path: "/", search: "?year=2024&vue=evolution" })).toEqual({ section: "atlas", leaf: null });
    expect(activeEntry({ path: "/", search: "", outil: "matrice" })).toEqual({ section: "decider", leaf: "decider.matrice" });
    expect(activeEntry({ path: "/", search: "?outil=filtre", onglet: "assistant" }).section).toBe("assistant");
    expect(activeEntry({ path: "/fiches/", search: "", hash: "#regions" })).toEqual({ section: "fiches", leaf: "fiches.regions" });
    expect(activeEntry({ path: "/fiche/BF6403", search: "" }).section).toBe("fiches");
    expect(activeEntry({ path: "/methode", search: "", hash: "#usage-ia" })).toEqual({ section: "methode", leaf: "methode.ia" });
  });

  it("reads the unfolded state from the URL, then the preference, then the default", () => {
    expect(readNavOpen("?nav=1", "0", false)).toBe(true);
    expect(readNavOpen("?nav=0", "1", true)).toBe(false);
    expect(readNavOpen("", "1", false)).toBe(true);
    expect(readNavOpen("", null, true)).toBe(true);
  });

  it("normalises static export paths", () => {
    expect(normalisePath("/fiches/")).toBe("/fiches");
    expect(normalisePath("/index.html")).toBe("/");
    expect(normalisePath("")).toBe("/");
  });
});
