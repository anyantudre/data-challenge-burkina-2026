"use client";
// Navigation tree of the shell. Unfolded: one disclosure per section (button + list of links).
// Folded (56 px rail): one icon button per section, which unfolds the rail on that section.
// Keyboard: up and down arrows move between visible entries, right opens a section or enters it,
// left closes it or goes back to its title, Home and End jump to the ends.
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import type { Outil } from "@/lib/agentTypes";
import { useT } from "@/lib/i18n";
import { mapBus as defaultBus, useMapState, type MapBus } from "@/lib/mapBus";
import { Icon } from "./icons";
import { NAV_TREE, activeEntry, hrefFor, mergeParams, normalisePath, type NavTarget, type SectionId } from "./navTree";
import s from "./shell.module.css";

export interface SideNavProps {
  /** Labels visible (unfolded rail, mobile drawer) or icons only (56 px rail). */
  expanded: boolean;
  /** Asked by an icon of the folded rail: unfold, with this section open. */
  onRequestExpand?: (section: SectionId) => void;
  /** Called after an entry has been followed (closes an overlay or the drawer). */
  onNavigate?: () => void;
  /** Optional tools present on the page (the plan marks "simuler" as removable). */
  optionalTools?: readonly Outil[];
  /** Section to open and focus (mobile bar "Décider"); changes of `focusKey` re-apply it. */
  focusSection?: SectionId | null;
  focusKey?: number;
  bus?: MapBus;
}

/** Location hash, kept in sync with hash changes. */
function useHash(): string {
  const [hash, setHash] = useState("");
  useEffect(() => {
    const on = () => setHash(window.location.hash);
    on();
    window.addEventListener("hashchange", on);
    window.addEventListener("popstate", on);
    return () => {
      window.removeEventListener("hashchange", on);
      window.removeEventListener("popstate", on);
    };
  }, []);
  return hash;
}

/**
 * Follows `target` without a page load when it stays on the same path: query merged with
 * replaceState (Next keeps useSearchParams in step), bus requests applied, hash scrolled to.
 * Returns false when the link must be followed normally.
 */
export function followInPlace(target: NavTarget, bus: MapBus): boolean {
  if (typeof window === "undefined") return false;
  if (normalisePath(window.location.pathname) !== target.path) return false;
  if (!target.params && !target.bus && !target.hash) return false;
  const params = mergeParams(new URLSearchParams(window.location.search), target.params);
  const qs = params.toString().replace(/%2C/gi, ",").replace(/%3A/gi, ":");
  const hash = target.hash ? `#${target.hash}` : "";
  window.history.replaceState(null, "", `${window.location.pathname}${qs ? `?${qs}` : ""}${hash}`);
  if (target.bus?.outil !== undefined) bus.apply({ type: "set_outil", outil: target.bus.outil });
  if (target.bus?.onglet !== undefined) bus.apply({ type: "set_onglet", onglet: target.bus.onglet });
  if (target.hash) {
    const el = document.getElementById(target.hash);
    if (el) {
      el.scrollIntoView({ block: "start" });
      // Moves the reading position too (screen readers, next Tab).
      if (!el.hasAttribute("tabindex")) el.setAttribute("tabindex", "-1");
      el.focus({ preventScroll: true });
    }
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  }
  return true;
}

