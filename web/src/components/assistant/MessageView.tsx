"use client";
// One message of the conversation. An answer shows, in order: the trace of the tools (steps coming
// in one by one), the wait with a Stop button, the text (minimal Markdown, rendered by React nodes
// only) with its checked numbers sealed and the numbers the server could not verify underlined in
// dots, the map update (with Annuler), the charts, reports and audio summaries, a link to the unit's
// panel when the text came back empty, a failed tool, the sources, an error in plain words, and the
// « Traduire en mooré » button.
import Link from "next/link";
import { Fragment, type ReactNode } from "react";
import AudioSummary from "@/components/AudioSummary";
import { Button, buttonClass } from "@/components/ui/Button";
import {
  describeUi,
  isInternalHref,
  isThinAnswer,
  numbersChecked,
  parseBlocks,
  publicCitations,
  type ClientErrorCode,
  type Inline,
  type TurnState,
} from "@/lib/agent";
import { useT, translate as translateI18n } from "@/lib/i18n";
import ChartBlock from "./ChartBlock";
import ReportCard from "./ReportCard";
import ToolTrace from "./ToolTrace";
import { Mark, type MarkName } from "./marks";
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

interface MarkLabels {
  unverifiedTitle: string;
  unverifiedSuffix: string;
  verifiedTitle: string;
  verifiedSuffix: string;
}

