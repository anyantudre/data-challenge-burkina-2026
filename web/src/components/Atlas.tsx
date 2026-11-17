"use client";

import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { api, ApiError, type Source } from "@/lib/api";
import { quantileClasses } from "@/lib/classify";
import { fmt, LEVEL_LABEL_PLURAL, schoolYear } from "@/lib/format";
import { closestAtLevel } from "@/lib/indicators";
import { isNeutral, rankUnits } from "@/lib/ranking";
import { LEVELS, type GeoLevel, type Indicator, type IndicatorValues, type Level, type ValueRow } from "@/lib/types";
import Controls from "./Controls";
import Legend from "./Legend";
import Ranking from "./Ranking";
import UnitPanel from "./UnitPanel";
import YearStrip from "./YearStrip";
import s from "./atlas.module.css";

const ChoroplethMap = dynamic(() => import("./ChoroplethMap"), {
  ssr: false,
  loading: () => <p className={s.mapStatus}>Chargement de la carte...</p>,
});

const isLevel = (v: string | null): v is Level => v != null && (LEVELS as string[]).includes(v);

/** Below this width the columns stack (map first) and the unit panel becomes a bottom sheet. */
const NARROW = "(max-width: 1023.98px)";
const isNarrow = () => typeof window !== "undefined" && window.matchMedia(NARROW).matches;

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
    const qs = next.toString();
    // Next.js syncs useSearchParams with the native History API, without a server round trip.
    window.history.replaceState(null, "", qs ? `?${qs}` : window.location.pathname);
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
    set,
  };
}

