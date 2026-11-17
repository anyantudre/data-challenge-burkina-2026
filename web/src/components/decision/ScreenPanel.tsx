"use client";
// Multi-criteria filter over the 47 provinces (left pane, Décider > Filtrer). Reads the active
// filter from mapBus and writes it back with set_filter: the map, the URL (filtre=) and the
// assistant share the same state. Two preset queries (vigilance, priorité) always carry
// "à vérifier sur le terrain". The rules are those of lib/screen.ts (shared with screen_units).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { cleanFilter, mapBus, useMapState, type MapBus } from "@/lib/mapBus";
import type { Critere, FilterPreset, FilterSpec } from "@/lib/agentTypes";
import { numberFormat, schoolYear } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { coverage, type Coverage, type ScreenTable } from "@/lib/screen";
import { useProvinceTable, useScreen, yearLabel, type ProvinceTableData } from "@/lib/useProvinceTable";
import { Icon } from "@/components/shell/icons";
import { buttonClass } from "@/components/ui/Button";
import AllPupilsNote, { useShownView } from "./AllPupilsNote";
import s from "./decision.module.css";

export interface CriterionDef {
  id: string;
  /** "forecast": the criterion reads the forecast year (closed schools then read the year before). */
  annee: "forecast" | null;
  op: ">=" | "<=";
  step: number;
  /** Starting threshold; absent: median of the province values, rounded to the step. */
  defaut?: number;
}

/** Criteria offered by the form, in display order. */
export const CRITERIA: CriterionDef[] = [
  { id: "abandon_primaire", annee: "forecast", op: ">=", step: 0.5, defaut: 10 },
  { id: "abandon_primaire_filles", annee: "forecast", op: ">=", step: 0.5, defaut: 10 },
  { id: "abandon_primaire_garcons", annee: "forecast", op: ">=", step: 0.5, defaut: 10 },
  { id: "redoublement_primaire", annee: null, op: ">=", step: 0.5 },
  { id: "taux_achevement_primaire", annee: null, op: "<=", step: 1 },
  { id: "eleves_par_maitre_primaire", annee: null, op: ">=", step: 1 },
  { id: "incidence_pauvrete", annee: null, op: ">=", step: 1 },
  { id: "pdi_total", annee: null, op: ">=", step: 500 },
  { id: "ecoles_fermees_primaire_province", annee: "forecast", op: ">=", step: 1, defaut: 1 },
];

const nf0 = numberFormat({ maximumFractionDigits: 0 });
const nf1 = numberFormat({ maximumFractionDigits: 1 });
const DEBOUNCE_MS = 300;

export interface ScreenPanelProps {
  /** Bus to read and write (tests); default: the page bus. */
  bus?: MapBus;
  /** Hide the title when the host already shows one. */
  hideTitle?: boolean;
}

function roundTo(v: number, step: number, dir: "down" | "up" | "near" = "near"): number {
  const f = dir === "down" ? Math.floor : dir === "up" ? Math.ceil : Math.round;
  const r = f(v / step) * step;
  return Number(r.toFixed(4));
}

function medianOf(table: ScreenTable, d: ProvinceTableData, c: Pick<Critere, "indicateur" | "annee">): number | null {
  const xs: number[] = [];
  for (const p of d.pcodes) {
    const cov = coverage(table, c, [p]);
    if (cov.min != null) xs.push(cov.min);
  }
  if (!xs.length) return null;
  xs.sort((a, b) => a - b);
  const m = Math.floor(xs.length / 2);
  return xs.length % 2 ? xs[m] : (xs[m - 1] + xs[m]) / 2;
}

function parseNumber(s: string): number | null {
  const v = Number(s.replace(/\s|\u00a0/g, "").replace(",", "."));
  return s.trim() !== "" && Number.isFinite(v) ? v : null;
}

const fmtValue = (v: number) => (Math.abs(v) >= 1000 ? nf0.format(v) : nf1.format(v));

/** A population said in running text: to the thousand above 10 000 (the exact value stays in the title). */
const roughCount = (v: number) => nf0.format(v >= 10_000 ? Math.round(v / 1000) * 1000 : v);

/** Numeric field that keeps the typed text while focused (a trailing comma, an empty field). */
function NumberField(props: { id: string; value: number; disabled: boolean; label: string; onValue: (v: number) => void }) {
  const [text, setText] = useState<string | null>(null);
  return (
    <input
      id={props.id}
      className={s.number}
      type="text"
      inputMode="decimal"
      value={text ?? fmtValue(props.value)}
      disabled={props.disabled}
      aria-label={props.label}
      onChange={(e) => {
        setText(e.target.value);
        const v = parseNumber(e.target.value);
        if (v !== null) props.onValue(v);
      }}
      onBlur={() => setText(null)}
    />
  );
}

