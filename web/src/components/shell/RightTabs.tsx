"use client";
// Generic right panel: tabs (role=tablist, arrows, Home, End), an icon over each label and an
// indicator that slides under the active one, whose active tab is the `onglet` of the map bus (so
// it lives in the URL, `onglet=`). Foldable from the top bar (panelStore) to a column of icons on
// wide screens; a bottom sheet with three heights below 1024 px. Every panel stays mounted (hidden
// when inactive) so a conversation or a form keeps its state.
import {
  useCallback,
  useEffect,
  type CSSProperties,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import type { Onglet } from "@/lib/agentTypes";
import { useT } from "@/lib/i18n";
import { mapBus as defaultBus, useMapState, type MapBus } from "@/lib/mapBus";
import type { SheetHeight } from "@/lib/sheet";
import { Icon, type ShellIcon } from "./icons";
import { panelStore, usePanel } from "./panelStore";
import s from "./shell.module.css";

export interface RightTab {
  id: Onglet;
  /** Visible label; default: shell catalogue `onglets.<id>`. */
  label?: string;
  content: ReactNode;
  /** Short count or mark on the icon (e.g. basket size). */
  badge?: ReactNode;
  /** Icon over the label; default: the icon of the tab id. */
  icon?: ShellIcon;
}

const TAB_ICONS: Record<Onglet, ShellIcon> = {
  classement: "classement",
  unite: "unite",
  selection: "decider",
  assistant: "assistant",
};

export type { SheetHeight };
const HEIGHTS: SheetHeight[] = ["basse", "moitie", "haute"];

export interface RightTabsProps {
  tabs: RightTab[];
  /** Controlled unfolded state (wide screens). Uncontrolled: panelStore, kept in the URL as `droite=0`. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Accessible name of the panel (default "Panneau latéral"). */
  label?: string;
  /** Raises the sheet to mid height when the active tab changes from outside (map click, assistant). */
  raiseOnChange?: boolean;
  /** Stable prefix of the tab and panel ids (skip link targets); default: a generated id. */
  idPrefix?: string;
  bus?: MapBus;
}

const MOBILE = "(max-width: 1023.98px)";

function useMobile(): boolean {
  const [m, setM] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia(MOBILE);
    const on = () => setM(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return m;
}

export default function RightTabs({
  tabs,
  open: openProp,
  onOpenChange,
  label,
  raiseOnChange = true,
  idPrefix,
  bus = defaultBus,
}: RightTabsProps) {
  const t = useT("shell");
  const genId = useId();
  const uid = idPrefix ?? genId;
  const { onglet, highlighted } = useMapState(bus);
  const mobile = useMobile();
  const activeId: Onglet = tabs.some((x) => x.id === onglet) ? onglet : (tabs[0]?.id ?? onglet);

  const panel = usePanel();
  useEffect(() => {
    if (openProp === undefined) panelStore.readUrl();
  }, [openProp]);
  const open = openProp ?? panel.open;

  const [sheet, setSheet] = useState<SheetHeight>("basse");
  const [animate, setAnimate] = useState(false);
  const tabRefs = useRef(new Map<Onglet, HTMLButtonElement>());
  const stripRef = useRef(new Map<Onglet, HTMLButtonElement>());
  const handleRef = useRef<HTMLButtonElement>(null);

  const setOpen = useCallback(
    (next: boolean) => {
      setAnimate(true);
      if (openProp === undefined) panelStore.setOpen(next);
      onOpenChange?.(next);
    },
    [openProp, onOpenChange],
  );

  const select = useCallback(
    (id: Onglet) => {
      bus.apply({ type: "set_onglet", onglet: id });
    },
    [bus],
  );

  // Phones: a link that names a panel (unit=, onglet=, outil=) opens the sheet at mid height,
  // so its content is visible and not inert.
  const fromUrl = useRef(false);
  useEffect(() => {
    if (!mobile || fromUrl.current) return;
    fromUrl.current = true;
    const q = new URLSearchParams(window.location.search);
    if (q.get("unit") || q.get("onglet") || q.get("outil")) setSheet((h) => (h === "basse" ? "moitie" : h));
  }, [mobile]);

  // Phones: when the map changes under a full-height sheet (assistant answer), lower it to mid
  // height so the highlighted units can be seen.
  const hlKey = highlighted.join(",");
  const lastHl = useRef(hlKey);
  useEffect(() => {
    if (lastHl.current === hlKey) return;
    lastHl.current = hlKey;
    if (mobile && hlKey) setSheet((h) => (h === "haute" ? "moitie" : h));
  }, [hlKey, mobile]);

  // A tab chosen from outside (map click, assistant, navigation) unfolds the panel and raises the sheet.
  const lastOnglet = useRef(activeId);
  useEffect(() => {
    if (lastOnglet.current === activeId) return;
    lastOnglet.current = activeId;
    if (!raiseOnChange) return;
    if (mobile) setSheet((h) => (h === "basse" ? "moitie" : h));
    else if (!open) setOpen(true);
  }, [activeId, mobile, open, raiseOnChange, setOpen]);

  // Phones: the bottom bar's Décider and Assistant raise the sheet to mid height.
  const raiseN = panel.raise?.n ?? 0;
  const lastRaise = useRef(raiseN);
  useEffect(() => {
    if (lastRaise.current === raiseN) return;
    lastRaise.current = raiseN;
    const h = panelStore.get().raise?.height;
    if (mobile && h) {
      setAnimate(true);
      setSheet((cur) => (HEIGHTS.indexOf(cur) < HEIGHTS.indexOf(h) ? h : cur));
    }
  }, [raiseN, mobile]);

  const unfold = (id: Onglet) => {
    select(id);
    setOpen(true);
    requestAnimationFrame(() => tabRefs.current.get(id)?.focus());
  };

  const setSheetHeight = (h: SheetHeight, focusHandle = false) => {
    setAnimate(true);
    setSheet(h);
    if (focusHandle) requestAnimationFrame(() => handleRef.current?.focus());
  };

  // Escape lowers the sheet (mobile) once the navigation overlay is closed.
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (document.querySelector('[data-nav-overlay="open"]')) return;
      if (mobile && sheet !== "basse") {
        e.preventDefault();
        setSheetHeight("basse", true);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [mobile, sheet]);

  const onTabKey = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    let j: number | null = null;
    if (e.key === "ArrowRight") j = (i + 1) % tabs.length;
    else if (e.key === "ArrowLeft") j = (i - 1 + tabs.length) % tabs.length;
    else if (e.key === "Home") j = 0;
    else if (e.key === "End") j = tabs.length - 1;
    if (j === null) return;
    e.preventDefault();
    const id = tabs[j].id;
    select(id);
    tabRefs.current.get(id)?.focus();
  };

  // Dragging the handle: the sheet follows the finger, then snaps to the nearest height.
  const drag = useRef<{ y: number; moved: boolean } | null>(null);
  const justDragged = useRef(false);
  const onHandleDown = (e: PointerEvent<HTMLButtonElement>) => {
    drag.current = { y: e.clientY, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onHandleMove = (e: PointerEvent<HTMLButtonElement>) => {
    if (drag.current && Math.abs(e.clientY - drag.current.y) > 8) drag.current.moved = true;
  };
  const onHandleUp = (e: PointerEvent<HTMLButtonElement>) => {
    const d = drag.current;
    drag.current = null;
    justDragged.current = !!d?.moved;
    if (!d || !d.moved) return;
    const dy = e.clientY - d.y;
    const i = HEIGHTS.indexOf(sheet);
    const steps = Math.max(1, Math.round(Math.abs(dy) / (window.innerHeight / 3)));
    const next = dy < 0 ? Math.min(HEIGHTS.length - 1, i + steps) : Math.max(0, i - steps);
    setSheetHeight(HEIGHTS[next]);
  };
  const onHandleClick = () => {
    if (justDragged.current) {
      justDragged.current = false;
      return;
    }
    const i = HEIGHTS.indexOf(sheet);
    setSheetHeight(HEIGHTS[(i + 1) % HEIGHTS.length]);
  };

  const labelOf = (tab: RightTab) => tab.label ?? t(`onglets.${tab.id}`);
  const panelsInert = mobile && sheet === "basse";

  return (
    <aside
      id="shell-panel"
      className={s.right}
      aria-label={label ?? t("onglets.titre")}
      data-open={open ? "true" : "false"}
      data-sheet={sheet}
      data-animate={animate ? "true" : undefined}
    >
      {/* Folded (wide screens): a column of icons, one per tab, named by a tooltip. */}
      <div className={s.strip} hidden={open || mobile}>
        {tabs.map((tab) => (
          <button
            key={tab.id}
            ref={(el) => {
              if (el) stripRef.current.set(tab.id, el);
              else stripRef.current.delete(tab.id);
            }}
            type="button"
            className={s.stripTab}
            data-active={tab.id === activeId ? "true" : undefined}
            aria-label={labelOf(tab)}
            onClick={() => unfold(tab.id)}
          >
            <Icon name={tab.icon ?? TAB_ICONS[tab.id]} size="lg" />
            {tab.badge !== undefined && tab.badge !== null ? (
              <span className={s.tabBadge} aria-hidden="true">
                {tab.badge}
              </span>
            ) : null}
            <span className={s.tip} aria-hidden="true">
              {labelOf(tab)}
            </span>
          </button>
        ))}
      </div>

      <div className={s.rightInner} hidden={!open && !mobile}>
        <button
          ref={handleRef}
          type="button"
          className={s.handle}
          aria-label={`${t("feuille.poignee")}\u00a0: ${t(`feuille.${sheet}`)}`}
          onClick={onHandleClick}
          onPointerDown={onHandleDown}
          onPointerMove={onHandleMove}
          onPointerUp={onHandleUp}
          onPointerCancel={() => (drag.current = null)}
        >
          <span className={s.handleBar} aria-hidden="true" />
        </button>

        <div className={s.tabsHead}>
          <div
            role="tablist"
            aria-label={label ?? t("onglets.titre")}
            className={s.tablist}
            style={{ "--n": tabs.length, "--i": Math.max(0, tabs.findIndex((x) => x.id === activeId)) } as CSSProperties}
          >
            {tabs.map((tab, i) => {
              const selected = tab.id === activeId;
              return (
                <button
                  key={tab.id}
                  ref={(el) => {
                    if (el) tabRefs.current.set(tab.id, el);
                    else tabRefs.current.delete(tab.id);
                  }}
                  type="button"
                  role="tab"
                  id={`${uid}-tab-${tab.id}`}
                  aria-selected={selected}
                  aria-controls={`${uid}-panel-${tab.id}`}
                  tabIndex={selected ? 0 : -1}
                  className={s.tab}
                  onClick={() => {
                    select(tab.id);
                    if (mobile && sheet === "basse") setSheetHeight("moitie");
                  }}
                  onKeyDown={(e) => onTabKey(e, i)}
                  {...(tab.label ? {} : t.attrs(`onglets.${tab.id}`))}
                >
                  <span className={s.tabIcon}>
                    <Icon name={tab.icon ?? TAB_ICONS[tab.id]} />
                    {tab.badge !== undefined && tab.badge !== null ? (
                      <span className={s.tabBadge}>
                        <span className="visually-hidden">, </span>
                        {tab.badge}
                        {typeof tab.badge === "number" ? (
                          <span className="visually-hidden"> {t(tab.badge > 1 ? "onglets.badge_unites" : "onglets.badge_unite")}</span>
                        ) : null}
                      </span>
                    ) : null}
                  </span>
                  <span className={s.tabLabel}>{labelOf(tab)}</span>
                </button>
              );
            })}
            <span className={s.tabInd} aria-hidden="true" />
          </div>
        </div>

        {tabs.map((tab) => (
          <div
            key={tab.id}
            role="tabpanel"
            id={`${uid}-panel-${tab.id}`}
            aria-labelledby={`${uid}-tab-${tab.id}`}
            hidden={tab.id !== activeId}
            inert={panelsInert ? true : undefined}
            className={s.panel}
            tabIndex={0}
          >
            {tab.content}
          </div>
        ))}
      </div>
    </aside>
  );
}
