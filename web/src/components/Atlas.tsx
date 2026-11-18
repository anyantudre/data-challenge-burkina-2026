"use client";

// The atlas page: settings (left), map + year strip (centre), ranking or unit panel (right). In the
// shell (`layout`): title, view settings on one line, map, legend, year strip and a status bar;
// the search and the commands go to the shell's command bar, sources to its drawer.
// The view (indicator, level, year, unit) lives in the URL; the map actions shared with the
// decision tools and the assistant (highlight, basket, filter, tab) live in mapBus.
//
// Integration points (see AtlasProps): `renderRight` (tabs of the shell), `leftExtra` (filter
// tool), `filterView` (filter result), `rankRanges` (rank intervals), `bus` (tests).
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api, ApiError, type ModelSummary, type Source } from "@/lib/api";
import { FORECAST_PALETTE, isRiskIndicator, quantileClasses, RISK_LABELS, RISK_THRESHOLDS, riskClasses, riskOfRow, type Classes } from "@/lib/classify";
import { fmt, numberFormat, schoolYear, yearLabel } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { closestAtLevel, indicatorAtLevel, isForecastable } from "@/lib/indicators";
import { mapBus as defaultBus, useMapState, useMapUrlSync, type MapBus } from "@/lib/mapBus";
import { commonLevel } from "@/lib/agent";
import { isFlagged, isNeutral, rankIndex, rankUnits, sharedEstimates, type RankedUnit } from "@/lib/ranking";
import { LEVELS, type GeoLevel, type Indicator, type IndicatorValues, type Level, type UnitProperties, type ValueRow } from "@/lib/types";
import Controls from "./Controls";
import { isTyping, type CommandUnits, type ShellCommand } from "./shell/AppShell";
import { Icon } from "./shell/icons";
import { IconButton } from "./ui/Button";
import Segmented from "./ui/Segmented";
import Legend from "./Legend";
import Ranking from "./Ranking";
import UnitPanel, { type ForecastInfo, type ProvinceItem, type Reliability } from "./UnitPanel";
import UnitSearch from "./UnitSearch";
import YearStrip from "./YearStrip";
import s from "./atlas.module.css";

const ChoroplethMap = dynamic(() => import("./ChoroplethMap"), {
  ssr: false,
  loading: () => <p className={s.mapStatus}>…</p>,
});

/**
 * Source of an indicator. For the DGESS yearbooks the data years are said first: the yearbook of
 * t+1/t+2 publishes the school year t/t+1 (« annuaires 2017/18 à 2024/25 » hold 2016/17 to 2023/24).
 * Any other source is shown as the API sends it.
 */
