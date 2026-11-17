"use client";
// Icons proper to the assistant (states of a tool step, checked numbers, service states), on the
// size scale of the shell icons; duotone weight from app/providers.tsx. Always decorative.
import {
  ArrowClockwise,
  BookOpenText,
  CaretDown,
  ChatCircleText,
  CheckCircle,
  FileText,
  MapTrifold,
  Plugs,
  Plus,
  SealCheck,
  Signpost,
  StopCircle,
  Timer,
  Warning,
  Wrench,
  XCircle,
  type Icon as PhosphorIcon,
} from "@phosphor-icons/react";
import { ICON_SIZE, type IconSize } from "@/components/shell/icons";

const MARKS = {
  question: ChatCircleText,
  trace: Wrench,
  ok: CheckCircle,
  ko: XCircle,
  seal: SealCheck,
  warn: Warning,
  map: MapTrifold,
  retry: ArrowClockwise,
  offline: Plugs,
  wait: Timer,
  guide: Signpost,
  stop: StopCircle,
  plus: Plus,
  caret: CaretDown,
  source: BookOpenText,
  report: FileText,
} satisfies Record<string, PhosphorIcon>;

export type MarkName = keyof typeof MARKS;

export function Mark({ name, className, size = "md" }: { name: MarkName; className?: string; size?: IconSize }) {
  const C = MARKS[name];
  return <C size={ICON_SIZE[size]} className={className} aria-hidden="true" focusable="false" />;
}