export default function Atlas() {
  const params = useViewParams();
  const { set } = params;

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

  // ---- resolve view state from URL, with defaults ----
  // The 13 former regions are offered only when the API lists indicators for them.
  const region13Available =
    indicators == null ? null : !region13Missing && indicators.some((i) => i.levels.includes("region13"));
  const levelOptions = LEVELS.filter((l) => l !== "region13" || region13Available !== false);

  const requested = useMemo(
    () => indicators?.find((i) => i.id === params.ind) ?? indicators?.[0] ?? null,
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
  // When the requested indicator does not exist at this level, show its closest sibling.
  const indicator = useMemo(
    () => (indicators ? closestAtLevel(requested, indicators, level) : null),
    [indicators, requested, level],
  );
  const swapped = requested && indicator && requested.id !== indicator.id ? requested : null;
  const levelIndicators = useMemo(
    () => indicators?.filter((i) => i.levels.includes(level)) ?? [],
    [indicators, level],
  );
  const levelSupported = !!indicator?.levels.includes(level);

  // ---- geometry for the level (cached) ----
  useEffect(() => {
    const cached = geoCache.current.get(level);
    if (cached) {
      setGeo(cached);
      return;
    }
    const ctrl = new AbortController();
    setLoading("Chargement des contours...");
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
    if (!indicator) return;
    if (!levelSupported) {
      setValues({ indicator: indicator.id, level, rows: [] });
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
  }, [indicator, level, levelSupported, noteSource]);

  const currentValues = values && indicator && values.indicator === indicator.id && values.level === level ? values : null;

  // ---- derived: years, forecast years, fixed class breaks ----
  const { years, forecastYears, classes, hasEstimated, rowsByYear } = useMemo(() => {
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
    return {
      years: sorted,
      forecastYears: fc,
      classes: quantileClasses(rows.map((r) => r.value).filter((v): v is number => v != null)),
      hasEstimated: rows.some((r) => r.is_estimated),
      rowsByYear: byYear,
    };
  }, [currentValues, indicator]);

  const paramYear = params.year ? Number(params.year) : NaN;
  const lastObserved = [...years].reverse().find((y) => !forecastYears.has(y)) ?? years[years.length - 1] ?? null;
  const year = years.includes(paramYear) ? paramYear : lastObserved;

  const valueByPcode = useMemo(
    () => (year != null ? rowsByYear.get(year) : undefined) ?? new Map<string, ValueRow>(),
    [rowsByYear, year],
  );
  // The model forecasts the primary dropout rates per province; regions are rebuilt from the
  // provinces. The forecast slot (school year after the last observed one) exists for those views.
  const forecastable = !!indicator?.id.startsWith("abandon_primaire") && level !== "commune";
  const forecastYear = forecastable && lastObserved != null ? lastObserved + 1 : null;
  const forecastReady = forecastYear != null && forecastYears.has(forecastYear);

  const units = useMemo(
    () =>
      (geo?.features ?? [])
        .map((f) => f.properties)
        .sort((a, b) => a.name.localeCompare(b.name, "fr")),
    [geo],
  );
  const selected = params.unit && units.some((u) => u.pcode === params.unit) ? params.unit : null;
  const selectedRaw = params.unit; // may belong to another level; drawer still shows it

  // Opening a unit always opens the right column; "back" keeps the column open on the ranking.
  const select = useCallback(
    (pcode: string | null) => set(pcode ? { unit: pcode, droite: "1" } : { unit: null }),
    [set],
  );
  const backToRanking = useCallback(() => set({ unit: null, droite: "1" }), [set]);
  const setYear = useCallback((y: number) => set({ year: String(y) }), [set]);
  const [hovered, setHovered] = useState<string | null>(null);
  const isNarrowView = useNarrow();

  const ranked = useMemo(() => rankUnits(units, valueByPcode, indicator), [units, valueByPcode, indicator]);
  // Forecast rank and risk class per unit (ranking column), when the model has delivered.
  const forecastByPcode = useMemo(() => {
    const rows = forecastReady && forecastYear != null ? rowsByYear.get(forecastYear) : undefined;
    if (!rows) return null;
    const m = new Map<string, { rank: number; risk: string | null }>();
    for (const r of rankUnits(units, rows, indicator)) m.set(r.pcode, { rank: r.rank, risk: r.row.risk_class ?? null });
    return m;
  }, [forecastReady, forecastYear, rowsByYear, units, indicator]);
  // Observed rank of the selected unit for every observed year: the panel shows the rank of the
  // year it displays, which is not the atlas year when that year is a forecast or has no value.
  // `n` counts the units with a value, as in the printable sheet.
  const selectedRanks = useMemo(() => {
    const m = new Map<number, { rank: number; n: number }>();
    if (!selectedRaw) return m;
    for (const [y, rows] of rowsByYear) {
      if (forecastYears.has(y)) continue;
      const list = rankUnits(units, rows, indicator);
      const r = list.find((x) => x.pcode === selectedRaw);
      if (r) m.set(y, { rank: r.rank, n: list.length });
    }
    return m;
  }, [rowsByYear, forecastYears, units, indicator, selectedRaw]);

  // Columns: left open unless gauche=0; right open when droite=1 or a unit is selected.
  const leftOpen = params.left !== "0";
  const rightOpen = params.right === "1" || !!selectedRaw;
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
      if (e.key !== "Escape") return;
      if (isNarrow()) select(null);
      else backToRanking();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectedRaw, select, backToRanking]);

  const covered = valueByPcode.size;
  const unitWord = LEVEL_LABEL_PLURAL[level].toLowerCase();
  const top3 = ranked.slice(0, 3);
  const neutral = isNeutral(indicator);
  const isFcYear = year != null && forecastYears.has(year);

  const bodyClass = [
    s.body,
    leftOpen ? "" : s.leftClosed,
    rightOpen ? "" : s.rightClosed,
    settingsOpen ? s.settingsOpen : "",
    selectedRaw ? s.sheetOpen : "",
    animated ? s.animated : "",
  ].join(" ");

  return (
    <div className={s.shell}>
      <header className={s.masthead}>
        <h1>Atlas du risque de décrochage scolaire</h1>
        <span className={s.sub}>Burkina Faso, découpage administratif 2025</span>
        <span className={s.spacer} />
        {demo && (
          <span className={s.demo} role="status">
            <strong>Données de démonstration</strong> : API injoignable, valeurs synthétiques sans valeur statistique
          </span>
        )}
        <Link className={s.headLink} href="/methode">
          Méthode et sources
        </Link>
      </header>

      <div className={bodyClass}>
        {/* ---------- left column: settings, legend, go to, source ---------- */}
        <nav className={s.left} aria-label="Réglages de la carte">
          <div className={s.colHead}>
            <h2 className={s.colTitle}>Réglages</h2>
            <span className={s.settingsSummary}>
              {unitWord}, {schoolYear(year)}
            </span>
            <button
              type="button"
              className={s.fold}
              onClick={toggleLeft}
              aria-expanded={isNarrowView ? settingsOpen : leftOpen}
              aria-controls="left-content"
              aria-label={
                (isNarrowView ? settingsOpen : leftOpen) ? "Replier les réglages" : "Ouvrir les réglages"
              }
            >
              <span aria-hidden="true" className={s.foldIcon} />
            </button>
          </div>
          <button type="button" className={s.rail} onClick={toggleLeft} aria-label="Ouvrir les réglages">
            <span>Réglages</span>
          </button>
          <div id="left-content" className={s.colBody}>
            <Controls
              indicators={indicators}
              levelIndicators={levelIndicators}
              indicator={indicator}
              swapped={swapped}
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
            <div className={s.block}>
              <h3 className={s.blockTitle}>Légende</h3>
              <Legend
                indicator={indicator}
                classes={classes}
                hasEstimated={hasEstimated}
                forecastYear={forecastYear}
                forecastReady={forecastReady}
              />
            </div>
            <div className={s.block}>
              <label className={s.blockTitle} htmlFor="unit-picker">
                Aller à une unité
              </label>
              <select
                id="unit-picker"
                className={s.select}
                value={selected ?? ""}
                onChange={(e) => select(e.target.value || null)}
                disabled={units.length === 0}
              >
                <option value="">
                  {LEVEL_LABEL_PLURAL[level]} ({units.length})
                </option>
                {units.map((u) => (
                  <option key={u.pcode} value={u.pcode}>
                    {u.name}
                    {u.adm1_name ? ` (${u.adm1_name})` : ""}
                  </option>
                ))}
              </select>
            </div>
            <div className={s.block}>
              <dl className={s.meta}>
                {indicator && (
                  <>
                    <dt>Source</dt>
                    <dd>{indicator.source}</dd>
                  </>
                )}
                <dt>Couverture</dt>
                <dd>
                  {covered} {unitWord} sur {units.length} renseignées en {schoolYear(year)}
                </dd>
              </dl>
              {error && (
                <p className={s.error} role="alert">
                  {error}
                </p>
              )}
            </div>
          </div>
        </nav>

        {/* ---------- centre: title, top 3, map, year strip ---------- */}
        <main className={s.centre}>
          <div className={s.mapHead}>
            <h2 className={s.mapTitle}>
              {indicator ? indicator.label : "Carte"}, {unitWord}, {schoolYear(year)}
              {isFcYear ? " (prévision)" : ""}
            </h2>
            {top3.length > 0 && (
              <div className={s.top}>
                <p className={s.topText}>
                  {neutral ? "Valeurs les plus élevées" : `${LEVEL_LABEL_PLURAL[level]} les plus touchées`} en{" "}
                  {schoolYear(year)}
                  {isFcYear ? " (prévision)" : ""} :{" "}
                  {top3.map((r, i) => (
                    <span key={r.pcode}>
                      <button
                        type="button"
                        className={s.topLink}
                        onClick={() => select(r.pcode)}
                        onMouseEnter={() => setHovered(r.pcode)}
                        onMouseLeave={() => setHovered(null)}
                      >
                        {r.name}
                      </button>{" "}
                      <span className={s.topValue}>{fmt(r.value, indicator?.unit)}</span>
                      {i < top3.length - 1 ? ", " : ""}
                    </span>
                  ))}
                </p>
                {!rightOpen && (
                  <button type="button" className={s.button} onClick={() => set({ droite: "1" })}>
                    Voir le classement complet
                  </button>
                )}
              </div>
            )}
          </div>
          <div className={s.map}>
            <ChoroplethMap
              geo={geo}
              level={level}
              indicator={indicator}
              year={year}
              valueByPcode={valueByPcode}
              classes={classes}
              selected={selected}
              onSelect={select}
              hovered={hovered}
              onHover={setHovered}
              forecastYear={forecastYear}
              forecastRows={forecastYear != null ? rowsByYear.get(forecastYear) : undefined}
            />
            {loading && <p className={s.mapStatus}>{loading}</p>}
          </div>
          <div className={s.strip}>
            <YearStrip
              years={years}
              forecastYears={forecastYears}
              year={year}
              onChange={setYear}
              playing={playing}
              onPlayingChange={setPlaying}
              geo={geo}
              level={level}
              rowsByYear={rowsByYear}
              classes={classes}
              forecastYear={forecastYear}
            />
          </div>
        </main>

        {/* ---------- right column: ranking, or the unit panel ---------- */}
        <aside className={s.right} aria-label={selectedRaw ? "Panneau de l'unité" : "Classement"}>
          <div className={s.colHead}>
            {selectedRaw ? (
              <button type="button" className={s.back} onClick={() => (isNarrow() ? select(null) : backToRanking())}>
                <span aria-hidden="true">←</span> {isNarrowView ? "Fermer" : "Retour au classement"}
              </button>
            ) : (
              <h2 className={s.colTitle}>Classement</h2>
            )}
            <button
              type="button"
              className={`${s.fold} ${s.foldRight}`}
              onClick={toggleRight}
              aria-expanded={rightOpen}
              aria-controls="right-content"
              aria-label={rightOpen ? "Replier le panneau" : "Ouvrir le classement"}
            >
              <span aria-hidden="true" className={s.foldIcon} />
            </button>
          </div>
          <button type="button" className={s.rail} onClick={toggleRight} aria-label="Ouvrir le classement">
            <span>Classement</span>
          </button>
          <div id="right-content" className={s.colBody}>
            {selectedRaw ? (
              <UnitPanel
                key={selectedRaw}
                pcode={selectedRaw}
                indicator={indicator}
                year={year}
                onBack={backToRanking}
                onSource={noteSource}
                ranks={selectedRanks}
              />
            ) : (
              <Ranking
                ranked={ranked}
                total={units.length}
                indicator={indicator}
                level={level}
                year={year}
                hovered={hovered}
                onHover={setHovered}
                onSelect={select}
                forecast={forecastByPcode}
                forecastYear={forecastYear}
              />
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
