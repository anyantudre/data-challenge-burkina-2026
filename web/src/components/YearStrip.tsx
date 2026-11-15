"use client";

// Year strip under the map (direction B): Play/Pause + one mini-map per school year +
// the forecast box (empty until the model delivers). Contract owned by Atlas.tsx.
// The strip follows the width of the centre column (container query); when it is too
// narrow, it scrolls horizontally inside itself, never the page.
import { memo, useEffect, useId, useMemo, useRef, type KeyboardEvent } from "react";
import { colorFor, type Classes } from "@/lib/classify";
import { schoolYear } from "@/lib/format";
import { miniMap, type MiniMap } from "@/lib/miniMap";
import type { GeoLevel, Level, ValueRow } from "@/lib/types";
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
  classes: Classes | null;
  /** School year after the last observed one (2024 = 2024/25); shown "En attente du modèle" when it has no rows. */
  forecastYear: number | null;
}

/** Playback step (the brief asks for at least 900 ms). */
const STEP_MS = 1100;

/** One path per colour class (not one per unit): 351 communes become at most 6 nodes per thumbnail. */
const MiniSvg = memo(function MiniSvg({
  mm,
  rows,
  classes,
  hatch,
}: {
  mm: MiniMap;
  rows: Map<string, ValueRow> | undefined;
  classes: Classes | null;
  hatch: string;
}) {
  const groups = new Map<string, string[]>();
  for (const u of mm.units) {
    const fill = colorFor(rows?.get(u.pcode)?.value, classes) ?? `url(#${hatch})`;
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

function PlayIcon({ playing }: { playing: boolean }) {
  // Tabler Icons (MIT): player-play / player-pause, stroke 1.5
  return (
    <svg className={s.icon} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      {playing ? (
        <path d="M6 5h4v14H6zM14 5h4v14h-4z" />
      ) : (
        <path d="M7 4v16l13-8z" />
      )}
    </svg>
  );
}

export default function YearStrip(p: YearStripProps) {
  const { years, forecastYears, year, onChange, playing, onPlayingChange, geo, rowsByYear, classes, forecastYear } = p;
  const hatch = `mh${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const listRef = useRef<HTMLOListElement | null>(null);

  const mm = useMemo(() => (geo ? miniMap(geo) : null), [geo]);

  // Cells: every year with rows (observed, then forecast years once the model delivers),
  // plus the forecast placeholder when the forecast year has no rows yet.
  const observed = useMemo(() => years.filter((y) => !forecastYears.has(y)), [years, forecastYears]);
  const forecast = useMemo(() => years.filter((y) => forecastYears.has(y)), [years, forecastYears]);
  const placeholder = forecastYear != null && !years.includes(forecastYear) ? forecastYear : null;
  const clickable = years; // the placeholder is never clickable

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

  // Arrow keys move between years (roving focus inside the list).
  const onKey = (e: KeyboardEvent<HTMLOListElement>) => {
    const keys = ["ArrowLeft", "ArrowRight", "Home", "End"];
    if (!keys.includes(e.key) || clickable.length === 0) return;
    e.preventDefault();
    const i = year == null ? -1 : clickable.indexOf(year);
    const j =
      e.key === "Home"
        ? 0
        : e.key === "End"
          ? clickable.length - 1
          : Math.max(0, Math.min(clickable.length - 1, i + (e.key === "ArrowRight" ? 1 : -1)));
    choose(clickable[j]);
    listRef.current?.querySelector<HTMLButtonElement>(`[data-y="${clickable[j]}"]`)?.focus({ preventScroll: true });
  };

  // Keep the current year visible when the strip scrolls (narrow column).
  useEffect(() => {
    const ol = listRef.current;
    if (!ol || ol.scrollWidth <= ol.clientWidth + 2) return;
    const li = ol.querySelector<HTMLElement>('[aria-current="true"]')?.closest("li");
    if (!li) return;
    const left = li.offsetLeft - ol.clientWidth / 2 + li.offsetWidth / 2;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    ol.scrollTo({ left, behavior: reduce ? "auto" : "smooth" });
  }, [year, years.length]);

  if (years.length === 0) {
    return <p className={s.empty}>Aucune année disponible pour cet indicateur à ce niveau.</p>;
  }

  const cols = [
    observed.length ? `repeat(${observed.length}, minmax(var(--cell-min), 1fr))` : "",
    forecast.length + (placeholder != null ? 1 : 0) > 0
      ? `repeat(${forecast.length + (placeholder != null ? 1 : 0)}, minmax(96px, 1.3fr))`
      : "",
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
          aria-label={isFc ? `Prévision ${schoolYear(y)}` : `Année scolaire ${schoolYear(y)}`}
          tabIndex={current || (year == null && y === years[0]) ? 0 : -1}
          onClick={() => choose(y)}
        >
          {mm ? <MiniSvg mm={mm} rows={rowsByYear.get(y)} classes={classes} hatch={hatch} /> : <span className={s.noMap} />}
          <span className={s.yr}>
            {schoolYear(y)}
            {isFc && (
              <small>
                <span className={s.dot}> · </span>prévision
              </small>
            )}
          </span>
        </button>
      </li>
    );
  };

  return (
    <div className={s.strip} role="group" aria-label="Années scolaires">
      <button
        type="button"
        className={s.play}
        onClick={togglePlay}
        disabled={!canPlay}
        aria-pressed={playing}
        aria-label={playing ? "Mettre en pause le défilement des années" : "Faire défiler les années"}
      >
        <PlayIcon playing={playing} />
        <span>{playing ? "Pause" : "Lecture"}</span>
      </button>
      <ol
        ref={listRef}
        className={s.cells}
        style={{ ["--cols" as string]: cols }}
        onKeyDown={onKey}
        aria-label="Choisir une année (flèches gauche et droite)"
      >
        {observed.map((y) => cell(y, false))}
        {forecast.map((y) => cell(y, true))}
        {placeholder != null && (
          <li className={s.fcItem}>
            <div className={`${s.cell} ${s.fc} ${s.wait}`}>
              <span className={s.fcBox}>
                <span>En attente du modèle</span>
              </span>
              <span className={s.yr}>
                {schoolYear(placeholder)}
                <small>
                  <span className={s.dot}> · </span>prévision
                </small>
              </span>
            </div>
          </li>
        )}
      </ol>
      <svg className={s.defs} aria-hidden="true" focusable="false">
        <defs>
          <pattern id={hatch} width="24" height="24" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width="24" height="24" fill="#fff" />
            <line x1="0" y1="0" x2="0" y2="24" stroke="#c3c8ce" strokeWidth="8" />
          </pattern>
        </defs>
      </svg>
    </div>
  );
}
