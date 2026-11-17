// Navigation tree of the shell (rail, unfolded panel, mobile bar). Pure module: labels are i18n
// keys of the "shell" namespace, targets are declarative so the active entry can be computed from
// the location and the map bus without React.
import type { Onglet, Outil } from "@/lib/agentTypes";

export type SectionId = "atlas" | "decider" | "assistant" | "fiches" | "methode";
/** Icon of every entry (components/shell/icons.tsx): sections, their entries, the mobile bar. */
export type IconName =
  | SectionId
  | "menu"
  | "plus"
  | "carte"
  | "langue"
  | "decider.filtre"
  | "decider.comparer"
  | "decider.matrice"
  | "decider.simuler"
  | "fiches.provinces"
  | "fiches.regions"
  | "methode.modele"
  | "methode.sources"
  | "methode.limites"
  | "methode.ia";

/**
 * Where an entry leads. `params` are merged into the current query when the entry is followed
 * from the same path (null removes a key); `bus` is applied to the map bus on the atlas page.
 */
export interface NavTarget {
  path: "/" | "/fiches" | "/methode";
  params?: Record<string, string | null>;
  hash?: string;
  bus?: { onglet?: Onglet; outil?: Outil | null };
}

export interface NavLeaf {
  id: string;
  labelKey: string;
  icon: IconName;
  target: NavTarget;
  /** Marked "coupable" in the plan: shown only when the page says the tool exists. */
  optional?: boolean;
}

export interface NavSection {
  id: SectionId;
  labelKey: string;
  icon: IconName;
  /** Target of the section itself (sections without children, mobile bar). */
  target: NavTarget;
  children: NavLeaf[];
}

/** Atlas view keys reset by "Carte": back to the last observed year, default view. */
const VIEW_RESET = { year: null, vue: null } as const;

export const NAV_TREE: readonly NavSection[] = [
  {
    // One link: the forecast is reached from the Observed / Forecast switch of the map and the
    // year strip, so the tree does not repeat it.
    id: "atlas",
    labelKey: "nav.atlas",
    icon: "atlas",
    target: { path: "/", params: { ...VIEW_RESET }, bus: { outil: null } },
    children: [],
  },
  {
    id: "decider",
    labelKey: "nav.decider",
    icon: "decider",
    target: { path: "/", bus: { outil: "filtre" } },
    children: [
      { id: "decider.filtre", labelKey: "nav.decider.filtre", icon: "decider.filtre", target: { path: "/", bus: { outil: "filtre" } } },
      {
        id: "decider.comparer",
        labelKey: "nav.decider.comparer",
        icon: "decider.comparer",
        target: { path: "/", bus: { outil: "comparer", onglet: "selection" } },
      },
      {
        id: "decider.matrice",
        labelKey: "nav.decider.matrice",
        icon: "decider.matrice",
        target: { path: "/", bus: { outil: "matrice", onglet: "selection" } },
      },
      {
        id: "decider.simuler",
        labelKey: "nav.decider.simuler",
        icon: "decider.simuler",
        target: { path: "/", bus: { outil: "simuler" } },
        optional: true,
      },
    ],
  },
  {
    id: "assistant",
    labelKey: "nav.assistant",
    icon: "assistant",
    target: { path: "/", bus: { onglet: "assistant" } },
    children: [],
  },
  {
    id: "fiches",
    labelKey: "nav.fiches",
    icon: "fiches",
    target: { path: "/fiches" },
    children: [
      { id: "fiches.provinces", labelKey: "nav.fiches.provinces", icon: "fiches.provinces", target: { path: "/fiches", hash: "provinces" } },
      { id: "fiches.regions", labelKey: "nav.fiches.regions", icon: "fiches.regions", target: { path: "/fiches", hash: "regions" } },
    ],
  },
  {
    id: "methode",
    labelKey: "nav.methode",
    icon: "methode",
    target: { path: "/methode" },
    children: [
      { id: "methode.modele", labelKey: "nav.methode.modele", icon: "methode.modele", target: { path: "/methode", hash: "modele-fiabilite" } },
      {
        id: "methode.sources",
        labelKey: "nav.methode.sources",
        icon: "methode.sources",
        target: { path: "/methode", hash: "sources-licences" },
      },
      { id: "methode.limites", labelKey: "nav.methode.limites", icon: "methode.limites", target: { path: "/methode", hash: "limites" } },
      { id: "methode.ia", labelKey: "nav.methode.ia", icon: "methode.ia", target: { path: "/methode", hash: "usage-ia" } },
    ],
  },
];

/** Entries of the mobile bottom bar (below 1024 px). "plus" opens the whole tree. */
export type BottomEntry =
  | { id: "carte"; labelKey: string; icon: IconName; target: NavTarget }
  | { id: "decider"; labelKey: string; icon: IconName; opens: SectionId }
  | { id: "fiches"; labelKey: string; icon: IconName; target: NavTarget }
  | { id: "plus"; labelKey: string; icon: IconName; opens: null };

/**
 * Mobile bottom bar: the map, the decision tools (opens the Décider section of the drawer), the
 * fiches and "Plus" (whole tree, with Méthode). The Assistant is a tab of the bottom sheet, so it
 * does not appear twice.
 */