export default function ScreenPanel({ bus = mapBus, hideTitle }: ScreenPanelProps) {
  const t = useT("decision");
  const tc = useT("common");
  const state = useMapState(bus);
  const filter = state.filter;
  const extra = useMemo(
    () => (filter?.criteres ?? []).map((c) => c.indicateur).filter((id) => !CRITERIA.some((d) => d.id === id)),
    [filter],
  );
  const table = useProvinceTable(extra);
  const result = useScreen(table, filter);
  const data = table.status === "ready" ? table.data : null;
  const shown = useShownView();

  // thresholds being typed or dragged, sent to the bus after a short pause
  const [draft, setDraft] = useState<Record<string, number>>({});
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);

  const emit = useCallback(
    (next: FilterSpec | null) => {
      const clean = next ? cleanFilter(next) : null;
      bus.apply({ type: "set_filter", filtre: clean });
      // The filter works on the 47 provinces: a map in regions (or communes) moves to the provinces of
      // the forecast year. Level and year go together (a level alone sets the year back).
      if (clean && shown.level && shown.level !== "province" && data)
        bus.apply({ type: "set_view", level: "province", year: data.forecastYear });
    },
    [bus, shown.level, data],
  );

  const current = (): FilterSpec => {
    const f = bus.getSnapshot().filter;
    return { criteres: [...(f?.criteres ?? [])], preset: f?.preset ?? null };
  };

  const togglePreset = (p: FilterPreset) => {
    const f = current();
    f.preset = f.preset === p ? null : p;
    emit(f);
  };

  const defs = useMemo(() => {
    const known = [...CRITERIA];
    for (const id of extra) known.push({ id, annee: null, op: ">=", step: 1 });
    return known;
  }, [extra]);

  const yearOf = (d: CriterionDef) => (d.annee === "forecast" && data ? data.forecastYear : null);

  const defaultThreshold = (d: CriterionDef): number => {
    if (d.defaut != null) return d.defaut;
    if (!data) return 0;
    const m = medianOf(data.table, data, { indicateur: d.id, annee: yearOf(d) });
    return m == null ? 0 : roundTo(m, d.step);
  };

  const toggleCriterion = (d: CriterionDef) => {
    const f = current();
    const i = f.criteres.findIndex((c) => c.indicateur === d.id);
    if (i >= 0) f.criteres.splice(i, 1);
    else f.criteres.push({ indicateur: d.id, op: d.op, seuil: draft[d.id] ?? defaultThreshold(d), annee: yearOf(d) });
    emit(f);
  };

  const flipOp = (id: string) => {
    const f = current();
    f.criteres = f.criteres.map((c) => (c.indicateur === id ? { ...c, op: c.op === ">=" ? "<=" : ">=" } : c));
    emit(f);
  };

  const setThreshold = (id: string, v: number) => {
    setDraft((d) => ({ ...d, [id]: v }));
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const f = current();
      if (f.criteres.some((c) => c.indicateur === id)) {
        f.criteres = f.criteres.map((c) => (c.indicateur === id ? { ...c, seuil: v } : c));
        emit(f);
      }
      setDraft((d) => {
        const { [id]: _drop, ...rest } = d;
        void _drop;
        return rest;
      });
    }, DEBOUNCE_MS);
  };

  const name = (p: string) => data?.byPcode[p]?.name ?? p;
  const critLabel = (id: string) => {
    const k = `critere.${id}`;
    const v = t(k);
    return v === k ? (data?.indicators[id]?.label ?? id) : v;
  };

  const coverageText = (d: CriterionDef, cov: Coverage | null): string => {
    if (!cov || !data) return "";
    if (!cov.n) return t("filtre.couverture_aucune");
    let annees: string;
    if (d.id.startsWith("abandon_primaire") && d.annee === "forecast") annees = t("critere.prevision", { annee: schoolYear(data.forecastYear) });
    else if (cov.years.length === 1) annees = t("filtre.valeur", { annee: yearLabel(d.id, cov.years[0]) });
    else
      annees = t("filtre.valeurs", {
        debut: yearLabel(d.id, cov.years[0]),
        fin: yearLabel(d.id, cov.years[cov.years.length - 1]),
      });
    if (d.id.startsWith("ecoles_fermees") && d.annee === "forecast") annees += `, ${t("filtre.annee_precedente")}`;
    return t("filtre.couverture", { n: cov.n, total: cov.total, annees });
  };

  const fy = data?.forecastYear;
  const preset = filter?.preset ?? null;
  const retenues = useMemo(
    () => (result ? [...result.retenues].sort((a, b) => name(a).localeCompare(name(b), "fr")) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [result, data],
  );

  return (
    <section className={s.panel} aria-labelledby={hideTitle ? undefined : "screen-title"} aria-label={hideTitle ? t("filtre.titre") : undefined}>
      {!hideTitle && (
        <div>
          <h2 id="screen-title" className={s.title}>
            {t("filtre.titre")}
          </h2>
          <p className={`${s.lead} ${s.small}`}>{t("filtre.intro")}</p>
        </div>
      )}

      <AllPupilsNote />

      <div className={s.section}>
        <h3 className={s.sectionTitle}>{t("filtre.presets")}</h3>
        <div className={s.presets}>
          {(["vigilance", "priorite"] as const).map((p) => (
            <button
              key={p}
              type="button"
              className={s.preset}
              aria-pressed={preset === p}
              onClick={() => togglePreset(p)}
              disabled={!data}
            >
              <span className={s.presetName}>{t(`filtre.${p}`)}</span>
              <span className={s.presetRule}>
                {fy != null &&
                  t(`filtre.${p}_regle`, {
                    annee: schoolYear(fy),
                    debut: schoolYear(fy - 3),
                    fin: schoolYear(fy - 1),
                  })}
              </span>
            </button>
          ))}
        </div>
        <p className={s.verify}>
          <Icon name="methode.limites" size="sm" className={s.verifyIcon} />
          <span>{t("filtre.a_verifier")}</span>
        </p>
      </div>

      <div className={s.counter} role="status" aria-live="polite">
        {result ? (
          <>
            <p className={s.counterMain}>
              <span className={s.big}>{nf0.format(result.retenues.length)}</span>{" "}
              <span>
                {t("filtre.compteur_mot", { count: result.retenues.length })},{" "}
                <span title={nf0.format(result.enfants5_14)}>{t("filtre.enfants", { n: roughCount(result.enfants5_14) })}</span>
              </span>
            </p>
            <p className={s.counterSub}>
              {t("filtre.detail", { exclues: result.exclues.length, nonEval: result.nonEvaluables.length })}
            </p>
          </>
        ) : (
          <p className={s.counterSub}>
            {table.status === "loading" ? tc("etat.chargement") : table.status === "error" ? tc("etat.erreur") : t("filtre.aucun")}
          </p>
        )}
      </div>

      <div className={s.section}>
        <h3 className={s.sectionTitle}>{t("filtre.criteres")}</h3>
        {preset && fy != null && (
          <div className={s.presetActive}>
            <p className={s.small}>
              <strong>{t("filtre.preset_actif")}</strong>&nbsp;:{" "}
              <span className={s.ruleChip}>
                {t(`filtre.${preset}_regle`, { annee: schoolYear(fy), debut: schoolYear(fy - 3), fin: schoolYear(fy - 1) })}
              </span>
            </p>
            <button type="button" className={buttonClass({ variant: "ghost", size: "sm" })} onClick={() => togglePreset(preset)}>
              {t("filtre.modifier_criteres")}
            </button>
          </div>
        )}
        <ul className={s.criteria}>
          {defs.map((d) => {
            const active = filter?.criteres.find((c) => c.indicateur === d.id) ?? null;
            const annee = active ? (active.annee ?? null) : yearOf(d);
            const cov = data ? coverage(data.table, { indicateur: d.id, annee }, data.pcodes) : null;
            const lo = cov?.min != null ? roundTo(cov.min, d.step, "down") : 0;
            const hiRaw = cov?.max != null ? roundTo(cov.max, d.step, "up") : 100;
            const value = draft[d.id] ?? active?.seuil ?? (data ? defaultThreshold(d) : 0);
            const min = Math.min(lo, value);
            const max = Math.max(hiRaw, value, min + d.step);
            const op = active?.op ?? d.op;
            const opText = op === ">=" ? t("filtre.au_moins") : t("filtre.au_plus");
            const label = critLabel(d.id);
            const inputId = `crit-${d.id}`;
            const low = cov != null && cov.total > 0 && cov.n / cov.total < 0.8;
            return (
              <li key={d.id} className={s.criterion}>
                <div className={s.criterionHead}>
                  <label className={s.check}>
                    <input type="checkbox" checked={!!active} onChange={() => toggleCriterion(d)} disabled={!data} />
                    <span className={s.checkText}>{label}</span>
                  </label>
                  <button
                    type="button"
                    className={s.opButton}
                    onClick={() => flipOp(d.id)}
                    disabled={!active}
                    aria-label={t("filtre.inverser", { sens: opText })}
                  >
                    {opText}
                  </button>
                </div>
                <div className={s.thresholdRow}>
                  <input
                    className={s.range}
                    type="range"
                    min={min}
                    max={max}
                    step={d.step}
                    value={value}
                    disabled={!active}
                    aria-label={t("filtre.seuil", { nom: label })}
                    aria-valuetext={`${opText} ${fmtValue(value)}`}
                    onChange={(e) => setThreshold(d.id, Number(e.target.value))}
                  />
                  <NumberField
                    id={inputId}
                    value={value}
                    disabled={!active}
                    label={t("filtre.seuil", { nom: label })}
                    onValue={(v) => setThreshold(d.id, v)}
                  />
                </div>
                <p className={`${s.coverage} ${low ? s.coverageLow : ""}`}>{coverageText(d, cov)}</p>
              </li>
            );
          })}
        </ul>
      </div>

      {result && data && (
        <>
          <div className={s.section}>
            <h3 className={s.sectionTitle}>
              {t("filtre.retenues")} ({result.retenues.length})
            </h3>
            {retenues.length > 0 && (
              <ul className={s.units}>
                {retenues.map((p) => (
                  <li key={p}>
                    <button
                      type="button"
                      className={s.unitChip}
                      data-hover={state.hover === p}
                      title={t("commun.selectionner", { nom: name(p) })}
                      onClick={() => bus.apply({ type: "select_unit", pcode: p })}
                      onMouseEnter={() => bus.setHover(p)}
                      onMouseLeave={() => bus.setHover(null)}
                      onFocus={() => bus.setHover(p)}
                      onBlur={() => bus.setHover(null)}
                    >
                      {name(p)}
                      {data.table[p]?.abandon_primaire?.[String(data.forecastYear)]?.est && (
                        <span className="badge-estime" title={t("filtre.estimee")}>
                          {tc("mention.estimee")}
                        </span>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {result.nonEvaluables.length > 0 && (
            <details className={s.details}>
              <summary>
                {t("filtre.non_evaluables")} ({result.nonEvaluables.length})
              </summary>
              <ul className={s.unitRows}>
                {result.nonEvaluables.map((n) => (
                  <li key={n.pcode}>
                    <button
                      type="button"
                      className={s.unitRow}
                      data-hover={state.hover === n.pcode}
                      onClick={() => bus.apply({ type: "select_unit", pcode: n.pcode })}
                      onMouseEnter={() => bus.setHover(n.pcode)}
                      onMouseLeave={() => bus.setHover(null)}
                    >
                      <span className={s.unitRowMain}>
                        {name(n.pcode)}
                        <span className={s.unitRowSub}>
                          {t("filtre.manque", { criteres: n.criteresManquants.map(critLabel).join(", ") })}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </details>
          )}

          <div className={s.actions}>
            <button
              type="button"
              className={buttonClass({ variant: "primary", size: "sm" })}
              disabled={!result.retenues.length}
              onClick={() =>
                bus.apply({
                  type: "highlight",
                  pcodes: result.retenues,
                  mode: "replace",
                  label: t("filtre.surligner_label", { n: result.retenues.length }),
                })
              }
            >
              <Icon name="carte" size="sm" />
              {t("filtre.surligner")}
            </button>
            {result.retenues.length > 0 && (
              // The kept provinces as the A4 list of /rapport (same values, intervals and mentions).
              <a className={buttonClass({ size: "sm" })} href={`/rapport?liste=${result.retenues.join(",")}`} target="_blank" rel="noopener">
                <Icon name="print" size="sm" />
                {t("filtre.imprimer")}
              </a>
            )}
            <button type="button" className={buttonClass({ variant: "ghost", size: "sm" })} onClick={() => emit(null)}>
              {t("filtre.effacer")}
            </button>
          </div>
          {data.source === "demo" && <p className={`${s.small} ${s.muted}`}>{t("commun.demo")}</p>}
        </>
      )}
    </section>
  );
}
