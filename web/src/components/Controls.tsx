"use client";

// Left column settings (direction C): indicator list grouped by theme, with its definition,
// then the four levels as 44 px rows with their official unit counts.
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

/** Themes of the indicator list, matched on the id prefix; anything else lands in "Autres indicateurs". */
const THEMES: { label: string; test: RegExp }[] = [
  { label: "Parcours des élèves", test: /^(abandon|redoublement|taux_achevement|taux_reussite)/ },
  { label: "Accès et scolarisation", test: /^(tba|tbs|ips_|nouveaux_inscrits|effectif|part_filles)/ },
  { label: "Offre scolaire", test: /^(ecoles|eleves_par_maitre)/ },
  { label: "Population et contexte", test: /^(wp_|density|pop_|share_girls|pdi|incidence)/ },
];
const OTHER = "Autres indicateurs";

function groupByTheme(list: Indicator[]): { label: string; items: Indicator[] }[] {
  const groups = new Map<string, Indicator[]>([...THEMES.map((t) => [t.label, []] as [string, Indicator[]]), [OTHER, []]]);
  for (const i of list) {
    const theme = THEMES.find((t) => t.test.test(i.id))?.label ?? OTHER;
    groups.get(theme)!.push(i);
  }
  return [...groups].filter(([, items]) => items.length > 0).map(([label, items]) => ({ label, items }));
}

/** Ends with a full stop; a narrow no-break space keeps « ; » and « : » on the line of the word before. */
function sentence(t: string): string {
  const x = t.trim().replace(/\s+([;:!?])/g, "\u202f$1");
  return /[.!?]$/.test(x) ? x : `${x}.`;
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
  const groups = groupByTheme(levelIndicators);
  const option = (i: Indicator) => (
    <option key={i.id} value={i.id}>
      {i.label}
    </option>
  );

  return (
    <>
      <div className={s.block}>
        <label className={s.label} htmlFor="indicator">
          Indicateur
        </label>
        <div className={s.selectWrap}>
          <select
            id="indicator"
            className={s.select}
            value={indicator?.id ?? ""}
            title={indicator?.label}
            aria-describedby={indicator ? "indicator-def" : undefined}
            disabled={!indicators || levelIndicators.length === 0}
            onChange={(e) => onIndicator(e.target.value)}
          >
            {!indicators && <option value="">Chargement...</option>}
            {indicators && levelIndicators.length === 0 && <option value="">Aucun indicateur à ce niveau</option>}
            {groups.length > 1
              ? groups.map((g) => (
                  <optgroup key={g.label} label={g.label}>
                    {g.items.map(option)}
                  </optgroup>
                ))
              : levelIndicators.map(option)}
          </select>
        </div>
        {swapped && indicator && (
          <p className={s.state} role="status">
            « {swapped.label} » n&apos;existe pas pour les {LEVEL_LABEL_PLURAL[level].toLowerCase()} : indicateur le
            plus proche affiché.
          </p>
        )}
        {indicator && (
          <p id="indicator-def" className={s.def}>
            <span className={s.defLabel}>{sentence(indicator.label)}</span>
            {indicator.description ? ` ${sentence(indicator.description)}` : null}
          </p>
        )}
      </div>

      <fieldset className={s.block}>
        <legend className={s.label}>Niveau</legend>
        <div className={s.levels}>
          {levelOptions.map((l) => (
            <label key={l} className={s.level}>
              <input type="radio" name="level" value={l} checked={level === l} onChange={() => onLevel(l)} />
              <span className={s.levelName}>{LEVEL_OPTION_LABEL[l]}</span>
              <span className={s.count}>{LEVEL_COUNT[l]}</span>
            </label>
          ))}
        </div>
        {level === "region13" && (
          <p className={s.def}>
            Découpage en vigueur avant la réforme de 2025, celui du fichier statistique officiel de la DGESS.
          </p>
        )}
        {region13Available === false && (
          <p className={s.state} role="status">
            {level13Unavailable
              ? "Les régions d'avant 2025 ne sont pas encore servies par l'API : affichage des régions 2025."
              : "Les régions d'avant 2025 (13) ne sont pas encore servies par l'API."}
          </p>
        )}
        {indicators && !indicator && (
          <p className={s.state}>Aucun indicateur n&apos;est disponible à ce niveau : contours seuls.</p>
        )}
      </fieldset>
    </>
  );
}
