"use client";

import { useEffect, useRef } from "react";
import s from "./atlas.module.css";

interface Props {
  years: number[];
  forecastYears: Set<number>;
  year: number | null;
  onChange: (year: number) => void;
  playing: boolean;
  onPlayingChange: (playing: boolean) => void;
}

const STEP_MS = 1200;

export default function YearSlider({ years, forecastYears, year, onChange, playing, onPlayingChange }: Props) {
  const idx = year == null ? -1 : years.indexOf(year);
  const n = years.length;
  const disabled = n < 2;

  // Play / pause: advance one year per step, loop at the end.
  const live = useRef({ idx, years, onChange });
  useEffect(() => {
    live.current = { idx, years, onChange };
  });
  useEffect(() => {
    if (!playing || disabled) return;
    const id = window.setInterval(() => {
      const { idx: i, years: ys, onChange: cb } = live.current;
      cb(ys[(i + 1) % ys.length]);
    }, STEP_MS);
    return () => window.clearInterval(id);
  }, [playing, disabled]);

  if (n === 0 || idx < 0) return <p className={s.note}>Aucune année disponible.</p>;

  const pos = (i: number) => (n === 1 ? 50 : (i / (n - 1)) * 100);
  const firstFc = years.findIndex((y) => forecastYears.has(y));
  // observed part of the track: up to the last observed year
  const split = firstFc === -1 ? 100 : firstFc === 0 ? 0 : (pos(firstFc - 1) + pos(firstFc)) / 2;
  const isFc = forecastYears.has(years[idx]);
  // thin out labels if there are many years (about 7 fit in the panel), anchored on the
  // last year; the current year stays labelled and its close neighbours are hidden.
  const every = n > 7 ? Math.ceil(n / 6) : 1;
  const labelled = (i: number) =>
    i === idx || (every === 1 ? true : (n - 1 - i) % every === 0 && Math.abs(i - idx) >= every);

  return (
    <div>
      <div className={s.yearHead}>
        <div>
          <span className={s.yearValue} aria-hidden="true">
            {years[idx]}
          </span>
          <span className={s.yearKind}>{isFc ? "prévision" : "observé"}</span>
        </div>
        <button
          type="button"
          className={s.play}
          onClick={() => onPlayingChange(!playing)}
          disabled={disabled}
          aria-pressed={playing}
        >
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
            {playing ? (
              <path d="M1 0h3v10H1zM6 0h3v10H6z" fill="currentColor" />
            ) : (
              <path d="M1 0l9 5-9 5z" fill="currentColor" />
            )}
          </svg>
          {playing ? "Pause" : "Lecture"}
        </button>
      </div>
      <input
        id="year-slider"
        className={s.range}
        type="range"
        min={0}
        max={Math.max(0, n - 1)}
        step={1}
        value={idx}
        disabled={disabled}
        style={{ ["--split" as string]: `${split}%` }}
        aria-label="Année"
        aria-valuetext={`${years[idx]}${isFc ? ", prévision" : ", observé"}`}
        onChange={(e) => {
          onPlayingChange(false);
          onChange(years[Number(e.target.value)]);
        }}
      />
      <div className={s.ticks} aria-hidden="true">
        {years.map((y, i) => (
          <button
            key={y}
            type="button"
            tabIndex={-1}
            className={[
              s.tick,
              forecastYears.has(y) ? s.fc : "",
              i === idx ? s.current : "",
              labelled(i) ? "" : s.tickHidden,
            ].join(" ")}
            style={{ left: `${pos(i)}%` }}
            onClick={() => {
              onPlayingChange(false);
              onChange(y);
            }}
          >
            {y}
          </button>
        ))}
      </div>
      <div className={s.periodKey}>
        <span>
          <i className={s.keyObs} /> observé
        </span>
        {forecastYears.size > 0 && (
          <span>
            <i className={s.keyFc} /> prévision
          </span>
        )}
      </div>
    </div>
  );
}
