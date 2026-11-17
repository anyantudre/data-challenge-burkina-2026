"use client";
// Language switch of the page header: a segmented control « FR | Mooré ». Each option is named in
// its own language (endonym), whatever the interface language, so speech input ("click Mooré")
// finds it.
import Segmented from "@/components/ui/Segmented";
import { translate, useLang, useT, type Lang } from "@/lib/i18n";

export interface LangSwitchProps {
  className?: string;
}

/** Language names stay in their own language (endonyms), whatever the interface language. */
const endonym = (l: Lang) => translate("fr", "common", `langue.${l}`).text;

export default function LangSwitch({ className }: LangSwitchProps) {
  const { lang, setLang } = useLang();
  const tc = useT("common");
  return (
    <Segmented<Lang>
      label={tc("langue.choisir")}
      value={lang}
      onChange={setLang}
      className={className}
      options={[
        { value: "fr", label: translate("fr", "common", "langue.fr_court").text, ariaLabel: endonym("fr"), lang: "fr" },
        { value: "mos", label: endonym("mos"), lang: "mos" },
      ]}
    />
  );
}