function InlineNodes({ nodes, labels }: { nodes: Inline[]; labels: MarkLabels }) {
  const { unverifiedTitle, unverifiedSuffix, verifiedTitle, verifiedSuffix } = labels;
  return (
    <>
      {nodes.map((n, i) =>
        n.kind === "text" ? (
          <Fragment key={i}>{n.text}</Fragment>
        ) : n.kind === "bold" ? (
          <strong key={i}>
            <InlineNodes nodes={n.children} labels={labels} />
          </strong>
        ) : n.kind === "verified" ? (
          <span key={i} className={s.verified} title={verifiedTitle}>
            {n.text}
            <Mark name="seal" size="sm" className={s.seal} />
            <span className="visually-hidden"> ({verifiedSuffix})</span>
          </span>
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

export function AnswerText({ text, unverified, checked = false }: { text: string; unverified: string[]; checked?: boolean }) {
  const t = useT("assistant");
  const blocks = parseBlocks(text, unverified, checked);
  const props = {
    labels: {
      unverifiedTitle: t("non_verifie.titre"),
      unverifiedSuffix: t("non_verifie"),
      verifiedTitle: t("verifie.titre"),
      verifiedSuffix: t("verifie"),
    },
  };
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

/** Icon and tone of an error box: the service out of reach in red, a wait or a rule in grey. */
const ERROR_LOOK: Record<ClientErrorCode, { icon: MarkName; danger: boolean }> = {
  no_key: { icon: "guide", danger: false },
  quota: { icon: "wait", danger: false },
  timeout: { icon: "wait", danger: false },
  provider: { icon: "offline", danger: true },
  invalid: { icon: "warn", danger: false },
  network: { icon: "offline", danger: true },
  unavailable: { icon: "offline", danger: true },
};

/** « Réessayer »: a small secondary button with its arrow, a turning ring while it works. */
export function RetryButton({ onClick, loading = false, label }: { onClick: () => void; loading?: boolean; label: string }) {
  return (
    <Button size="sm" onClick={onClick} loading={loading} className={s.selfStart}>
      {!loading && <Mark name="retry" />}
      {label}
    </Button>
  );
}

interface AnswerProps {
  message: AssistantMessage;
  streaming: boolean;
  canUndo: boolean;
  onUndo: () => void;
  onRetry: () => void;
  onTranslate: () => void;
  /** Stops the answer being written (same as the Stop button of the question field). */
  onStop?: () => void;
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
  onStop,
  canTranslate = false,
  unit = null,
  listen = false,
  onOpenUnit,
}: AnswerProps) {
  const t = useT("assistant");
  const tc = useT("common");
  const { turn, undo, translation } = message;
  const unverified = turn.check?.status === "unverified" ? turn.check.unverified : [];
  const checked = numbersChecked(turn.check);
  const changed = turn.ui.filter((c) => c.changed);
  const working = streaming && !turn.text && !turn.error;
  const failedSteps = streaming ? [] : turn.tools.filter((x) => x.status === "error");
  const failed = failedSteps.length;
  const citations = publicCitations(turn.citations, t("sources.donnees")).filter((c) => isInternalHref(c.href));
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
  const canRetry = !!err && err.code !== "no_key" && err.code !== "invalid" && !streaming;
  const look = err ? (ERROR_LOOK[err.code] ?? ERROR_LOOK.provider) : null;

  return (
    <article className={s.msgAssistant} aria-label={t("message.assistant")} aria-busy={streaming}>
      {guided && (
        <p className={s.who}>
          <span className={s.whoTag}>
            <Mark name="guide" size="sm" />
            {t("message.mode_guide")}
          </span>
        </p>
      )}

      <ToolTrace tools={turn.tools} streaming={streaming} />

      {working && (
        <div className={s.working}>
          <p className={s.waitLine} role="status">
            <span className={s.spin} aria-hidden="true" />
            {t("message.en_cours")}
          </p>
          {onStop && (
            <button type="button" className={buttonClass({ variant: "ghost", size: "sm" })} onClick={onStop}>
              <Mark name="stop" />
              {t("arreter")}
            </button>
          )}
        </div>
      )}

      {turn.text && <AnswerText text={turn.text} unverified={unverified} checked={checked && !streaming} />}

      {unverified.length > 0 && (
        <p className={s.checkNote}>
          <Mark name="warn" size="sm" className={s.checkIcon} />
          <span>{t("check.non_verifie")}</span>
        </p>
      )}

      {changed.length > 0 && (
        <div className={s.uiLine}>
          <Mark name="map" className={s.uiIcon} />
          <span className={s.uiText}>
            <b>{t("ui.prefixe")}</b>&nbsp;:{" "}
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
              <Button size="sm" icon="reset" onClick={onUndo} disabled={!canUndo} title={canUndo ? undefined : t("ui.annuler_impossible")}>
                {t("ui.annuler")}
              </Button>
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

      {thin && (
        <div className={s.thin}>
          <p className={s.note}>{t("vide.texte")}</p>
          {unit && onOpenUnit && (
            <Button size="sm" icon="fiches.provinces" onClick={() => onOpenUnit(unit.pcode)}>
              {unit.name ? t("vide.fiche", { nom: unit.name }) : t("vide.fiche_zone")}
            </Button>
          )}
        </div>
      )}

      {listen && unit && onOpenUnit && !streaming && (
        <Button size="sm" icon="audio" className={s.selfStart} onClick={() => onOpenUnit(unit.pcode)} {...t.attrs("ecouter")}>
          {t("ecouter")}
        </Button>
      )}

      {/* Steps of an abandoned model attempt say nothing useful under a backup answer. */}
      {failed > 0 && !backup && (
        // Says which data could not be read, and offers to ask again (kept in every case).
        <div className={s.noteRow}>
          <p className={s.note}>
            {t("trace.incomplet", { count: failed, etapes: [...new Set(failedSteps.map((x) => x.label))].join(", ") })}
          </p>
          {!err && <RetryButton onClick={onRetry} label={t("reessayer")} />}
        </div>
      )}

      {citations.length > 0 && (
        <div className={s.cites}>
          <h3 className={s.citesTitle}>{t("sources")}</h3>
          <ul className={s.citeList}>
            {citations.map((c) => (
              <li key={c.id}>
                <Link className={buttonClass({ variant: "ghost", size: "sm", className: s.cite })} href={c.href} title={c.excerpt ?? undefined}>
                  <Mark name="source" />
                  <span>{c.title}</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* A backup answer was served: the service problem is a discreet line, not an alert box. */}
      {err && turn.text && (
        <div className={s.noteRow}>
          {backupText && <p className={s.note}>{backupText}</p>}
          {canRetry && <RetryButton onClick={onRetry} label={t("reessayer")} />}
        </div>
      )}
      {err && !turn.text && look && (
        <div className={s.error} data-tone={look.danger ? "danger" : "neutral"} role="alert">
          <p>
            <Mark name={look.icon} className={s.errorIcon} />
            <span>{errorText}</span>
          </p>
          {canRetry && <RetryButton onClick={onRetry} label={t("reessayer")} />}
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
            <Button size="sm" icon="langue" onClick={onTranslate}>
              {t("traduire")}
            </Button>
          )}
          {translation.status === "loading" && (
            <p className={s.waitLine} role="status">
              <span className={s.spin} aria-hidden="true" />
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
