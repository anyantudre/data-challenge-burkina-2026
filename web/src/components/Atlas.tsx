"use client";

// The atlas page: settings (left), map + year strip (centre), ranking or unit panel (right).
// The view (indicator, level, year, unit) lives in the URL; the map actions shared with the
// decision tools and the assistant (highlight, basket, filter, tab) live in mapBus.
//
// Integration points (see AtlasProps): `renderRight` (tabs of the shell), `leftExtra` (filter
// tool), `filterView` (filter result), `rankRanges` (rank intervals), `bus` (tests).
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { api, ApiError, type Source } from "@/lib/api";
import { quantileClasses, riskClasses, type Classes } from "@/lib/classify";
import { fmt, schoolYear, yearLabel } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { closestAtLevel, indicatorAtLevel, isForecastable } from "@/lib/indicators";
import { mapBus as defaultBus, useMapState, useMapUrlSync, type MapBus } from "@/lib/mapBus";
import { commonLevel } from "@/lib/agent";
import { isFlagged, isNeutral, rankIndex, rankUnits, type RankedUnit } from "@/lib/ranking";
import { LEVELS, type GeoLevel, type Indicator, type IndicatorValues, type Level, type ValueRow } from "@/lib/types";
import Controls from "./Controls";
import Legend from "./Legend";
import Ranking from "./Ranking";
import UnitPanel, { type ForecastInfo } from "./UnitPanel";
import UnitSearch from "./UnitSearch";
import YearStrip from "./YearStrip";
import s from "./atlas.module.css";

const ChoroplethMap = dynamic(() => import("./ChoroplethMap"), {
  ssr: false,
  loading: () => <p className={s.mapStatus}>…</p>,
});

const isLevel = (v: string | null): v is Level => v != null && (LEVELS as string[]).includes(v);

/** Below this width the columns stack (map first) and the unit panel becomes a bottom sheet. */
const NARROW = "(max-width: 1023.98px)";
const isNarrow = () => typeof window !== "undefined" && window.matchMedia(NARROW).matches;

/** Permanent labels on the map: selected unit, highlighted units, then the top of the ranking. */
const LABEL_TOP = 5;
const LABEL_MAX = 8;

