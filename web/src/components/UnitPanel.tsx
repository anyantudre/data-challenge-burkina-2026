"use client";

// Unit panel in the right column (direction B), bottom sheet under 1024 px (handled by the shell).
// Contract owned by Atlas.tsx. Loads /units/{pcode}: observed figures, model slots, audio, curve, table.
import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from "react";
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import Link from "next/link";
import { api, ApiError, type Source } from "@/lib/api";
import { RISK_LABELS, riskIndexOf, riskOfRow, round1 } from "@/lib/classify";
import { fmt, fmt1, fmtDelta, LEVEL_LABEL, numberFormat, ordinal, schoolYear } from "@/lib/format";
import { useLang, useT } from "@/lib/i18n";
import { mapBus, useMapState } from "@/lib/mapBus";
import { genderOf } from "@/lib/indicators";
import { chartScale } from "@/lib/series";
import type { Indicator, Kind, Level, SeriesPoint, UnitCard } from "@/lib/types";
import AudioSummary from "./AudioSummary";
import { RiskScale } from "./ForecastSlot";
import s from "./unitPanel.module.css";

/** Forecast of the indicator shown, for the selected unit (null: indicator not forecast at this level). */
export interface ForecastInfo {
  /** Forecast school year (2024 = 2024/25). */
  year: number;
  /** Forecast rank among the ranked units of the level, when the unit is ranked. */
  rank: { rank: number; n: number; tie: boolean } | null;
  /** Probable rank interval (80 %), when the uncertainty tool provides it. */
  range: { lo: number; hi: number } | null;
  /** Reliability of the model (GET /model); null when /model does not answer (the line is hidden). */
  reliability?: Reliability | null;
}

/** Reliability figures read in GET /model, never written in the code. */
export interface Reliability {
  /** Nominal level of the interval (0.8). */
  niveau: number;
  /** Share of the 10 most affected provinces of the test year found by the model (0.7). */
  rappel: number;
  /** Test year (2023 = 2023/24). */
  anneeTest: number;
  /** Measured coverage of the interval on the test year (41 provinces out of 45). */
  couverture: { k: number; n: number } | null;
}

/** A province of a region, with the rate of the view shown (region panel). */
export interface ProvinceItem {
  pcode: string;
  name: string;
  value: number | null;
  kind: Kind | null;
  estimated: boolean;
  instable: boolean;
  /** Value with a note: listed last, never read as low. */
  flagged: boolean;
  /** Risk class index (dropout rates), -1 otherwise. */
  risk: number;
}

export interface UnitPanelProps {
  pcode: string;
  indicator: Indicator | null;
  /** Level shown by the atlas. */
  level: Level;
  year: number | null;
  /** Back to the ranking (closes the panel, keeps the column open). */
  onBack: () => void;
  onSource: (src: Source) => void;
  /** Observed rank of this unit for the last observed year shown (also in the forecast view). */
  observedRank: { rank: number; n: number; tie: boolean; year: number | null } | null;
  /** Forecast section, only for the dropout rates outside the communes; null hides it. */
  forecast: ForecastInfo | null;
  /** Region panel: its provinces with the rate of the view shown (null: not shown). */
  provinces?: ProvinceItem[] | null;
  /** Opens a province of the region (the map moves to the provinces). */
  onProvince?: (pcode: string) => void;
  /** The atlas shows the forecast year: the forecast block comes first. */
  isForecastView?: boolean;
}

type State =
  | { status: "loading" }
  | { status: "error"; message: string; notFound: boolean }
  | { status: "ok"; card: UnitCard; source: Source };

/** Context figures of the panel (same sources as the printable fiche), first id found wins. */
const CONTEXT_ROWS: { key: string; ids: string[]; pct?: boolean }[] = [
  { key: "ecoles", ids: ["ecoles_fermees_primaire_province", "ecoles_fermees_primaire"] },
  { key: "pdi", ids: ["pdi_total"] },
  { key: "achevement", ids: ["taux_achevement_primaire"], pct: true },
];
const nf0 = numberFormat({ maximumFractionDigits: 0 });

const ACCENT = "#2c5a85";
const INK = "#16191d";
const MUTED = "#5d646c";
const RULE = "#d6d9dd";
const RULE_STRONG = "#9aa1a8";

/** "1er" / "12e" with the suffix raised. */
function Ordinal({ n }: { n: number }) {
  const o = ordinal(n);
  return (
    <>
      {n}
      <sup>{o.slice(String(n).length)}</sup>
    </>
  );
}

