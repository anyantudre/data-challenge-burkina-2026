"use client";
// Shell shared by the pages: navigation rail on the left (56 px folded, 288 px unfolded), main
// column, optional right column (RightTabs), mobile bottom bar. Layout is pure CSS
// (shell.module.css); this component holds the unfolded state and the keyboard behaviour.
//
// Widths: 1280 px and up, the unfolded rail is a column that pushes the content; 1024 to 1279 px,
// it opens over the content; below 1024 px the rail gives way to a bottom bar of 5 entries and the
// tree opens as a drawer. Unfolded state: `nav=1` in the URL, else the stored preference (wide
// screens only), else `defaultNavOpen`. Escape closes the overlay or the drawer and gives the
// focus back to the button that opened it.
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { Outil } from "@/lib/agentTypes";
import { translate, useLang, useT } from "@/lib/i18n";
import { mapBus as defaultBus, useMapState, useMapUrlSync, type MapBus } from "@/lib/mapBus";
import ApiWakeNotice from "./ApiWakeNotice";
import { Icon } from "./icons";
import LangSwitch from "./LangSwitch";
import { BOTTOM_BAR, NAV_PARAM, NAV_STORAGE_KEY, activeEntry, hrefFor, readNavOpen, type SectionId } from "./navTree";
import SideNav, { followInPlace } from "./SideNav";
import s from "./shell.module.css";

export type ShellMode = "push" | "overlay" | "mobile";

const PUSH = "(min-width: 1280px)";
const MOBILE = "(max-width: 1023.98px)";

function currentMode(): ShellMode {
  if (typeof window === "undefined") return "push";
  if (window.matchMedia(MOBILE).matches) return "mobile";
  return window.matchMedia(PUSH).matches ? "push" : "overlay";
}

/** Layout mode of the shell, following the window width. "push" on the server. */
export function useShellMode(): ShellMode {
  const [mode, setMode] = useState<ShellMode>("push");
  useEffect(() => {
    const a = window.matchMedia(PUSH);
    const b = window.matchMedia(MOBILE);
    const on = () => setMode(currentMode());
    on();
    a.addEventListener("change", on);
    b.addEventListener("change", on);
    return () => {
      a.removeEventListener("change", on);
      b.removeEventListener("change", on);
    };
  }, []);
  return mode;
}

function readStored(): string | null {
  try {
    return window.localStorage.getItem(NAV_STORAGE_KEY);
  } catch {
    return null;
  }
}

function writeNavState(open: boolean, persist: boolean) {
  if (persist) {
    try {
      window.localStorage.setItem(NAV_STORAGE_KEY, open ? "1" : "0");
    } catch {
      /* storage blocked */
    }
  }
  try {
    const params = new URLSearchParams(window.location.search);
    if (open) params.set(NAV_PARAM, "1");
    else params.delete(NAV_PARAM);
    const qs = params.toString().replace(/%2C/gi, ",").replace(/%3A/gi, ":");
    window.history.replaceState(null, "", `${window.location.pathname}${qs ? `?${qs}` : ""}${window.location.hash}`);
  } catch {
    /* no history */
  }
}

export interface AppShellProps {
  /** Centre of the page. Rendered inside `<main>` unless `mainAs="div"`. */
  children: ReactNode;
  /** Context panel under the unfolded tree (settings of the current view), an `<aside>`. */
  context?: ReactNode;
  /** Accessible name of the context panel (default "Réglages de la vue"). */
  contextLabel?: string;
  /** Right column, usually <RightTabs>. Below 1024 px it is expected to be a bottom sheet. */
  aside?: ReactNode;
  /** id of the main element, target of the skip link. */
  mainId?: string;
  /** Element of the centre: "div" when the page renders its own `<main>`. */
  mainAs?: "main" | "div";
  /** Skip link: target id (default `mainId`) and label (default "Aller au contenu"). */
  skipTarget?: string;
  skipLabel?: string;
  /** Unfolded state when neither the URL nor a stored preference says otherwise. */
  defaultNavOpen?: boolean;
  /** Optional tools present on the page (e.g. ["simuler"]); their nav entries are hidden otherwise. */
  optionalTools?: readonly Outil[];
  /** Mirrors the map bus into the URL (sel, panier, filtre, onglet, outil). Mount it once per page. */
  syncMapUrl?: boolean;
  bus?: MapBus;
  /** Extra class on the root (page variants). */
  className?: string;
}

/** Current query string (Next keeps it in step with replaceState); "" before hydration. */
function WithSearch({ children }: { children: (search: string) => ReactNode }) {
  const sp = useSearchParams();
  return <>{children(sp?.toString() ?? "")}</>;
}

