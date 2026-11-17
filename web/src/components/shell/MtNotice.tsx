"use client";
// Notice of the Mooré interface, shown on every page while the interface is in Mooré (atlas,
// Méthode, fiches, the printable fiche and the reports): the Mooré sentence first (when the
// catalogue has one), then the French mention, complete and at body size, and a way back to
// French. It is printed with the page, on one line, without the way back.
import { setLang, translate, useLang } from "@/lib/i18n";
import n from "./MtNotice.module.css";

export default function MtNotice({ className }: { className?: string }) {
  const { lang } = useLang();
  if (lang !== "mos") return null;
  const mos = translate("mos", "shell", "bandeau.mt");
  return (
    <section
      className={`${n.banner} ${className ?? ""}`}
      aria-label={translate("fr", "shell", "bandeau.titre").text}
      lang="fr"
    >
      {mos.lang === "mos" ? (
        <span lang="mos" className={n.mos}>
          {mos.text}
        </span>
      ) : null}
      <span>{translate("fr", "shell", "bandeau.mt").text}</span>
      <button type="button" className={n.back} onClick={() => setLang("fr")}>
        {translate("fr", "shell", "bandeau.retour_fr").text}
      </button>
    </section>
  );
}
