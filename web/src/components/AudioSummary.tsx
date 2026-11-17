"use client";

// Audio summary of a unit in Mooré: nothing is shown until the generated file exists. The voice is a
// synthetic voice and the Mooré text a machine translation not yet reviewed: both are said next to
// the player. Never autoplays; the Mooré and French texts sit under the player, folded.
import { useRef, useState } from "react";
import { mediaUrl, type Source } from "@/lib/api";
import { useT } from "@/lib/i18n";
import type { UnitAudio } from "@/lib/types";
import s from "./audioSummary.module.css";

const LANG_LABEL: Record<string, string> = { mos: "mooré", fr: "français" };

function clock(t: number): string {
  if (!Number.isFinite(t) || t < 0) return "0:00";
  const m = Math.floor(t / 60);
  const sec = Math.floor(t % 60);
  return `${m}:${String(sec).padStart(2, "0")}`;
}

export default function AudioSummary({ audio, source }: { audio: UnitAudio | null | undefined; source: Source }) {
  if (!audio?.url) return null;
  const lang = LANG_LABEL[audio.lang] ?? audio.lang;
  return <Player audio={audio} lang={lang} src={mediaUrl(audio.url, source)} />;
}

function Player({ audio, lang, src }: { audio: UnitAudio; lang: string; src: string }) {
  const ref = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [failed, setFailed] = useState(false);
  const translated = audio.lang !== "fr";
  const t = useT("common");

  const toggle = () => {
    const el = ref.current;
    if (!el) return;
    if (el.paused) el.play().catch(() => setFailed(true));
    else el.pause();
  };

  return (
    <section className={s.audio} aria-label={`Résumé audio en ${lang}`}>
      <div className={s.head}>
        <h3 className={s.title}>Résumé audio en {lang}</h3>
        {duration > 0 && <span className={s.dur}>{clock(duration)}</span>}
      </div>
      <ul className={s.tags} aria-label="Nature du résumé">
        <li className={s.tag} {...t.attrs("mention.voix")}>
          {t("mention.voix")}
        </li>
        {translated && (
          <li className={s.tag} {...t.attrs("mention.mt")}>
            {t("mention.mt")}
          </li>
        )}
      </ul>
      <audio
        ref={ref}
        src={src}
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration)}
        onDurationChange={(e) => setDuration(e.currentTarget.duration)}
        onError={() => setFailed(true)}
      />
      {failed ? (
        <p className={s.state} role="status">
          Lecture impossible&nbsp;: le fichier audio n&apos;a pas pu être chargé.
        </p>
      ) : (
        <div className={s.row}>
          <button
            type="button"
            className={s.play}
            onClick={toggle}
            aria-label={playing ? "Mettre en pause le résumé audio" : "Lire le résumé audio"}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              {playing ? <path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" /> : <path d="M8 5.5v13l10.5-6.5z" />}
            </svg>
          </button>
          <input
            className={s.seek}
            type="range"
            min={0}
            max={duration || 0}
            step={0.1}
            value={Math.min(time, duration || 0)}
            disabled={!duration}
            onChange={(e) => {
              const el = ref.current;
              if (el) el.currentTime = Number(e.target.value);
            }}
            aria-label="Position dans le résumé audio"
            aria-valuetext={`${clock(time)} sur ${clock(duration)}`}
          />
          <span className={s.time} aria-hidden="true">
            {clock(time)} / {clock(duration)}
          </span>
        </div>
      )}
      {(audio.text_mos || audio.text_fr) && (
        <div className={s.texts}>
          {audio.text_mos && (
            <details className={s.text}>
              <summary>Texte en mooré</summary>
              <p lang="mos">{audio.text_mos}</p>
            </details>
          )}
          {audio.text_fr && (
            <details className={s.text}>
              <summary>Texte en français</summary>
              <p lang="fr">{audio.text_fr}</p>
            </details>
          )}
        </div>
      )}
    </section>
  );
}
