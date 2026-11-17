"use client";
// Icons of the Méthode page (Phosphor, duotone from app/providers.tsx), usable from the server
// page. Always decorative: the text next to the icon carries the meaning.
import {
  CheckCircle,
  ChatCircleText,
  FileText,
  SealCheck,
  Translate,
  Warning,
  Waveform,
  type Icon,
} from "@phosphor-icons/react";

const ICONS = {
  check: CheckCircle,
  assistant: ChatCircleText,
  licence: FileText,
  eval: SealCheck,
  translate: Translate,
  warning: Warning,
  voice: Waveform,
} satisfies Record<string, Icon>;

export default function Ico({ name, className }: { name: keyof typeof ICONS; className?: string }) {
  const C = ICONS[name];
  return <C className={className} aria-hidden="true" focusable="false" />;
}