export default function SideNav({
  expanded,
  onRequestExpand,
  onNavigate,
  optionalTools = [],
  focusSection = null,
  focusKey = 0,
  bus = defaultBus,
}: SideNavProps) {
  const t = useT("shell");
  const pathname = usePathname() ?? "/";
  const search = useSearchParams();
  const hash = useHash();
  const map = useMapState(bus);
  const onAtlas = normalisePath(pathname) === "/";
  const searchStr = search?.toString() ?? "";

  const active = useMemo(
    () =>
      activeEntry({
        path: pathname,
        search: searchStr,
        hash,
        onglet: onAtlas ? map.onglet : null,
        outil: onAtlas ? map.outil : undefined,
      }),
    [pathname, searchStr, hash, onAtlas, map.onglet, map.outil],
  );

  const tree = useMemo(
    () =>
      NAV_TREE.map((sec) => ({
        ...sec,
        children: sec.children.filter((c) => !c.optional || optionalTools.includes(c.id.split(".")[1] as Outil)),
      })),
    [optionalTools],
  );

  // Every section starts folded: five short lines to scan. The active one is marked, and it opens
  // only when the location changes afterwards (a tool chosen from the map or the assistant).
  const [openSections, setOpenSections] = useState<Set<SectionId>>(() => new Set());
  const seenSection = useRef(false);
  useEffect(() => {
    if (!seenSection.current) {
      seenSection.current = true;
      return;
    }
    if (active.section)
      setOpenSections((prev) => (prev.has(active.section!) ? prev : new Set(prev).add(active.section!)));
  }, [active.section]);

  const rootRef = useRef<HTMLDivElement>(null);
  const pendingFocus = useRef<SectionId | null>(null);

  const focusFirstChild = useCallback((id: SectionId) => {
    const root = rootRef.current;
    if (!root) return false;
    const visible = (sel: string) =>
      Array.from(root.querySelectorAll<HTMLElement>(sel)).find((e) => e.offsetParent !== null) ?? null;
    const leaf = visible(`[data-section="${id}"] [data-nav-leaf]`);
    // Leaves exist but their list is still hidden: wait for the next render.
    if (!leaf && root.querySelector(`[data-section="${id}"] ul [data-nav-leaf]`)) return false;
    const el = leaf ?? visible(`[data-section="${id}"] [data-nav-item]`);
    el?.focus();
    return !!el && document.activeElement === el;
  }, []);

  // After the rail unfolds on a section, focus moves to that section's first entry.
  useEffect(() => {
    if (expanded && pendingFocus.current) {
      const id = pendingFocus.current;
      pendingFocus.current = null;
      requestAnimationFrame(() => focusFirstChild(id));
    }
  }, [expanded, focusFirstChild]);

  useEffect(() => {
    if (!focusSection) return;
    setOpenSections((prev) => new Set(prev).add(focusSection));
    pendingFocus.current = focusSection;
    if (expanded) {
      // The section's list opens in the next render: try for a few frames.
      let tries = 10;
      const step = () => {
        if (!pendingFocus.current) return;
        if (focusFirstChild(pendingFocus.current)) pendingFocus.current = null;
        else if (--tries > 0) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    }
    // focusKey re-applies the same section (two taps on the same bar entry).
  }, [focusSection, focusKey, expanded, focusFirstChild]);

  const toggle = (id: SectionId) =>
    setOpenSections((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const follow = (target: NavTarget) => (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    if (followInPlace(target, bus)) e.preventDefault();
    onNavigate?.();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const root = rootRef.current;
    if (!root) return;
    const items = Array.from(root.querySelectorAll<HTMLElement>("[data-nav-item]")).filter(
      (el) => el.offsetParent !== null,
    );
    const i = items.indexOf(document.activeElement as HTMLElement);
    if (i < 0) return;
    const cur = items[i];
    const sectionId = cur.closest<HTMLElement>("[data-section]")?.dataset.section as SectionId | undefined;
    const isHeader = cur.hasAttribute("aria-expanded");
    let next: HTMLElement | undefined;
    switch (e.key) {
      case "ArrowDown":
        next = items[(i + 1) % items.length];
        break;
      case "ArrowUp":
        next = items[(i - 1 + items.length) % items.length];
        break;
      case "Home":
        next = items[0];
        break;
      case "End":
        next = items[items.length - 1];
        break;
      case "ArrowRight":
        if (!expanded || !sectionId) return;
        if (isHeader && cur.getAttribute("aria-expanded") === "false") {
          toggle(sectionId);
          e.preventDefault();
          return;
        }
        if (isHeader) next = items[i + 1]?.closest(`[data-section="${sectionId}"]`) ? items[i + 1] : undefined;
        break;
      case "ArrowLeft":
        if (!expanded || !sectionId) return;
        if (isHeader && cur.getAttribute("aria-expanded") === "true") {
          toggle(sectionId);
          e.preventDefault();
          return;
        }
        if (!isHeader)
          next = root.querySelector<HTMLElement>(`[data-section="${sectionId}"] [aria-expanded]`) ?? undefined;
        break;
      default:
        return;
    }
    if (next) {
      e.preventDefault();
      next.focus();
    }
  };

  return (
    <div ref={rootRef} className={s.tree} data-expanded={expanded ? "true" : "false"} onKeyDown={onKeyDown}>
      <ul className={s.treeList}>
        {tree.map((sec) => {
          const isActive = active.section === sec.id;
          const label = t(sec.labelKey);
          const attrs = t.attrs(sec.labelKey);
          const panelId = `nav-sec-${sec.id}`;
          const open = openSections.has(sec.id);
          const leafless = sec.children.length === 0;

          if (!expanded) {
            // Folded rail: icons only, the name is the accessible label and the tooltip.
            const common = {
              className: s.railBtn,
              "data-nav-item": "",
              "data-active": isActive ? "true" : undefined,
              "aria-label": label,
              title: label,
            };
            return (
              <li key={sec.id} data-section={sec.id}>
                {leafless ? (
                  <Link
                    href={hrefFor(sec.target, pathname, searchStr)}
                    onClick={follow(sec.target)}
                    aria-current={isActive ? "page" : undefined}
                    {...common}
                  >
                    <Icon name={sec.icon} />
                  </Link>
                ) : (
                  <button
                    type="button"
                    {...common}
                    aria-current={isActive ? "true" : undefined}
                    onClick={() => {
                      setOpenSections((prev) => new Set(prev).add(sec.id));
                      pendingFocus.current = sec.id;
                      onRequestExpand?.(sec.id);
                    }}
                  >
                    <Icon name={sec.icon} />
                  </button>
                )}
              </li>
            );
          }

          return (
            <li key={sec.id} data-section={sec.id} className={s.section}>
              {leafless ? (
                <Link
                  href={hrefFor(sec.target, pathname, searchStr)}
                  onClick={follow(sec.target)}
                  className={s.sectionHead}
                  data-nav-item=""
                  data-nav-leaf=""
                  data-active={isActive ? "true" : undefined}
                  aria-current={isActive ? "page" : undefined}
                >
                  <Icon name={sec.icon} className={s.sectionIcon} />
                  <span className={s.sectionLabel} {...attrs}>
                    {label}
                  </span>
                </Link>
              ) : (
                <>
                  <button
                    type="button"
                    className={s.sectionHead}
                    data-nav-item=""
                    data-active={isActive ? "true" : undefined}
                    aria-expanded={open}
                    aria-controls={panelId}
                    onClick={() => toggle(sec.id)}
                  >
                    <Icon name={sec.icon} className={s.sectionIcon} />
                    <span className={s.sectionLabel} {...attrs}>
                      {label}
                    </span>
                    <Icon name="chevron" size="sm" className={s.chevron} />
                  </button>
                  <ul id={panelId} className={s.leaves} hidden={!open}>
                    {sec.children.map((leaf) => {
                      const current = active.leaf === leaf.id;
                      return (
                        <li key={leaf.id}>
                          <Link
                            href={hrefFor(leaf.target, pathname, searchStr)}
                            onClick={follow(leaf.target)}
                            className={s.leaf}
                            data-nav-item=""
                            data-nav-leaf=""
                            aria-current={current ? (leaf.target.hash ? "location" : "page") : undefined}
                          >
                            <Icon name={leaf.icon} size="sm" className={s.leafIcon} />
                            <span {...t.attrs(leaf.labelKey)}>{t(leaf.labelKey)}</span>
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                </>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