export default function UnitPanel({
  pcode,
  indicator,
  level,
  year,
  onBack,
  onSource,
  observedRank,
  forecast,
  provinces = null,
  onProvince,
  isForecastView = false,
}: UnitPanelProps) {
  const [state, setState] = useState<State>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const titleRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    setState({ status: "loading" });
    api
      .unit(pcode, ctrl.signal)
      .then((r) => {
        onSource(r.source);
        setState({ status: "ok", card: r.data, source: r.source });
      })
      .catch((err: unknown) => {
        if (ctrl.signal.aborted) return;
        const notFound = err instanceof ApiError && err.status === 404;
        setState({ status: "error", notFound, message: err instanceof Error ? err.message : String(err) });
      });
    return () => ctrl.abort();
  }, [pcode, onSource, attempt]);

  // Once loaded, move focus to the unit's name (keyboard and screen reader users land in the panel).
  const loaded = state.status === "ok";
  useEffect(() => {
    if (loaded) titleRef.current?.focus({ preventScroll: true });
  }, [loaded]);

  if (state.status === "loading") {
    return (
      <div className={s.panel} aria-busy="true">
        <p className={s.status} role="status">
          Chargement de l&apos;unité {pcode}...
        </p>
      </div>
    );
  }

  if (state.status === "error") {
    return (
      <div className={s.panel}>
        <div className={s.errorBox} role="alert">
          <h2 className={s.errorTitle}>{state.notFound ? "Unité introuvable" : "Chargement impossible"}</h2>
          <p>
            {state.notFound
              ? `Aucune unité ne porte le code ${pcode}.`
              : "Les données de cette unité n'ont pas pu être chargées. Vérifiez la connexion puis réessayez."}
          </p>
          <div className={s.errorActions}>
            {!state.notFound && (
              <button type="button" className={s.button} onClick={() => setAttempt((a) => a + 1)}>
                Réessayer
              </button>
            )}
            <button type="button" className={s.linkButton} onClick={onBack}>
              Retour au classement
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <Loaded
      card={state.card}
      source={state.source}
      indicator={indicator}
      level={level}
      year={year}
      observedRank={observedRank}
      forecast={forecast}
      titleRef={titleRef}
      provinces={provinces}
      onProvince={onProvince}
      isForecastView={isForecastView}
    />
  );
}