function sourceText(indicator: Indicator, t: (k: string, v?: Record<string, string | number>) => string): string {
  const m = /^(.*?),?\s*annuaires statistiques du primaire (\d{4})\/\d{2} à (\d{4})\/\d{2}$/.exec(indicator.source);
  if (!m) return indicator.source;
  const a = Number(m[2]);
  const b = Number(m[3]);
  return t("meta.source_annuaires", {
    producteur: m[1],
    debut: schoolYear(a - 1),
    fin: schoolYear(b - 1),
    a: schoolYear(a),
    b: schoolYear(b),
  });
}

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
  const set = useCallback((patch: Record<string, string | null>, opts?: { push?: boolean }) => {
    const next = new URLSearchParams(window.location.search);
    for (const [k, v] of Object.entries(patch)) {
      if (v == null || v === "") next.delete(k);
      else next.set(k, v);
    }
    const qs = next.toString().replace(/%2C/gi, ",").replace(/%3A/gi, ":");
    // Next.js syncs useSearchParams with the native History API, without a server round trip.
    // A push adds a history entry (Back returns to the view before).
    const url = `${window.location.pathname}${qs ? `?${qs}` : ""}${window.location.hash}`;
    if (opts?.push) window.history.pushState(null, "", url);
    else window.history.replaceState(null, "", url);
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
  /** Source and coverage of the view, for the shell's drawer. */
  context: ReactNode;
  /** Content of the right column (renderRight, else the ranking or the unit panel). */
  right: ReactNode;
  /** Commands of the view for the shell's command bar (views, levels, years, export). */
  commands: ShellCommand[];
  /** Units the command bar can open. */
  commandUnits: CommandUnits;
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

/** Zoom factor of the status bar (« 1,0 »). */
const ZOOM_FORMAT = numberFormat({ minimumFractionDigits: 1, maximumFractionDigits: 1 });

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
  const ts = useT("shell");
  const params = useViewParams();
  const { set } = params;
  const mapState = useMapState(bus);

  const [indicators, setIndicators] = useState<Indicator[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [demo, setDemo] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [zoom, setZoom] = useState(1);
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
  const { years, forecastYears, observedClasses, hasFlagged, rowsByYear } = useMemo(() => {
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
  // Dropout rates: the four risk classes in observed years as in the forecast year (one scale,
  // read on the rate shown). Other indicators: quantiles of the observed values.
  const riskScale = isRiskIndicator(indicator?.id);
  const riskCls = useMemo(() => {
    if (!riskScale && !forecastValues) return null;
    const rows = riskScale ? (currentValues?.rows ?? []) : [...(forecastValues?.values() ?? [])];
    return riskClasses(rows.filter((r) => r.value != null && !(r.kind === "observed" && r.note)).map((r) => r.value as number));
  }, [riskScale, currentValues, forecastValues]);
  // Same thresholds, other ramp: the forecast year is drawn in orange-red, observed years in blue.
  const forecastCls = useMemo(() => (riskCls ? { ...riskCls, palette: FORECAST_PALETTE } : null), [riskCls]);
  const classesFor = useCallback(
    (y: number | null): Classes | null =>
      y != null && y === forecastYear ? forecastCls : riskScale ? riskCls : observedClasses,
    [riskScale, forecastYear, riskCls, forecastCls, observedClasses],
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
  const obsYear = isForecastView ? lastObserved : year;
  const observedRank = useMemo(() => {
    const idx = rankIndex(observedRanked);
    const r = selectedRaw ? idx.byPcode.get(selectedRaw) : undefined;
    return r ? { rank: r.rank, n: idx.n, tie: r.tie, year: obsYear } : null;
  }, [observedRanked, selectedRaw, obsYear]);
  // Reliability of the model (GET /model), read once: nominal level of the interval, top-10 recall
  // and measured coverage on the test year. Nothing is shown when /model does not answer.
  const [model, setModel] = useState<ModelSummary | null>(null);
  useEffect(() => {
    if (!forecastable || model) return;
    const ctrl = new AbortController();
    api
      .model(ctrl.signal)
      .then((r) => setModel(r.data))
      .catch(() => {});
    return () => ctrl.abort();
  }, [forecastable, model]);
  const reliability = useMemo<Reliability | null>(() => {
    const best = model?.candidats.find((c) => c.retenu);
    const niveau = model?.intervalle.niveau;
    const rappel = best?.test?.rappel_top10;
    if (!model || niveau == null || rappel == null || model.annee_test == null) return null;
    const n = best?.test?.n ?? null;
    const cov = model.intervalle_test.couverture;
    return {
      niveau,
      rappel,
      anneeTest: model.annee_test,
      couverture: cov != null && n ? { k: Math.round(cov * n), n } : null,
    };
  }, [model]);
  // Rank intervals are drawn for the main indicator (all pupils) only: never shown for girls or boys.
  const ranges = indicator?.id === "abandon_primaire" ? rankRanges : null;
  const forecastInfo = useMemo<ForecastInfo | null>(() => {
    if (!forecastRanked || forecastYear == null) return null;
    const idx = rankIndex(forecastRanked);
    const r = selectedRaw ? idx.byPcode.get(selectedRaw) : undefined;
    return {
      year: forecastYear,
      rank: r ? { rank: r.rank, n: idx.n, tie: r.tie } : null,
      range: (selectedRaw && ranges?.get(selectedRaw)) || null,
      reliability,
    };
  }, [forecastRanked, forecastYear, selectedRaw, ranges, reliability]);

  // ---- region panel: its provinces, with the rate of the view shown ----
  const wantProvinces = level === "region" && !!selectedRaw && !!indicator && indicator.levels.includes("province");
  const [provinceData, setProvinceData] = useState<{ geo: GeoLevel; values: IndicatorValues } | null>(null);
  useEffect(() => {
    if (!wantProvinces || !indicator) return;
    const ctrl = new AbortController();
    const key = `${indicator.id}:province`;
    const geoP = geoCache.current.get("province")
      ? Promise.resolve(geoCache.current.get("province")!)
      : api.geo("province", ctrl.signal).then((r) => {
          geoCache.current.set("province", r.data);
          return r.data;
        });
    const valP = valuesCache.current.get(key)
      ? Promise.resolve(valuesCache.current.get(key)!)
      : api.values(indicator.id, "province", ctrl.signal).then((r) => {
          valuesCache.current.set(key, r.data);
          return r.data;
        });
    Promise.all([geoP, valP])
      .then(([g, v]) => setProvinceData({ geo: g, values: v }))
      .catch(() => {});
    return () => ctrl.abort();
  }, [wantProvinces, indicator]);
  const regionProvinces = useMemo<ProvinceItem[] | null>(() => {
    if (!wantProvinces || !provinceData || !indicator || provinceData.values.indicator !== indicator.id || year == null) return null;
    const rows = new Map<string, ValueRow>();
    for (const r of provinceData.values.rows) if (r.year === year) rows.set(r.pcode, r);
    const worseFirst = isNeutral(indicator) || indicator.higher_is_worse !== false;
    const items = provinceData.geo.features
      .map((f) => f.properties)
      .filter((u: UnitProperties) => u.adm1_pcode === selectedRaw)
      .map((u) => {
        const r = rows.get(u.pcode);
        return {
          pcode: u.pcode,
          name: u.name,
          value: r?.value ?? null,
          kind: r?.kind ?? null,
          estimated: !!r?.is_estimated,
          instable: !!r?.instable,
          flagged: isFlagged(r),
          risk: isRiskIndicator(indicator.id) && r ? riskOfRow(r) : -1,
        };
      });
    // Worst first; flagged values and missing values after, never read as low.
    const order = (x: ProvinceItem) => (x.value == null ? 2 : x.flagged ? 1 : 0);
    return items.sort(
      (a, b) =>
        order(a) - order(b) ||
        (a.value != null && b.value != null ? (worseFirst ? b.value - a.value : a.value - b.value) : 0) ||
        a.name.localeCompare(b.name, "fr"),
    );
  }, [wantProvinces, provinceData, indicator, year, selectedRaw]);
  const openProvince = useCallback(
    (pcode: string) => {
      set({ level: "province", unit: pcode, droite: "1" }, { push: true });
      if (bus.getSnapshot().onglet !== "assistant") bus.apply({ type: "set_onglet", onglet: "unite" });
    },
    [set, bus],
  );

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
    // Estimated twins (provinces split in 2025, same value as their former province) are labelled
    // together or not at all: one name alone would read as the only unit at that rate. A group that
    // does not fit in LABEL_MAX is dropped, so the higher-ranked labels already in the list stay.
    for (const g of sharedEstimates(ranked)) {
      const inList = g.pcodes.filter((p) => out.includes(p));
      if (!inList.length || inList.length === g.pcodes.length) continue;
      const missing = g.pcodes.filter((p) => !out.includes(p));
      if (out.length + missing.length <= LABEL_MAX) {
        const at = Math.max(...inList.map((p) => out.indexOf(p))) + 1;
        out.splice(at, 0, ...missing);
      } else {
        for (const p of inList) if (p !== selected) out.splice(out.indexOf(p), 1);
      }
    }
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
  // « Lien copié » is said once, by the action zone (role=status), not by the button.
  const [copied, setCopied] = useState(false);
  const copyLink = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setAnnounce(tc("action.lien_copie"));
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt(tc("action.copier_lien"), window.location.href);
    }
  }, [tc]);
  // Every year of the indicator at this level, observed and forecast, sorted by year then unit;
  // the class is the one shown on screen (same rule as the map and the ranking).
  const downloadCsv = useCallback(() => {
    if (!indicator) return;
    const head = [
      "pcode", "nom", "region", "indicateur", "source", "annee", "type", "valeur", "borne_basse", "borne_haute",
      "unite", "estimee", "note", "instable", "classe_risque", "rang", "unites_classees",
    ];
    const cell = (v: unknown) => {
      const x = v == null ? "" : String(v);
      return /[";\n]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x;
    };
    const num = (v: number | null | undefined) => (v == null ? "" : String(v).replace(".", ","));
    const risky = isRiskIndicator(indicator.id);
    const lines = [head.join(";")];
    for (const y of [...rowsByYear.keys()].sort((a, b) => a - b)) {
      const rows = rowsByYear.get(y)!;
      const rk = rankIndex(rankUnits(units, rows, indicator, { flaggedLast: true }));
      for (const u of units) {
        const r = rows.get(u.pcode);
        if (!r) continue;
        // A flagged value (clipped to 0, exceptional) gets no class: never a plain « faible ».
        const k = risky && !isFlagged(r) ? riskOfRow(r) : -1;
        lines.push(
          [
            u.pcode, u.name, u.adm1_name ?? "", indicator.label, indicator.source, yearLabel(indicator.id, y),
            r.kind === "forecast" ? "prévision" : "observé", num(r.value), num(r.lo), num(r.hi), indicator.unit,
            r.is_estimated ? "oui" : "non", r.note ?? "", r.instable ? "oui" : "", k >= 0 ? RISK_LABELS[k] : "",
            rk.byPcode.get(u.pcode)?.rank ?? "", rk.n,
          ]
            .map(cell)
            .join(";"),
        );
      }
    }
    const blob = new Blob(["\ufeff" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${indicator.id}_${level}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }, [indicator, rowsByYear, units, level]);
  // Share menu (phones): one button, Escape closes it and gives the focus back.
  const [shareOpen, setShareOpen] = useState(false);
  const shareRef = useRef<HTMLDivElement | null>(null);
  const shareBtn = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    if (!shareOpen) return;
    const away = (e: PointerEvent) => {
      if (!shareRef.current?.contains(e.target as Node)) setShareOpen(false);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [shareOpen]);

  // ---- one polite announcement of the view (year, indicator, level), once the values are in ----
  const [viewSaid, setViewSaid] = useState("");
  const viewFirst = useRef(true);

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
  // The search also finds the 13 former regions (« Nord »), loaded once the map is drawn.
  const [r13Units, setR13Units] = useState<UnitProperties[] | null>(null);
  useEffect(() => {
    if (!region13Available || level === "region13" || r13Units || pending) return;
    const ctrl = new AbortController();
    const id = window.setTimeout(() => {
      const cached = geoCache.current.get("region13");
      (cached ? Promise.resolve(cached) : api.geo("region13", ctrl.signal).then((r) => r.data))
        .then((g) => {
          geoCache.current.set("region13", g);
          setR13Units(g.features.map((f) => f.properties));
        })
        .catch(() => {});
    }, 1200);
    return () => {
      window.clearTimeout(id);
      ctrl.abort();
    };
  }, [region13Available, level, r13Units, pending]);
  const onSearch = useCallback(
    (pcode: string) => {
      if (pcode.startsWith("R13_") && level !== "region13") {
        setPlaying(false);
        set({ level: "region13", unit: pcode, droite: "1" });
        if (bus.getSnapshot().onglet !== "assistant") bus.apply({ type: "set_onglet", onglet: "unite" });
      } else select(pcode);
    },
    [level, set, bus, select],
  );
  // Marks present on the map shown (the legend lists only these).
  const mapMarks = useMemo(() => {
    let estimated = false;
    let flagged = false;
    for (const r of valueByPcode.values()) {
      if (r.is_estimated) estimated = true;
      if (isFlagged(r)) flagged = true;
    }
    const noData = units.some((u) => valueByPcode.get(u.pcode)?.value == null);
    return { estimated, flagged, noData };
  }, [valueByPcode, units]);
  // The three first units, plus those tied with the third (same rule as the ranking), at most 5.
  const topAll = ranked.filter((r) => !r.unranked && (showFlagged || !isFlagged(r.row)));
  const top3 = topAll.filter((r, i) => i < 3 || (i < 5 && topAll[2] && r.rank === topAll[2].rank));
  const neutral = isNeutral(indicator);
  // One line on the whole country, from the ranked values shown: units in the top risk class, median.
  const summary = useMemo(() => {
    if (!isRiskIndicator(indicator?.id) || topAll.length < 5) return null;
    const vals = topAll.map((r) => r.value).sort((a, b) => a - b);
    const m = vals.length >> 1;
    const median = vals.length % 2 ? vals[m] : (vals[m - 1] + vals[m]) / 2;
    const k = vals.filter((v) => v >= RISK_THRESHOLDS[2]).length;
    const word = levelsWord.charAt(0).toUpperCase() + levelsWord.slice(1);
    return t(isForecastView ? "resume.prevision" : "resume.observe", {
      niveau: word,
      annee: schoolYear(year),
      k,
      n: vals.length,
      mediane: fmt(median, "%"),
    });
  }, [indicator, topAll, levelsWord, isForecastView, year, t]);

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
      isForecastView={isForecastView}
      rankRanges={isForecastView ? ranges : null}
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
      provinces={regionProvinces}
      onProvince={openProvince}
      isForecastView={isForecastView}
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

  useEffect(() => {
    if (pending || playing || !indicator) return;
    if (viewFirst.current) {
      viewFirst.current = false; // the first view is the page itself, not a change
      return;
    }
    const msg = t("annonce.vue", { titre: mapTitle, n: covered, niveau: levelsWord.toLowerCase() });
    const id = window.setTimeout(() => setViewSaid(msg), 500);
    return () => window.clearTimeout(id);
  }, [mapTitle, pending, playing, indicator, covered, levelsWord, t]);

  // ---- shell: keys of the year strip, commands of the view ----
  const stripYears = useMemo(
    () => years.filter((y) => !forecastYears.has(y) || y === forecastYear),
    [years, forecastYears, forecastYear],
  );
  // Space plays the strip (outside fields, buttons and dialogs); [ and ] are YearStrip's own keys.
  useEffect(() => {
    if (!layout) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || isTyping(e)) return;
      if (document.querySelector('[aria-modal="true"]:not([inert])')) return;
      if (stripYears.length < 2 || e.key !== " ") return;
      if ((e.target as HTMLElement | null)?.closest?.("button, a, summary, label, [role='tab'], [role='option']")) return;
      e.preventDefault();
      setPlaying((p) => !p);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [layout, stripYears]);

  const commands = useMemo<ShellCommand[]>(() => {
    const out: ShellCommand[] = [];
    if (forecastYear != null && lastObserved != null) {
      out.push(
        {
          id: "prevision",
          group: "vue",
          icon: "methode.modele",
          label: ts("commande.prevision", { annee: schoolYear(forecastYear) }),
          run: () => {
            setPlaying(false);
            set({ year: String(forecastYear) });
          },
        },
        {
          id: "observe",
          group: "vue",
          icon: "calendar",
          label: ts("commande.observe", { annee: yearLabel(indicator?.id, lastObserved) }),
          run: () => {
            setPlaying(false);
            set({ year: String(lastObserved) });
          },
        },
      );
    }
    if (stripYears.length > 1) {
      out.push({
        id: "lecture",
        group: "vue",
        icon: playing ? "pause" : "play",
        label: ts(playing ? "commande.pause" : "commande.lecture"),
        keys: [ts("touche.espace")],
        run: () => setPlaying((p) => !p),
      });
    }
    for (const l of levelOptions) {
      if (l === level) continue;
      out.push({
        id: `niveau-${l}`,
        group: "vue",
        icon: "niveau",
        label: ts("commande.niveau", { niveau: t(`niveau_option.${l}`) }),
        run: () => {
          setPlaying(false);
          set({ level: l, unit: null });
        },
      });
    }
    out.push({ id: "lien", group: "vue", icon: "link", label: tc("action.copier_lien"), run: () => void copyLink() });
    if (indicator && years.length > 0) out.push({ id: "csv", group: "vue", icon: "download", label: t("action.csv"), run: downloadCsv });
    for (const y of stripYears) {
      if (y === year || forecastYears.has(y)) continue;
      out.push({
        id: `annee-${y}`,
        group: "annees",
        icon: "calendar",
        label: ts("commande.annee", { annee: yearLabel(indicator?.id, y) }),
        onQueryOnly: true,
        run: () => {
          setPlaying(false);
          setYear(y);
        },
      });
    }
    return out;
  }, [forecastYear, lastObserved, stripYears, playing, levelOptions, level, indicator, years, year, forecastYears, copyLink, downloadCsv, set, setYear, t, tc, ts]);

  const masthead = (
    <header className={s.masthead}>
      <h1 {...t.attrs("titre")}>
        <span className={s.titleLong}>{t("titre")}</span>
        <span className={s.titleShort}>{t("titre_court")}</span>
      </h1>
      <span className={s.sub}>{summary ?? t("sous_titre")}</span>
      <span className={s.spacer} />
      {demo && (
        <span className={s.demo} role="status">
          <strong>{t("demo.titre")}</strong>
          {t("demo.texte")}
        </span>
      )}
    </header>
  );
  const contextNode = (
    <>
      <div className={s.block}>
        <UnitSearch
          units={units}
          level={level}
          onSelect={onSearch}
          extra={level === "region13" ? undefined : (r13Units ?? undefined)}
          extraLabel={(nom) => t("recherche.ancienne_region", { nom })}
        />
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
              <dd>{sourceText(indicator, t)}</dd>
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
  const topNode =
    top3.length > 0 ? (
          <div className={s.top}>
            <p className={s.topText}>
              {t(neutral ? "top.neutre" : isForecastView ? "top.prevision" : "top.touchees", {
                niveau: levelsWord,
                annee: yearLabel(indicator?.id, year),
              })}
              {"\u00a0: "}
              {top3.map((r, i) => (
                <Fragment key={r.pcode}>
                  <span className={s.topItem}>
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
                  {i < top3.length - 1 ? "," : ""}
                  </span>
                  {i < top3.length - 1 ? " " : ""}
                </Fragment>
              ))}
            </p>
            {!rightOpen && (
              <button type="button" className={`${s.button} ${s.wideOnly}`} onClick={() => set({ droite: "1" })}>
                {t("top.voir_classement")}
              </button>
            )}
          </div>
    ) : null;
  const mapNode = (
      <div
        className={s.map}
        id="atlas-carte"
        tabIndex={-1}
        role="group"
        aria-label={t("carte.groupe", { n: units.length, niveau: levelsWord.toLowerCase() })}
        aria-describedby="atlas-carte-aide"
      >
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
          basket={mapState.basket}
          onZoom={setZoom}
          attribution={t("attribution")}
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
        {/* Laid over the map on wide screens: the map keeps the country clear of it (data-map-avoid). */}
        <div className={s.legendOverlay} data-map-avoid="" hidden={pending}>
          <Legend
            indicator={indicator}
            classes={classes}
            level={level}
            forecastView={isForecastView}
            hasEstimated={mapMarks.estimated}
            hasNoData={mapMarks.noData}
            hasFlagged={mapMarks.flagged && !showFlagged}
            flaggedShown={mapMarks.flagged && showFlagged}
            hasUnevaluable={unevaluable.size > 0}
            hasDimmed={dimmed.size > 0}
            maxShown={maxShown}
            yearLabel={yearLabel(indicator?.id, year)}
            hasForecast={forecastYear != null}
            top={top3.map((r) => ({
              pcode: r.pcode,
              name: r.name,
              value: r.value,
              estimated: !!r.row.is_estimated,
              instable: !!r.row.instable,
              flagged: isFlagged(r.row),
            }))}
            onPick={select}
            onHover={setHovered}
            showFlagged={showFlagged}
            onShowFlagged={(v) => set({ signalees: v ? "1" : null })}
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
        <p className="visually-hidden" aria-live="polite">
          {viewSaid}
        </p>
      </div>
  );
  const stripNode = (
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
          hasFlagged={hasFlagged && !mapMarks.flagged}
          onShowFlagged={(v) => set({ signalees: v ? "1" : null })}
          loading={pending}
        />
      </div>
  );
  // Centre column: title, toggle, top 3, map, year strip. Inside the shell the masthead joins it in <main>.
  const centreBody = (
    <>
      <div className={s.mapHead}>
        <div className={s.titleRow}>
          <h2 className={s.mapTitle}>{mapTitle}</h2>
          <div className={s.tools}>
            {forecastYear != null && lastObserved != null && (
              <div className={s.segmented} role="group" aria-label={t("bascule.aria")}>
                {/* « Observé » follows the observed year shown (2022/23 stays pressed as observed). */}
                <button
                  type="button"
                  aria-pressed={!isForecastView}
                  onClick={() => {
                    if (!isForecastView) return;
                    setPlaying(false);
                    set({ year: String(lastObserved) });
                  }}
                >
                  {tc("annee.observee", { annee: yearLabel(indicator?.id, isForecastView ? lastObserved : year) })}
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
              <button type="button" className={s.tool} onClick={copyLink}>
                {copied ? tc("action.lien_copie") : tc("action.copier_lien")}
              </button>
              <button type="button" className={s.tool} onClick={downloadCsv} disabled={!indicator || years.length === 0}>
                {t("action.csv")}
              </button>
            </span>
            <div
              className={s.share}
              ref={shareRef}
              onKeyDown={(e) => {
                if (e.key === "Escape" && shareOpen) {
                  e.preventDefault();
                  e.stopPropagation();
                  setShareOpen(false);
                  shareBtn.current?.focus();
                }
              }}
            >
              <button
                type="button"
                ref={shareBtn}
                className={s.tool}
                aria-expanded={shareOpen}
                aria-controls="atlas-partager"
                onClick={() => setShareOpen((o) => !o)}
              >
                {t("partager.bouton")}
              </button>
              <div id="atlas-partager" className={s.shareMenu} hidden={!shareOpen}>
                {/* The document to pass on comes first: the printable list, then the open unit's fiche. */}
                <a className={`${s.tool} ${s.toolLink}`} href="/rapport" target="_blank" rel="noopener">
                  {t("partager.liste_pdf")}
                </a>
                {selectedRaw ? (
                  <a className={`${s.tool} ${s.toolLink}`} href={`/fiche/${encodeURIComponent(selectedRaw)}`} target="_blank" rel="noopener">
                    {t("partager.fiche_pdf")}
                  </a>
                ) : null}
                <button type="button" className={s.tool} onClick={copyLink}>
                  {copied ? tc("action.lien_copie") : tc("action.copier_lien")}
                </button>
                <button type="button" className={s.tool} onClick={downloadCsv} disabled={!indicator || years.length === 0}>
                  {t("action.csv")}
                </button>
              </div>
            </div>
          </div>
        </div>
        {topNode}
      </div>
      {mapNode}
      {stripNode}
    </>
  );
  const centreNode = <main className={s.centre}>{centreBody}</main>;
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
    const shownYear = yearLabel(indicator?.id, isForecastView ? lastObserved : year);
    // Settings of the view on one line: Observé / Prévu, indicator, level, export and share.
    const viewbar = (
      <div className={s.viewbar} role="group" aria-label={ts("contexte.titre")}>
        {forecastYear != null && lastObserved != null && (
          <Segmented<"observe" | "prevu">
            label={t("bascule.aria")}
            variant="raised"
            className={s.mode}
            value={isForecastView ? "prevu" : "observe"}
            onChange={(v) => {
              // « Observé » follows the observed year shown (2022/23 stays as it is).
              if ((v === "prevu") === isForecastView) return;
              setPlaying(false);
              set({ year: String(v === "prevu" ? forecastYear : lastObserved) });
            }}
            options={[
              {
                value: "observe",
                label: (
                  <>
                    <span className={s.dot} aria-hidden="true" />
                    {tc("annee.observee", { annee: shownYear })}
                  </>
                ),
              },
              {
                value: "prevu",
                forecast: true,
                lang: tc.attrs("annee.prevue", { annee: schoolYear(forecastYear) }).lang,
                label: (
                  <>
                    <span className={`${s.dot} ${s.dotFc}`} aria-hidden="true" />
                    {tc("annee.prevue", { annee: schoolYear(forecastYear) })}
                  </>
                ),
              },
            ]}
          />
        )}
        {/* Indicator, definition, level and their messages, as items of this bar. */}
        <Controls
          compact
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
        <div
          className={s.acts}
          ref={shareRef}
          onKeyDown={(e) => {
            if (e.key === "Escape" && shareOpen) {
              e.preventDefault();
              e.stopPropagation();
              setShareOpen(false);
              shareBtn.current?.focus();
            }
          }}
        >
          <IconButton icon={copied ? "check" : "link"} label={tc("action.copier_lien")} onClick={copyLink}>
            <span className={s.tip} aria-hidden="true">
              {copied ? tc("action.lien_copie") : tc("action.copier_lien")}
            </span>
          </IconButton>
          <IconButton icon="download" label={t("action.csv")} onClick={downloadCsv} disabled={!indicator || years.length === 0}>
            <span className={`${s.tip} ${s.tipEnd}`} aria-hidden="true">
              {t("action.csv")}
            </span>
          </IconButton>
          <IconButton
            ref={shareBtn}
            icon="share"
            label={t("partager.bouton")}
            aria-expanded={shareOpen}
            aria-controls="atlas-partager"
            onClick={() => setShareOpen((o) => !o)}
          >
            <span className={`${s.tip} ${s.tipEnd}`} aria-hidden="true">
              {t("partager.bouton")}
            </span>
          </IconButton>
          <ul id="atlas-partager" className={s.shareList} hidden={!shareOpen}>
            {/* The document to pass on: the printable list, then the open unit's fiche. */}
            <li>
              <a href="/rapport" target="_blank" rel="noopener">
                <Icon name="print" />
                {t("partager.liste_pdf")}
              </a>
            </li>
            {selectedRaw ? (
              <li>
                <a href={`/fiche/${encodeURIComponent(selectedRaw)}`} target="_blank" rel="noopener">
                  <Icon name="report" />
                  {t("partager.fiche_pdf")}
                </a>
              </li>
            ) : null}
          </ul>
        </div>
      </div>
    );
    return (
      <>
        {syncUrl ? <BusUrlSync bus={bus} /> : null}
        {layout({
          page: (
            <main className={s.inShell}>
              <div className={s.stage}>
                <header className={s.stageHead}>
                  <h1 className={s.mapH1}>{mapTitle}</h1>
                  {summary || demo ? (
                    <p className={s.summary}>
                      {summary}
                      {demo && (
                        <span className={s.demo} role="status">
                          <strong>{t("demo.titre")}</strong>
                          {t("demo.texte")}
                        </span>
                      )}
                    </p>
                  ) : null}
                </header>
                {viewbar}
                {error && (
                  <p className={s.error} role="alert">
                    {error}
                  </p>
                )}
                {mapNode}
                <div className={s.stripBox}>{stripNode}</div>
              </div>
              <div className={s.statusbar} role="group" aria-label={ts("etat.titre")}>
                <span>
                  <Icon name="niveau" size="sm" />
                  {levelsWord}
                </span>
                {year != null && (
                  <span>
                    <Icon name="calendar" size="sm" />
                    {isForecastView
                      ? tc("annee.prevue", { annee: schoolYear(year) })
                      : tc("annee.observee", { annee: yearLabel(indicator?.id, year) })}
                  </span>
                )}
                {indicator && year != null && !pending && (
                  <span>{ts("etat.couverture", { n: covered, total: units.length })}</span>
                )}
                <span>{ts("etat.zoom", { facteur: ZOOM_FORMAT.format(zoom) })}</span>
                <span className={s.statusKeys}>
                  <Icon name="keyboard" size="sm" />
                  {ts("etat.raccourcis")}
                </span>
              </div>
            </main>
          ),
          context: (
            <div className={s.shellContext}>
              {leftExtra ? <div className={s.block}>{leftExtra}</div> : null}
              <dl className={s.meta}>
                {indicator && (
                  <>
                    <dt>{t("meta.source")}</dt>
                    <dd>{sourceText(indicator, t)}</dd>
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
            </div>
          ),
          right: rightNode,
          commands,
          commandUnits: {
            units,
            level,
            onSelect: onSearch,
            extra: level === "region13" ? undefined : (r13Units ?? undefined),
            extraLabel: (nom) => t("recherche.ancienne_region", { nom }),
          },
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
