"use client";

// Year strip under the map, played as a timeline: Play/Pause, previous and next year ([ and ]),
// one mini-map per school year, the forecast year last in a dashed tile (risk classes, orange-red),
// then a rule with a playhead on the current year and the forecast stretch hatched. Values with a
// note (clipped to 0, exceptional) are hatched by default, here and on the map during playback, so
// the 2021/22 peak caused by closed schools does not look real.
// Contract owned by Atlas.tsx.
// The strip follows the width of the centre column (container query); when it is too
// narrow, it scrolls horizontally inside itself, never the page.
import { memo, useEffect, useId, useLayoutEffect, useMemo, useRef, type KeyboardEvent } from "react";
import { CaretLeft, CaretRight } from "@phosphor-icons/react";
import { colorFor, type Classes } from "@/lib/classify";
import { schoolYear } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { miniMap, type MiniMap } from "@/lib/miniMap";
import type { GeoLevel, Level, ValueRow } from "@/lib/types";
import { Button } from "@/components/ui/Button";
import s from "./yearStrip.module.css";

export interface YearStripProps {
  years: number[];
  /** Years whose rows are all forecasts. */
  forecastYears: Set<number>;
  year: number | null;
  onChange: (year: number) => void;
  playing: boolean;
  onPlayingChange: (playing: boolean) => void;
  /** Geometry of the current level (mini-maps). */
  geo: GeoLevel | null;
  level: Level;
  /** Values per year, then per pcode, for the current indicator and level. */
  rowsByYear: Map<number, Map<string, ValueRow>>;
  /** Classes of a year: quantiles of the observed values, risk classes for the forecast year. */
  classesFor: (year: number | null) => Classes | null;
  /** Values with a note drawn in colour (true) or hatched (false, default). */
  showFlagged: boolean;
  /** Some observed value carries a note: the checkbox is shown. */
  hasFlagged: boolean;
  onShowFlagged: (show: boolean) => void;
  /** Label of a year (school year by default; calendar year for population and poverty). */
  yearLabel?: (y: number) => string;
  /** Values not arrived yet: placeholder cells instead of the « no year » message. */
  loading?: boolean;
}

/** Playback step: long enough for the map to « se relever » (about 1.1 s) before the next year. */
const STEP_MS = 1500;

/** One path per colour class (not one per unit): 351 communes become at most 6 nodes per thumbnail. */
const MiniSvg = memo(function MiniSvg({
  mm,
  rows,
  classes,
  hatch,
  showFlagged,
}: {
  mm: MiniMap;
  rows: Map<string, ValueRow> | undefined;
  classes: Classes | null;
  hatch: string;
  showFlagged: boolean;
}) {
  const groups = new Map<string, string[]>();
  for (const u of mm.units) {
    const row = rows?.get(u.pcode);
    const flagged = !showFlagged && row?.kind === "observed" && !!row.note && row.value != null;
    const fill = flagged ? `url(#${hatch}f)` : (colorFor(row?.value, classes) ?? `url(#${hatch})`);
    const g = groups.get(fill);
    if (g) g.push(u.d);
    else groups.set(fill, [u.d]);
  }
  return (
    <svg className={s.mini} viewBox={mm.viewBox} aria-hidden="true" focusable="false">
      {[...groups].map(([fill, ds]) => (
        <path key={fill} d={ds.join("")} fill={fill} />
      ))}
    </svg>
  );
});

/** Typing in a field never moves the year. */
function typing(el: EventTarget | null): boolean {
  const e = el as HTMLElement | null;
  return !!e && (e.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(e.tagName));
}

