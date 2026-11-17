"use client";
// Trace of the tools used for an answer: the mark of an assistant that works with the atlas tools
// rather than a chatbot. Open while the answer streams, folded once it is done (unless the reader
// opened or closed it), always reachable from the keyboard. Only the step list is a live region.
import { useId, useState } from "react";
import { traceDuration, type ToolStep } from "@/lib/agent";
import { numberFormat } from "@/lib/format";
import { useT } from "@/lib/i18n";
import s from "./assistant.module.css";

const nf = numberFormat({ maximumFractionDigits: 0 });

function StepMark({ status }: { status: ToolStep["status"] }) {
  if (status === "running") return <span className={`${s.mark} ${s.markRun}`} aria-hidden="true" />;
  return (
    <svg className={`${s.mark} ${status === "ok" ? s.markOk : s.markErr}`} viewBox="0 0 16 16" aria-hidden="true">
      {status === "ok" ? <path d="M3.5 8.5l3 3 6-7" /> : <path d="M4.5 4.5l7 7M11.5 4.5l-7 7" />}
    </svg>
  );
}

export default function ToolTrace({ tools, streaming }: { tools: ToolStep[]; streaming: boolean }) {
  const t = useT("assistant");
  const listId = useId();
  // null: follow the stream (open while it runs); a boolean: the reader decided.
  const [manual, setManual] = useState<boolean | null>(null);
  if (!tools.length) return null;
  const open = manual ?? streaming;
  const running = tools.some((x) => x.status === "running");
  const failed = tools.filter((x) => x.status === "error").length;
  const total = traceDuration(tools);

  return (
    <div className={s.trace}>
      <button
        type="button"
        className={s.traceHead}
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setManual(!open)}
      >
        <svg className={`${s.chev} ${open ? s.chevOpen : ""}`} viewBox="0 0 16 16" aria-hidden="true">
          <path d="M6 3.5l4.5 4.5L6 12.5" />
        </svg>
        <span className={s.traceTitle}>{t("trace.titre", { count: tools.length })}</span>
        <span className={s.traceMeta}>
          {running
            ? t("trace.en_cours")
            : failed
              ? t("trace.echecs", { count: failed })
              : t("trace.duree", { duree: nf.format(total) })}
        </span>
      </button>
      <ol id={listId} className={s.steps} aria-live="polite" hidden={!open}>
        {tools.map((step) => (
          <li key={step.id} className={s.step}>
            <StepMark status={step.status} />
            <div className={s.stepBody}>
              <span className={s.stepLabel}>{step.label}</span>
              {step.summary && <span className={s.stepSummary}>{step.summary}</span>}
            </div>
            <span className={s.stepTime}>
              {step.status === "running"
                ? t("trace.etape_en_cours")
                : step.status === "error"
                  ? t("trace.echec")
                  : step.durationMs != null
                    ? t("trace.duree", { duree: nf.format(step.durationMs) })
                    : ""}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}
