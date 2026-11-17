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

  it("keeps the current query on the same path and only lang and nav elsewhere", () => {
    const prev = NAV_TREE[0].children[1].target;
    expect(hrefFor(prev, "/", "?ind=redoublement&level=province&lang=mos&panier=BF5401")).toBe(
      "/?ind=abandon_primaire&level=province&lang=mos&panier=BF5401&year=2024",
    );
    expect(hrefFor({ path: "/methode", hash: "limites" }, "/", "?lang=mos&nav=1&ind=x")).toBe("/methode?lang=mos&nav=1#limites");
    // Bus requests are mirrored in the query so the link works in a new tab.
    expect(hrefFor({ path: "/", bus: { onglet: "assistant" } }, "/fiches", "")).toBe("/?onglet=assistant");
    expect(hrefFor({ path: "/", bus: { onglet: "classement", outil: null } }, "/", "?onglet=unite&outil=filtre")).toBe("/");
  });

  it("computes the active entry from the location and the map bus", () => {
    expect(activeEntry({ path: "/", search: "" })).toEqual({ section: "atlas", leaf: "atlas.carte" });
    expect(activeEntry({ path: "/", search: "?year=2024" })).toEqual({ section: "atlas", leaf: "atlas.prevision" });
    expect(activeEntry({ path: "/", search: "?year=2024&ind=redoublement_primaire" }).leaf).toBe("atlas.carte");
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
