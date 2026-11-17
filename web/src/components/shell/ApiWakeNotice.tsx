"use client";
// Status line shown while the data server wakes up (hosted API asleep) or after it gave up.
// Never shows a figure: pages keep their loading state until the API answers.
import { useEffect, useState } from "react";
import { retryApi, useApiStatus } from "@/lib/api";
import { useT } from "@/lib/i18n";
import s from "./shell.module.css";

export default function ApiWakeNotice() {
  const { phase, nextRetryAt } = useApiStatus();
  const t = useT("shell");
  const tc = useT("common");
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (phase !== "waking") return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [phase]);

  if (phase === "ok") return null;
  const secs = nextRetryAt ? Math.max(0, Math.ceil((nextRetryAt - now) / 1000)) : 0;
  return (
    <div className={s.wake} role="status" aria-live="polite" data-phase={phase}>
      {phase === "waking" ? (
        <>
          <strong {...t.attrs("reveil.titre")}>{t("reveil.titre")}</strong>
          <span>{t("reveil.essai", { s: secs })}</span>
        </>
      ) : (
        <>
          <strong {...t.attrs("reveil.echec")}>{t("reveil.echec")}</strong>
          <button type="button" className={s.wakeBtn} onClick={() => void retryApi()}>
            {tc("action.reessayer")}
          </button>
        </>
      )}
    </div>
  );
}