function useNarrow(): boolean {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia(NARROW);
    const on = () => setNarrow(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return narrow;
}

/** URL search params are the single source of truth for the view (shareable links). */
function useViewParams() {
  const sp = useSearchParams();
  const set = useCallback((patch: Record<string, string | null>) => {
    const next = new URLSearchParams(window.location.search);
    for (const [k, v] of Object.entries(patch)) {
      if (v == null || v === "") next.delete(k);
      else next.set(k, v);
    }
    const qs = next.toString().replace(/%2C/gi, ",").replace(/%3A/gi, ":");
    // Next.js syncs useSearchParams with the native History API, without a server round trip.
    window.history.replaceState(null, "", `${window.location.pathname}${qs ? `?${qs}` : ""}${window.location.hash}`);
  }, []);
  return {
    ind: sp.get("ind"),
    level: sp.get("level"),
    year: sp.get("year"),
    unit: sp.get("unit"),
    /** Left column: open unless "0". */
    left: sp.get("gauche"),
    /** Right column: closed by default, open when "1" or when a unit is selected. */
    right: sp.get("droite"),
    /** Flagged values (with a note) shown in colour when "1"; hatched by default. */
    flagged: sp.get("signalees"),
    set,
  };
}

/** What the atlas shows, handed to the integration slots. */
export interface AtlasContext {
  indicator: Indicator | null;
  level: Level;
  year: number | null;
  lastObserved: number | null;
  /** Forecast school year when the indicator is forecast at this level, else null. */
  forecastYear: number | null;
  isForecastView: boolean;
  /** Unit of the URL (may belong to another level). */
  unit: string | null;
  ranked: RankedUnit[];
  select: (pcode: string | null) => void;
  /** Ready-made right column contents, for a tabbed container. */
  rankingNode: ReactNode;
  unitNode: ReactNode | null;
  /** Display names of the unit of the URL, when it belongs to the current level. */
  unitName: string | null;
  unitRegion: string | null;
}

/** Parts of the page handed to a shell layout instead of the built-in three columns. */
export interface AtlasParts {
  /** Masthead and centre column (map), filling the main area of the shell. */
  page: ReactNode;
  /** Settings of the view (search, indicator, level, coverage), for the shell's context panel. */
  context: ReactNode;
  /** Content of the right column (renderRight, else the ranking or the unit panel). */
  right: ReactNode;
}

export interface AtlasProps {
  /**
   * Shell layout: when given, the atlas hands its parts to this function instead of drawing its
   * own three columns (the shell then owns the skip link, the side columns and their folding).
   */
  layout?: (parts: AtlasParts) => ReactNode;
  /** Replaces the content of the right column (tabs Classement | Unité | Sélection | Assistant). */
  renderRight?: (ctx: AtlasContext) => ReactNode;
  /** Extra block at the end of the left column (filter tool when outil=filtre). */
  leftExtra?: ReactNode;
  /** Result of the active filter: kept units and units the filter cannot evaluate. Others are dimmed. */
  filterView?: { kept: ReadonlySet<string>; unevaluable: ReadonlySet<string> } | null;
  /** Probable rank interval (80 %) per unit for the forecast year. */
  rankRanges?: ReadonlyMap<string, { lo: number; hi: number }> | null;
  /** Map action bus (tests build their own). */
  bus?: MapBus;
  /**
   * Mirror the bus in the URL (sel=, panier=, filtre=, onglet=, outil=). True by default; the
   * shell sets it to false when it mounts useMapUrlSync itself (it must be mounted once per page).
   */
  syncUrl?: boolean;
}

function BusUrlSync({ bus }: { bus: MapBus }) {
  useMapUrlSync(bus);
  return null;
}

export default function Atlas({
  layout,
  renderRight,
  leftExtra,
  filterView = null,
  rankRanges = null,
  bus = defaultBus,
  syncUrl = true,
}: AtlasProps) {
  const t = useT("atlas");
  const tc = useT("common");
  const params = useViewParams();
  const { set } = params;
  const mapState = useMapState(bus);

  const [indicators, setIndicators] = useState<Indicator[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [demo, setDemo] = useState(false);
  const [playing, setPlaying] = useState(false);
  const noteSource = useCallback((src: Source) => {
    if (src === "demo") setDemo(true);
  }, []);

  // Caches: geometry per level, values per indicator+level. Never refetched.
  const geoCache = useRef(new Map<Level, GeoLevel>());
  const valuesCache = useRef(new Map<string, IndicatorValues>());
  const [geo, setGeo] = useState<GeoLevel | null>(null);
  const [values, setValues] = useState<IndicatorValues | null>(null);
  const [loading, setLoading] = useState<string | null>(null);
  // Set when the API does not serve /geo/region13 yet (older API version).
  const [region13Missing, setRegion13Missing] = useState(false);

  useEffect(() => {
    const ctrl = new AbortController();
    api
      .indicators(ctrl.signal)
      .then((r) => {
        noteSource(r.source);
        setIndicators(r.data);
      })
      .catch((e: unknown) => {
        if (!ctrl.signal.aborted) setError(e instanceof Error ? e.message : String(e));
      });
    return () => ctrl.abort();
  }, [noteSource]);

  // ---- view requested by the assistant or a tool (mapBus pendingView): applied to the URL ----
  useEffect(() => {
    if (!mapState.pendingView) return;
    const v = bus.consumeView();
    if (!v) return;
    const patch: Record<string, string | null> = {};
    if (v.ind) patch.ind = v.ind;
    if (v.level) patch.level = v.level;
    if (v.year != null) patch.year = String(v.year);
    else if (v.ind || v.level) patch.year = null;
    if (v.unit) {
      patch.unit = v.unit;
      patch.droite = "1";
    }
    setPlaying(false);
    set(patch);
  }, [mapState.pendingView, bus, set]);

  // ---- resolve view state from URL, with defaults ----
  // The 13 former regions are offered only when the API lists indicators for them.
  const region13Available =
    indicators == null ? null : !region13Missing && indicators.some((i) => i.levels.includes("region13"));
  const levelOptions = LEVELS.filter((l) => l !== "region13" || region13Available !== false);

  const requested = useMemo(
    () => indicators?.find((i) => i.id === params.ind) ?? indicators?.find((i) => i.id === "abandon_primaire") ?? indicators?.[0] ?? null,
    [indicators, params.ind],
  );
  const level13Unavailable = params.level === "region13" && region13Available === false;
  const level: Level =
    isLevel(params.level) && !level13Unavailable
      ? params.level
      : level13Unavailable
        ? "region"
        : requested?.levels.includes("province")
          ? "province"
          : (LEVELS.find((l) => requested?.levels.includes(l)) ?? "province");
  // No silent fallback: an indicator not published at this level shows the outlines and a message.
  const indicator = useMemo(
    () => (indicators ? indicatorAtLevel(requested, indicators, level) : null),
    [indicators, requested, level],
  );
  const unpublished = indicators && requested && !indicator ? requested : null;
  const suggestion = useMemo(
    () => (unpublished && indicators ? closestAtLevel(unpublished, indicators, level) : null),
    [unpublished, indicators, level],
  );
  const levelIndicators = useMemo(
    () => indicators?.filter((i) => i.levels.includes(level)) ?? [],
    [indicators, level],
  );

  // ---- geometry for the level (cached) ----
  useEffect(() => {
    const cached = geoCache.current.get(level);
    if (cached) {
      setGeo(cached);
      return;
    }
    const ctrl = new AbortController();
    setLoading("contours");
    api
      .geo(level, ctrl.signal)
      .then((r) => {
        noteSource(r.source);
        geoCache.current.set(level, r.data);
        setGeo(r.data);
        setLoading(null);
      })
      .catch((e: unknown) => {
        if (ctrl.signal.aborted) return;
        setLoading(null);
        // Older API without the former regions: hide the option instead of failing.
        if (level === "region13" && e instanceof ApiError && (e.status === 404 || e.status === 422)) {
          setRegion13Missing(true);
          return;
        }
        setError(e instanceof Error ? e.message : String(e));
      });
    return () => ctrl.abort();
  }, [level, noteSource]);

  // ---- values for indicator × level (cached) ----
  useEffect(() => {
    if (!indicator) {
      setValues(null);
      return;
    }
    const key = `${indicator.id}:${level}`;
    const cached = valuesCache.current.get(key);
    if (cached) {
      setValues(cached);
      return;
    }
    const ctrl = new AbortController();
    api
      .values(indicator.id, level, ctrl.signal)
      .then((r) => {
        noteSource(r.source);
        valuesCache.current.set(key, r.data);
        setValues(r.data);
      })
      .catch((e: unknown) => {
        if (!ctrl.signal.aborted) setError(e instanceof Error ? e.message : String(e));
      });
    return () => ctrl.abort();
  }, [indicator, level, noteSource]);

  const currentValues = values && indicator && values.indicator === indicator.id && values.level === level ? values : null;

  // ---- derived: years, forecast years, class breaks on observed values only ----
  const { years, forecastYears, observedClasses, hasEstimated, hasFlagged, rowsByYear } = useMemo(() => {
    const rows = currentValues?.rows ?? [];
    // `indicator.years` merges every level (region13 may run a year longer than provinces):
    // use the years of this level's rows when there are any.
    const ys = new Set<number>(rows.length ? [] : (indicator?.years ?? []));
    const observed = new Set<number>();
    const seen = new Set<number>();
    const byYear = new Map<number, Map<string, ValueRow>>();
    for (const r of rows) {
      if (!byYear.has(r.year)) byYear.set(r.year, new Map());
      byYear.get(r.year)!.set(r.pcode, r);
      ys.add(r.year);
      seen.add(r.year);
      if (r.kind === "observed") observed.add(r.year);
    }
    const sorted = [...ys].sort((a, b) => a - b);
    const fc = new Set(sorted.filter((y) => seen.has(y) && !observed.has(y)));
    // Values with a note (clipped to 0, exceptional) never set the classes.
    const obsValues = rows.filter((r) => r.kind === "observed" && r.value != null && !r.note).map((r) => r.value as number);
    return {
      years: sorted,
      forecastYears: fc,
      observedClasses: quantileClasses(obsValues),
      hasEstimated: rows.some((r) => r.is_estimated),
      hasFlagged: rows.some((r) => r.kind === "observed" && !!r.note),
      rowsByYear: byYear,
    };
  }, [currentValues, indicator]);

  const lastObserved = [...years].reverse().find((y) => !forecastYears.has(y)) ?? years[years.length - 1] ?? null;
  const forecastable = isForecastable(indicator, level);
  const forecastYear = forecastable && lastObserved != null && forecastYears.has(lastObserved + 1) ? lastObserved + 1 : null;
  const paramYear = params.year ? Number(params.year) : NaN;
  // Years other than the forecast year of a forecast indicator are never shown as forecasts.
  const year = years.includes(paramYear) && (!forecastYears.has(paramYear) || paramYear === forecastYear) ? paramYear : lastObserved;
  const isForecastView = year != null && year === forecastYear;
  const forecastValues = useMemo(
    () => (forecastYear != null ? (rowsByYear.get(forecastYear) ?? null) : null),
    [rowsByYear, forecastYear],
  );
  const riskCls = useMemo(
    () => (forecastValues ? riskClasses([...forecastValues.values()].map((r) => r.value as number)) : null),
    [forecastValues],
  );
  const classesFor = useCallback(
    (y: number | null): Classes | null => (y != null && y === forecastYear ? riskCls : observedClasses),
    [forecastYear, riskCls, observedClasses],
  );
  const classes = classesFor(year);
  const showFlagged = params.flagged === "1";

  const valueByPcode = useMemo(
    () => (year != null ? rowsByYear.get(year) : undefined) ?? new Map<string, ValueRow>(),
    [rowsByYear, year],
  );

  const units = useMemo(
    () =>
      (geo?.features ?? [])
        .map((f) => f.properties)
        .sort((a, b) => a.name.localeCompare(b.name, "fr")),
    [geo],
  );
  const selected = params.unit && units.some((u) => u.pcode === params.unit) ? params.unit : null;
  const selectedRaw = params.unit; // may belong to another level; the panel still shows it
  const selectedUnit = selected ? (units.find((u) => u.pcode === selected) ?? null) : null;

  // Opening a unit opens the right column (and the Unité tab, unless the assistant tab is active:
  // the unit then becomes the assistant's context).
  const select = useCallback(
    (pcode: string | null) => {
      set(pcode ? { unit: pcode, droite: "1" } : { unit: null });
      if (pcode && bus.getSnapshot().onglet !== "assistant") bus.apply({ type: "set_onglet", onglet: "unite" });
    },
    [set, bus],
  );
  const [announce, setAnnounce] = useState("");
  const addToBasket = useCallback(
    (pcode: string) => {
      const had = bus.getSnapshot().basket.includes(pcode);
      bus.apply({ type: "toggle_basket", pcode });
      const after = bus.getSnapshot().basket;
      const name = units.find((u) => u.pcode === pcode)?.name ?? pcode;
      const inBasket = after.includes(pcode);
      setAnnounce(
        inBasket === had
          ? t("annonce.panier_plein", { nom: name })
          : t(inBasket ? "annonce.panier_ajout" : "annonce.panier_retrait", { nom: name, count: after.length }),
      );
    },
    [bus, units, t],
  );
  const backToRanking = useCallback(() => {
    set({ unit: null, droite: "1" });
    bus.apply({ type: "set_onglet", onglet: "classement" });
  }, [set, bus]);
  const setYear = useCallback((y: number) => set({ year: String(y) }), [set]);
  const [hoveredLocal, setHoveredLocal] = useState<string | null>(null);
  const hovered = hoveredLocal ?? mapState.hover;
  const setHovered = useCallback(
    (p: string | null) => {
      setHoveredLocal(p);
      bus.setHover(p);
    },
    [bus],
  );
  const isNarrowView = useNarrow();
  // The legend lies over the map (bottom left) on wide screens: the map fits the country beside it.
  const legendRef = useRef<HTMLDivElement | null>(null);
  const [legendW, setLegendW] = useState(0);
  useEffect(() => {
    const el = legendRef.current;
    if (!el || isNarrowView) {
      setLegendW(0);
      return;
    }
    // Only when it lies over the map (the centre column may be too narrow, see the CSS).
    const on = () => setLegendW(getComputedStyle(el).position === "absolute" ? el.offsetWidth : 0);
    on();
    const ro = new ResizeObserver(on);
    ro.observe(el);
    return () => ro.disconnect();
  }, [isNarrowView]);

  // ---- rankings: year shown, last observed year (rank kept in forecast view), forecast year ----
  // Values with a note are not ranked (listed after) unless the reader shows them.
  const ranked = useMemo(
    () => rankUnits(units, valueByPcode, indicator, { flaggedLast: !showFlagged }),
    [units, valueByPcode, indicator, showFlagged],
  );
  const observedRanked = useMemo(() => {
    if (!isForecastView) return ranked;
    const rows = lastObserved != null ? rowsByYear.get(lastObserved) : undefined;
    return rows ? rankUnits(units, rows, indicator, { flaggedLast: !showFlagged }) : [];
  }, [isForecastView, ranked, lastObserved, rowsByYear, units, indicator, showFlagged]);
  const forecastRanked = useMemo(
    () => (forecastValues ? (isForecastView ? ranked : rankUnits(units, forecastValues, indicator)) : null),
    [forecastValues, isForecastView, ranked, units, indicator],
  );
  const forecastByPcode = useMemo(() => {
    if (!forecastRanked) return null;
    const m = new Map<string, { rank: number; tie: boolean; risk: string | null }>();
    for (const r of forecastRanked) m.set(r.pcode, { rank: r.rank, tie: r.tie, risk: r.row.risk_class ?? null });
    return m;
  }, [forecastRanked]);
  const obsYear = isForecastView ? lastObserved : year;
  const observedRank = useMemo(() => {
    const idx = rankIndex(observedRanked);
    const r = selectedRaw ? idx.byPcode.get(selectedRaw) : undefined;
    return r ? { rank: r.rank, n: idx.n, tie: r.tie, year: obsYear } : null;
  }, [observedRanked, selectedRaw, obsYear]);
  const forecastInfo = useMemo<ForecastInfo | null>(() => {
    if (!forecastRanked || forecastYear == null) return null;
    const idx = rankIndex(forecastRanked);
    const r = selectedRaw ? idx.byPcode.get(selectedRaw) : undefined;
    return {
      year: forecastYear,
      rank: r ? { rank: r.rank, n: idx.n, tie: r.tie } : null,
      range: (selectedRaw && rankRanges?.get(selectedRaw)) || null,
    };
  }, [forecastRanked, forecastYear, selectedRaw, rankRanges]);

  // ---- map layers driven by mapBus: highlight, filter, labels ----
  const highlighted = useMemo(() => new Set(mapState.highlighted), [mapState.highlighted]);
  // The filter table holds provinces only: at other levels the filter leaves the map alone.
  const filterOn = !!mapState.filter && !!filterView && level === "province";
  const unevaluable = useMemo(
    () => (filterOn && filterView ? new Set(filterView.unevaluable) : new Set<string>()),
    [filterOn, filterView],
  );
  const dimmed = useMemo(() => {
    const out = new Set<string>();
    if (filterOn && filterView) {
      for (const u of units) if (!filterView.kept.has(u.pcode) && !filterView.unevaluable.has(u.pcode)) out.add(u.pcode);
    } else if (highlighted.size) {
      for (const u of units) if (!highlighted.has(u.pcode)) out.add(u.pcode);
    }
    return out;
  }, [filterOn, filterView, highlighted, units]);
  const highlightedHere = useMemo(() => units.filter((u) => highlighted.has(u.pcode)), [units, highlighted]);
  const filterForecast = !!mapState.filter && (!!mapState.filter.preset || mapState.filter.criteres.some((c) => c.annee != null && c.annee === forecastYear));
  const filterName = mapState.filter?.preset
    ? t(`filtre.nom_${mapState.filter.preset}`)
    : t("filtre.nom_criteres", { count: mapState.filter?.criteres.length ?? 0 });
  // A filter built on the forecast puts the map on the forecast year (once per new filter).
  const lastFilter = useRef<string | null>(null);
  useEffect(() => {
    const key = mapState.filter ? JSON.stringify(mapState.filter) : null;
    if (key === lastFilter.current) return;
    if (key && filterForecast && forecastYear == null) return; // values not loaded yet
    lastFilter.current = key;
    if (key && filterForecast && forecastYear != null && !isForecastView && level === "province") {
      set({ year: String(forecastYear) });
    }
  }, [mapState.filter, filterForecast, forecastYear, isForecastView, level, set]);
  // Units highlighted at another level (the assistant names a region while the map shows
  // provinces): the map moves to their level.
  const lastHl = useRef<string>("");
  useEffect(() => {
    const key = mapState.highlighted.join(",");
    if (key === lastHl.current) return;
    lastHl.current = key;
    if (!mapState.highlighted.length || highlightedHere.length || !geo) return;
    const lv = commonLevel(mapState.highlighted);
    if (lv !== "zone" && lv !== level && (LEVELS as string[]).includes(lv)) set({ level: lv, unit: null });
  }, [mapState.highlighted, highlightedHere.length, geo, level, set]);
  const fitKey = mapState.highlightFit && highlightedHere.length ? `${mapState.rev}:${mapState.highlighted.join(",")}` : null;
  const labels = useMemo(() => {
    const out: string[] = [];
    const add = (p: string | null | undefined) => {
      if (p && !out.includes(p) && out.length < LABEL_MAX) out.push(p);
    };
    add(selected);
    for (const u of highlightedHere) add(u.pcode);
    for (const r of ranked.filter((x) => !x.unranked).slice(0, LABEL_TOP)) add(r.pcode);
    return out;
  }, [selected, highlightedHere, ranked]);

  // Columns: left open unless gauche=0; right open when droite=1 or a unit is selected.
  const leftOpen = params.left !== "0";
  // In the shell, the right column belongs to RightTabs (always reachable).
  const rightOpen = !!layout || params.right === "1" || !!selectedRaw;
  // Narrow screens: settings start folded so the ranking follows the map and the strip.
  const [settingsOpen, setSettingsOpen] = useState(false);
  // Column entry motion is enabled by the first fold or unfold (never plays on first load).
  const [animated, setAnimated] = useState(false);
  const toggleLeft = useCallback(() => {
    setAnimated(true);
    if (isNarrow()) setSettingsOpen((o) => !o);
    else set({ gauche: leftOpen ? "0" : null });
  }, [set, leftOpen]);
  const toggleRight = useCallback(() => {
    setAnimated(true);
    if (rightOpen) set({ droite: "0", unit: null });
    else set({ droite: "1" });
  }, [set, rightOpen]);

  // Escape: panel back to the ranking (closes the bottom sheet on narrow screens).
  useEffect(() => {
    if (!selectedRaw) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (isNarrow()) select(null);
      else backToRanking();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectedRaw, select, backToRanking]);

  // Title of the browser tab: the unit shared by a link is named.
  useEffect(() => {
    const base = tc("app.titre");
    document.title =
      selectedUnit && indicator
        ? t("titre_page_unite", { nom: selectedUnit.name, indicateur: indicator.label, annee: yearLabel(indicator.id, year), app: base })
        : base;
  }, [selectedUnit, indicator, year, t, tc]);

  // ---- share and export ----
  const [copied, setCopied] = useState(false);
  const copyLink = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt(tc("action.copier_lien"), window.location.href);
    }
  }, [tc]);
  const downloadCsv = useCallback(() => {
    if (!indicator || year == null) return;
    const head = ["pcode", "nom", "region", "annee", "valeur", "unite", "type", "estimee", "note", "classe_risque", "rang", "unites_classees"];
    const n = ranked.length;
    const rankBy = new Map(ranked.map((r) => [r.pcode, r.rank]));
    const cell = (v: unknown) => {
      const x = v == null ? "" : String(v);
      return /[";\n]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x;
    };
    const lines = [head.join(";")];
    for (const u of units) {
      const r = valueByPcode.get(u.pcode);
      lines.push(
        [
          u.pcode,
          u.name,
          u.adm1_name ?? "",
          schoolYear(year),
          r?.value == null ? "" : String(r.value).replace(".", ","),
          indicator.unit,
          r ? (r.kind === "forecast" ? "prevision" : "observe") : "",
          r?.is_estimated ? "oui" : "non",
          r?.note ?? "",
          r?.risk_class ?? "",
          rankBy.get(u.pcode) ?? "",
          n,
        ]
          .map(cell)
          .join(";"),
      );
    }
    const blob = new Blob(["\ufeff" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${indicator.id}_${level}_${schoolYear(year).replace("/", "-")}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }, [indicator, year, ranked, units, valueByPcode, level]);

  const covered = valueByPcode.size;
  // Values not arrived yet: no « no data » legend, hatch or message meanwhile.
  const pending = !error && (indicators == null || geo == null || (!!indicator && !currentValues));
  // Highest value of the year shown, flagged values left out (legend).
  const maxShown = useMemo(() => {
    let m: number | null = null;
    for (const r of valueByPcode.values()) {
      if (r.value != null && !(r.kind === "observed" && r.note) && (m == null || r.value > m)) m = r.value;
    }
    return m;
  }, [valueByPcode]);
  const levelsWord = t(`niveaux.${level}`);
  const top3 = ranked.filter((r) => !r.unranked && (showFlagged || !isFlagged(r.row))).slice(0, 3);
  const neutral = isNeutral(indicator);

  const bodyClass = [
    s.body,
    leftOpen ? "" : s.leftClosed,
    rightOpen ? "" : s.rightClosed,
    settingsOpen ? s.settingsOpen : "",
    selectedRaw ? s.sheetOpen : "",
    animated ? s.animated : "",
  ].join(" ");

  const rankingNode = (
    <Ranking
      ranked={ranked}
      indicator={indicator}
      level={level}
      year={year}
      hovered={hovered}
      onHover={setHovered}
      onSelect={select}
      forecast={isForecastView ? null : forecastByPcode}
      forecastYear={forecastYear}
      isForecastView={isForecastView}
      rankRanges={isForecastView ? rankRanges : null}
      unpublished={!!unpublished}
      pending={pending}
    />
  );
  const unitNode = selectedRaw ? (
    <UnitPanel
      key={selectedRaw}
      pcode={selectedRaw}
      indicator={indicator}
      level={level}
      year={year}
      onBack={backToRanking}
      onSource={noteSource}
      observedRank={observedRank}
      forecast={forecastable ? forecastInfo : null}
    />
  ) : null;

  const mapTitle = pending
    ? tc("etat.chargement")
    : indicator
    ? t(isForecastView ? "carte.titre_prevision" : "carte.titre", {
        indicateur: indicator.label,
        niveau: levelsWord.toLowerCase(),
        annee: yearLabel(indicator.id, year),
      })
    : unpublished
      ? t("indicateur.non_publie_titre", { indicateur: unpublished.label, niveau: levelsWord.toLowerCase() })
      : t("carte.titre_vide");

  const masthead = (
    <header className={s.masthead}>
      <h1 {...t.attrs("titre")}>{t("titre")}</h1>
      <span className={s.sub}>{t("sous_titre")}</span>
      <span className={s.spacer} />
      {demo && (
        <span className={s.demo} role="status">
          <strong>{t("demo.titre")}</strong>
          {t("demo.texte")}
        </span>
      )}
      <Link className={s.headLink} href="/methode">
        {t("lien.methode")}
      </Link>
    </header>
  );
  const contextNode = (
    <>
      <div className={s.block}>
        <UnitSearch units={units} level={level} onSelect={select} />
      </div>
      <Controls
        indicators={indicators}
        levelIndicators={levelIndicators}
        indicator={indicator}
        unpublished={unpublished}
        suggestion={suggestion}
        level={level}
        levelOptions={levelOptions}
        region13Available={region13Available}
        level13Unavailable={level13Unavailable}
        onIndicator={(id) => {
          setPlaying(false);
          set({ ind: id, year: null });
        }}
        onLevel={(l) => {
          setPlaying(false);
          set({ level: l, unit: null });
        }}
      />
      {leftExtra ? <div className={s.block}>{leftExtra}</div> : null}
      <div className={s.block}>
        <dl className={s.meta}>
          {indicator && (
            <>
              <dt>{t("meta.source")}</dt>
              <dd>{indicator.source}</dd>
            </>
          )}
          {indicator && year != null && (
            <>
              <dt>{t("meta.couverture")}</dt>
              <dd>
                {t("meta.couverture_texte", {
                  n: covered,
                  total: units.length,
                  niveau: levelsWord.toLowerCase(),
                  annee: yearLabel(indicator.id, year),
                })}
              </dd>
            </>
          )}
        </dl>
        {error && (
          <p className={s.error} role="alert">
            {error}
          </p>
        )}
      </div>
    </>
  );
  const centreNode = (
    <main className={s.centre}>
      <div className={s.mapHead}>
        <div className={s.titleRow}>
          <h2 className={s.mapTitle}>{mapTitle}</h2>
          <div className={s.tools}>
            {forecastYear != null && lastObserved != null && (
              <div className={s.segmented} role="group" aria-label={t("bascule.aria")}>
                <button
                  type="button"
                  {...tc.attrs("annee.observee", { annee: schoolYear(lastObserved) })}
                  aria-pressed={!isForecastView}
                  onClick={() => {
                    setPlaying(false);
                    set({ year: String(lastObserved) });
                  }}
                >
                  {tc("annee.observee", { annee: schoolYear(lastObserved) })}
                </button>
                <button
                  type="button"
                  {...tc.attrs("annee.prevue", { annee: schoolYear(forecastYear) })}
                  aria-pressed={isForecastView}
                  onClick={() => {
                    setPlaying(false);
                    set({ year: String(forecastYear) });
                  }}
                >
                  {tc("annee.prevue", { annee: schoolYear(forecastYear) })}
                </button>
              </div>
            )}
            <span className={s.toolsInline}>
              <button type="button" className={s.tool} onClick={copyLink} aria-live="polite">
                {copied ? tc("action.lien_copie") : tc("action.copier_lien")}
              </button>
              <button type="button" className={s.tool} onClick={downloadCsv} disabled={!indicator || ranked.length === 0}>
                {t("action.csv")}
              </button>
            </span>
            <details className={s.toolsMenu}>
              <summary>{t("outils.menu")}</summary>
              <div className={s.toolsMenuList}>
                <button type="button" className={s.tool} onClick={copyLink} aria-live="polite">
                  {copied ? tc("action.lien_copie") : tc("action.copier_lien")}
                </button>
                <button type="button" className={s.tool} onClick={downloadCsv} disabled={!indicator || ranked.length === 0}>
                  {t("action.csv")}
                </button>
              </div>
            </details>
          </div>
        </div>
        {top3.length > 0 && (
          <div className={s.top}>
            <p className={s.topText}>
              {t(neutral ? "top.neutre" : isForecastView ? "top.prevision" : "top.touchees", {
                niveau: levelsWord,
                annee: yearLabel(indicator?.id, year),
              })}
              {"\u00a0: "}
              {top3.map((r, i) => (
                <span key={r.pcode} className={s.topItem}>
                  <button
                    type="button"
                    className={s.topLink}
                    onClick={() => select(r.pcode)}
                    onMouseEnter={() => setHovered(r.pcode)}
                    onMouseLeave={() => setHovered(null)}
                  >
                    {r.name}
                  </button>
                  {"\u00a0"}
                  <span className={s.topValue}>{fmt(r.value, indicator?.unit)}</span>
                  {isFlagged(r.row) ? <>{"\u00a0"}{t("top.signalee")}</> : null}
                  {r.row.is_estimated ? (
                    <>
                      {"\u00a0"}
                      <span className="badge-estime">{tc("mention.estimee")}</span>
                    </>
                  ) : null}
                  {r.row.instable ? (
                    <>
                      {"\u00a0"}
                      <span className="badge-instable">{tc("mention.instable")}</span>
                    </>
                  ) : null}
                  {i < top3.length - 1 ? ", " : ""}
                </span>
              ))}
            </p>
            {!rightOpen && (
              <button type="button" className={`${s.button} ${s.wideOnly}`} onClick={() => set({ droite: "1" })}>
                {t("top.voir_classement")}
              </button>
            )}
          </div>
        )}
      </div>
      <div className={s.map} id="atlas-carte" tabIndex={-1}>
        <ChoroplethMap
          geo={geo}
          level={level}
          indicator={indicator}
          year={year}
          valueByPcode={valueByPcode}
          classes={classes}
          selected={selected}
          onSelect={select}
          onAddToBasket={addToBasket}
          hovered={hovered}
          onHover={setHovered}
          forecastYear={forecastYear}
          forecastRows={forecastValues ?? undefined}
          highlighted={highlighted}
          dimmed={dimmed}
          unevaluable={unevaluable}
          fitKey={fitKey}
          fitTo={highlightedHere.map((u) => u.pcode)}
          labels={labels}
          showFlagged={showFlagged}
          pending={pending}
          padLeft={legendW ? legendW + 16 : 0}
          basket={mapState.basket}
        />
        {(highlightedHere.length > 0 || mapState.basket.length > 0 || !!mapState.filter) && (
          <div className={s.chips}>
            {mapState.filter && (
              <p className={s.chip} role="status">
                <span>
                  {t(filterForecast && forecastYear != null ? "filtre.chip_prevision" : "filtre.chip", {
                    nom: filterName,
                    annee: schoolYear(forecastYear),
                  })}
                </span>
                <button type="button" onClick={() => bus.apply({ type: "clear", cible: "filter" })}>
                  {t("filtre.retirer")}
                </button>
              </p>
            )}
            {highlightedHere.length > 0 && (
              <p className={s.chip} role="status">
                <span>
                  {mapState.highlightLabel
                    ? t("selection.chip_label", { label: mapState.highlightLabel, count: highlightedHere.length })
                    : t("selection.chip", { count: highlightedHere.length, niveau: levelsWord.toLowerCase() })}
                </span>
                <button type="button" onClick={() => bus.apply({ type: "clear", cible: "highlight" })}>
                  {tc("action.effacer")}
                </button>
              </p>
            )}
            {mapState.basket.length > 0 && (
              <p className={s.chip}>
                <span>{tc("selection.panier", { count: mapState.basket.length })}</span>
                <button type="button" onClick={() => bus.apply({ type: "set_onglet", onglet: "selection" })}>
                  {t("selection.voir")}
                </button>
              </p>
            )}
          </div>
        )}
        <div className={s.legendOverlay} ref={legendRef} hidden={pending}>
          <Legend
            indicator={indicator}
            classes={classes}
            hasEstimated={hasEstimated}
            hasFlagged={hasFlagged && !showFlagged}
            hasUnevaluable={unevaluable.size > 0}
            hasDimmed={dimmed.size > 0}
            maxShown={maxShown}
            yearLabel={yearLabel(indicator?.id, year)}
          />
        </div>
        {(loading || pending) && (
          <p className={s.mapStatus} role="status">
            {t("carte.chargement")}
          </p>
        )}
        <p className="visually-hidden" role="status" aria-live="polite">
          {announce}
        </p>
      </div>
      <div className={s.strip}>
        <YearStrip
          years={years.filter((y) => !forecastYears.has(y) || y === forecastYear)}
          forecastYears={forecastYears}
          year={year}
          onChange={setYear}
          playing={playing}
          onPlayingChange={setPlaying}
          geo={geo}
          level={level}
          rowsByYear={rowsByYear}
          classesFor={classesFor}
          yearLabel={(y) => yearLabel(indicator?.id, y)}
          showFlagged={showFlagged}
          hasFlagged={hasFlagged}
          onShowFlagged={(v) => set({ signalees: v ? "1" : null })}
          loading={pending}
        />
        <p className={s.attribution}>{t("attribution")}</p>
      </div>
    </main>
  );
  const atlasCtx: AtlasContext = {
    indicator,
    level,
    year,
    lastObserved,
    forecastYear,
    isForecastView,
    unit: selectedRaw,
    ranked,
    select,
    rankingNode,
    unitNode,
    unitName: selectedUnit?.name ?? null,
    unitRegion: selectedUnit?.adm1_name ?? null,
  };
  const rightNode = renderRight ? renderRight(atlasCtx) : (unitNode ?? rankingNode);

  if (layout) {
    return (
      <>
        {syncUrl ? <BusUrlSync bus={bus} /> : null}
        {layout({
          page: (
            <div className={s.inShell}>
              {masthead}
              {centreNode}
            </div>
          ),
          context: <div className={s.shellContext}>{contextNode}</div>,
          right: rightNode,
        })}
      </>
    );
  }

  return (
    <div className={s.shell}>
      {syncUrl ? <BusUrlSync bus={bus} /> : null}
      <a className="skip-link" href="#atlas-carte">
        {tc("evitement.carte")}
      </a>
      {masthead}

      <div className={bodyClass}>
        {/* ---------- left column: settings, search, coverage ---------- */}
        <aside className={s.left} aria-label={t("reglages.aria")}>
          <div className={s.colHead}>
            <h2 className={s.colTitle}>{t("reglages.titre")}</h2>
            <span className={s.settingsSummary}>
              {levelsWord.toLowerCase()}, {yearLabel(indicator?.id, year)}
            </span>
            <button
              type="button"
              className={s.fold}
              onClick={toggleLeft}
              aria-expanded={isNarrowView ? settingsOpen : leftOpen}
              aria-controls="left-content"
              aria-label={(isNarrowView ? settingsOpen : leftOpen) ? t("reglages.replier") : t("reglages.ouvrir")}
            >
              <span aria-hidden="true" className={s.foldIcon} />
            </button>
          </div>
          <button type="button" className={s.rail} onClick={toggleLeft} aria-label={t("reglages.ouvrir")}>
            <span>{t("reglages.titre")}</span>
          </button>
          <div id="left-content" className={s.colBody}>
            {contextNode}
          </div>
        </aside>

        {/* ---------- centre: title, toggle, top 3, map, year strip ---------- */}
        {centreNode}

        {/* ---------- right column: ranking, or the unit panel (or the shell's tabs) ---------- */}
        <aside className={s.right} aria-label={selectedRaw ? t("droite.unite") : t("droite.classement")}>
          <div className={s.colHead}>
            {selectedRaw && !renderRight ? (
              <button type="button" className={s.back} onClick={() => (isNarrow() ? select(null) : backToRanking())}>
                <span aria-hidden="true">←</span> {isNarrowView ? tc("action.fermer") : t("droite.retour")}
              </button>
            ) : (
              <h2 className={s.colTitle}>{t("droite.classement")}</h2>
            )}
            <button
              type="button"
              className={`${s.fold} ${s.foldRight}`}
              onClick={toggleRight}
              aria-expanded={rightOpen}
              aria-controls="right-content"
              aria-label={rightOpen ? t("droite.replier") : t("droite.ouvrir")}
            >
              <span aria-hidden="true" className={s.foldIcon} />
            </button>
          </div>
          <button type="button" className={s.rail} onClick={toggleRight} aria-label={t("droite.ouvrir")}>
            <span>{t("droite.classement")}</span>
          </button>
          <div id="right-content" className={s.colBody}>
            {rightNode}
          </div>
        </aside>
      </div>
    </div>
  );
}
