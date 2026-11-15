"use client";

// Left column settings: indicator (with definition) and the four levels.
// Contract owned by Atlas.tsx; styling in controls.module.css.
import { LEVEL_COUNT, LEVEL_LABEL_PLURAL, LEVEL_OPTION_LABEL } from "@/lib/format";
import type { Indicator, Level } from "@/lib/types";
import s from "./controls.module.css";

export interface ControlsProps {
  /** null while loading. */
  indicators: Indicator[] | null;
  /** Indicators available at the current level. */
  levelIndicators: Indicator[];
  indicator: Indicator | null;
  /** Indicator the URL asked for when it does not exist at this level (closest one shown). */
  swapped: Indicator | null;
  level: Level;
  levelOptions: Level[];
  /** false when the API does not serve the 13 former regions. */
  region13Available: boolean | null;
  level13Unavailable: boolean;
  onIndicator: (id: string) => void;
  onLevel: (level: Level) => void;
}

export default function Controls({
  indicators,
  levelIndicators,
  indicator,
  swapped,
  level,
  levelOptions,
  region13Available,
  level13Unavailable,
  onIndicator,
  onLevel,
}: ControlsProps) {
  return (
    <>
      <div className={s.block}>
        <label className={s.label} htmlFor="indicator">
          Indicateur
        </label>
        <select
          id="indicator"
          className={s.select}
          value={indicator?.id ?? ""}
          disabled={!indicators || levelIndicators.length === 0}
          onChange={(e) => onIndicator(e.target.value)}
        >
          {!indicators && <option value="">Chargement…</option>}
          {indicators && levelIndicators.length === 0 && <option value="">Aucun indicateur à ce niveau</option>}
          {levelIndicators.map((i) => (
            <option key={i.id} value={i.id}>
              {i.label}
            </option>
          ))}
        </select>
        {swapped && indicator && (
          <p className={s.note} role="status">
            « {swapped.label} » n&apos;existe pas pour les {LEVEL_LABEL_PLURAL[level].toLowerCase()} : indicateur le
            plus proche affiché.
          </p>
        )}
        {indicator?.description && <p className={s.note}>{indicator.description}</p>}
      </div>

      <fieldset className={s.block}>
        <legend className={s.label}>Niveau</legend>
        <div className={s.levels}>
          {levelOptions.map((l) => (
            <label key={l} className={s.level}>
              <input type="radio" name="level" value={l} checked={level === l} onChange={() => onLevel(l)} />
              <span>
                {LEVEL_OPTION_LABEL[l]}
                <span className={s.count}>{LEVEL_COUNT[l]}</span>
              </span>
            </label>
          ))}
        </div>
        {level === "region13" && (
          <p className={s.note}>
            Découpage en vigueur avant la réforme de 2025, celui du fichier statistique officiel de la DGESS.
          </p>
        )}
        {region13Available === false && (
          <p className={s.note}>
            {level13Unavailable
              ? "Les régions d'avant 2025 ne sont pas encore servies par l'API : affichage des régions 2025."
              : "Les régions d'avant 2025 (13) ne sont pas encore servies par l'API."}
          </p>
        )}
        {indicators && !indicator && (
          <p className={s.note}>Aucun indicateur n&apos;est disponible à ce niveau : contours seuls.</p>
        )}
      </fieldset>
    </>
  );
}
