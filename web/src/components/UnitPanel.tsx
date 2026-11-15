"use client";

// Province panel in the right column (direction B), bottom sheet under 1024 px.
// Contract owned by Atlas.tsx. STUB from the foundation: lane 3 replaces the body.
import type { Source } from "@/lib/api";
import type { Indicator } from "@/lib/types";
import UnitDrawer from "./UnitDrawer";

export interface UnitPanelProps {
  pcode: string;
  indicator: Indicator | null;
  year: number | null;
  /** Back to the ranking (closes the panel, keeps the column open). */
  onBack: () => void;
  onSource: (src: Source) => void;
  /** Observed rank of this unit for the year shown, when it has a value. */
  rank: { rank: number; n: number } | null;
}

export default function UnitPanel({ pcode, indicator, year, onBack, onSource }: UnitPanelProps) {
  return <UnitDrawer pcode={pcode} indicator={indicator} year={year} onClose={onBack} onSource={onSource} />;
}
