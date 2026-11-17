"use client";
// Atlas page as a dashboard: the shell (navigation rail, context panel, right tabs) around the
// atlas, with the decision tools and the assistant in the right tabs. Every part talks through
// the map bus: a filter, a highlight or a view set by the assistant reaches the map the same way
// as a click.
import { useEffect, useMemo, useRef } from "react";
import type { Outil } from "@/lib/agentTypes";
import { useT } from "@/lib/i18n";
import { mapBus, useMapState } from "@/lib/mapBus";
import { rankRanges } from "@/lib/uncertainty";
import { rankItems, useModelInfo, useProvinceTable, useScreen } from "@/lib/useProvinceTable";
import Atlas, { type AtlasContext } from "./Atlas";
import AssistantPanel from "./assistant/AssistantPanel";
import Comparator from "./decision/Comparator";
import PriorityMatrix from "./decision/PriorityMatrix";
import ScreenPanel from "./decision/ScreenPanel";
import TargetSim from "./decision/TargetSim";
import AppShell from "./shell/AppShell";
import RightTabs from "./shell/RightTabs";
import s from "./dashboard.module.css";

/** Tools of the Décider tab, in the order of the switch. */
const SELECTION_TOOLS: { id: Outil; key: string }[] = [
  { id: "filtre", key: "nav.decider.filtre" },
  { id: "comparer", key: "nav.decider.comparer" },
  { id: "matrice", key: "nav.decider.matrice" },
  { id: "simuler", key: "nav.decider.simuler" },
];
const OPTIONAL_TOOLS: readonly Outil[] = ["simuler"];

function SelectionTab({ outil, suggestions }: { outil: Outil | null; suggestions: { pcode: string; name: string }[] }) {
  const t = useT("shell");
  const current: Outil = outil ?? "comparer";
  return (
    <div className={s.selection}>
      <div className={s.switch} role="group" aria-label={t("selection.outils")}>
        {SELECTION_TOOLS.map((x) => (
          <button
            key={x.id}
            type="button"
            aria-pressed={current === x.id}
            onClick={() => mapBus.apply({ type: "set_outil", outil: x.id })}
          >
            {t(x.key)}
          </button>
        ))}
      </div>
      <div className={s.tool}>
        {current === "filtre" ? <ScreenPanel /> : null}
        {current === "comparer" ? <Comparator suggestions={suggestions} /> : null}
        {current === "matrice" ? <PriorityMatrix /> : null}
        {current === "simuler" ? <TargetSim /> : null}
      </div>
    </div>
  );
}

/**
 * "Aller à l'assistant": opens the Assistant tab through the bus, then focuses its text box once
 * the panel is shown and no longer inert (the bottom sheet rises on phones).
 */
function goToAssistant() {
  mapBus.apply({ type: "set_onglet", onglet: "assistant" });
  let tries = 30;
  const step = () => {
    const box = document.querySelector<HTMLTextAreaElement>('[role="tabpanel"]:not([hidden]) textarea');
    if (box && !box.closest("[inert]") && box.offsetParent !== null) {
      box.focus();
      return;
    }
    if (--tries > 0) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/** The three most affected units of the view (flagged values left out), for one-click starts. */
function top3(c: AtlasContext): { pcode: string; name: string }[] {
  return c.ranked
    .filter((r) => !r.unranked && !(r.row.kind === "observed" && r.row.note))
    .slice(0, 3)
    .map((r) => ({ pcode: r.pcode, name: r.name }));
}

export default function AtlasDashboard() {
  const t = useT("shell");
  const tc = useT("common");
  const map = useMapState();

  // Filter result on the province table: kept units stay, others fade, missing criteria hatch.
  const table = useProvinceTable();
  const screen = useScreen(table, map.filter);
  const filterView = useMemo(
    () =>
      screen
        ? { kept: new Set(screen.retenues), unevaluable: new Set(screen.nonEvaluables.map((n) => n.pcode)) }
        : null,
    [screen],
  );

  // Probable rank interval of each province for the forecast year (seeded draws on the residuals).
  const model = useModelInfo();
  const ranges = useMemo(() => {
    if (table.status !== "ready" || !model) return null;
    const d = table.data;
    const out = rankRanges(rankItems(d.table, d.pcodes, d.forecastYear), model.residuals);
    return new Map(Object.values(out).map((r) => [r.pcode, { lo: r.p10, hi: r.p90 }]));
  }, [table, model]);

  // A shared link that names a unit (unit= without onglet=) opens on the Unité tab.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.get("unit") && !q.get("onglet")) mapBus.apply({ type: "set_onglet", onglet: "unite" });
  }, []);

  // A decision tool chosen from the navigation opens the Sélection tab.
  const lastOutil = useRef(map.outil);
  useEffect(() => {
    if (lastOutil.current === map.outil) return;
    lastOutil.current = map.outil;
    if (map.outil && map.onglet !== "selection") mapBus.apply({ type: "set_onglet", onglet: "selection" });
  }, [map.outil, map.onglet]);

  return (
    <Atlas
      syncUrl={false}
      filterView={filterView}
      rankRanges={ranges}
      renderRight={(c) => (
        <RightTabs
          idPrefix="atlas"
          tabs={[
            { id: "classement", content: <div className={s.pad}>{c.rankingNode}</div> },
            {
              id: "unite",
              content: c.unitNode ? (
                <div className={s.pad}>{c.unitNode}</div>
              ) : (
                <div className={s.emptyBox}>
                  <p className={s.empty}>{t("onglets.unite_vide")}</p>
                  {top3(c).length > 0 && (
                    <>
                      <p className={s.emptyHint}>{t("onglets.unite_suggestions")}</p>
                      <ul className={s.quickList}>
                        {top3(c).map((u) => (
                          <li key={u.pcode}>
                            <button type="button" className={s.quick} onClick={() => c.select(u.pcode)}>
                              {u.name}
                            </button>
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                </div>
              ),
            },
            {
              id: "selection",
              // Charts measure their box: the tools render only while their tab is shown.
              content: map.onglet === "selection" ? <SelectionTab outil={map.outil} suggestions={top3(c)} /> : null,
              badge: map.basket.length ? map.basket.length : undefined,
            },
            {
              id: "assistant",
              content: (
                <AssistantPanel
                  view={{
                    ind: c.indicator?.id ?? null,
                    level: c.level,
                    year: c.year,
                    unit: c.unit,
                    unitName: c.unitName,
                    unitLevel: c.unitName ? c.level : null,
                    regionName: c.level === "province" ? c.unitRegion : null,
                  }}
                />
              ),
            },
          ]}
        />
      )}
      layout={(p) => (
        <AppShell
          mainAs="div"
          mainId="atlas"
          skipTarget="atlas-carte"
          skipLabel={tc("evitement.carte")}
          moreSkips={[{ href: "#atlas-tab-assistant", label: tc("evitement.assistant"), onActivate: goToAssistant }]}
          // Open only where it pushes the map (1440 px and up); narrower, the settings stay
          // visible beside the map and the tree waits behind "Menu".
          defaultNavOpen
          context={p.context}
          aside={p.right}
          optionalTools={OPTIONAL_TOOLS}
          syncMapUrl
        >
          {p.page}
        </AppShell>
      )}
    />
  );
}
