"use client";
// Icons of the interface: Phosphor, duotone weight (set once by app/providers.tsx), one size scale.
// Always decorative: the accessible name is carried by the control or the text next to the icon.
import {
  ArrowCounterClockwise,
  ArrowLeft,
  ArrowRight,
  ArrowSquareOut,
  ArrowsLeftRight,
  Cards,
  CalendarBlank,
  CaretRight,
  ChartLineUp,
  ChartScatter,
  ChatCircleText,
  Check,
  Command,
  Database,
  DotsThreeOutline,
  DownloadSimple,
  FileText,
  FlowArrow,
  FunnelSimple,
  Info,
  Keyboard,
  LinkSimple,
  List,
  MagnifyingGlass,
  MapPinArea,
  MapTrifold,
  PaperPlaneRight,
  Moon,
  Pause,
  Play,
  Printer,
  Ranking,
  ShareNetwork,
  SidebarSimple,
  SlidersHorizontal,
  SpeakerHigh,
  StackSimple,
  Stop,
  Sun,
  Target,
  Translate,
  Warning,
  X,
  type Icon as PhosphorIcon,
} from "@phosphor-icons/react";
import type { IconName } from "./navTree";

/** One size scale for every icon (px). */
export const ICON_SIZE = { sm: 16, md: 20, lg: 24 } as const;
export type IconSize = keyof typeof ICON_SIZE;

const ICONS = {
  // Sections of the navigation and their entries
  atlas: MapTrifold,
  carte: MapTrifold,
  decider: SlidersHorizontal,
  "decider.filtre": FunnelSimple,
  "decider.comparer": ArrowsLeftRight,
  "decider.matrice": ChartScatter,
  "decider.simuler": Target,
  assistant: ChatCircleText,
  fiches: Cards,
  "fiches.provinces": MapPinArea,
  "fiches.regions": StackSimple,
  methode: FlowArrow,
  "methode.modele": ChartLineUp,
  "methode.sources": Database,
  "methode.limites": Warning,
  "methode.ia": Info,
  menu: List,
  plus: DotsThreeOutline,
  langue: Translate,
  // Tabs of the right panel
  classement: Ranking,
  unite: MapPinArea,
  // Actions and marks
  command: Command,
  keyboard: Keyboard,
  calendar: CalendarBlank,
  niveau: StackSimple,
  link: LinkSimple,
  download: DownloadSimple,
  share: ShareNetwork,
  panneau: SidebarSimple,
  chevron: CaretRight,
  close: X,
  audio: SpeakerHigh,
  search: MagnifyingGlass,
  back: ArrowLeft,
  next: ArrowRight,
  external: ArrowSquareOut,
  print: Printer,
  report: FileText,
  reset: ArrowCounterClockwise,
  send: PaperPlaneRight,
  stop: Stop,
  play: Play,
  pause: Pause,
  check: Check,
  sun: Sun,
  moon: Moon,
} satisfies Record<IconName, PhosphorIcon> & Record<string, PhosphorIcon>;

export type ShellIcon = keyof typeof ICONS;

export function Icon({ name, className, size = "md" }: { name: ShellIcon; className?: string; size?: IconSize }) {
  const C = ICONS[name];
  return <C size={ICON_SIZE[size]} className={className} aria-hidden="true" focusable="false" />;
}
