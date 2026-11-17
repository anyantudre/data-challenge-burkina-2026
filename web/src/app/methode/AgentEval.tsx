"use client";
// Success rate of the assistant evaluation, read from the API when the assistant exposes it
// (optional field `evaluation` of GET /agent/status: { reussies, total, date? }). Without it, nothing is invented: the sentence says
// how the assistant is evaluated and that the result is not published yet. With it, one square
// per question, filled when it passed.
import { useEffect, useState } from "react";
import { API_URL } from "@/lib/api";
import { fmt1 } from "@/lib/format";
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
      <>
        L&apos;assistant est évalué sur un jeu de questions types dont la réponse attendue est connue (chiffres, unités
        citées, actions sur la carte, refus du hors-sujet). Le taux de réussite sera publié ici avec le rendu final.
      </>
    );
  }
  return (
    <>
      <span className={m.evalbar} role="img" aria-label={`${res.reussies} questions réussies sur ${res.total}`}>
        {Array.from({ length: res.total }, (_, i) => (
          <i key={i} data-ok={i < res.reussies ? "" : undefined} />
        ))}
      </span>
      L&apos;assistant est évalué sur un jeu de questions types dont la réponse attendue est connue (chiffres, unités
      citées, actions sur la carte, refus du hors-sujet)&nbsp;: {res.reussies} réussies sur {res.total}, soit{" "}
      {fmt1((res.reussies / res.total) * 100)}&nbsp;%.
    </>
  );
}
