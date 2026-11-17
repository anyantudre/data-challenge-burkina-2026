"use client";
// Link to the printable report built by the assistant (ReportSpec). The page /rapport fetches its
// own data from the API: the card only names what it will contain.
import { isInternalHref } from "@/lib/agent";
import type { ReportSpec } from "@/lib/agentTypes";
import { useT } from "@/lib/i18n";
import s from "./assistant.module.css";

export default function ReportCard({ report }: { report: ReportSpec }) {
  const t = useT("assistant");
  if (!isInternalHref(report.href) || !report.href.startsWith("/rapport?")) return null;
  return (
    <section className={s.report} aria-label={t("rapport.aria", { titre: report.title })}>
      <svg className={s.reportIcon} viewBox="0 0 24 24" aria-hidden="true">
        <path d="M6 3h8l4 4v14H6z" />
        <path d="M14 3v4h4M9 12h6M9 15.5h6M9 19h3" />
      </svg>
      <div className={s.reportBody}>
        <h3 className={s.reportTitle}>{report.title}</h3>
        <p className={s.reportMeta}>
          {t("rapport.zones", { count: report.pcodes.length })}, {t("rapport.indicateurs", { count: report.inds.length })}
        </p>
      </div>
      <a className={s.reportLink} href={report.href} target="_blank" rel="noopener">
        {t("rapport.ouvrir")}
        <span className="visually-hidden"> {t("rapport.nouvel_onglet")}</span>
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path d="M6 3.5h6.5V10M12.5 3.5L4 12" />
        </svg>
      </a>
    </section>
  );
}
