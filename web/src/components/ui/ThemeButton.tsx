"use client";
// Light / dark switch of the top bar in one 44 px button: the sun in light mode, the moon in dark
// mode (a new icon turns in, ui.module.css); its name says what a press does. Same store as
// ThemeToggle.
import { useState } from "react";
import { useT } from "@/lib/i18n";
import { IconButton } from "./Button";
import { setTheme, useTheme } from "./ThemeToggle";
import s from "./ui.module.css";

export default function ThemeButton({ className }: { className?: string }) {
  const theme = useTheme();
  const t = useT("shell");
  const dark = theme === "dark";
  // The icon turns only after a press, never on the first paint.
  const [pressed, setPressed] = useState(false);
  return (
    <IconButton
      icon={dark ? "moon" : "sun"}
      label={t(dark ? "theme.passer_clair" : "theme.passer_sombre")}
      title={t(dark ? "theme.passer_clair" : "theme.passer_sombre")}
      className={[pressed ? s.themeBtn : "", className ?? ""].filter(Boolean).join(" ")}
      onClick={() => {
        setPressed(true);
        setTheme(dark ? "light" : "dark");
      }}
    />
  );
}
