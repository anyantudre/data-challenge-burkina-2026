"use client";
// Trace of the tools used for an answer, in a native <details>: « Comment cette réponse a été
// faite ». Open while the answer is written, so the steps come in one by one (running, done,
// failed); after it, open on a wide screen and folded on a phone, where the thread is short. Not a
// live region (the answer is announced once by the panel). A failed tool is also said outside the
// fold by the answer itself.
import { useState } from "react";
import { plural, type ToolStep } from "@/lib/agent";
import { fmt } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { Mark } from "./marks";
import s from "./assistant.module.css";

function StepMark({ status }: { status: ToolStep["status"] }) {
  if (status === "running") return <span className={`${s.mark} ${s.markRun}`} aria-hidden="true" />;
  return <Mark name={status === "ok" ? "ok" : "ko"} size="sm" className={`${s.mark} ${status === "ok" ? s.markOk : s.markErr}`} />;
}

/** A wide screen when the panel is drawn (the trace stays open there once the answer is over). */
const wideScreen = () => typeof window !== "undefined" && !!window.matchMedia?.("(min-width: 1024px)").matches;

export default function ToolTrace({ tools, streaming = false }: { tools: ToolStep[]; streaming?: boolean }) {
  const t = useT("assistant");
  const [wide] = useState(wideScreen);
  if (!tools.length) return null;
  const failed = tools.filter((x) => x.status === "error").length;
  return (
    <details className={s.trace} open={streaming || wide}>
      <summary className={s.traceHead}>
        <Mark name="trace" size="sm" className={s.traceIcon} />
        <span className={s.traceTitle}>{t("trace.comment")}</span>
        <span className={s.traceMeta}>
          {t("trace.titre", { count: tools.length })}
          {failed > 0 && `, ${t("trace.echecs", { count: failed })}`}
        </span>
        <Mark name="caret" size="sm" className={s.chev} />
      </summary>
      <ol className={s.steps}>
        {tools.map((step) => (
          <li key={step.id} className={s.step} data-status={step.status}>
            <StepMark status={step.status} />
            <div className={s.stepBody}>
              <span className={s.stepLabel}>
                {step.label}
                {step.name !== step.label && <code className={s.stepName}>{step.name}</code>}
              </span>
              {step.summary && <span className={s.stepSummary}>{plural(step.summary)}</span>}
              {step.status === "error" && <span className={s.stepFail}>{t("trace.echec_detail")}</span>}
            </div>
            <span className={s.stepTime}>
              {step.status === "error" ? (
                t("trace.echec")
              ) : step.status === "running" ? (
                <span className="visually-hidden">{t("trace.en_cours")}</span>
              ) : step.durationMs != null ? (
                `${fmt(step.durationMs)} ms`
              ) : null}
            </span>
          </li>
        ))}
      </ol>
    </details>
  );
}
