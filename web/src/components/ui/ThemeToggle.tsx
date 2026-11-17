"use client";
// Light / dark switch of the page header. The theme is the `data-theme` attribute of <html> (set
// before paint by layout.tsx); a choice is stored and removes `?theme=` from the address.
import { useSyncExternalStore } from "react";
import { Icon } from "@/components/shell/icons";
import { useT } from "@/lib/i18n";
import { THEME_PARAM, THEME_STORAGE_KEY, type Theme } from "@/lib/theme";
import Segmented from "./Segmented";

const listeners = new Set<() => void>();
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const getSnapshot = (): Theme => (document.documentElement.dataset.theme === "dark" ? "dark" : "light");
const getServerSnapshot = (): Theme => "light";

export function setTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    /* storage blocked: the choice lasts for the page */
  }
  try {
    const url = new URL(window.location.href);
    if (url.searchParams.has(THEME_PARAM)) {
      url.searchParams.delete(THEME_PARAM);
      window.history.replaceState(window.history.state, "", url);
    }
  } catch {
    /* no history (tests) */
  }
  listeners.forEach((l) => l());
}

export function useTheme(): Theme {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

export default function ThemeToggle({ className }: { className?: string }) {
  const theme = useTheme();
  const t = useT("shell");
  return (
    <Segmented<Theme>
      label={t("theme.titre")}
      value={theme}
      onChange={setTheme}
      iconOnly
      className={className}
      options={[
        { value: "light", label: <Icon name="sun" size="sm" />, ariaLabel: t("theme.clair") },
        { value: "dark", label: <Icon name="moon" size="sm" />, ariaLabel: t("theme.sombre") },
      ]}
    />
  );
}
