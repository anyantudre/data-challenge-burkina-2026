"use client";

import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, API_URL, type Source } from "@/lib/api";
import { quantileClasses } from "@/lib/classify";
import { LEVEL_LABEL, LEVEL_LABEL_PLURAL } from "@/lib/format";
import { LEVELS, type GeoLevel, type Indicator, type IndicatorValues, type Level, type ValueRow } from "@/lib/types";
import Legend from "./Legend";
import UnitDrawer from "./UnitDrawer";
import YearSlider from "./YearSlider";
import s from "./atlas.module.css";

const ChoroplethMap = dynamic(() => import("./ChoroplethMap"), {
  ssr: false,
  loading: () => <p className={s.mapStatus}>Chargement de la carte…</p>,
});

const isLevel = (v: string | null): v is Level => v != null && (LEVELS as string[]).includes(v);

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
  const indicator = useMemo(
    () => indicators?.find((i) => i.id === params.ind) ?? indicators?.[0] ?? null,
    [indicators, params.ind],
  );
  const level: Level = isLevel(params.level)
    ? params.level
    : indicator?.levels.includes("province")
      ? "province"
      : (LEVELS.find((l) => indicator?.levels.includes(l)) ?? "region");
  const levelSupported = !!indicator?.levels.includes(level);

  // ---- geometry for the level (cached) ----
  useEffect(() => {
    const cached = geoCache.current.get(level);
    if (cached) {
      setGeo(cached);
      return;
    }
    const ctrl = new AbortController();
    setLoading("Chargement des contours…");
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
  const { years, forecastYears, classes, hasEstimated } = useMemo(() => {
    const rows = currentValues?.rows ?? [];
    const ys = new Set<number>(indicator?.years ?? []);
    const observed = new Set<number>();
    const seen = new Set<number>();
    for (const r of rows) {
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
    };
  }, [currentValues, indicator]);

  const paramYear = params.year ? Number(params.year) : NaN;
  const lastObserved = [...years].reverse().find((y) => !forecastYears.has(y)) ?? years[years.length - 1] ?? null;
  const year = years.includes(paramYear) ? paramYear : lastObserved;

  const valueByPcode = useMemo(() => {
    const m = new Map<string, ValueRow>();
    for (const r of currentValues?.rows ?? []) if (r.year === year) m.set(r.pcode, r);
    return m;
  }, [currentValues, year]);

  const units = useMemo(
    () =>
      (geo?.features ?? [])
        .map((f) => f.properties)
        .sort((a, b) => a.name.localeCompare(b.name, "fr")),
    [geo],
  );
  const selected = params.unit && units.some((u) => u.pcode === params.unit) ? params.unit : null;
  const selectedRaw = params.unit; // may belong to another level; drawer still shows it

  const select = useCallback((pcode: string | null) => set({ unit: pcode }), [set]);
  const closeDrawer = useCallback(() => select(null), [select]);
  const setYear = useCallback((y: number) => set({ year: String(y) }), [set]);

  const covered = valueByPcode.size;

  return (
    <div className={s.shell}>
      <header className={s.masthead}>
        <h1>Atlas du risque de décrochage scolaire</h1>
        <span className={s.sub}>Burkina Faso · découpage administratif 2025</span>
        <span className={s.spacer} />
        {demo && (
          <span className={s.demo} role="status">
            <strong>Données de démonstration</strong> — API injoignable, valeurs synthétiques sans valeur
            statistique
          </span>
        )}
      </header>

      <div className={`${s.body} ${selectedRaw ? s.withDrawer : ""}`}>
        <nav className={s.panel} aria-label="Paramètres de la carte">
          <div className={s.section}>
            <label className={s.label} htmlFor="indicator">
              Indicateur
            </label>
            <select
              id="indicator"
              className={s.select}
              value={indicator?.id ?? ""}
              disabled={!indicators}
              onChange={(e) => {
                setPlaying(false);
                set({ ind: e.target.value, year: null });
              }}
            >
              {!indicators && <option value="">Chargement…</option>}
              {indicators?.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.label}
                </option>
              ))}
            </select>
            {indicator?.description && <p className={s.note}>{indicator.description}</p>}
          </div>

          <fieldset className={s.section}>
            <legend>Niveau</legend>
            <div className={s.segmented}>
              {LEVELS.map((l) => (
                <label key={l}>
                  <input
                    type="radio"
                    name="level"
                    value={l}
                    checked={level === l}
                    onChange={() => set({ level: l, unit: null })}
                  />
                  <span>{LEVEL_LABEL_PLURAL[l]}</span>
                </label>
              ))}
            </div>
            {indicator && !levelSupported && (
              <p className={s.note}>
                Cet indicateur n&apos;est pas disponible au niveau {LEVEL_LABEL[level].toLowerCase()} : contours
                seuls.
              </p>
            )}
          </fieldset>

          <div className={s.section}>
            <span className={s.label} id="year-label">
              Année
            </span>
            <YearSlider
              years={years}
              forecastYears={forecastYears}
              year={year}
              onChange={setYear}
              playing={playing}
              onPlayingChange={setPlaying}
            />
          </div>

          <div className={s.section}>
            <span className={s.label}>Légende</span>
            <Legend indicator={indicator} classes={classes} hasEstimated={hasEstimated} />
          </div>

          <div className={s.section}>
            <label className={s.label} htmlFor="unit-picker">
              Aller à une unité
            </label>
            <select
              id="unit-picker"
              className={s.select}
              value={selected ?? ""}
              onChange={(e) => select(e.target.value || null)}
              disabled={units.length === 0}
            >
              <option value="">— {LEVEL_LABEL_PLURAL[level]} ({units.length}) —</option>
              {units.map((u) => (
                <option key={u.pcode} value={u.pcode}>
                  {u.name}
                  {u.adm1_name ? ` (${u.adm1_name})` : ""}
                </option>
              ))}
            </select>
          </div>

          <div className={s.section}>
            <dl className={s.meta}>
              {indicator && (
                <>
                  <dt>Source</dt>
                  <dd>{indicator.source}</dd>
                </>
              )}
              <dt>Couverture</dt>
              <dd>
                {covered} / {units.length} unités renseignées en {year ?? "—"}
              </dd>
              <dt>Service</dt>
              <dd>{demo ? "fixtures locales (démonstration)" : API_URL}</dd>
            </dl>
            {error && (
              <p className={s.error} role="alert">
                {error}
              </p>
            )}
          </div>
        </nav>

        <main className={s.mapWrap}>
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
            />
          </div>
          {indicator && (
            <p className={s.mapCaption}>
              <strong>{indicator.label}</strong>, {LEVEL_LABEL_PLURAL[level].toLowerCase()}, {year ?? "—"}
              {year != null && forecastYears.has(year) ? " (prévision)" : ""}
            </p>
          )}
          {loading && <p className={s.mapStatus}>{loading}</p>}
        </main>

        {selectedRaw && (
          <UnitDrawer
            key={selectedRaw}
            pcode={selectedRaw}
            indicator={indicator}
            year={year}
            onClose={closeDrawer}
            onSource={noteSource}
          />
        )}
      </div>
    </div>
  );
}
