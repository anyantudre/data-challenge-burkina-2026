"use client";

// Audio summary of a unit in Mooré: nothing is shown until the generated file exists. The voice is a
// synthetic voice and the Mooré text a machine translation not yet reviewed: both are said next to
// the player. Never autoplays; the Mooré and French texts sit under the player, folded.
import { useEffect, useRef, useState } from "react";
import { mediaUrl, type Source } from "@/lib/api";
import { useT } from "@/lib/i18n";
import type { UnitAudio } from "@/lib/types";
import s from "./audioSummary.module.css";

function clock(t: number): string {
  if (!Number.isFinite(t) || t < 0) return "0:00";
  const m = Math.floor(t / 60);
  const sec = Math.floor(t % 60);
  return `${m}:${String(sec).padStart(2, "0")}`;
}

// A link ending in #<anchor> (the Mooré list of fiches) brings the player into view and puts focus
// on its play button. The panel can mount the player more than once while the page settles, so the
// jump is repeated on each mount until the visitor clicks, taps or presses a key; following such a
// link again (client navigation keeps this module loaded) arms the jump once more.
let anchorDone = false;
if (typeof window !== "undefined") {
  const stop = () => {
    anchorDone = true;
  };
  window.addEventListener("pointerdown", stop, true);
  window.addEventListener("keydown", stop, true);
  window.addEventListener(
    "click",
    (e) => {
      const link = e.target instanceof Element ? e.target.closest("a[href]") : null;
      if (link && /#[\w-]+$/.test(link.getAttribute("href") ?? "")) anchorDone = false;
    },
    true,
  );
}

export default function AudioSummary({
  audio,
  source,
  anchor,
}: {
  audio: UnitAudio | null | undefined;
  source: Source;
  anchor?: string;
}) {
  if (!audio?.url) return null;
  return <Player audio={audio} src={mediaUrl(audio.url, source)} anchor={anchor} />;
}

function Player({ audio, src, anchor }: { audio: UnitAudio; src: string; anchor?: string }) {
  const ref = useRef<HTMLAudioElement>(null);
  const box = useRef<HTMLElement>(null);
  const playBtn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!anchor || anchorDone || window.location.hash !== `#${anchor}`) return;
    // Wait for the panel (or the phone sheet) to lay out and for its own focus on the unit name; while
    // the shell keeps the column inert (navigation overlay settling), focus would be refused: retry.
    let tries = 0;
    let id = 0;
    const jump = () => {
      if (anchorDone || !box.current) return;
      if (box.current.closest("[inert]") && ++tries < 15) {
        id = window.setTimeout(jump, 200);
        return;
      }
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      box.current.scrollIntoView({ block: "start", behavior: reduce ? "auto" : "smooth" });
      playBtn.current?.focus({ preventScroll: true });
    };
    id = window.setTimeout(jump, 250);
    return () => window.clearTimeout(id);
  }, [anchor]);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [failed, setFailed] = useState(false);
  const translated = audio.lang !== "fr";
  const t = useT("common");
  const lang = audio.lang === "mos" || audio.lang === "fr" ? t(`audio.langue_${audio.lang}`) : audio.lang;

  const toggle = () => {
    const el = ref.current;
    if (!el) return;
    if (el.paused) el.play().catch(() => setFailed(true));
    else el.pause();
  };

  return (
    <section ref={box} className={s.audio} aria-label={t("audio.titre", { langue: lang })}>
      <div className={s.head}>
        <h3 className={s.title}>{t("audio.titre", { langue: lang })}</h3>
        {duration > 0 && <span className={s.dur}>{clock(duration)}</span>}
      </div>
      <ul className={s.tags} aria-label={t("audio.nature")}>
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
          {t("audio.erreur")}
        </p>
      ) : (
        <div className={s.row}>
          <button
            ref={playBtn}
            type="button"
            className={s.play}
            onClick={toggle}
            aria-label={playing ? t("audio.pause") : t("audio.lire")}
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
            aria-label={t("audio.position")}
            aria-valuetext={t("audio.temps", { t: clock(time), d: clock(duration) })}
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
              <summary>{t("audio.texte_mos")}</summary>
              <p lang="mos">{audio.text_mos}</p>
            </details>
          )}
          {audio.text_fr && (
            <details className={s.text}>
              <summary>{t("audio.texte_fr")}</summary>
              <p lang="fr">{audio.text_fr}</p>
            </details>
          )}
        </div>
      )}
    </section>
  );
}
