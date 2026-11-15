"use client";

// Year strip under the map (direction B): Play/Pause + one mini-map per school year +
// the forecast box (empty until the model delivers). Contract owned by Atlas.tsx.
// STUB from the foundation: lane 1 replaces the body with the mini-map strip.
import type { Classes } from "@/lib/classify";
import type { GeoLevel, Level, ValueRow } from "@/lib/types";
import YearSlider from "./YearSlider";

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

export default function YearStrip(p: YearStripProps) {
  return (
    <YearSlider
      years={p.years}
      forecastYears={p.forecastYears}
      year={p.year}
      onChange={p.onChange}
      playing={p.playing}
      onPlayingChange={p.onPlayingChange}
    />
  );
}