function Loaded({
  card,
  source,
  indicator,
  level,
  year,
  observedRank,
  forecast,
  titleRef,
  provinces,
  onProvince,
  isForecastView,
}: {
  card: UnitCard;
  source: Source;
  indicator: Indicator | null;
  level: Level;
  year: number | null;
  observedRank: UnitPanelProps["observedRank"];
  forecast: ForecastInfo | null;
  titleRef: RefObject<HTMLHeadingElement | null>;
  provinces: ProvinceItem[] | null;
  onProvince?: (pcode: string) => void;
  isForecastView: boolean;
}) {
  const t = useT("atlas");
  const { basket } = useMapState();
  const { lang } = useLang();
  const inBasket = basket.includes(card.pcode);
  const tc = useT("common");
  const unit = indicator?.unit ?? "";
  const series = [...((indicator && card.series[indicator.id]) || [])].sort((a, b) => a.year - b.year);
  const observed = series.filter((p) => p.kind === "observed" && p.value != null);
  const forecasts = series.filter((p) => p.kind === "forecast");

  // Observed year shown: the atlas year when this unit has it, else the last observed year before it.
  const ref =
    observed.find((p) => p.year === year) ??
    [...observed].reverse().find((p) => year == null || p.year <= year) ??
    observed[observed.length - 1] ??
    null;
  const prev = ref ? observed.find((p) => p.year === ref.year - 1) : undefined;
  // A change computed against a value with a note (clipped to 0, exceptional) means nothing: n.d.
  const deltaNote = ref?.note ? ref : prev?.note ? prev : null;
  const delta = !deltaNote && ref?.value != null && prev?.value != null ? ref.value - prev.value : null;

  // Forecast: only for the indicators the model forecasts (dropout rates, outside the communes),
  // and only when this unit has a forecast row. Never a placeholder.
  const showForecast = !!forecast && card.level !== "commune" && level !== "commune";
  const fcYear = showForecast ? forecast!.year : null;
  const fc = fcYear != null ? (forecasts.find((p) => p.year === fcYear && p.value != null) ?? null) : null;
  // The API's class (same rule as the map: rate rounded to one decimal).
  const risk = riskOfRow(fc);
  const riskRange: [number, number] | null =
    fc?.lo != null && fc?.hi != null ? [riskIndexOf(fc.lo), riskIndexOf(Math.min(fc.hi, 100))] : null;
  // Unstable forecast: the series it rests on has at least 2 flagged years (API field for the main rate).
  const flaggedYears = observed.filter((p) => p.note).length;
  const instable =
    indicator?.id === "abandon_primaire" && typeof card.fiche?.instable === "boolean" ? card.fiche.instable : flaggedYears >= 2;
  const gender = indicator ? genderOf(indicator.id) : "";
  const fcRank = forecast?.rank ?? null;
  const isRegion = card.level === "region";
  const rel = forecast?.reliability ?? null;

  // Notes (exceptional values) get letters a, b, c in year order.
  const letters = new Map<number, string>();
  observed.forEach((p) => {
    if (p.note) letters.set(p.year, String.fromCharCode(97 + letters.size));
  });

  const levelLabel = LEVEL_LABEL[card.level] ?? "Unité";
  const parents = [...card.parents].reverse().map((p) => `${(LEVEL_LABEL[p.level] ?? "").toLowerCase()} ${p.name}`);
  // The code stays in the fiche and the accessible name of the title, not in the visible line.
  const idLine = [card.level === "region13" ? t("unite.region13") : levelLabel, ...parents].join(", ");
  const former =
    card.level !== "region13" && card.former
      ? [
          card.former.region ? `région ${card.former.region}` : null,
          card.former.province && card.former.province !== card.name ? `province ${card.former.province}` : null,
        ]
          .filter(Boolean)
          .join(", ")
      : "";
  const estimated = series.some((p) => p.is_estimated);
  const obsRankShown = observedRank && ref && observedRank.year === ref.year ? observedRank : null;
  const isRate = unit === "%";

  // Girls and boys of the same year, for the main dropout rate; the gap is computed on the
  // rounded figures shown so the subtraction on screen is exact.
  const sexLine = (() => {
    if (indicator?.id !== "abandon_primaire" || !ref) return null;
    const at = (id: string) => card.series[id]?.find((p) => p.year === ref.year && p.kind === "observed") ?? null;
    const f = at("abandon_primaire_filles");
    const g = at("abandon_primaire_garcons");
    if (f?.value == null || g?.value == null || f.note || g.note) return null;
    const gap = Math.round((round1(f.value) - round1(g.value)) * 10) / 10;
    return { f: f.value, g: g.value, gap };
  })();

  const audio = card.audio ? (
    <section className={s.section} id="resume-audio">
      <AudioSummary audio={card.audio} source={source} anchor="resume-audio" />
    </section>
  ) : null;
  const audioFirst = lang === "mos";

  const observedBlock = (
    <section className={s.section} aria-labelledby="obs-title">
      <h3 id="obs-title" className={s.h3}>
        {t("unite.observe_titre", { annee: schoolYear(ref?.year) })}
      </h3>
      <p className={s.indicator}>{indicator?.label}</p>
      <div className={s.kpis}>
        <div>
          <span className={s.k}>{isRate ? t("unite.taux") : t("unite.valeur")}</span>
          <span className={s.v}>
            {fmt(ref?.value, unit)}
            {ref?.note ? <NoteMark letter={letters.get(ref.year)} /> : null}
          </span>
        </div>
        <div>
          <span className={s.k}>{t("unite.sur_un_an")}</span>
          <span className={s.v}>
            {delta != null ? (
              fmtDelta(delta, isRate ? "pt" : unit || undefined)
            ) : (
              <>
                {tc("mention.nd")}
                {deltaNote ? <NoteMark letter={letters.get(deltaNote.year)} /> : null}
              </>
            )}
          </span>
          {deltaNote ? <span className={s.kNote}>{t("unite.variation_note")}</span> : null}
        </div>
        <div>
          <span className={s.k}>{t("unite.rang_observe")}</span>
          <span className={s.v}>
            {obsRankShown ? (
              <>
                <Ordinal n={obsRankShown.rank} /> <small>{t("rang.sur", { n: obsRankShown.n })}</small>
                {obsRankShown.tie ? <small className={s.tie}> {t("rang.ex_aequo")}</small> : null}
              </>
            ) : ref?.note ? (
              // A flagged value is never ranked (same wording as the printable fiche).
              <>
                {t("unite.non_classee")} <small>{t("unite.non_classee_raison")}</small>
              </>
            ) : (
              tc("mention.nd")
            )}
          </span>
        </div>
      </div>
      {sexLine && (
        <p className={s.sexes}>
          {t("unite.filles_garcons", { f: fmt(sexLine.f, "%"), g: fmt(sexLine.g, "%") })}{" "}
          <span className={s.sexGap}>
            {sexLine.gap === 0
              ? t("unite.ecart_nul")
              : t(sexLine.gap < 0 ? "unite.ecart_filles_moins" : "unite.ecart_filles_plus", {
                  v: fmtDelta(Math.abs(sexLine.gap), "pt").replace(/^\+/, ""),
                })}
          </span>
        </p>
      )}
    </section>
  );

  const forecastBlock =
    showForecast && fc ? (
      <section className={s.section} aria-labelledby="fc-title">
        <h3 id="fc-title" className={s.h3}>
          <span>
            {t(gender === "filles" ? "unite.prevision_filles" : gender === "garcons" ? "unite.prevision_garcons" : "unite.prevision", {
              annee: schoolYear(fcYear),
            })}
          </span>
          {instable && <span className="badge-instable">{tc("mention.instable")}</span>}
        </h3>
        <div className={s.fcHead}>
          <p className={s.fcClass}>
            {risk >= 0 ? t("unite.risque_mot", { classe: RISK_LABELS[risk] }) : t("unite.risque_aucun")}
          </p>
          <RiskScale
            value={risk}
            range={riskRange}
            label={risk >= 0 ? t("unite.risque_aria", { classe: RISK_LABELS[risk] }) : t("unite.risque_aucun")}
          />
        </div>
        <dl className={s.fcList}>
          <div>
            <dt>{t("unite.taux_prevu")}</dt>
            <dd className={s.fcRate}>{fmt(fc.value, unit)}</dd>
          </div>
          <div>
            <dt>{t("unite.intervalle_court", { niveau: Math.round((rel?.niveau ?? 0.8) * 100) })}</dt>
            <dd>
              {fc.lo != null && fc.hi != null ? (
                fc.hi >= 100 ? (
                  <>
                    {t("unite.intervalle_ecrete", { lo: fmt1(fc.lo) })} <small>{t("unite.borne_ecretee")}</small>
                  </>
                ) : (
                  t("unite.intervalle_valeur", { lo: fmt1(fc.lo), hi: fmt(fc.hi, unit) })
                )
              ) : isRegion ? (
                <>
                  {t("unite.intervalle_region")}
                  {provinces?.length ? (
                    <>
                      {" "}
                      <a href="#unit-provinces" className={s.inlineLink}>
                        {t("unite.voir_provinces")}
                      </a>
                    </>
                  ) : null}
                </>
              ) : (
                tc("mention.nd")
              )}
            </dd>
          </div>
          {riskRange && riskRange[0] !== riskRange[1] ? (
            <div>
              <dt>{t("unite.classes_possibles")}</dt>
              <dd>{t("unite.classes_de_a", { a: RISK_LABELS[riskRange[0]], b: RISK_LABELS[riskRange[1]] })}</dd>
            </div>
          ) : null}
          <div>
            <dt>{forecast?.range ? t("unite.classement_incertain") : t("unite.rang_prevu")}</dt>
            <dd>
              {forecast?.range ? (
                t("unite.entre_rangs", { lo: ordinal(forecast.range.lo), hi: ordinal(forecast.range.hi), n: fcRank?.n ?? "" })
              ) : fcRank ? (
                <>
                  <Ordinal n={fcRank.rank} /> <small>{t("rang.sur", { n: fcRank.n })}</small>
                  {fcRank.tie ? <small className={s.tie}> {t("rang.ex_aequo")}</small> : null}
                  {gender ? <small className={s.tie}> ({t("unite.rang_indicatif")})</small> : null}
                </>
              ) : (
                tc("mention.nd")
              )}
            </dd>
          </div>
        </dl>
        {rel && fc.lo != null && fc.hi != null ? (
          <p className={s.reliability}>
            {t("unite.fiabilite_intervalle", { k: Math.round(rel.niveau * 10) })}{" "}
            {rel.couverture
              ? t("unite.fiabilite_test", {
                  annee: schoolYear(rel.anneeTest),
                  c: rel.couverture.k,
                  n: rel.couverture.n,
                  k: Math.round(rel.rappel * 10),
                })
              : t("unite.fiabilite_top10", { annee: schoolYear(rel.anneeTest), k: Math.round(rel.rappel * 10) })}{" "}
            {/* A plain link: a full load lands on the section (client navigation stayed at the top). */}
            <a href="/methode#modele-fiabilite" className={s.inlineLink}>
              {t("unite.fiabilite_lien")}
            </a>
          </p>
        ) : null}
        {instable && <p className={s.small}>{t("unite.instable_detail", { n: flaggedYears })}</p>}
      </section>
    ) : null;

  // Why this unit matters: three context figures of the printable fiche, each with its own year.
  const contextRows = CONTEXT_ROWS.flatMap((c) => {
    const pts = (id: string) => (card.series[id] ?? []).filter((p) => p.kind === "observed" && p.value != null);
    const id = c.ids.find((i) => pts(i).length > 0);
    const p = id ? pts(id).at(-1) : undefined;
    if (!p || p.value == null) return [];
    // Closed schools: the annual value of the INSD yearbooks, under the school year that starts the
    // same year, the date of the count not given (same reading as /methode, the fiche, the comparator).
    const year = schoolYear(p.year);
    return [{ key: c.key, value: c.pct ? fmt(p.value, "%") : nf0.format(p.value), year, note: p.note ?? null }];
  });
  const contextBlock =
    contextRows.length > 0 ? (
      <section className={s.section} aria-labelledby="ctx-title">
        <h3 id="ctx-title" className={s.h3}>
          <span>{t("unite.ctx.titre")}</span>
          <span className={s.muted}>{t("unite.ctx.derniere")}</span>
        </h3>
        <dl className={s.fcList}>
          {contextRows.map((r) => (
            <div key={r.key}>
              <dt>{t(`unite.ctx.${r.key}`)}</dt>
              <dd>
                {r.value} <small>{r.year}</small>
                {r.key === "pdi" ? <small> ({t("unite.ctx.pdi_note")})</small> : null}
                {r.key === "ecoles" ? <small> ({t("unite.ctx.ecoles_note")})</small> : null}
                {r.note ? (
                  <small title={r.note}> ({t("unite.ctx.signalee")})</small>
                ) : null}
              </dd>
            </div>
          ))}
        </dl>
      </section>
    ) : null;

  const provincesBlock =
    isRegion && provinces && provinces.length > 0 ? (
      <section className={s.section} aria-labelledby="unit-provinces">
        <h3 id="unit-provinces" className={s.h3} tabIndex={-1}>
          <span>{t("unite.provinces_de", { nom: card.name, n: provinces.length })}</span>
          <span className={s.muted}>
            {t(isForecastView ? "unite.provinces_prevu" : "unite.provinces_observe", { annee: schoolYear(year) })}
          </span>
        </h3>
        <ul className={s.provList}>
          {provinces.map((p) => {
            const value = p.value == null ? tc("mention.nd") : fmt(p.value, unit);
            const cls = !p.flagged && p.risk >= 0 ? RISK_LABELS[p.risk] : null;
            // The visible text is the accessible name; hidden words only join it into a sentence.
            return (
              <li key={p.pcode}>
                <button type="button" className={s.provRow} onClick={() => onProvince?.(p.pcode)}>
                  <span className={s.provName}>
                    {p.name}
                    <span className="visually-hidden">, </span>
                  </span>
                  <span className={s.provVal}>
                    {p.kind === "forecast" ? <span className="visually-hidden">{t("unite.prevu_mot")} </span> : null}
                    {value}
                    <span className="visually-hidden">, </span>
                  </span>
                  <span className={s.provClass}>
                    {p.flagged ? tc("mention.signalee") : (cls ?? "")}
                  </span>
                  {p.estimated || p.instable ? (
                    <span className={s.provBadges}>
                      <span className="visually-hidden">, </span>
                      {p.estimated ? <span className="badge-estime">{tc("mention.estimee")}</span> : null}
                      {p.estimated && p.instable ? <span className="visually-hidden">, </span> : null}
                      {p.instable ? <span className="badge-instable">{tc("mention.instable")}</span> : null}
                    </span>
                  ) : null}
                </button>
              </li>
            );
          })}
        </ul>
        {provinces.length > 1 ? (
          <button
            type="button"
            className={s.button}
            onClick={() => {
              // One gesture: the provinces of the list (at most 4, in the order shown) go to the comparison.
              mapBus.apply({ type: "add_to_basket", pcodes: provinces.slice(0, 4).map((p) => p.pcode) });
              mapBus.apply({ type: "set_onglet", onglet: "selection" });
              mapBus.apply({ type: "set_outil", outil: "comparer" });
            }}
          >
            {provinces.length > 4 ? t("unite.comparer_4") : t("unite.comparer_provinces")}
          </button>
        ) : null}
      </section>
    ) : null;

  return (
    <article className={s.panel} aria-labelledby="unit-title">
      <header className={s.head}>
        <div className={s.headText}>
          <h2 id="unit-title" ref={titleRef} tabIndex={-1} className={s.name}>
            {card.name}
            <span className="visually-hidden"> ({card.pcode})</span>
          </h2>
          <p className={s.meta}>
            {idLine}
            {former && (
              <>
                <br />
                {t("unite.avant_2025", { nom: former })}
              </>
            )}
          </p>
        </div>
        <Link className={s.button} href={`/fiche/${encodeURIComponent(card.pcode)}`} target="_blank" rel="noopener">
          <svg viewBox="0 0 24 24" aria-hidden="true" className={s.icon}>
            <path d="M7 9V4h10v5M7 17H5a1 1 0 0 1-1-1v-5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v5a1 1 0 0 1-1 1h-2M7 14h10v6H7z" />
          </svg>
          {t("unite.fiche_imprimable")}
          <span className="visually-hidden"> {t("unite.nouvel_onglet")}</span>
        </Link>
        <button
          type="button"
          className={s.button}
          aria-pressed={inBasket}
          onClick={() => {
            mapBus.apply({ type: "toggle_basket", pcode: card.pcode });
            // Adding opens the comparison at once, where the next zone is picked at the same level.
            if (!inBasket) {
              mapBus.apply({ type: "set_onglet", onglet: "selection" });
              mapBus.apply({ type: "set_outil", outil: "comparer" });
            }
          }}
        >
          {inBasket ? t("unite.retirer_selection") : t("unite.ajouter_selection")}
        </button>
      </header>
      {audioFirst ? audio : null}
      {estimated && (
        <p className={s.est}>
          <span className="badge-estime">{tc("mention.estimee")}</span>{" "}
          {t(isRegion ? "unite.estimee_region" : "unite.estimee", { niveau: levelLabel })}
        </p>
      )}

      {!indicator ? (
        <p className={s.status}>{t("unite.chargement_indicateur")}</p>
      ) : observed.length === 0 && forecasts.length === 0 ? (
        <section className={s.section}>
          <p className={s.status}>{t("unite.pas_de_valeur", { indicateur: indicator.label })}</p>
        </section>
      ) : (
        <>
          {isForecastView ? forecastBlock : null}
          {observedBlock}
          {isForecastView ? null : forecastBlock}
          {contextBlock}
          {provincesBlock}

          <section className={s.section} aria-labelledby="evo-title">
            <h3 id="evo-title" className={s.h3}>
              {t("unite.evolution")}{" "}
              <span className={s.muted}>{unit ? t("unite.en_unite", { unite: unit }) : ""}</span>
            </h3>
            <Evolution
              name={card.name}
              indicator={indicator}
              observed={observed}
              forecasts={forecasts}
              current={ref?.year ?? null}
              letters={letters}
            />
          </section>

          {audioFirst ? null : audio}

          <section className={`${s.section} ${s.last}`} aria-labelledby="table-title">
            <h3 id="table-title" className={s.h3}>
              {t("unite.valeurs_par_annee")}
            </h3>
            <ValuesTable
              observed={observed}
              forecasts={forecasts}
              current={ref?.year ?? null}
              unit={unit}
              letters={letters}
            />
            {estimated && (
              <p className={s.small}>
                * {t("unite.estimee_table", { niveau: levelLabel.toLowerCase() })}
              </p>
            )}
          </section>
        </>
      )}
    </article>
  );
}

