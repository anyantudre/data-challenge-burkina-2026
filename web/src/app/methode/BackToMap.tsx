"use client";
// "Retour à la carte" at the top of the Méthode page: back to the atlas in the reader's language
// (the sticky keys of the navigation follow, like every link of the shell).
import Link from "next/link";
import { hrefFor } from "@/components/shell/navTree";
import { useLang, useT } from "@/lib/i18n";
import m from "./methode.module.css";

export default function BackToMap() {
  const tc = useT("common");
  const { lang } = useLang();
  const href = hrefFor({ path: "/" }, "/methode", lang === "fr" ? "" : `lang=${lang}`);
  return (
    <Link href={href} className={m.back} {...tc.attrs("action.retour_carte")}>
      <svg viewBox="0 0 24 24" aria-hidden="true" className={m.backIco}>
        <path d="M5 12h14M5 12l6 6M5 12l6-6" />
      </svg>
      {tc("action.retour_carte")}
    </Link>
  );
}
