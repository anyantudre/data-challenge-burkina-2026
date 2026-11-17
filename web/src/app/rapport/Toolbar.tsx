"use client";
// Screen toolbar of the printable reports: back to the map (in the reader's language, read from
// the URL since the report itself stays in French), demo badge, print button. Hidden in print.
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { LANGS, translate, useT, type Lang } from "@/lib/i18n";
import r from "./rapport.module.css";

export default function Toolbar({ demo, canPrint }: { demo: boolean; canPrint: boolean }) {
  const t = useT("assistant");
  const q = useSearchParams();
  const raw = q.get("lang");
  const lang: Lang = (LANGS as readonly string[]).includes(raw ?? "") ? (raw as Lang) : "fr";
  const back = translate(lang, "common", "action.retour_carte");
  return (
    <header className={r.toolbar}>
      <Link
        href={lang === "fr" ? "/" : `/?lang=${lang}`}
        className={r.back}
        lang={back.lang === "mos" ? "mos" : undefined}
        title={back.fr ?? undefined}
      >
        <svg className={r.ico} viewBox="0 0 24 24" aria-hidden="true">
          <path d="M5 12h14M5 12l6 6M5 12l6-6" />
        </svg>
        {back.text}
      </Link>
      {demo && <span className={r.demo}>{t("page.demo")}</span>}
      <span className={r.spacer} />
      <button type="button" className={r.print} onClick={() => window.print()} disabled={!canPrint}>
        <svg className={r.ico} viewBox="0 0 24 24" aria-hidden="true">
          <path d="M7 9V3h10v6M7 18H4v-8h16v8h-3M7 14h10v7H7z" />
        </svg>
        {t("page.imprimer")}
      </button>
    </header>
  );
}
