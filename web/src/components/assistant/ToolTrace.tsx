"use client";
// Trace of the tools used for an answer, folded under the answer in a native <details>: « Comment
// cette réponse a été faite ». Not a live region (the answer is announced once by the panel), no
// durations. A failed tool is said outside the fold by the answer itself.
import { plural, type ToolStep } from "@/lib/agent";
import { useT } from "@/lib/i18n";
import s from "./assistant.module.css";

function StepMark({ status }: { status: ToolStep["status"] }) {
  if (status === "running") return <span className={`${s.mark} ${s.markRun}`} aria-hidden="true" />;
  return (
    <svg className={`${s.mark} ${status === "ok" ? s.markOk : s.markErr}`} viewBox="0 0 16 16" aria-hidden="true">
      {status === "ok" ? <path d="M3.5 8.5l3 3 6-7" /> : <path d="M4.5 4.5l7 7M11.5 4.5l-7 7" />}
    </svg>
  );
}

export default function ToolTrace({ tools }: { tools: ToolStep[] }) {
  const t = useT("assistant");
  if (!tools.length) return null;
  return (
    <details className={s.trace}>
      <summary className={s.traceHead}>
        <svg className={s.chev} viewBox="0 0 16 16" aria-hidden="true">
          <path d="M6 3.5l4.5 4.5L6 12.5" />
        </svg>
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
