"use client";
// Link to the printable report built by the assistant (ReportSpec). The page /rapport fetches its
// own data from the API: the card only names what it will contain.
import { isInternalHref } from "@/lib/agent";
import type { ReportSpec } from "@/lib/agentTypes";
import { useT } from "@/lib/i18n";
import { Icon } from "@/components/shell/icons";
import { buttonClass } from "@/components/ui/Button";
import { Mark } from "./marks";
import s from "./assistant.module.css";

export default function ReportCard({ report }: { report: ReportSpec }) {
  const t = useT("assistant");
  if (!isInternalHref(report.href) || !report.href.startsWith("/rapport?")) return null;
  return (
    <section className={s.report} aria-label={t("rapport.aria", { titre: report.title })}>
      <Mark name="report" size="lg" className={s.reportIcon} />
      <div className={s.reportBody}>
        <h3 className={s.reportTitle}>{report.title}</h3>
        <p className={s.reportMeta}>
          {t("rapport.zones", { count: report.pcodes.length })}, {t("rapport.indicateurs", { count: report.inds.length })}
        </p>
      </div>
      <a className={buttonClass({ size: "sm", className: s.reportLink })} href={report.href} target="_blank" rel="noopener">
        {t("rapport.ouvrir")}
        <span className="visually-hidden"> {t("rapport.nouvel_onglet")}</span>
        <Icon name="external" size="sm" />
      </a>
    </section>
  );
}
