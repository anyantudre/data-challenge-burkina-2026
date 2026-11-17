// Navigation tree of the shell (rail, unfolded panel, mobile bar). Pure module: labels are i18n
// keys of the "shell" namespace, targets are declarative so the active entry can be computed from
// the location and the map bus without React.
import type { Onglet, Outil } from "@/lib/agentTypes";

export type SectionId = "atlas" | "decider" | "assistant" | "fiches" | "methode";
export type IconName = SectionId | "menu" | "plus" | "carte" | "langue";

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

/** Atlas view keys reset by "Carte des indicateurs". */
const VIEW_RESET = { year: null, vue: null } as const;

export const NAV_TREE: readonly NavSection[] = [
  {
    id: "atlas",
    labelKey: "nav.atlas",
    icon: "atlas",
    target: { path: "/" },
    children: [
      {
        id: "atlas.carte",
        labelKey: "nav.atlas.carte",
        target: { path: "/", params: { ...VIEW_RESET }, bus: { outil: null } },
      },
      {
        id: "atlas.prevision",
        labelKey: "nav.atlas.prevision",
        target: { path: "/", params: { ind: "abandon_primaire", year: "2024", vue: null }, bus: { outil: null } },
      },
      {
        id: "atlas.evolution",
        labelKey: "nav.atlas.evolution",
        target: { path: "/", params: { vue: "evolution" }, bus: { outil: null } },
      },
    ],
  },
  {
    id: "decider",
    labelKey: "nav.decider",
    icon: "decider",
    target: { path: "/", bus: { outil: "filtre" } },
    children: [
      { id: "decider.filtre", labelKey: "nav.decider.filtre", target: { path: "/", bus: { outil: "filtre" } } },
      {
        id: "decider.comparer",
        labelKey: "nav.decider.comparer",
        target: { path: "/", bus: { outil: "comparer", onglet: "selection" } },
      },
      {
        id: "decider.matrice",
        labelKey: "nav.decider.matrice",
        target: { path: "/", bus: { outil: "matrice", onglet: "selection" } },
      },
      {
        id: "decider.simuler",
        labelKey: "nav.decider.simuler",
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
      { id: "fiches.provinces", labelKey: "nav.fiches.provinces", target: { path: "/fiches", hash: "provinces" } },
      { id: "fiches.regions", labelKey: "nav.fiches.regions", target: { path: "/fiches", hash: "regions" } },
    ],
  },
  {
    id: "methode",
    labelKey: "nav.methode",
    icon: "methode",
    target: { path: "/methode" },
    children: [
      { id: "methode.modele", labelKey: "nav.methode.modele", target: { path: "/methode", hash: "modele-fiabilite" } },
      {
        id: "methode.sources",
        labelKey: "nav.methode.sources",
        target: { path: "/methode", hash: "sources-licences" },
      },
      { id: "methode.limites", labelKey: "nav.methode.limites", target: { path: "/methode", hash: "limites" } },
      { id: "methode.ia", labelKey: "nav.methode.ia", target: { path: "/methode", hash: "usage-ia" } },
    ],
  },
];

/** Entries of the mobile bottom bar (below 1024 px). "plus" opens the whole tree. */
export type BottomEntry =
  | { id: "carte"; labelKey: string; icon: IconName; target: NavTarget }
  | { id: "decider"; labelKey: string; icon: IconName; opens: SectionId }
  | { id: "assistant"; labelKey: string; icon: IconName; target: NavTarget }
  | { id: "fiches"; labelKey: string; icon: IconName; target: NavTarget }
  | { id: "methode"; labelKey: string; icon: IconName; target: NavTarget }
  | { id: "plus"; labelKey: string; icon: IconName; opens: null };

/**
 * Mobile bottom bar: pages only. The panels of the atlas (Classement, Unité, Sélection,
 * Assistant) are the tabs of the bottom sheet, so no destination appears twice.
 */
export const BOTTOM_BAR: readonly BottomEntry[] = [
  { id: "carte", labelKey: "bas.carte", icon: "carte", target: { path: "/", bus: { outil: null } } },
  { id: "fiches", labelKey: "bas.fiches", icon: "fiches", target: { path: "/fiches" } },
  { id: "methode", labelKey: "bas.methode", icon: "methode", target: { path: "/methode" } },
  { id: "plus", labelKey: "bas.plus", icon: "plus", opens: null },
];

/** Query keys kept when leaving a page for another one (language, unfolded navigation). */
export const STICKY_KEYS = ["lang", "nav"] as const;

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

/**
 * href of a target seen from the current location: from the same path the current query is kept
 * and merged; from another path only the sticky keys follow. Bus requests of the atlas are written
 * as query keys too (onglet, outil), so the link also works when opened in a new tab.
 */
export function hrefFor(target: NavTarget, currentPath: string, currentSearch: URLSearchParams | string = ""): string {
  const cur = typeof currentSearch === "string" ? new URLSearchParams(currentSearch) : currentSearch;
  let base: URLSearchParams;
  if (normalisePath(currentPath) === target.path) base = new URLSearchParams(cur);
  else {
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
  if (q.get("vue") === "evolution") return { section: "atlas", leaf: "atlas.evolution" };
  if (q.get("year") === "2024" && (q.get("ind") ?? "abandon_primaire") === "abandon_primaire") {
    return { section: "atlas", leaf: "atlas.prevision" };
  }
  return { section: "atlas", leaf: "atlas.carte" };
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
