"use client";
// Shell shared by the pages: top bar (menu, brand, command bar, method link, language, theme,
// panel button), icon rail on the left, main column, optional right column (RightTabs), status of
// the page in the page itself. Below 1024 px the rail gives way to a bottom bar of five entries.
// Layout is pure CSS (shell.module.css); this component holds the drawer, the command bar and
// their keyboard behaviour.
//
// The whole tree lives in a drawer over the page at every width (menu button, "Plus" on phones,
// `nav=1` in the URL): Escape or the veil closes it and gives the focus back to its button. The
// command bar opens with Ctrl+K or "/" (outside a field).
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { IconButton } from "@/components/ui/Button";
import ThemeButton from "@/components/ui/ThemeButton";
import { setTheme, useTheme } from "@/components/ui/ThemeToggle";
import type { Outil } from "@/lib/agentTypes";
import { translate, useLang, useT } from "@/lib/i18n";
import { mapBus as defaultBus, useMapState, useMapUrlSync, type MapBus } from "@/lib/mapBus";
import ApiWakeNotice from "./ApiWakeNotice";
import CommandPalette, { type CommandUnits, type ShellCommand } from "./CommandPalette";
import { Icon } from "./icons";
import LangSwitch from "./LangSwitch";
import { BOTTOM_BAR, NAV_PARAM, NAV_TREE, activeEntry, hrefFor, type NavTarget } from "./navTree";
import { panelStore, usePanel } from "./panelStore";
import SideNav, { followInPlace } from "./SideNav";
import s from "./shell.module.css";

export type { CommandUnits, ShellCommand };

/** Path of the previous page of this tab: focus goes to the new page's h1 only on a real change. */
let lastPath: string | null = null;

/** Moves the focus to the page title (tabIndex -1), once it is rendered. */
function focusTitle(tries = 20) {
  const h1 = document.querySelector<HTMLElement>("h1");
  if (!h1) {
    if (tries > 0) requestAnimationFrame(() => focusTitle(tries - 1));
    return;
  }
  if (!h1.hasAttribute("tabindex")) h1.setAttribute("tabindex", "-1");
  h1.focus();
}

/** Extra skip link (after "Aller au contenu" or "Aller à la carte"). */
export interface SkipLink {
  label: string;
  href: string;
  onActivate?: () => void;
}


