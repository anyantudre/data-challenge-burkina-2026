"use client";

// Left column settings: indicator list grouped by theme, with its definition, then the four
// levels as 44 px rows with their official unit counts. An indicator that is not published at
// the chosen level is never swapped silently: the reader sees a message and picks another one.
// Compact variant for a settings bar: the same fields as items of the parent's flex row (indicator,
// definition in a popover, level as a list with its counts, messages on a line of their own).
// Contract owned by Atlas.tsx; styling in controls.module.css.
import { LEVEL_COUNT } from "@/lib/format";
import { useT } from "@/lib/i18n";
import type { Indicator, Level } from "@/lib/types";
import s from "./controls.module.css";

export interface ControlsProps {
  /** null while loading. */
  indicators: Indicator[] | null;
  /** Indicators available at the current level. */
  levelIndicators: Indicator[];
  /** Indicator shown, null when the requested one is not published at this level. */
  indicator: Indicator | null;
  /** Indicator the URL asked for when it is not published at this level. */
  unpublished: Indicator | null;
  /** Closest indicator published at this level, offered as an explicit choice. */
  suggestion: Indicator | null;
  level: Level;
  levelOptions: Level[];
  /** false when the API does not serve the 13 former regions. */
  region13Available: boolean | null;
  level13Unavailable: boolean;
  onIndicator: (id: string) => void;
  onLevel: (level: Level) => void;
  /** Items of a settings bar: labels hidden, level as a list, definition in a popover. */
  compact?: boolean;
}

/** Themes of the indicator list, matched on the id prefix; anything else lands in "autres". */
const THEMES: { key: string; test: RegExp }[] = [
  { key: "parcours", test: /^(abandon|redoublement|taux_achevement|taux_reussite)/ },
  { key: "acces", test: /^(tba|tbs|ips_|nouveaux_inscrits|effectif|part_filles)/ },
  { key: "offre", test: /^(ecoles|eleves_par_maitre)/ },
  { key: "contexte", test: /^(wp_|density|pop_|share_girls|pdi|incidence)/ },
];
const OTHER = "autres";

function groupByTheme(list: Indicator[]): { key: string; items: Indicator[] }[] {
  const groups = new Map<string, Indicator[]>([...THEMES.map((t) => [t.key, []] as [string, Indicator[]]), [OTHER, []]]);
  for (const i of list) {
    const theme = THEMES.find((t) => t.test.test(i.id))?.key ?? OTHER;
    groups.get(theme)!.push(i);
  }
  return [...groups].filter(([, items]) => items.length > 0).map(([key, items]) => ({ key, items }));
}

/** Ends with a full stop; a no-break space keeps « ; » and « : » on the line of the word before. */
function sentence(t: string): string {
  const x = t.trim().replace(/\s+([;:!?])/g, "\u00a0$1");
  return /[.!?]$/.test(x) ? x : `${x}.`;
}

const SHORT_LABELS = new Set(["abandon_primaire", "abandon_primaire_filles", "abandon_primaire_garcons"]);