function NoteMark({ letter }: { letter?: string }) {
  if (!letter) return null;
  return (
    <sup className={s.noteMark}>
      <span className="visually-hidden">, note </span>
      {letter}
    </sup>
  );
}

// ---------------------------------------------------------------- curve

interface Row {
  year: number;
  obs: number | null;
  fc: number | null;
  band: [number, number] | null;
  point: SeriesPoint | null;
  capped: boolean;
}

function Evolution({
  name,
  indicator,
  observed,
  forecasts,
  current,
  letters,
}: {
  name: string;
  indicator: Indicator;
  observed: SeriesPoint[];
  forecasts: SeriesPoint[];
  current: number | null;
  letters: Map<number, string>;
}) {
  const hatchId = `hatch-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const unit = indicator.unit;
  const hasFc = forecasts.some((p) => p.value != null);
  const hasBand = forecasts.some((p) => p.lo != null && p.hi != null);

  // Exceptional values with a note do not set the scale when they would crush the others:
  // the scale is cut and the point is drawn at the top edge with its real value.
  const values = (pts: SeriesPoint[]) => pts.flatMap((p) => [p.value, p.lo, p.hi]).filter((v): v is number => v != null);
  const outliers = new Set<number>();
  observed.forEach((p) => {
    if (!p.note || p.value == null) return;
    const others = values([...observed.filter((q) => q.year !== p.year), ...forecasts]);
    const maxOther = others.length ? Math.max(...others) : 0;
    if (maxOther > 0 && p.value > 1.6 * maxOther) outliers.add(p.year);
  });
  const kept = values([...observed.filter((p) => !outliers.has(p.year)), ...forecasts]);
  const cap = outliers.size ? Math.max(...kept) * 1.15 : null;
  const scale = chartScale(kept.length ? kept : values(observed), cap);

  const lastObsYear = observed.length ? observed[observed.length - 1].year : null;
  const firstYear = observed[0]?.year ?? forecasts[0]?.year ?? 0;
  const endYear = Math.max(firstYear, ...forecasts.map((p) => p.year), lastObsYear ?? firstYear);
  const rows: Row[] = [];
  for (let y = firstYear; y <= endYear; y++) {
    const o = observed.find((p) => p.year === y) ?? null;
    const f = forecasts.find((p) => p.year === y) ?? null;
    const p = o ?? f;
    const capped = outliers.has(y);
    rows.push({
      year: y,
      obs: o?.value != null ? (capped ? scale.max : o.value) : null,
      // the forecast line starts at the last observed point so the two lines join
      fc: f?.value ?? (hasFc && y === lastObsYear ? (o?.value ?? null) : null),
      band:
        f?.lo != null && f?.hi != null
          ? [f.lo, f.hi]
          : hasBand && y === lastObsYear && o?.value != null
            ? [o.value, o.value]
            : null,
      point: p,
      capped,
    });
  }
  const years = rows.map((r) => r.year);
  const ticks = years.filter((_, i) => i % 2 === 0);
  const notes = observed.filter((p) => letters.has(p.year));
  const shownRange = `${schoolYear(firstYear)} à ${schoolYear(lastObsYear)}`;

  return (
    <>
      <div
        className={s.chart}
        role="img"
        aria-label={`${indicator.label}, ${name}, ${shownRange}. Valeurs dans le tableau ci-dessous.`}
      >
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={rows} margin={{ top: 24, right: 8, bottom: 0, left: 0 }}>
            <defs>
              <pattern id={hatchId} width="6" height="6" patternUnits="userSpaceOnUse">
                <path d="M-1 1l2-2M0 6l6-6M5 7l2-2" stroke="#c3c8ce" strokeWidth="1" />
              </pattern>
            </defs>
            <CartesianGrid stroke={RULE} vertical={false} />
            <XAxis
              dataKey="year"
              type="number"
              domain={[firstYear - 0.5, endYear + 0.5]}
              ticks={ticks}
              tickFormatter={(v: number) => schoolYear(v)}
              tick={{ fontSize: 11, fill: MUTED }}
              stroke={RULE_STRONG}
              tickLine={false}
              interval={0}
            />
            <YAxis
              width={34}
              domain={[scale.min, scale.max]}
              ticks={scale.ticks}
              tickFormatter={(v: number) => fmt1(v)}
              tick={{ fontSize: 11, fill: MUTED }}
              stroke={RULE_STRONG}
              tickLine={false}
              axisLine={false}
            />
            {current != null && (
              <ReferenceLine x={current} stroke={ACCENT} strokeWidth={1} strokeDasharray="2 2" />
            )}
            <Tooltip
              content={<ChartTooltip unit={unit} letters={letters} />}
              cursor={{ stroke: RULE_STRONG, strokeWidth: 1 }}
              isAnimationActive={false}
            />
            {hasBand && (
              <Area dataKey="band" stroke="none" fill={ACCENT} fillOpacity={0.16} isAnimationActive={false} />
            )}
            <Line
              dataKey="obs"
              stroke={ACCENT}
              strokeWidth={2}
              strokeLinejoin="round"
              isAnimationActive={false}
              connectNulls={false}
              dot={(props: DotProps) => <Dot key={`d${props.index}`} {...props} current={current} letters={letters} unit={unit} />}
              activeDot={{ r: 4, fill: ACCENT, stroke: "#fff", strokeWidth: 1.5 }}
            />
            {hasFc && (
              <Line
                dataKey="fc"
                stroke={ACCENT}
                strokeWidth={2}
                strokeDasharray="5 4"
                dot={{ r: 3, fill: "#fff", stroke: ACCENT, strokeWidth: 1.5 }}
                isAnimationActive={false}
                connectNulls={false}
              />
            )}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      {notes.length > 0 && (
        <ol className={s.notes}>
          {notes.map((p) => (
            <li key={p.year}>
              <b>{letters.get(p.year)}</b>
              <span>
                {schoolYear(p.year)} ({fmt(p.value, unit)}) : {p.note}
              </span>
            </li>
          ))}
        </ol>
      )}
      <div className={s.key}>
        {hasFc ? (
          <>
            <span>
              <i className={s.kLine} aria-hidden="true" /> observé
            </span>
            <span>
              <i className={s.kDash} aria-hidden="true" /> prévision
            </span>
            {hasBand && (
              <span>
                <i className={s.kBand} aria-hidden="true" /> intervalle de prévision
              </span>
            )}
          </>
        ) : null}
        {outliers.size > 0 && <span>Échelle coupée à {fmt(scale.max, unit)}, valeur réelle indiquée.</span>}
        {scale.min > 0 && <span>Échelle à partir de {fmt(scale.min, unit)}.</span>}
      </div>
    </>
  );
}

interface DotProps {
  cx?: number;
  cy?: number;
  index?: number;
  payload?: Row;
}

function Dot({
  cx,
  cy,
  payload,
  current,
  letters,
  unit,
}: DotProps & { current: number | null; letters: Map<number, string>; unit: string }) {
  if (cx == null || cy == null || !payload || payload.obs == null) return <g />;
  const isCur = payload.year === current;
  const letter = letters.get(payload.year);
  const label = (x: number, y: number, text: ReactNode, anchor: "start" | "middle" | "end" = "middle") => (
    <text
      x={x}
      y={y}
      textAnchor={anchor}
      fontSize={11.5}
      fontWeight={600}
      fill={INK}
      stroke="#fff"
      strokeWidth={3}
      paintOrder="stroke"
      strokeLinejoin="round"
    >
      {text}
    </text>
  );
  if (payload.capped) {
    const real = payload.point?.value ?? null;
    return (
      <g>
        <path d={`M${cx - 5},${cy + 3}L${cx},${cy - 5}L${cx + 5},${cy + 3}Z`} fill={INK} />
        {letter && label(cx - 11, cy + 1, letter)}
        {label(cx + 8, cy + 1, fmt(real, unit === "%" ? undefined : unit), "start")}
      </g>
    );
  }
  return (
    <g>
      <circle
        cx={cx}
        cy={cy}
        r={isCur ? 3.8 : 2.8}
        fill={isCur ? "#fff" : ACCENT}
        stroke={isCur ? ACCENT : "#fff"}
        strokeWidth={isCur ? 2 : 1.5}
      />
      {letter && label(cx, cy - 7, letter)}
    </g>
  );
}

function ChartTooltip({
  active,
  payload,
  unit,
  letters,
}: {
  active?: boolean;
  payload?: { payload: Row }[];
  unit: string;
  letters: Map<number, string>;
}) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload.point;
  if (!p) return null;
  const letter = letters.get(p.year);
  return (
    <div className={s.tooltip}>
      <p>
        <strong>{schoolYear(p.year)}</strong>, {p.kind === "forecast" ? "prévision" : "observé"}
      </p>
      <p>
        {fmt(p.value, unit)}
        {letter ? ` (note ${letter})` : ""}
      </p>
      {p.lo != null && p.hi != null && (
        <p>
          intervalle : {fmt1(p.lo)} à {fmt(p.hi, unit)}
        </p>
      )}
      {p.is_estimated && <p>valeur estimée (créée en 2025)</p>}
    </div>
  );
}

// ---------------------------------------------------------------- table

function ValuesTable({
  observed,
  forecasts,
  current,
  unit,
  letters,
}: {
  observed: SeriesPoint[];
  forecasts: SeriesPoint[];
  current: number | null;
  unit: string;
  letters: Map<number, string>;
}) {
  const rows = [...observed, ...forecasts].sort((a, b) => a.year - b.year);
  const hasInterval = rows.some((p) => p.lo != null && p.hi != null);
  return (
    <table className={s.table}>
      <thead>
        <tr>
          <th scope="col">Année</th>
          <th scope="col" className={s.r}>
            Valeur
          </th>
          {hasInterval && (
            <th scope="col" className={s.r}>
              Intervalle
            </th>
          )}
        </tr>
      </thead>
      <tbody>
        {rows.map((p) => (
          <tr
            key={`${p.kind}-${p.year}`}
            className={[p.kind === "forecast" ? s.fcRow : "", p.year === current && p.kind === "observed" ? s.cur : ""].join(" ")}
            aria-current={p.year === current && p.kind === "observed" ? "true" : undefined}
          >
            <th scope="row">
              {schoolYear(p.year)}
              {p.kind === "forecast" ? " (prévision)" : ""}
            </th>
            <td className={s.r}>
              {fmt(p.value, unit)}
              {p.is_estimated ? (
                <abbr className={s.noteMark} title="valeur estimée (créée en 2025)">
                  *
                </abbr>
              ) : null}
              <NoteMark letter={letters.get(p.year)} />
            </td>
            {hasInterval && (
              <td className={s.r}>{p.lo != null && p.hi != null ? `${fmt1(p.lo)} à ${fmt1(p.hi)}` : ""}</td>
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