export const BOTTOM_BAR: readonly BottomEntry[] = [
  { id: "carte", labelKey: "bas.carte", icon: "carte", target: { path: "/", params: { ...VIEW_RESET }, bus: { outil: null } } },
  { id: "decider", labelKey: "bas.decider", icon: "decider", opens: "decider" },
  { id: "fiches", labelKey: "bas.fiches", icon: "fiches", target: { path: "/fiches" } },
  { id: "plus", labelKey: "bas.plus", icon: "plus", opens: null },
];

/**
 * Query keys kept when leaving a page for another one: the language. The unfolded navigation does
 * not follow (an overlay must not reopen over the next page; the pushing column has its stored
 * preference).
 */
export const STICKY_KEYS = ["lang"] as const;

/** Query of `target` merged into `current` (keys set to null are removed). */
export function mergeParams(current: URLSearchParams, params: Record<string, string | null> = {}): URLSearchParams {
  const next = new URLSearchParams(current);
  for (const [k, v] of Object.entries(params)) {
    if (v === null || v === "") next.delete(k);
    else next.set(k, v);
  }
  return next;
}

function formatQs(p: URLSearchParams): string {
  const qs = p.toString().replace(/%2C/gi, ",").replace(/%3A/gi, ":");
  return qs ? `?${qs}` : "";
}

/** Panel kept in the query only when the target asks for it: a link never reopens the Unité tab. */
const DROPPED_ONGLETS = ["unite"];

/**
 * href of a target seen from the current location: from the same path the current query is kept
 * and merged (indicator, level, language), except a stale `onglet=unite`; from another path only
 * the sticky keys follow. Bus requests of the atlas are written as query keys too (onglet, outil),
 * so the link also works when opened in a new tab.
 */
export function hrefFor(target: NavTarget, currentPath: string, currentSearch: URLSearchParams | string = ""): string {
  const cur = typeof currentSearch === "string" ? new URLSearchParams(currentSearch) : currentSearch;
  let base: URLSearchParams;
  if (normalisePath(currentPath) === target.path) {
    base = new URLSearchParams(cur);
    if (DROPPED_ONGLETS.includes(base.get("onglet") ?? "")) base.delete("onglet");
  } else {
    base = new URLSearchParams();
    for (const k of STICKY_KEYS) {
      const v = cur.get(k);
      if (v) base.set(k, v);
    }
  }
  const busParams: Record<string, string | null> = {};
  if (target.bus) {
    if (target.bus.onglet !== undefined)
      busParams.onglet = target.bus.onglet === "classement" ? null : target.bus.onglet;
    if (target.bus.outil !== undefined) busParams.outil = target.bus.outil;
  }
  const merged = mergeParams(base, { ...target.params, ...busParams });
  return `${target.path}${formatQs(merged)}${target.hash ? `#${target.hash}` : ""}`;
}

export function normalisePath(p: string): string {
  const clean = p.replace(/\/index\.html$/, "/").replace(/\/+$/, "");
  return clean === "" ? "/" : clean;
}

export interface NavLocation {
  path: string;
  search: URLSearchParams | string;
  hash?: string;
  /** Map bus state on the atlas page (onglet and outil are owned by the bus). */
  onglet?: Onglet | null;
  outil?: Outil | null;
}

export interface ActiveEntry {
  section: SectionId | null;
  leaf: string | null;
}

/** Section and leaf matching the location (used for aria-current). */
export function activeEntry(loc: NavLocation): ActiveEntry {
  const path = normalisePath(loc.path);
  const q = typeof loc.search === "string" ? new URLSearchParams(loc.search) : loc.search;
  const hash = (loc.hash ?? "").replace(/^#/, "");
  if (path === "/fiches" || path.startsWith("/fiche/")) {
    const leaf = hash === "regions" ? "fiches.regions" : hash === "provinces" ? "fiches.provinces" : null;
    return { section: "fiches", leaf };
  }
  if (path === "/methode") {
    const sec = NAV_TREE.find((s) => s.id === "methode")!;
    const leaf = sec.children.find((c) => c.target.hash === hash)?.id ?? null;
    return { section: "methode", leaf };
  }
  if (path !== "/") return { section: null, leaf: null };
  const onglet = loc.onglet ?? (q.get("onglet") as Onglet | null);
  const outil = loc.outil !== undefined ? loc.outil : (q.get("outil") as Outil | null);
  if (onglet === "assistant") return { section: "assistant", leaf: null };
  if (outil) return { section: "decider", leaf: `decider.${outil}` };
  return { section: "atlas", leaf: null };
}

// ---------- unfolded state: URL (nav=1 / nav=0) first, then the stored preference ----------

export const NAV_PARAM = "nav";
export const NAV_STORAGE_KEY = "atlas.nav";

export function readNavOpen(search: string, stored: string | null, fallback: boolean): boolean {
  const v = new URLSearchParams(search).get(NAV_PARAM);
  if (v === "1") return true;
  if (v === "0") return false;
  if (stored === "1") return true;
  if (stored === "0") return false;
  return fallback;
}