export default function Controls({
  indicators,
  levelIndicators,
  indicator,
  unpublished,
  suggestion,
  level,
  levelOptions,
  region13Available,
  level13Unavailable,
  onIndicator,
  onLevel,
  compact = false,
}: ControlsProps) {
  const t = useT("atlas");
  // One source per measure: a WorldPop variant is left out where the same measure exists from
  // another source at this level (it stays alone at the commune level, and stays listed while shown).
  const ids = new Set(levelIndicators.map((i) => i.id));
  const offered = levelIndicators.filter((i) => !(i.id.startsWith("wp_") && ids.has(i.id.slice(3)) && i.id !== indicator?.id));
  const groups = groupByTheme(offered);
  // Short labels where the full one is cut before what tells the variants apart (girls, boys).
  const shortLabel = (i: Indicator) => (SHORT_LABELS.has(i.id) ? t(`indicateur.court.${i.id}`) : i.label);
  const option = (i: Indicator) => (
    <option key={i.id} value={i.id}>
      {shortLabel(i)}
    </option>
  );
  const levelsWord = t(`niveaux.${level}`).toLowerCase();

  const indicatorSelect = (
    <select
      id="indicator"
      className={s.select}
      value={indicator?.id ?? ""}
      title={indicator?.label}
      aria-describedby={indicator?.description ? "indicator-def" : unpublished ? "indicator-state" : undefined}
      disabled={!indicators || levelIndicators.length === 0}
      onChange={(e) => e.target.value && onIndicator(e.target.value)}
    >
      {!indicators && <option value="">{t("reglages.chargement")}</option>}
      {indicators && levelIndicators.length === 0 && <option value="">{t("reglages.aucun_indicateur")}</option>}
      {unpublished && <option value="">{t("reglages.choisir")}</option>}
      {groups.length > 1
        ? groups.map((g) => (
            <optgroup key={g.key} label={t(`theme.${g.key}`)}>
              {g.items.map(option)}
            </optgroup>
          ))
        : offered.map(option)}
    </select>
  );
  const unpublishedNote = unpublished && (
    <div id="indicator-state" className={s.state} role="status">
      <p>{t("indicateur.non_publie", { indicateur: unpublished.label, niveau: levelsWord })}</p>
      {suggestion && (
        <button type="button" className={s.choice} onClick={() => onIndicator(suggestion.id)}>
          {t("indicateur.afficher", { indicateur: suggestion.label })}
        </button>
      )}
    </div>
  );
  const definition = indicator?.description ? (
    <details className={s.defBox}>
      <summary>{t("reglages.definition")}</summary>
      <p id="indicator-def" className={s.def}>
        {sentence(indicator.description)}
      </p>
    </details>
  ) : null;
  const levelNotes = (
    <>
      {level === "region13" && <p className={s.def}>{t("reglages.region13_def")}</p>}
      {region13Available === false && (
        <p className={s.state} role="status">
          {level13Unavailable ? t("reglages.region13_absent_bascule") : t("reglages.region13_absent")}
        </p>
      )}
      {indicators && levelIndicators.length === 0 && <p className={s.state}>{t("reglages.contours_seuls")}</p>}
    </>
  );

  if (compact) {
    return (
      <>
        <label className="visually-hidden" htmlFor="indicator">
          {t("reglages.indicateur")}
        </label>
        <div className={`${s.selectWrap} ${s.barIndicator}`}>{indicatorSelect}</div>
        {definition ? <div className={s.barDef}>{definition}</div> : null}
        <label className="visually-hidden" htmlFor="indicator-level">
          {t("reglages.niveau")}
        </label>
        <div className={`${s.selectWrap} ${s.barLevel}`}>
          <select
            id="indicator-level"
            className={s.select}
            value={level}
            onChange={(e) => onLevel(e.target.value as Level)}
          >
            {levelOptions.map((l) => (
              <option key={l} value={l}>
                {t(`niveau_option.${l}`)} ({LEVEL_COUNT[l]})
              </option>
            ))}
          </select>
        </div>
        <div className={s.barNotes}>
          {unpublishedNote}
          {levelNotes}
        </div>
      </>
    );
  }

  return (
    <>
      <div className={s.block}>
        <label className={s.label} htmlFor="indicator">
          {t("reglages.indicateur")}
        </label>
        <div className={s.selectWrap}>{indicatorSelect}</div>
        {unpublishedNote}
        {definition}
      </div>

      <fieldset className={s.block}>
        <legend className={s.label}>{t("reglages.niveau")}</legend>
        <div className={s.levels}>
          {levelOptions.map((l) => (
            <label key={l} className={s.level}>
              <input type="radio" name="level" value={l} checked={level === l} onChange={() => onLevel(l)} />
              <span className={s.levelName}>{t(`niveau_option.${l}`)}</span>
              <span className={s.count}>{LEVEL_COUNT[l]}</span>
            </label>
          ))}
        </div>
        {levelNotes}
      </fieldset>
    </>
  );
}
