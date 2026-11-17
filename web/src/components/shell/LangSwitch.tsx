"use client";
// Language button of the page header: one 44 px button that shows the other language by its own
// name (« Mooré » in French, « Français » in Mooré) and switches to it. The accessible name starts
// with that visible word, so speech input ("click Mooré") finds it.
import { translate, useLang, useT, type Lang } from "@/lib/i18n";
import s from "./shell.module.css";

export interface LangSwitchProps {
  className?: string;
}

/** Language names stay in their own language (endonyms), whatever the interface language. */
const endonym = (l: Lang) => translate("fr", "common", `langue.${l}`).text;

export default function LangSwitch({ className }: LangSwitchProps) {
  const { lang, setLang } = useLang();
  const t = useT("shell");
  const next: Lang = lang === "fr" ? "mos" : "fr";
  const name = endonym(next);
  const label = `${name}, ${t("langue.passer", { langue: name.toLowerCase() })}`;
  return (
    <button
      type="button"
      className={`${s.langBtn} ${className ?? ""}`}
      onClick={() => setLang(next)}
      aria-label={label}
      title={label}
    >
      <span lang={next}>{name}</span>
    </button>
  );
}