export default function YearStrip(p: YearStripProps) {
  const { years, forecastYears, year, onChange, playing, onPlayingChange, geo, rowsByYear, classesFor, showFlagged, hasFlagged, onShowFlagged, loading = false } = p;
  const label = p.yearLabel ?? ((y: number) => schoolYear(y));
  const t = useT("atlas");
  const hatch = `mh${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const listRef = useRef<HTMLOListElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const headRef = useRef<HTMLSpanElement | null>(null);
  const progressRef = useRef<HTMLSpanElement | null>(null);
  const fcSegRef = useRef<HTMLSpanElement | null>(null);

  const mm = useMemo(() => (geo ? miniMap(geo) : null), [geo]);

  // Cells: every observed year, then the forecast year when the indicator is forecast here.
  const observed = useMemo(() => years.filter((y) => !forecastYears.has(y)), [years, forecastYears]);
  const forecast = useMemo(() => years.filter((y) => forecastYears.has(y)), [years, forecastYears]);
  const clickable = useMemo(() => [...observed, ...forecast], [observed, forecast]);

  // ---- playback: one observed year per step, stops at the last one ----
  const live = useRef({ onChange, onPlayingChange });
  useEffect(() => {
    live.current = { onChange, onPlayingChange };
  });
  const canPlay = observed.length > 1;
  // Set by the Play button: restart from the first year when playback starts at the end.
  const starting = useRef(false);
  useEffect(() => {
    if (!playing) return;
    const i = year == null ? -1 : observed.indexOf(year);
    const atEnd = i < 0 || i >= observed.length - 1;
    if (starting.current) {
      starting.current = false;
      if (atEnd && canPlay) {
        live.current.onChange(observed[0]);
        return;
      }
    }
    if (!canPlay || atEnd) {
      live.current.onPlayingChange(false);
      return;
    }
    const t = window.setTimeout(() => live.current.onChange(observed[i + 1]), STEP_MS);
    return () => window.clearTimeout(t);
  }, [playing, year, observed, canPlay]);

  const togglePlay = () => {
    if (!playing) starting.current = true;
    onPlayingChange(!playing);
  };

  const choose = (y: number) => {
    onPlayingChange(false);
    onChange(y);
  };

  const at = year == null ? -1 : clickable.indexOf(year);
  const step = (d: number) => {
    const j = Math.max(0, Math.min(clickable.length - 1, (at < 0 ? clickable.length - 1 : at) + d));
    if (clickable[j] !== undefined && clickable[j] !== year) choose(clickable[j]);
  };
  const stepRef = useRef(step);
  useEffect(() => {
    stepRef.current = step;
  });

  // [ and ] move to the previous and next year from anywhere on the page, except while typing.
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented || typing(e.target)) return;
      if (e.key !== "[" && e.key !== "]") return;
      e.preventDefault();
      stepRef.current(e.key === "]" ? 1 : -1);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  // Arrow keys move between years (roving focus inside the list).
  const onKey = (e: KeyboardEvent<HTMLOListElement>) => {
    const keys = ["ArrowLeft", "ArrowRight", "Home", "End"];
    if (!keys.includes(e.key) || clickable.length === 0) return;
    e.preventDefault();
    const j =
      e.key === "Home"
        ? 0
        : e.key === "End"
          ? clickable.length - 1
          : Math.max(0, Math.min(clickable.length - 1, at + (e.key === "ArrowRight" ? 1 : -1)));
    choose(clickable[j]);
    listRef.current?.querySelector<HTMLButtonElement>(`[data-y="${clickable[j]}"]`)?.focus({ preventScroll: true });
  };

  // ---- playhead: on the centre of the current tile; the rule fills up to it, the forecast
  // stretch starts at the last observed year. Placed by transform, measured on resize. ----
  useLayoutEffect(() => {
    const track = trackRef.current;
    const ol = listRef.current;
    if (!track || !ol) return;
    const place = () => {
      const w = track.offsetWidth;
      if (!w) return;
      const centre = (y: number | null | undefined) => {
        const li = y == null ? null : ol.querySelector<HTMLElement>(`[data-y="${y}"]`)?.closest("li");
        return li ? li.offsetLeft + li.offsetWidth / 2 : null;
      };
      const x = centre(year) ?? 0;
      if (headRef.current) headRef.current.style.transform = `translateX(${x.toFixed(1)}px)`;
      if (progressRef.current) progressRef.current.style.transform = `scaleX(${(x / w).toFixed(4)})`;
      const last = centre(observed[observed.length - 1]);
      if (fcSegRef.current && last != null) fcSegRef.current.style.left = `${last.toFixed(1)}px`;
    };
    place();
    // Motion only after the first placement (no slide from the left edge on load).
    const frame = requestAnimationFrame(() => track.setAttribute("data-ready", ""));
    const ro = new ResizeObserver(place);
    ro.observe(track);
    return () => {
      cancelAnimationFrame(frame);
      ro.disconnect();
    };
  }, [year, observed, forecast.length, mm]);

  // Keep the current year visible when the strip scrolls (narrow column).
  useEffect(() => {
    const sc = trackRef.current?.parentElement;
    if (!sc || sc.scrollWidth <= sc.clientWidth + 2) return;
    const li = listRef.current?.querySelector<HTMLElement>('[aria-current="true"]')?.closest("li");
    if (!li) return;
    const left = li.offsetLeft - sc.clientWidth / 2 + li.offsetWidth / 2;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    sc.scrollTo({ left, behavior: reduce ? "auto" : "smooth" });
  }, [year, years.length]);

  if (years.length === 0) {
    if (loading) {
      return (
        <div className={s.skeleton} aria-hidden="true">
          {Array.from({ length: 10 }, (_, i) => (
            <span key={i} />
          ))}
        </div>
      );
    }
    return <p className={s.empty}>{t("frise.vide")}</p>;
  }

  const cols = [
    observed.length ? `repeat(${observed.length}, minmax(var(--cell-min), 1fr))` : "",
    forecast.length > 0 ? `repeat(${forecast.length}, minmax(var(--fc-min), 1.15fr))` : "",
  ]
    .filter(Boolean)
    .join(" ");

  const cell = (y: number, isFc: boolean) => {
    const current = y === year;
    return (
      <li key={y} className={isFc ? s.fcItem : undefined}>
        <button
          type="button"
          data-y={y}
          className={`${s.cell} ${isFc ? s.fc : ""}`}
          aria-current={current ? "true" : undefined}
          // The visible text is the name (2024/25, prévision); observed years get « Année scolaire ».
          aria-label={isFc ? undefined : t("frise.annee_aria", { annee: label(y) })}
          tabIndex={current || (year == null && y === years[0]) ? 0 : -1}
          onClick={() => choose(y)}
        >
          {mm ? <MiniSvg mm={mm} rows={rowsByYear.get(y)} classes={classesFor(y)} hatch={hatch} showFlagged={showFlagged} /> : <span className={s.noMap} />}
          <span className={s.yr}>
            {label(y)}
            {isFc && <small>{t("frise.prevision")}</small>}
          </span>
        </button>
      </li>
    );
  };

  return (
    <div className={s.wrap}>
      <div className={s.strip} role="group" aria-label={t("frise.aria")}>
        <div className={s.ctrl}>
          <Button
            className={s.play}
            icon={playing ? "pause" : "play"}
            onClick={togglePlay}
            disabled={!canPlay}
            aria-pressed={playing}
            title={playing ? t("frise.pause_aria") : t("frise.lecture_aria")}
          >
            {playing ? t("frise.pause") : t("frise.lecture")}
          </Button>
          <button
            type="button"
            className={s.stepBtn}
            aria-label={t("frise.precedente")}
            title={t("frise.precedente")}
            aria-keyshortcuts="["
            disabled={at <= 0}
            onClick={() => step(-1)}
          >
            <CaretLeft />
          </button>
          <span className={s.keys} aria-hidden="true">
            <kbd>[</kbd>
            <kbd>]</kbd>
          </span>
          <button
            type="button"
            className={s.stepBtn}
            aria-label={t("frise.suivante")}
            title={t("frise.suivante")}
            aria-keyshortcuts="]"
            disabled={at < 0 || at >= clickable.length - 1}
            onClick={() => step(1)}
          >
            <CaretRight />
          </button>
        </div>
        <div className={s.scroll}>
          <div className={s.track} ref={trackRef}>
            <ol ref={listRef} className={s.cells} style={{ ["--cols" as string]: cols }} onKeyDown={onKey} aria-label={t("frise.choisir")}>
              {observed.map((y) => cell(y, false))}
              {forecast.map((y) => cell(y, true))}
            </ol>
            <div className={s.rule} aria-hidden="true" style={{ ["--n" as string]: clickable.length * 4 }}>
              <span className={s.axis} />
              <span className={s.ticks} />
              {forecast.length > 0 && <span className={s.fcSeg} ref={fcSegRef} />}
              <span className={s.progress} ref={progressRef} />
              <span className={s.head} ref={headRef} />
            </div>
          </div>
        </div>
        <svg className={s.defs} aria-hidden="true" focusable="false">
          <defs>
            <pattern id={hatch} width="24" height="24" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <rect width="24" height="24" fill="var(--nodata-bg)" />
              <line x1="0" y1="0" x2="0" y2="24" stroke="var(--nodata-line)" strokeWidth="8" />
            </pattern>
            <pattern id={`${hatch}f`} width="24" height="24" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)">
              <rect width="24" height="24" fill="var(--flag-bg)" />
              <line x1="0" y1="0" x2="0" y2="24" stroke="var(--flag-line)" strokeWidth="7" />
            </pattern>
          </defs>
        </svg>
      </div>
      {hasFlagged && (
        <label className={s.flagToggle}>
          <input type="checkbox" checked={showFlagged} onChange={(e) => onShowFlagged(e.target.checked)} />
          <span>{t("frise.afficher_signalees")}</span>
        </label>
      )}
    </div>
  );
}
