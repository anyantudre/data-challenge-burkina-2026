"use client";
// Client-wide settings: Phosphor icons in one weight (duotone) and one default size, and Motion
// following the reader's reduced-motion setting (animations then jump to their final state).
import { IconContext } from "@phosphor-icons/react";
import { MotionConfig } from "motion/react";
import type { ReactNode } from "react";
import { ICON_SIZE } from "@/components/shell/icons";

const ICONS = { weight: "duotone", size: ICON_SIZE.md, mirrored: false } as const;

export default function Providers({ children }: { children: ReactNode }) {
  return (
    <MotionConfig reducedMotion="user">
      <IconContext.Provider value={ICONS}>{children}</IconContext.Provider>
    </MotionConfig>
  );
}
