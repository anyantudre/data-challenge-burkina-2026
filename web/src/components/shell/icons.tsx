// Inline stroke icons of the shell (24 px grid, 1.75 px stroke, square caps), no icon library.
import type { IconName } from "./navTree";

const PATHS: Record<IconName | "chevron" | "close" | "audio" | "search" | "grip" | "panneau", string> = {
  // Side panel: a frame and its right column (folds the right panel).
  panneau: "M4 5h16v14H4zM14.5 5v14M17 9.5h.5M17 12.5h.5",
  atlas: "M3 6.5l6-2.5 6 2.5 6-2.5v13.5l-6 2.5-6-2.5-6 2.5zM9 4v13.5M15 6.5V20",
  carte: "M3 6.5l6-2.5 6 2.5 6-2.5v13.5l-6 2.5-6-2.5-6 2.5zM9 4v13.5M15 6.5V20",
  decider: "M4 6h16M7 12h10M10 18h4",
  assistant: "M4 5h16v11H9l-5 4zM8 9.5h8M8 12.5h5",
  fiches: "M6 3h9l4 4v14H6zM15 3v4h4M9 12h7M9 16h7",
  methode: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 11v6M12 7.5v.5",
  menu: "M4 7h16M4 12h16M4 17h16",
  plus: "M5 12h.5M12 12h.5M19 12h.5",
  langue: "M4 5h9M8.5 3v2M6 5c0 4 3 7 6 8M11 5c0 4-3 7-6 8M13 20l4-9 4 9M14.5 17h5",
  chevron: "M9 6l6 6-6 6",
  close: "M6 6l12 12M18 6L6 18",
  audio: "M4 9.5h4l5-4v13l-5-4H4zM16.5 9a4 4 0 0 1 0 6M19 6.5a7.5 7.5 0 0 1 0 11",
  search: "M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM15.5 15.5L20 20",
  grip: "M8 10h8M8 14h8",
};

export type ShellIcon = keyof typeof PATHS;

export function Icon({ name, className, size = 22 }: { name: ShellIcon; className?: string; size?: number }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      aria-hidden="true"
      focusable="false"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth={name === "plus" ? 3 : 1.75}
      strokeLinecap="square"
      strokeLinejoin="miter"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