/** Renders `children("")` on the server and in the static export, then the live query. */
function SearchAware({ children }: { children: (search: string) => ReactNode }) {
  return (
    <Suspense fallback={children("")}>
      <WithSearch>{children}</WithSearch>
    </Suspense>
  );
}

function MapUrlSync({ bus }: { bus: MapBus }) {
  useMapUrlSync(bus);
  return null;
}

export default function AppShell({
  children,
  context,
  contextLabel,
  aside,
  mainId = "contenu",
  mainAs = "main",
  skipTarget,
  skipLabel,
  defaultNavOpen = false,
  optionalTools,
  syncMapUrl = true,
  bus = defaultBus,
  className,
}: AppShellProps) {
  const t = useT("shell");
  const tc = useT("common");
  const { lang } = useLang();
  const mode = useShellMode();
  const pathname = usePathname() ?? "/";
  const map = useMapState(bus);

  // Before the first effect the server state is rendered: open on wide screens when the page
  // asks for it (data-nav="auto", resolved by CSS), so the map does not jump at hydration.
  const [open, setOpen] = useState(defaultNavOpen);
  const [resolved, setResolved] = useState(false);
  // Transitions only after a user action, never on the first paint.
  const [animate, setAnimate] = useState(false);
  const [focusReq, setFocusReq] = useState<{ section: SectionId | null; key: number }>({ section: null, key: 0 });
  const triggerRef = useRef<HTMLElement | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);

  // Initial state, once the width is known. The stored preference applies to the pushing column
  // only: an overlay or a drawer never opens by itself over the map.
  const readyMode = useRef<ShellMode | null>(null);
  useEffect(() => {
    if (readyMode.current === mode) return;
    const first = readyMode.current === null;
    readyMode.current = mode;
    setResolved(true);
    const search = window.location.search;
    const fromUrl = new URLSearchParams(search).get(NAV_PARAM);
    if (mode === "mobile") {
      setOpen(false);
      return;
    }
    if (first || fromUrl === null) {
      setOpen(readNavOpen(search, mode === "push" ? readStored() : null, mode === "push" ? defaultNavOpen : false));
    }
  }, [mode, defaultNavOpen]);

  const isOverlay = open && mode !== "push";

  const setNav = useCallback(
    (next: boolean, opts: { trigger?: HTMLElement | null; restoreFocus?: boolean } = {}) => {
      setAnimate(true);
      if (next && opts.trigger) triggerRef.current = opts.trigger;
      setOpen(next);
      if (mode !== "mobile") writeNavState(next, mode === "push");
      if (!next && opts.restoreFocus) {
        const back = triggerRef.current ?? toggleRef.current;
        triggerRef.current = null;
        requestAnimationFrame(() => back?.focus());
      }
    },
    [mode],
  );

  // Escape closes the overlay or the drawer first (RightTabs leaves Escape alone meanwhile).
  useEffect(() => {
    if (!isOverlay) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault();
      setNav(false, { restoreFocus: true });
    };
    const onPointer = (e: PointerEvent) => {
      const panel = panelRef.current;
      if (!panel || panel.contains(e.target as Node)) return;
      // Bottom bar buttons manage the drawer themselves.
      if ((e.target as Element).closest?.("[data-shell-bottom]")) return;
      setNav(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [isOverlay, setNav]);

  // Mobile drawer: focus moves inside when it opens.
  useEffect(() => {
    if (mode === "mobile" && open && !focusReq.section) {
      requestAnimationFrame(() => panelRef.current?.querySelector<HTMLElement>("[data-nav-item]")?.focus());
    }
  }, [mode, open, focusReq.section]);

  const onNavigate = useCallback(() => {
    if (mode !== "push") setNav(false);
  }, [mode, setNav]);

  const requestExpand = useCallback(
    (section: SectionId) => {
      setFocusReq((r) => ({ section, key: r.key + 1 }));
      setNav(true, { trigger: document.activeElement as HTMLElement | null });
    },
    [setNav],
  );

  const activeFor = (search: string) =>
    activeEntry({
      path: pathname,
      search,
      onglet: pathname === "/" ? map.onglet : null,
      outil: pathname === "/" ? map.outil : undefined,
    });

  const Main = mainAs;
  const skipId = skipTarget ?? mainId;
  const expanded = open || mode === "mobile";

  return (
    <div
      className={`${s.shell} ${className ?? ""}`}
      data-nav={!resolved ? (defaultNavOpen ? "auto" : "closed") : open ? "open" : "closed"}
      data-nav-overlay={isOverlay ? "open" : undefined}
      data-animate={animate ? "true" : undefined}
      data-has-aside={aside ? "true" : undefined}
    >
      <a className="skip-link" href={`#${skipId}`}>
        {skipLabel ?? tc("evitement.contenu")}
      </a>

      {lang === "mos" && (
        // The mention stays in French: it is addressed to readers of the French reference.
        <p className={s.mtBanner} role="note" lang="fr">
          <span className="badge-mt">{translate("fr", "common", "mention.mt").text}</span>
        </p>
      )}

      <div className={s.body}>
        <div className={s.navCol}>
          <div
            ref={panelRef}
            className={s.navPanel}
            id="shell-nav-panel"
            data-mobile-open={mode === "mobile" && open ? "true" : undefined}
          >
            <header className={s.navHead}>
              <button
                ref={toggleRef}
                type="button"
                className={s.navToggle}
                aria-expanded={open}
                aria-controls="shell-nav-panel"
                aria-label={mode === "mobile" ? t("nav.fermer") : open ? t("nav.replier") : t("nav.deplier")}
                title={mode === "mobile" ? t("nav.fermer") : open ? t("nav.replier") : t("nav.deplier")}
                onClick={(e) => {
                  if (mode === "mobile") setNav(false, { restoreFocus: true });
                  else setNav(!open, { trigger: e.currentTarget });
                }}
              >
                <Icon name={mode === "mobile" ? "close" : "menu"} />
              </button>
              <SearchAware>
                {(search) => (
                  <Link
                    className={s.brand}
                    href={hrefFor({ path: "/" }, pathname, search)}
                    {...tc.attrs("app.titre_court")}
                  >
                    {tc("app.titre_court")}
                  </Link>
                )}
              </SearchAware>
            </header>

            <nav className={s.navScroll} aria-label={t("nav.titre")}>
              <Suspense fallback={null}>
                <SideNav
                  expanded={expanded}
                  onRequestExpand={requestExpand}
                  onNavigate={onNavigate}
                  optionalTools={optionalTools}
                  focusSection={focusReq.section}
                  focusKey={focusReq.key}
                  bus={bus}
                />
              </Suspense>
            </nav>

            {context && expanded && (
              <aside className={s.context} aria-label={contextLabel ?? t("contexte.titre")}>
                {context}
              </aside>
            )}

            <section className={s.navFoot} aria-label={t("pied.titre")}>
              <LangSwitch compact={!expanded} />
              {expanded ? (
                <Link className={s.footLink} href="/methode" onClick={onNavigate}>
                  {t("pied.methode")}
                </Link>
              ) : null}
            </section>
          </div>
        </div>

        <Main id={mainId} className={s.main} inert={mode === "mobile" && open ? true : undefined} tabIndex={-1}>
          <ApiWakeNotice />
          {children}
        </Main>

        {aside ? (
          <div className={s.asideCol} inert={mode === "mobile" && open ? true : undefined}>
            {aside}
          </div>
        ) : null}
      </div>

      <nav className={s.bottom} aria-label={t("bas.titre")} data-shell-bottom="">
        <SearchAware>
          {(search) => {
            const active = activeFor(search);
            return (
              <ul>
                {BOTTOM_BAR.map((b) => {
                  const label = t(b.labelKey);
                  const isActive =
                    "target" in b
                      ? b.id === "carte"
                        ? active.section === "atlas"
                        : active.section === b.id
                      : b.id === "decider"
                        ? active.section === "decider"
                        : false;
                  if ("target" in b) {
                    return (
                      <li key={b.id}>
                        <Link
                          className={s.bottomBtn}
                          href={hrefFor(b.target, pathname, search)}
                          aria-current={isActive ? "page" : undefined}
                          onClick={(e) => {
                            if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                            if (open) setNav(false);
                            if (followInPlace(b.target, bus)) e.preventDefault();
                          }}
                          {...t.attrs(b.labelKey)}
                        >
                          <Icon name={b.icon} />
                          <span>{label}</span>
                        </Link>
                      </li>
                    );
                  }
                  const opensThis = open && focusReq.section === b.opens;
                  return (
                    <li key={b.id}>
                      <button
                        type="button"
                        className={s.bottomBtn}
                        aria-expanded={opensThis}
                        aria-controls="shell-nav-panel"
                        aria-current={isActive ? "true" : undefined}
                        onClick={(e) => {
                          if (opensThis) {
                            setNav(false, { restoreFocus: true });
                            return;
                          }
                          setFocusReq((r) => ({ section: b.opens, key: r.key + 1 }));
                          setNav(true, { trigger: e.currentTarget });
                        }}
                        {...t.attrs(b.labelKey)}
                      >
                        <Icon name={b.icon} />
                        <span>{label}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            );
          }}
        </SearchAware>
      </nav>

      {syncMapUrl ? <MapUrlSync bus={bus} /> : null}
    </div>
  );
}
