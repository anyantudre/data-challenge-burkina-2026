"use client";
// Screen bar of the printable reports: the brand and the way back to the map (in the reader's
// language, read from the URL since the report itself stays in French), demo badge, theme, print
// button. Hidden in print.
import Image from "next/image";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { LANGS, translate, useT, type Lang } from "@/lib/i18n";
import { Icon } from "@/components/shell/icons";
import { Button, buttonClass } from "@/components/ui/Button";
import ThemeToggle from "@/components/ui/ThemeToggle";
import r from "./rapport.module.css";

export default function Toolbar({ demo, canPrint }: { demo: boolean; canPrint: boolean }) {
  const t = useT("assistant");
  const q = useSearchParams();
  const raw = q.get("lang");
  const lang: Lang = (LANGS as readonly string[]).includes(raw ?? "") ? (raw as Lang) : "fr";
  const back = translate(lang, "common", "action.retour_carte");
  const brand = translate(lang, "shell", "marque.accueil");
  const home = lang === "fr" ? "/" : `/?lang=${lang}`;
  return (
    <header className={r.toolbar}>
      <Link href={home} className={r.brand} aria-label={brand.text} lang={brand.lang === "mos" ? "mos" : undefined}>
        <Image className={r.logoLight} src="/brand/logo.svg" alt="" width={107} height={28} unoptimized />
        <Image className={r.logoDark} src="/brand/logo-dark.svg" alt="" width={107} height={28} unoptimized />
      </Link>
      {demo && <span className={r.demo}>{t("page.demo")}</span>}
      <span className={r.spacer} />
      <Link
        href={home}
        className={buttonClass({ variant: "ghost", className: r.hideSm })}
        lang={back.lang === "mos" ? "mos" : undefined}
        title={back.fr ?? undefined}
      >
        <Icon name="carte" size="md" />
        {back.text}
      </Link>
      <ThemeToggle />
      <Button variant="primary" icon="print" onClick={() => window.print()} disabled={!canPrint} className={r.print}>
        {t("page.imprimer")}
      </Button>
    </header>
  );
}