export interface AppShellProps {
  /** Centre of the page. Rendered inside `<main>` unless `mainAs="div"`. */
  children: ReactNode;
  /** More of the page in the drawer, under the tree (sources and coverage of the view), an `<aside>`. */
  context?: ReactNode;
  /** Accessible name of the context block (default "Source et couverture"). */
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
  /** More skip links (e.g. "Aller à l'assistant" on the atlas). */
  moreSkips?: SkipLink[];
  /** Optional tools present on the page (e.g. ["simuler"]); their nav entries are hidden otherwise. */
  optionalTools?: readonly Outil[];
  /** Commands of the page offered by the command bar (views, years, export). */
  commands?: ShellCommand[];
  /** Units the command bar can open (atlas). */
  commandUnits?: CommandUnits | null;
  /** The page answers [ ] and Space (year strip): listed in the drawer's shortcuts. */
  mapKeys?: boolean;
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

/** Typing in a field: single-key shortcuts stay out of the way. */
export function isTyping(e: KeyboardEvent): boolean {
  const el = e.target as HTMLElement | null;
  return !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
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
  moreSkips,
  optionalTools,
  commands,
  commandUnits,
  mapKeys = false,
  syncMapUrl = true,
  bus = defaultBus,
  className,
}: AppShellProps) {
  const t = useT("shell");
  const tc = useT("common");
  const ta = useT("atlas");
  const { lang, setLang } = useLang();
  const theme = useTheme();
  const router = useRouter();
  const pathname = usePathname() ?? "/";
  const map = useMapState(bus);
  const panel = usePanel();

  const [drawer, setDrawer] = useState(false);
  const [palette, setPalette] = useState(false);
  const triggerRef = useRef<HTMLElement | null>(null);
  const drawerRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLButtonElement>(null);
  const paletteFrom = useRef<HTMLElement | null>(null);

  const openDrawer = useCallback((trigger: HTMLElement | null) => {
    triggerRef.current = trigger;
    setDrawer(true);
    // The drawer stops being inert in the next render: focus its first entry then.
    let tries = 10;
    const step = () => {
      const el = drawerRef.current;
      const first = el && !el.inert ? el.querySelector<HTMLElement>("[data-nav-item]") : null;
      if (first) first.focus();
      else if (--tries > 0) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }, []);
  const closeDrawer = useCallback((restoreFocus = true) => {
    setDrawer(false);
    if (!restoreFocus) return;
    const back = triggerRef.current ?? menuRef.current;
    triggerRef.current = null;
    requestAnimationFrame(() => back?.focus());
  }, []);

  // `nav=1` in a shared link opens the drawer once.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get(NAV_PARAM) === "1") openDrawer(null);
  }, [openDrawer]);

  const openPalette = useCallback(() => {
    paletteFrom.current = document.activeElement as HTMLElement | null;
    setDrawer(false);
    setPalette(true);
  }, []);
  const closePalette = useCallback(() => {
    setPalette(false);
    const back = paletteFrom.current;
    paletteFrom.current = null;
    requestAnimationFrame(() => back?.focus?.());
  }, []);

  // Escape closes the drawer (RightTabs leaves Escape alone meanwhile).
  useEffect(() => {
    if (!drawer) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault();
      closeDrawer();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [drawer, closeDrawer]);

  // Ctrl+K (or Cmd+K) everywhere, "/" outside a field: the command bar.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === "k" || e.key === "K")) {
        e.preventDefault();
        if (palette) closePalette();
        else openPalette();
        return;
      }
      if (e.key === "/" && !palette && !e.ctrlKey && !e.metaKey && !e.altKey && !isTyping(e)) {
        e.preventDefault();
        openPalette();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [palette, openPalette, closePalette]);

  // A new page (not the first one, not a change of query on the same page): focus on its title.
  useEffect(() => {
    const prev = lastPath;
    lastPath = pathname;
    if (prev !== null && prev !== pathname) focusTitle();
  }, [pathname]);

  const go = useCallback(
    (target: NavTarget) => {
      if (followInPlace(target, bus)) return;
      router.push(hrefFor(target, pathname, window.location.search));
    },
    [bus, router, pathname],
  );

  // Commands of every page: the tree (decision tools, pages) and the interface.
  const allCommands = useMemo<ShellCommand[]>(() => {
    const nav: ShellCommand[] = [];
    for (const sec of NAV_TREE) {
      const leaves = sec.children.filter((c) => !c.optional || (optionalTools ?? []).includes(c.id.split(".")[1] as Outil));
      const group = sec.id === "decider" ? "decider" : "aller";
      if (sec.id !== "decider") nav.push({ id: sec.id, group, label: t(sec.labelKey), icon: sec.icon, run: () => go(sec.target) });
      for (const c of leaves) nav.push({ id: c.id, group, label: t(c.labelKey), icon: c.icon, run: () => go(c.target) });
    }
    const other = lang === "mos" ? "fr" : "mos";
    const ui: ShellCommand[] = [
      { id: "langue", group: "interface", icon: "langue", label: t(`commande.langue_${other}`), run: () => setLang(other) },
      {
        id: "theme",
        group: "interface",
        icon: theme === "dark" ? "sun" : "moon",
        label: t(theme === "dark" ? "theme.passer_clair" : "theme.passer_sombre"),
        run: () => setTheme(theme === "dark" ? "light" : "dark"),
      },
    ];
    return [...(commands ?? []), ...nav, ...ui];
  }, [commands, optionalTools, lang, theme, t, go, setLang]);

  const activeFor = (search: string) =>
    activeEntry({
      path: pathname,
      search,
      onglet: pathname === "/" ? map.onglet : null,
      outil: pathname === "/" ? map.outil : undefined,
    });

  const Main = mainAs;
  const skipId = skipTarget ?? mainId;
  // The drawer and the command bar are modal: the rest of the page is inert meanwhile.
  const hidden = drawer || palette ? true : undefined;

  return (
    <div className={`${s.shell} ${className ?? ""}`} data-has-aside={aside ? "true" : undefined}>
      <a className="skip-link" href={`#${skipId}`} inert={hidden}>
        {skipLabel ?? tc("evitement.contenu")}
      </a>
      {moreSkips?.map((k) => (
        <a
          key={k.href}
          className="skip-link"
          href={k.href}
          inert={hidden}
          onClick={(e) => {
            if (!k.onActivate) return;
            e.preventDefault();
            k.onActivate();
          }}
        >
          {k.label}
        </a>
      ))}

      {lang === "mos" && <MtNotice />}

      <header className={s.topbar} inert={hidden}>
        <button
          ref={menuRef}
          type="button"
          className={s.menuBtn}
          aria-expanded={drawer}
          aria-controls="shell-drawer"
          aria-label={t("nav.menu")}
          title={t("nav.menu")}
          onClick={(e) => (drawer ? closeDrawer() : openDrawer(e.currentTarget))}
        >
          <span className={s.bars} aria-hidden="true">
            <span />
            <span />
            <span />
          </span>
        </button>
        <Brand className={s.brand} pathname={pathname}>
          <span className={s.brandTag} {...ta.attrs("titre")}>
            {ta("titre")}
          </span>
        </Brand>
        <button
          type="button"
          className={s.cmdTrigger}
          onClick={openPalette}
          aria-haspopup="dialog"
          aria-keyshortcuts="Control+K /"
          aria-label={t("commande.ouvrir")}
        >
          <Icon name="search" />
          <span className={s.cmdText}>{t("commande.declencheur")}</span>
          <span className={s.cmdKeys} aria-hidden="true">
            <kbd>Ctrl</kbd>
            <kbd>K</kbd>
          </span>
        </button>
        <div className={s.topEnd}>
          <SearchAware>
            {(search) => (
              <Link
                className={s.headLink}
                href={hrefFor({ path: "/methode" }, pathname, search)}
                aria-current={pathname === "/methode" ? "page" : undefined}
              >
                <Icon name="methode" />
                <span {...t.attrs("nav.methode")}>{t("nav.methode")}</span>
              </Link>
            )}
          </SearchAware>
          <LangSwitch className={s.lang} />
          <ThemeButton />
          {aside ? (
            <IconButton
              icon="panneau"
              className={s.panelBtn}
              label={t(panel.open ? "onglets.replier" : "onglets.ouvrir")}
              title={t(panel.open ? "onglets.replier" : "onglets.ouvrir")}
              aria-expanded={panel.open}
              aria-controls="shell-panel"
              onClick={() => panelStore.setOpen(!panel.open)}
            />
          ) : null}
        </div>
      </header>

      <div className={s.body}>
        <div className={s.rail} inert={hidden}>
          <nav aria-label={t("nav.titre")}>
            <Suspense fallback={null}>
              <SideNav expanded={false} optionalTools={optionalTools} bus={bus} />
            </Suspense>
          </nav>
          <button type="button" className={`${s.railBtn} ${s.railEnd}`} onClick={openPalette} aria-label={t("commande.titre")}>
            <Icon name="command" size="lg" />
            <span className={s.tip} aria-hidden="true">
              {t("commande.titre_touches")}
            </span>
          </button>
        </div>

        <Main id={mainId} className={s.main} inert={hidden} tabIndex={-1}>
          <ApiWakeNotice />
          {children}
        </Main>

        {aside ? (
          <div className={s.asideCol} inert={hidden}>
            {aside}
          </div>
        ) : null}
      </div>

      <nav className={s.bottom} aria-label={t("bas.titre")} data-shell-bottom="" inert={hidden}>
        <SearchAware>
          {(search) => {
            const active = activeFor(search);
            const onAtlas = pathname === "/";
            return (
              <ul>
                {BOTTOM_BAR.map((b) => {
                  const label = t(b.labelKey);
                  if (!("target" in b)) {
                    return (
                      <li key={b.id}>
                        <button
                          type="button"
                          className={s.bottomBtn}
                          aria-expanded={drawer}
                          aria-controls="shell-drawer"
                          onClick={(e) => openDrawer(e.currentTarget)}
                          {...t.attrs(b.labelKey)}
                        >
                          <Icon name={b.icon} size="lg" />
                          <span>{label}</span>
                        </button>
                      </li>
                    );
                  }
                  const isActive =
                    b.id === "carte"
                      ? active.section === "atlas" && !(onAtlas && map.onglet === "selection")
                      : b.id === "decider"
                        ? active.section === "decider" || (onAtlas && map.onglet === "selection")
                        : active.section === b.id;
                  const raises = b.id === "decider" || b.id === "assistant";
                  return (
                    <li key={b.id}>
                      <Link
                        className={s.bottomBtn}
                        href={hrefFor(b.target, pathname, search)}
                        aria-current={isActive ? "page" : undefined}
                        onClick={(e) => {
                          if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                          if (followInPlace(b.target, bus)) e.preventDefault();
                          if (raises) panelStore.raise("moitie");
                        }}
                        {...t.attrs(b.labelKey)}
                      >
                        <Icon name={b.icon} size="lg" />
                        <span>{label}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            );
          }}
        </SearchAware>
      </nav>

      <div className={s.scrim} data-open={drawer || undefined} onClick={() => closeDrawer(false)} aria-hidden="true" />
      <div
        ref={drawerRef}
        id="shell-drawer"
        className={s.drawer}
        role="dialog"
        aria-modal="true"
        aria-label={t("nav.menu")}
        data-open={drawer || undefined}
        inert={drawer ? undefined : true}
      >
        <div className={s.drawerHead}>
          <Brand className={s.brand} pathname={pathname} />
          <IconButton icon="close" label={t("nav.fermer")} title={t("nav.fermer")} onClick={() => closeDrawer()} />
        </div>
        <div className={s.drawerBody}>
          <nav aria-label={t("nav.titre")}>
            <h2 className={s.drawerTitle}>{t("nav.titre")}</h2>
            <Suspense fallback={null}>
              <SideNav expanded optionalTools={optionalTools} onNavigate={() => closeDrawer(false)} bus={bus} />
            </Suspense>
          </nav>
          <section className={s.shortcuts} aria-labelledby="shell-raccourcis">
            <h2 id="shell-raccourcis">{t("raccourcis.titre")}</h2>
            <dl>
              <dt>
                <kbd>Ctrl</kbd>
                <kbd>K</kbd>
              </dt>
              <dd>{t("raccourcis.commande")}</dd>
              <dt>
                <kbd>/</kbd>
              </dt>
              <dd>{t("raccourcis.recherche")}</dd>
              {mapKeys ? (
                <>
                  <dt>
                    <kbd>[</kbd>
                    <kbd>]</kbd>
                  </dt>
                  <dd>{t("raccourcis.annee")}</dd>
                  <dt>
                    <kbd>{t("touche.espace")}</kbd>
                  </dt>
                  <dd>{t("raccourcis.lecture")}</dd>
                  <dt>
                    <kbd>+</kbd>
                    <kbd>-</kbd>
                  </dt>
                  <dd>{t("raccourcis.zoom")}</dd>
                </>
              ) : null}
            </dl>
          </section>
          {context ? (
            <aside className={s.context} aria-label={contextLabel ?? t("contexte.sources")}>
              {context}
            </aside>
          ) : null}
        </div>
      </div>

      {palette ? <CommandPalette commands={allCommands} units={commandUnits} onClose={closePalette} /> : null}

      {syncMapUrl ? <MapUrlSync bus={bus} /> : null}
    </div>
  );
}

/**
 * Lockup of the brand, a link to the map: one drawing per theme, and the small symbol where the
 * lockup has no room (CSS shows one). Fixed height, width from the drawing, never distorted.
 */
function Brand({ className, pathname, children }: { className: string; pathname: string; children?: ReactNode }) {
  const t = useT("shell");
  return (
    <SearchAware>
      {(search) => (
        <Link className={className} href={hrefFor({ path: "/" }, pathname, search)} aria-label={t("marque.accueil")}>
          <Image className={s.logoLight} src="/brand/logo.svg" alt="" width={107} height={28} unoptimized />
          <Image className={s.logoDark} src="/brand/logo-dark.svg" alt="" width={107} height={28} unoptimized />
          <Image className={s.symLight} src="/brand/symbol.svg" alt="" width={28} height={28} unoptimized />
          <Image className={s.symDark} src="/brand/symbol-dark.svg" alt="" width={28} height={28} unoptimized />
          {children}
        </Link>
      )}
    </SearchAware>
  );
}

/**
 * Notice of the Mooré interface, a named region at the top of every page: the Mooré sentence first
 * (when the catalogue has one), then the French mention, complete and at body size, because it
 * is a mention of honesty for the readers of the French reference.
 */
function MtNotice() {
  const mos = translate("mos", "shell", "bandeau.mt");
  return (
    <section className={s.mtBanner} aria-label={translate("fr", "shell", "bandeau.titre").text} lang="fr">
      {mos.lang === "mos" ? (
        <span lang="mos" className={s.mtMos}>
          {mos.text}
        </span>
      ) : null}
      <span>{translate("fr", "shell", "bandeau.mt").text}</span>
    </section>
  );
}
