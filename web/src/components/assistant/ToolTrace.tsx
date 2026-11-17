"use client";
// Trace of the tools used for an answer, folded under the answer in a native <details>: « Comment
// cette réponse a été faite ». Not a live region (the answer is announced once by the panel), no
// durations. A failed tool is said outside the fold by the answer itself.
import { plural, type ToolStep } from "@/lib/agent";
import { useT } from "@/lib/i18n";
import { Icon } from "@/components/shell/icons";
import s from "./assistant.module.css";

function StepMark({ status }: { status: ToolStep["status"] }) {
  if (status === "running") return <span className={`${s.mark} ${s.markRun}`} aria-hidden="true" />;
  return <Icon name={status === "ok" ? "check" : "close"} size="sm" className={`${s.mark} ${status === "ok" ? s.markOk : s.markErr}`} />;
}

export default function ToolTrace({ tools }: { tools: ToolStep[] }) {
  const t = useT("assistant");
  if (!tools.length) return null;
  return (
    <details className={s.trace}>
      <summary className={s.traceHead}>
        <Icon name="chevron" size="sm" className={s.chev} />
        <span className={s.traceTitle}>{t("trace.comment")}</span>
        <span className={s.traceMeta}>{t("trace.titre", { count: tools.length })}</span>
      </summary>
      <ol className={s.steps}>
        {tools.map((step) => (
          <li key={step.id} className={s.step}>
            <StepMark status={step.status} />
            <div className={s.stepBody}>
              <span className={s.stepLabel}>{step.label}</span>
              {step.summary && <span className={s.stepSummary}>{plural(step.summary)}</span>}
            </div>
            {step.status === "error" && <span className={s.stepTime}>{t("trace.echec")}</span>}
          </li>
        ))}
      </ol>
    </details>
  );
}
