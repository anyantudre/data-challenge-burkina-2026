"use client";
// Guided questions: three welcome questions on an empty conversation, three questions about the
// zone clicked on the map while the Assistant tab is open. A click sends the question at once.
// Each one a card with its speech bubble, as in the validated design.
import type { AgentLevel } from "@/lib/agentTypes";
import { useT } from "@/lib/i18n";
import { Mark } from "./marks";
import s from "./assistant.module.css";

export interface QuestionTarget {
  name: string;
  level: AgentLevel | null;
  /** Name of the parent region, for a province. */
  region: string | null;
}

/** Keys and variables of the questions for a zone (namespace "assistant"). */
export function unitQuestions(target: QuestionTarget): { key: string; vars: Record<string, string> }[] {
  const nom = target.name;
  if (target.level === "region" || target.level === "region13") {
    return [
      { key: "q.unite.retenir", vars: { nom } },
      { key: "q.region.comparer", vars: { nom } },
      { key: "q.region.seuil", vars: { nom } },
    ];
  }
  if (target.region && (target.level === "province" || target.level == null)) {
    return [
      { key: "q.unite.retenir", vars: { nom } },
      { key: "q.unite.comparer", vars: { nom, region: target.region } },
      { key: "q.unite.seuil", vars: { region: target.region } },
    ];
  }
  return [{ key: "q.unite.retenir", vars: { nom } }];
}

export const WELCOME_KEYS = ["q.accueil.1", "q.accueil.2", "q.accueil.3"] as const;

export default function SuggestedQuestions({
  target,
  onAsk,
  disabled,
}: {
  target: QuestionTarget | null;
  /** The French question to send, and the text shown in the bubble (the label clicked). */
  onAsk: (question: string, shown: { text: string; lang?: "mos" }) => void;
  disabled?: boolean;
}) {
  const t = useT("assistant");
  const items = target ? unitQuestions(target) : WELCOME_KEYS.map((key) => ({ key, vars: {} }));
  // Questions are sent in French (the assistant answers in French; Mooré is a translation).
  const fr = (key: string, vars: Record<string, string>) => t.get(key, vars).fr ?? t(key, vars);
  return (
    <section className={s.suggest} aria-label={target ? t("questions.titre_unite", { nom: target.name }) : t("questions.titre_accueil")}>
      <h3 className={s.suggestTitle}>{target ? t("questions.titre_unite", { nom: target.name }) : t("questions.titre_accueil")}</h3>
      {!target && <p className={s.suggestIntro}>{t("questions.intro")}</p>}
      <ul className={s.suggestList}>
        {items.map(({ key, vars }) => (
          <li key={key}>
            <button type="button" className={s.suggestBtn} onClick={() => {
                const r = t.get(key, vars);
                onAsk(fr(key, vars), r.lang === "mos" ? { text: r.text, lang: "mos" } : { text: r.text });
              }} disabled={disabled} {...t.attrs(key, vars)}>
              <Mark name="question" className={s.suggestIcon} />
              <span>{t(key, vars)}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
