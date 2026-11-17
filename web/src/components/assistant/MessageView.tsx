"use client";
// One message of the conversation. An answer shows, in order: the map update (with Annuler), the
// charts, reports and audio summaries, the text (minimal Markdown, rendered by React nodes only), or
// a link to the unit's panel when the text came back empty, the numbers the server could not verify
// (dotted underline), a failed tool, the sources, the trace of the tools (folded), an error in plain
// words, and the « Traduire en mooré » button.
import Link from "next/link";
import { Fragment, type ReactNode } from "react";
import AudioSummary from "@/components/AudioSummary";
import { describeUi, isInternalHref, isThinAnswer, parseBlocks, publicCitations, type ClientErrorCode, type Inline, type TurnState } from "@/lib/agent";
import { useT, translate as translateI18n } from "@/lib/i18n";
import ChartBlock from "./ChartBlock";
import ReportCard from "./ReportCard";
import ToolTrace from "./ToolTrace";
import s from "./assistant.module.css";

export interface UserMessage {
  id: string;
  role: "user";
  /** The question sent (French for a suggested question). */
  text: string;
  /** What the bubble shows: the label clicked, in Mooré when it was. */
  shown?: string;
  lang?: "mos";
}

export type TranslationState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "done"; text: string; complete: boolean }
  | { status: "none" };

export interface AssistantMessage {
  id: string;
  role: "assistant";
  /** The question it answers, sent again by « Réessayer ». */
  question: string;
  turn: TurnState;
  /**
   * Undoable map changes of this answer and the map state they left; `view` is the view before the
   * answer changed the indicator or the year (restored by Annuler too).
   */
  undo: { count: number; sig: string; undone: boolean; view?: { ind: string | null; year: number | null } | null };
  translation: TranslationState;
}

export type Message = UserMessage | AssistantMessage;

function InlineNodes({ nodes, unverifiedTitle, unverifiedSuffix }: { nodes: Inline[]; unverifiedTitle: string; unverifiedSuffix: string }) {
  return (
    <>
      {nodes.map((n, i) =>
        n.kind === "text" ? (
          <Fragment key={i}>{n.text}</Fragment>
        ) : n.kind === "bold" ? (
          <strong key={i}>
            <InlineNodes nodes={n.children} unverifiedTitle={unverifiedTitle} unverifiedSuffix={unverifiedSuffix} />
          </strong>
        ) : (
          <span key={i} className={s.unverified} title={unverifiedTitle} tabIndex={0}>
            {n.text}
            <span className="visually-hidden"> ({unverifiedSuffix})</span>
          </span>
        ),
      )}
    </>
  );
}

export function AnswerText({ text, unverified }: { text: string; unverified: string[] }) {
  const t = useT("assistant");
  const blocks = parseBlocks(text, unverified);
  const props = { unverifiedTitle: t("non_verifie.titre"), unverifiedSuffix: t("non_verifie") };
  return (
    <div className={s.answer}>
      {blocks.map((b, i) =>
        b.kind === "p" ? (
          <p key={i}>
            <InlineNodes nodes={b.inline} {...props} />
          </p>
        ) : b.kind === "ul" ? (
          <ul key={i}>
            {b.items.map((it, j) => (
              <li key={j}>
                <InlineNodes nodes={it} {...props} />
              </li>
            ))}
          </ul>
        ) : (
          <ol key={i}>
            {b.items.map((it, j) => (
              <li key={j}>
                <InlineNodes nodes={it} {...props} />
              </li>
            ))}
          </ol>
        ),
      )}
    </div>
  );
}

export const ERROR_KEYS: Record<ClientErrorCode, string> = {
  no_key: "erreur.no_key",
  quota: "erreur.quota",
  timeout: "erreur.timeout",
  provider: "erreur.provider",
  invalid: "erreur.invalid",
  network: "erreur.network",
  unavailable: "erreur.unavailable",
};

interface AnswerProps {
  message: AssistantMessage;
  streaming: boolean;
  canUndo: boolean;
  onUndo: () => void;
  onRetry: () => void;
  onTranslate: () => void;
  /** The Mooré translation service answers (free text); guided answers use precomputed sentences. */
  canTranslate?: boolean;
  /** Unit the answer is about: its panel is offered when the text came back empty. */
  unit?: { pcode: string; name: string | null } | null;
  /** The unit has a Mooré audio summary and the reader reads Mooré. */
  listen?: boolean;
  onOpenUnit?: (pcode: string) => void;
}

