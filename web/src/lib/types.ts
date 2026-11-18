// Types mirroring docs/api-contract.md (v0 + v1 additions).
import type { FeatureCollection, Geometry } from "geojson";

/** `region13`: the 13 former regions (before the 2025 reform), pcodes `R13_BFxx` (opaque ids). */
export type Level = "region" | "region13" | "province" | "commune";
export const LEVELS: Level[] = ["region", "region13", "province", "commune"];

export type Kind = "observed" | "forecast";

export interface Health {
  status: string;
  version: string;
}

export interface Indicator {
  id: string;
  label: string;
  unit: string;
  levels: Level[];
  years: number[];
  source: string;
  description?: string;
  higher_is_worse: boolean;
}

export interface UnitProperties {
  pcode: string;
  name: string;
  adm1_pcode?: string;
  adm1_name?: string;
  adm2_pcode?: string;
  adm2_name?: string;
  /** Regions and provinces: name before the 2025 reform, when it differs (search alias). */
  former?: string | null;
  /** Regions and provinces: names of their communes (search alias: « Ouagadougou » finds Kadiogo). */
  communes?: string[];
}

export type GeoLevel = FeatureCollection<Geometry, UnitProperties>;

export interface ValueRow {
  pcode: string;
  year: number;
  value: number | null;
  lo: number | null;
  hi: number | null;
  kind: Kind;
  /** true for the provinces created in 2025: rate of the former province, enrolment weighted by WorldPop. */
  is_estimated?: boolean;
  /** Short explanation of an unusual value (e.g. schools closed counted as dropouts, rate clipped to 0). */
  note?: string | null;
  /** Risk class of a forecast dropout rate (faible, modéré, élevé, très élevé), else null. */
  risk_class?: string | null;
  /** Forecast rows: observed years of the series that carry a note. */
  annees_signalees?: number[];
  /** Forecast rows: at least 2 flagged years, the forecast rests on an unstable series. */
  instable?: boolean;
}

export interface IndicatorValues {
  indicator: string;
  level: Level;
  rows: ValueRow[];
}

export type SeriesPoint = Omit<ValueRow, "pcode">;

export interface UnitCard {
  pcode: string;
  name: string;
  level: Level;
  parents: { level: Level; pcode: string; name: string }[];
  former?: Partial<Record<"region" | "province", string | null>> | null;
  series: Record<string, SeriesPoint[]>;
  /** Short audio summary (Mooré); `url` is relative to the API base. Absent when none exists. */
  audio?: UnitAudio | null;
  /** Risk class for provinces once forecasts exist; absent before. */
  fiche?: UnitFiche | null;
}

export interface UnitAudio {
  lang: string;
  url: string;
  text_fr?: string | null;
  text_mos?: string | null;
}

export interface UnitFiche {
  risk_class: string;
  rank?: number | null;
  /** true when another unit of the level shares this rank (same displayed rate). */
  tie?: boolean;
  n?: number | null;
  /** School year of the forecast the rank and class refer to. */
  year?: number | null;
  /** Observed years of the dropout series that carry a note (clipped to 0, exceptional). */
  annees_signalees?: number[];
  /** At least 2 flagged years: the forecast rests on an unstable series. */
  instable?: boolean;
}
