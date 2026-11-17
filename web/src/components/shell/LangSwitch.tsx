"use client";
// Language switch Français / Mooré. Wide: two pressed buttons. Compact (icon rail): one button
// that toggles and shows the current language code.
import { LANGS, translate, useLang, useT, type Lang } from "@/lib/i18n";
import { Icon } from "./icons";
import s from "./shell.module.css";

export interface LangSwitchProps {
  /** One toggling button for the 56 px rail. */
  compact?: boolean;
  className?: string;
}

const CODE: Record<Lang, string> = { fr: "FR", mos: "MO" };
/** Language names stay in their own language (endonyms), whatever the interface language. */
const endonym = (l: Lang) => translate("fr", "common", `langue.${l}`).text;

export default function LangSwitch({ compact = false, className }: LangSwitchProps) {
  const { lang, setLang } = useLang();
  const t = useT("shell");
  if (compact) {
    const next: Lang = lang === "fr" ? "mos" : "fr";
    return (
      <button
        type="button"
        className={`${s.langCompact} ${className ?? ""}`}
        onClick={() => setLang(next)}
        aria-label={t("langue.passer", { langue: endonym(next) })}
        title={t("langue.passer", { langue: endonym(next) })}
      >
        <Icon name="langue" size={18} />
        <span aria-hidden="true">{CODE[lang]}</span>
      </button>
    );
  }
  return (
    <div role="group" aria-label={t("langue.choisir")} className={`${s.lang} ${className ?? ""}`}>
      {LANGS.map((l) => (
        <button
          key={l}
          type="button"
          lang={l === "mos" ? "mos" : "fr"}
          aria-pressed={lang === l}
          className={s.langBtn}
          onClick={() => setLang(l)}
        >
          {endonym(l)}
        </button>
      ))}
    </div>
  );
}
