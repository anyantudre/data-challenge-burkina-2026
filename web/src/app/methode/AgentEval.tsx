"use client";
// Success rate of the assistant evaluation, read from the API when the assistant exposes it
// (optional field `evaluation` of GET /agent/status: { reussies, total, date? }). Without it, nothing is invented: the sentence says
// how the assistant is evaluated and that the result is not published yet. With it, one square
// per question, filled when it passed.
import { useEffect, useState } from "react";
import { API_URL } from "@/lib/api";
import { fmt1 } from "@/lib/format";
import { useT } from "@/lib/i18n";
import m from "./methode.module.css";

interface AgentEvalResult {
  reussies: number;
  total: number;
  date?: string | null;
}

const isEval = (x: unknown): x is AgentEvalResult =>
  !!x &&
  typeof (x as AgentEvalResult).reussies === "number" &&
  typeof (x as AgentEvalResult).total === "number" &&
  (x as AgentEvalResult).total > 0;

export default function AgentEval() {
  const t = useT("methode");
  const [res, setRes] = useState<AgentEvalResult | null | undefined>(undefined);
  useEffect(() => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
    fetch(`${API_URL}/agent/status`, { signal: ctrl.signal, headers: { Accept: "application/json" } })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => setRes(isEval(j?.evaluation) ? j.evaluation : null))
      .catch(() => setRes(null))
      .finally(() => clearTimeout(timer));
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, []);

  if (res === undefined) return null;
  if (!res) {
    return (
      <>{t("eval.sans_resultat")}</>
    );
  }
  return (
    <>
      <span className={m.evalbar} role="img" aria-label={t("eval.barre", { n: res.reussies, total: res.total })}>
        {Array.from({ length: res.total }, (_, i) => (
          <i key={i} data-ok={i < res.reussies ? "" : undefined} />
        ))}
      </span>
      {t("eval.resultat", { n: res.reussies, total: res.total, taux: fmt1((res.reussies / res.total) * 100) })}
    </>
  );
}
