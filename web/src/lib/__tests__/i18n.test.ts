// @vitest-environment jsdom
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { FR, NAMESPACES, type Catalog, type Namespace } from "@/messages/catalog";
import { LANG_STORAGE_KEY, LangProvider, missingKeys, translate, useLang, useT } from "../i18n";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const cats: { fr: Catalog; mos: Catalog } = {
  fr: {
    common: {
      "action.fermer": "Fermer",
      "action.effacer": "Effacer",
      "source.label": "Source\u00a0: {source}",
      "zone_one": "{count} zone",
      "zone_other": "{count} zones",
    },
  },
  mos: { common: { "action.fermer": "Pake", "action.effacer": "" } },
};

describe("translate", () => {
  it("returns French by default", () => {
    expect(translate("fr", "common", "action.fermer", undefined, cats)).toEqual({ text: "Fermer", lang: "fr", fr: null });
  });

  it("returns Mooré with the French text alongside", () => {
    expect(translate("mos", "common", "action.fermer", undefined, cats)).toEqual({ text: "Pake", lang: "mos", fr: "Fermer" });
  });

  it("falls back to French key by key (missing or empty Mooré message, missing namespace)", () => {
    expect(translate("mos", "common", "source.label", { source: "DGESS" }, cats)).toEqual({
      text: "Source\u00a0: DGESS",
      lang: "fr",
      fr: null,
    });
    expect(translate("mos", "common", "action.effacer", undefined, cats).text).toBe("Effacer");
    expect(translate("mos", "atlas", "x", undefined, { fr: { atlas: { x: "X fr" } }, mos: {} }).text).toBe("X fr");
  });

  it("returns the key when French lacks it too", () => {
    expect(translate("fr", "common", "inconnue", undefined, cats).text).toBe("inconnue");
  });

  it("chooses the plural form with the French rule", () => {
    expect(translate("fr", "common", "zone", { count: 0 }, cats).text).toBe("0 zone");
    expect(translate("fr", "common", "zone", { count: 1 }, cats).text).toBe("1 zone");
    expect(translate("fr", "common", "zone", { count: 5 }, cats).text).toBe("5 zones");
  });

  it("lists the Mooré keys still missing", () => {
    expect(missingKeys("common", cats)).toEqual(["action.effacer", "source.label", "zone_one", "zone_other"]);
  });
});

describe("LangProvider, useLang, useT", () => {
  it("reads the URL, updates html lang, the URL and localStorage, and falls back to French", async () => {
    window.history.replaceState(null, "", "/?ind=abandon_primaire&lang=mos");
    let api: ReturnType<typeof useLang> | null = null;
    let label = "";
    let attrs: object = {};
    // A common key without a Mooré message, whatever the generated catalogue holds today.
    const absent = missingKeys("common")[0] ?? "action.fermer";
    function Probe() {
      api = useLang();
      const t = useT("common");
      label = t(absent);
      attrs = t.attrs(absent);
      return null;
    }
    const root = createRoot(document.createElement("div"));
    await act(async () => root.render(createElement(LangProvider, null, createElement(Probe))));
    expect(api!.lang).toBe("mos");
    // <html lang> stays French: each Mooré text carries its own lang="mos".
    expect(document.documentElement.lang).toBe("fr");
    // Key without a Mooré message: French text, no Mooré attributes.
    expect(label).toBe(FR.common[absent]);
    expect(attrs).toEqual({});

    await act(async () => api!.setLang("fr"));
    expect(document.documentElement.lang).toBe("fr");
    expect(window.location.search).toBe("?ind=abandon_primaire");
    expect(window.localStorage.getItem(LANG_STORAGE_KEY)).toBe("fr");

    await act(async () => api!.setLang("mos"));
    expect(new URLSearchParams(window.location.search).get("lang")).toBe("mos");
    await act(async () => root.unmount());
  });

  it("lets a subtree force its language", async () => {
    let lang = "";
    function Probe() {
      lang = useLang().lang;
      return null;
    }
    const root = createRoot(document.createElement("div"));
    await act(async () => root.render(createElement(LangProvider, { lang: "fr" }, createElement(Probe))));
    expect(lang).toBe("fr");
    await act(async () => root.unmount());
  });
});

describe("catalogue", () => {
  it("has a French file for every namespace, with string values only", () => {
    for (const ns of NAMESPACES) {
      for (const [k, v] of Object.entries(FR[ns])) {
        expect(typeof v, `${ns}:${k}`).toBe("string");
      }
    }
  });

  it("uses no dash nor invisible character, and a no-break space before : ; ! ? %", () => {
    for (const ns of NAMESPACES) {
      for (const [k, v] of Object.entries(FR[ns])) {
        expect(v, `${ns}:${k}`).not.toMatch(/[\u2013\u2014\u200b-\u200f\u2060\ufeff\u202f]/);
        expect(v, `${ns}:${k}`).not.toMatch(/ [:;!?%]/);
      }
    }
  });

  // Every key passed to a translator obtained by useT("<ns>") exists in French.
  it("has every key used in the code", () => {
    const root = join(__dirname, "..", "..");
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (statSync(p).isDirectory()) {
          if (name !== "__tests__" && name !== "node_modules") walk(p);
        } else if (/\.tsx?$/.test(name)) files.push(p);
      }
    };
    walk(root);
    const missing: string[] = [];
    for (const file of files) {
      const src = readFileSync(file, "utf8");
      for (const m of src.matchAll(/(\w+)\s*=\s*useT\(\s*["'](\w+)["']\s*\)/g)) {
        const [, name, ns] = m;
        if (!(NAMESPACES as readonly string[]).includes(ns)) {
          missing.push(`${file}: espace inconnu ${ns}`);
          continue;
        }
        const msgs = FR[ns as Namespace];
        const call = new RegExp(`\\b${name}(?:\\.attrs|\\.get)?\\(\\s*["'\`]([^"'\`$]+)["'\`]`, "g");
        for (const c of src.matchAll(call)) {
          const key = c[1];
          if (!(key in msgs) && !(`${key}_one` in msgs && `${key}_other` in msgs)) missing.push(`${ns}:${key}`);
        }
      }
    }
    expect(missing).toEqual([]);
  });
});
