"use client";
// Light i18n without a library. Language: URL parameter `lang`, else localStorage, else French.
// Messages are flat JSON per namespace (messages/<lang>/<ns>.json), loaded statically; a key
// missing in Mooré falls back to French. Placeholders: {name}. Plural: keys `<key>_one` and
// `<key>_other` chosen by vars.count (French rule: 0 and 1 are singular). Numbers and years are
// passed already formatted (lib/format.ts), they stay in French format in every language.
import { createContext, useCallback, useContext, useEffect, useMemo, useSyncExternalStore } from "react";
import { FR, MOS, NAMESPACES, type Catalog, type Namespace } from "@/messages/catalog";
import { LANGS, type Lang } from "./agentTypes";

export type { Lang, Namespace };
export { LANGS, NAMESPACES };

export const LANG_PARAM = "lang";
export const LANG_STORAGE_KEY = "atlas.lang";

export type Vars = Record<string, string | number>;

export interface Translation {
  text: string;
  /** Language of `text`: "mos" only when a Mooré message was found. */
  lang: Lang;
  /** French text, set when `text` is Mooré (shown as title on the label). */
  fr: string | null;
}

const isLang = (s: unknown): s is Lang => typeof s === "string" && (LANGS as readonly string[]).includes(s);

function interpolate(s: string, vars?: Vars): string {
  if (!vars) return s;
  return s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
}

function lookup(cat: Catalog, ns: Namespace, key: string, vars?: Vars): string | undefined {
  const msgs = cat[ns];
  if (!msgs) return undefined;
  if (vars && typeof vars.count === "number") {
    const plural = msgs[`${key}_${Math.abs(vars.count) < 2 ? "one" : "other"}`];
    if (plural !== undefined) return plural;
  }
  return msgs[key];
}

const warned = new Set<string>();

/** Pure lookup with key by key fallback to French; returns the key itself when unknown. */
export function translate(
  lang: Lang,
  ns: Namespace,
  key: string,
  vars?: Vars,
  catalogs: { fr: Catalog; mos: Catalog } = { fr: FR, mos: MOS },
): Translation {
  const fr = lookup(catalogs.fr, ns, key, vars);
  if (lang === "mos") {
    const mos = lookup(catalogs.mos, ns, key, vars);
    if (mos !== undefined && mos !== "") {
      return { text: interpolate(mos, vars), lang: "mos", fr: fr === undefined ? null : interpolate(fr, vars) };
    }
  }
  if (fr === undefined) {
    if (process.env.NODE_ENV !== "production" && !warned.has(`${ns}:${key}`)) {
      warned.add(`${ns}:${key}`);
      console.warn(`i18n: clé absente ${ns}:${key}`);
    }
    return { text: key, lang: "fr", fr: null };
  }
  return { text: interpolate(fr, vars), lang: "fr", fr: null };
}

/** Keys of a French namespace without Mooré message (reported, never blocking). */
export function missingKeys(ns: Namespace, catalogs: { fr: Catalog; mos: Catalog } = { fr: FR, mos: MOS }): string[] {
  const mos = catalogs.mos[ns] ?? {};
  return Object.keys(catalogs.fr[ns] ?? {}).filter((k) => !mos[k]);
}

// ---------- language store ----------

function readLang(): Lang {
  if (typeof window === "undefined") return "fr";
  try {
    const fromUrl = new URLSearchParams(window.location.search).get(LANG_PARAM);
    if (isLang(fromUrl)) return fromUrl;
  } catch {
    /* ignore */
  }
  try {
    const stored = window.localStorage.getItem(LANG_STORAGE_KEY);
    if (isLang(stored)) return stored;
  } catch {
    /* storage blocked */
  }
  return "fr";
}

let current: Lang | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

// Back and forward buttons may change `lang` in the URL.
function onPopState() {
  const next = readLang();
  if (next !== current) {
    current = next;
    emit();
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (listeners.size === 1 && typeof window !== "undefined") window.addEventListener("popstate", onPopState);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && typeof window !== "undefined") window.removeEventListener("popstate", onPopState);
  };
}

const getSnapshot = (): Lang => (current ??= readLang());
const getServerSnapshot = (): Lang => "fr";

/** Changes the language: state, localStorage and URL (`lang=mos`, removed for French). */
export function setLang(lang: Lang): void {
  if (!isLang(lang)) return;
  try {
    window.localStorage.setItem(LANG_STORAGE_KEY, lang);
  } catch {
    /* storage blocked */
  }
  try {
    const params = new URLSearchParams(window.location.search);
    if (lang === "fr") params.delete(LANG_PARAM);
    else params.set(LANG_PARAM, lang);
    const qs = params.toString().replace(/%2C/gi, ",").replace(/%3A/gi, ":");
    window.history.replaceState(null, "", `${window.location.pathname}${qs ? `?${qs}` : ""}${window.location.hash}`);
  } catch {
    /* no history (tests) */
  }
  if (lang !== current) {
    current = lang;
    emit();
  }
}

// ---------- React ----------

const LangOverride = createContext<Lang | null>(null);

/**
 * Language of a subtree. `lang` forces a language (tests, a printable page that stays in French).
 * <html lang> follows the interface language (WCAG 3.1.1): "mos" when the interface is in Mooré,
 * and t.attrs marks the texts left in French with lang="fr". A page that forces French keeps
 * <html lang="fr"> (data-lang-force, set by the inner provider whose effect runs first).
 */
export function LangProvider({ children, lang }: { children?: React.ReactNode; lang?: Lang }) {
  const stored = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  useEffect(() => {
    const root = document.documentElement;
    if (lang) {
      root.dataset.langForce = lang;
      root.lang = lang;
      return () => {
        delete root.dataset.langForce;
      };
    }
    root.lang = root.dataset.langForce ?? stored;
  }, [lang, stored]);
  return <LangOverride.Provider value={lang ?? null}>{children}</LangOverride.Provider>;
}

export function useLang(): { lang: Lang; setLang: (l: Lang) => void } {
  const override = useContext(LangOverride);
  const stored = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const set = useCallback((l: Lang) => setLang(l), []);
  return { lang: override ?? stored, setLang: set };
}

export interface Translator {
  (key: string, vars?: Vars): string;
  /** Attributes for a label: `lang="mos"` and `title` = French when the text is Mooré. */
  attrs(key: string, vars?: Vars): { lang?: Lang; title?: string };
  /** Full lookup result. */
  get(key: string, vars?: Vars): Translation;
  lang: Lang;
}

export function useT(ns: Namespace): Translator {
  const { lang } = useLang();
  return useMemo(() => {
    const t = ((key: string, vars?: Vars) => translate(lang, ns, key, vars).text) as Translator;
    t.get = (key, vars) => translate(lang, ns, key, vars);
    t.attrs = (key, vars) => {
      const r = translate(lang, ns, key, vars);
      if (r.lang === "mos") return { lang: "mos", title: r.fr ?? undefined };
      return lang === "mos" ? { lang: "fr" } : {}; // French fallback inside a Mooré page
    };
    t.lang = lang;
    return t;
  }, [lang, ns]);
}
