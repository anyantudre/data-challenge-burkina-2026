import { mediaUrl, type Source } from "@/lib/api";
import type { UnitAudio } from "@/lib/types";
import s from "./atlas.module.css";

const LANG_LABEL: Record<string, string> = { mos: "mooré", fr: "français" };

/** HTML5 player for the unit's audio summary, with the French and Mooré texts under it. */
export default function AudioSummary({ audio, source }: { audio: UnitAudio; source: Source }) {
  const lang = LANG_LABEL[audio.lang] ?? audio.lang;
  return (
    <figure className={s.audio}>
      <figcaption className={s.audioCaption}>Résumé audio ({lang})</figcaption>
      <audio className={s.audioPlayer} controls preload="none" src={mediaUrl(audio.url, source)}>
        Votre navigateur ne lit pas l&apos;audio HTML5.
      </audio>
      {(audio.text_fr || audio.text_mos) && (
        <dl className={s.audioText}>
          {audio.text_fr && (
            <>
              <dt>Français</dt>
              <dd lang="fr">{audio.text_fr}</dd>
            </>
          )}
          {audio.text_mos && (
            <>
              <dt>Mooré</dt>
              <dd lang="mos">{audio.text_mos}</dd>
            </>
          )}
        </dl>
      )}
    </figure>
  );
}
