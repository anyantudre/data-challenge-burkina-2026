"use client";
// Question field: a context chip (the zone clicked, or the current highlight), removable; a text
// area of 44 px at least that grows with the text; Enter sends, Shift + Enter goes to the next
// line (never while an input method is composing). While an answer streams, the send button
// becomes a stop button with a ring turning around it. On a wide screen the keys are recalled
// under the text, next to the button; on a phone the button sits beside the text, to keep the
// field small in the sheet. Under the field, always visible: the assistant can be wrong.
import Honest from "@/components/Honest";
import { Icon } from "@/components/shell/icons";
import { IconButton } from "@/components/ui/Button";
import { forwardRef, useId, useImperativeHandle, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { LIMITS } from "@/lib/agentTypes";
import { useT } from "@/lib/i18n";
import s from "./assistant.module.css";

export interface ContextChip {
  key: string;
  label: string;
  /** Short kind shown before the label (« Province », « Sélection »). */
  kind: string;
}

export interface ComposerHandle {
  focus(): void;
}

interface Props {
  chip: ContextChip | null;
  onRemoveChip: () => void;
  onSend: (text: string) => void;
  onStop: () => void;
  streaming: boolean;
}

const MAX_HEIGHT = 168;

const Composer = forwardRef<ComposerHandle, Props>(function Composer({ chip, onRemoveChip, onSend, onStop, streaming }, ref) {
  const t = useT("assistant");
  const [text, setText] = useState("");
  const area = useRef<HTMLTextAreaElement>(null);
  const helpId = useId();
  const mentionId = useId();
  const fieldId = useId();
  useImperativeHandle(ref, () => ({ focus: () => area.current?.focus() }), []);

  // Grow with the text, up to MAX_HEIGHT, then scroll.
  useLayoutEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, MAX_HEIGHT)}px`;
  }, [text]);

  const send = () => {
    const q = text.trim();
    if (!q || streaming) return;
    onSend(q.slice(0, LIMITS.message_chars));
    setText("");
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing || e.keyCode === 229) return;
    e.preventDefault();
    send();
  };

  const near = text.length > LIMITS.message_chars - 400;

  return (
    <form
      className={s.composer}
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
    >
      {chip && (
        <div className={s.chipRow}>
          <span className={s.chipLead}>{t("contexte.label")}</span>
          <span className={s.chip}>
            <span className={s.chipKind}>{chip.kind}</span>
            <span className={s.chipLabel}>{chip.label}</span>
            <button type="button" className={s.chipRemove} onClick={onRemoveChip} aria-label={t("contexte.retirer", { nom: chip.label })}>
              <Icon name="close" size="sm" />
            </button>
          </span>
        </div>
      )}
      <div className={s.field}>
        <label htmlFor={fieldId} className="visually-hidden">
          {t("saisie.label")}
        </label>
        <textarea
          id={fieldId}
          ref={area}
          className={s.input}
          rows={1}
          value={text}
          maxLength={LIMITS.message_chars}
          placeholder={t("saisie.placeholder")}
          aria-describedby={`${mentionId} ${helpId}`}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
          enterKeyHint="send"
        />
        <p className={s.keys} aria-hidden="true">
          <kbd>{t("saisie.touche.entree")}</kbd> {t("saisie.aide.envoie")}, <kbd>{t("saisie.touche.maj")}</kbd>+
          <kbd>{t("saisie.touche.entree")}</kbd> {t("saisie.aide.ligne")}
        </p>
        {/* While the answer streams: Stop, with a ring turning around it. */}
        {streaming ? (
          <IconButton icon="stop" label={t("arreter")} variant="primary" loading className={s.sendBtn} onClick={onStop} />
        ) : (
          <IconButton type="submit" icon="send" label={t("envoyer")} variant="primary" className={s.sendBtn} disabled={!text.trim()} />
        )}
      </div>
      <p id={mentionId} className={s.mention}>
        <Honest ns="assistant" k="erreur" />
      </p>
      {near && (
        <p className={s.help} aria-live="polite">
          {t("saisie.reste", { count: LIMITS.message_chars - text.length })}
        </p>
      )}
      <p id={helpId} className="visually-hidden">
        {t("saisie.aide")}
      </p>
    </form>
  );
});

export default Composer;