export function AnswerView({
  message,
  streaming,
  canUndo,
  onUndo,
  onRetry,
  onTranslate,
  canTranslate = false,
  unit = null,
  listen = false,
  onOpenUnit,
}: AnswerProps) {
  const t = useT("assistant");
  const tc = useT("common");
  const { turn, undo, translation } = message;
  const unverified = turn.check?.status === "unverified" ? turn.check.unverified : [];
  const changed = turn.ui.filter((c) => c.changed);
  const working = streaming && !turn.text && !turn.error;
  const failedSteps = streaming ? [] : turn.tools.filter((x) => x.status === "error");
  const failed = failedSteps.length;
  const citations = publicCitations(turn.citations, t("sources.donnees"));
  const thin = !streaming && (!turn.error || turn.error.code === "no_key") && turn.done !== null && isThinAnswer(turn.text);
  const err = turn.error;
  let errorText: ReactNode = null;
  if (err) {
    const wait = err.retryAfter ?? 0;
    errorText =
      err.code === "quota" && wait > 3600
        ? t("erreur.quota_demain")
        : err.code === "quota" && wait > 120
          ? t("erreur.quota_minutes", { count: Math.ceil(wait / 60) })
          : err.code === "quota" && wait
            ? t("erreur.quota_delai", { count: wait })
            : t(ERROR_KEYS[err.code] ?? "erreur.provider");
  }
  const guided = turn.meta?.mode === "guide";
  // A backup answer is already on screen: one calm line, never « ne répond pas » under a full answer,
  // and nothing more when the answer itself starts with its notice (« réponse en mode guidé »).
  const backup = !!err && !!turn.text && ["provider", "timeout", "quota"].includes(err.code);
  const noticed = backup && /mode guidé/.test(turn.text.slice(0, 160));
  const backupText = noticed ? null : backup ? t("erreur.repli") : errorText;

  return (
    <article className={s.msgAssistant} aria-label={t("message.assistant")} aria-busy={streaming}>
      <p className={s.who}>
        {t("message.assistant")}
        {guided && <span className={s.whoTag}>{t("message.mode_guide")}</span>}
      </p>

      {changed.length > 0 && (
        <div className={s.uiLine}>
          <svg className={s.uiIcon} viewBox="0 0 16 16" aria-hidden="true">
            <path d="M2 4l4-1.5 4 1.5 4-1.5v9.5L10 13.5 6 12 2 13.5zM6 2.5V12M10 4v9.5" />
          </svg>
          <span>
            {t("ui.prefixe")}&nbsp;:{" "}
            {changed
              .map((c) => {
                const d = describeUi(c);
                return t(d.key, d.vars) + (c.truncated ? ` (${t("ui.plafond")})` : "");
              })
              .join(", ")}
          </span>
          {(undo.count > 0 || !!undo.view) &&
            (undo.undone ? (
              <span className={s.uiDone}>{t("ui.annule")}</span>
            ) : (
              <button
                type="button"
                className={s.linkBtn}
                onClick={onUndo}
                disabled={!canUndo}
                title={canUndo ? undefined : t("ui.annuler_impossible")}
              >
                {t("ui.annuler")}
              </button>
            ))}
        </div>
      )}

      {turn.outputs.map((o) =>
        o.kind === "chart" ? (
          <ChartBlock key={o.key} chart={o.chart} />
        ) : o.kind === "report" ? (
          <ReportCard key={o.key} report={o.report} />
        ) : (
          <div key={o.key} className={s.audio}>
            <AudioSummary audio={{ lang: o.audio.lang, url: o.audio.url, text_fr: o.audio.text_fr, text_mos: o.audio.text_mos }} source="api" />
          </div>
        ),
      )}

      {working && (
        <p className={s.working} role="status">
          {t("message.en_cours")}
        </p>
      )}

      {turn.text && <AnswerText text={turn.text} unverified={unverified} />}

      {thin && (
        <div className={s.thin}>
          <p className={s.note}>{t("vide.texte")}</p>
          {unit && onOpenUnit && (
            <button type="button" className={s.ghostBtn} onClick={() => onOpenUnit(unit.pcode)}>
              {unit.name ? t("vide.fiche", { nom: unit.name }) : t("vide.fiche_zone")}
            </button>
          )}
        </div>
      )}

      {listen && unit && onOpenUnit && !streaming && (
        <button type="button" className={s.ghostBtn} onClick={() => onOpenUnit(unit.pcode)} {...t.attrs("ecouter")}>
          {t("ecouter")}
        </button>
      )}

      {unverified.length > 0 && <p className={s.checkNote}>{t("check.non_verifie")}</p>}

      {/* Steps of an abandoned model attempt say nothing useful under a backup answer. */}
      {failed > 0 && !backup && (
        // Says which data could not be read, and offers to ask again (kept in every case).
        <p className={s.note}>
          {t("trace.incomplet", { count: failed, etapes: [...new Set(failedSteps.map((x) => x.label))].join(", ") })}{" "}
          {!err && (
            <button type="button" className={s.linkBtn} onClick={onRetry}>
              {t("reessayer")}
            </button>
          )}
        </p>
      )}

      {citations.length > 0 && (
        <div className={s.cites}>
          <h3 className={s.citesTitle}>{t("sources")}</h3>
          <ul className={s.citeList}>
            {citations.map((c) =>
              isInternalHref(c.href) ? (
                <li key={c.id}>
                  <Link className={s.cite} href={c.href} title={c.excerpt ?? undefined}>
                    {c.title}
                  </Link>
                </li>
              ) : null,
            )}
          </ul>
        </div>
      )}

      {!streaming && <ToolTrace tools={turn.tools} />}

      {/* A backup answer was served: the service problem is a discreet line, not an alert box. */}
      {err && turn.text && (
        <p className={s.note}>
          {backupText}
          {backupText ? " " : null}
          {err.code !== "no_key" && err.code !== "invalid" && !streaming && (
            <button type="button" className={s.linkBtn} onClick={onRetry}>
              {t("reessayer")}
            </button>
          )}
        </p>
      )}
      {err && !turn.text && (
        <div className={s.error} role="alert">
          <p>{errorText}</p>
          {err.code !== "no_key" && err.code !== "invalid" && !streaming && (
            <button type="button" className={s.linkBtn} onClick={onRetry}>
              {t("reessayer")}
            </button>
          )}
        </div>
      )}

      {turn.done === "tool_limit" && <p className={s.note}>{t("fin.tool_limit")}</p>}
      {turn.done === null && !streaming && <p className={s.note}>{t("fin.arretee")}</p>}

      {/* No translation service: no button that would only say "unavailable" (guided answers too). */}
      {turn.text && !streaming && !canTranslate && translation.status === "idle" && (
        <p className={s.note}>{t("traduction.non_disponible_libre")}</p>
      )}
      {turn.text && !streaming && (canTranslate || translation.status !== "idle") && (
        <div className={s.translate}>
          {translation.status === "idle" && (
            <button type="button" className={s.ghostBtn} onClick={onTranslate}>
              {t("traduire")}
            </button>
          )}
          {translation.status === "loading" && (
            <p className={s.working} role="status">
              {t("traduction.en_cours")}
            </p>
          )}
          {translation.status === "none" && <p className={s.note}>{t("traduction.indisponible")}</p>}
          {translation.status === "done" && (
            <div className={s.mos}>
              <p className={s.mosHead}>
                <span className="badge-mt" lang="fr">
                  {tc.lang === "mos" ? translateI18n("fr", "common", "mention.mt").text : tc("mention.mt")}
                </span>
                {!translation.complete && <span className={s.note}>{t("traduction.partielle")}</span>}
              </p>
              <p lang="mos">{translation.text}</p>
            </div>
          )}
        </div>
      )}
    </article>
  );
}

export function QuestionView({ message }: { message: UserMessage }) {
  const t = useT("assistant");
  return (
    <div className={s.msgUser} id={`q-${message.id}`} tabIndex={-1}>
      <p className="visually-hidden">{t("message.vous")}</p>
      <p className={s.userText} lang={message.lang}>
        {message.shown ?? message.text}
      </p>
    </div>
  );
}
