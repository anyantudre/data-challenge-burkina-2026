// Types mirroring docs/api-contract.md (v0).
import type { FeatureCollection, Geometry } from "geojson";

export type Level = "region" | "province" | "commune";
export const LEVELS: Level[] = ["region", "province", "commune"];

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
}

export type GeoLevel = FeatureCollection<Geometry, UnitProperties>;

export interface ValueRow {
  pcode: string;
  year: number;
  value: number | null;
  lo: number | null;
  hi: number | null;
  kind: Kind;
  /** true when moved from the former division by surface share (provinces split in 2025). */
  is_estimated?: boolean;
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
}
