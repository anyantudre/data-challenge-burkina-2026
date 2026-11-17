"use client";

// Unit panel in the right column (direction B), bottom sheet under 1024 px (handled by the shell).
// Contract owned by Atlas.tsx. Loads /units/{pcode}: observed figures, model slots, audio, curve, table.
import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from "react";
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import Link from "next/link";
import { api, ApiError, type Source } from "@/lib/api";
import { fmt, fmt1, LEVEL_LABEL, ordinal, schoolYear, numberFormat } from "@/lib/format";
import { chartScale } from "@/lib/series";
import type { Indicator, SeriesPoint, UnitCard } from "@/lib/types";
import AudioSummary from "./AudioSummary";
import { Blank, ForecastSlot, riskIndex, RiskScale, WAITING } from "./ForecastSlot";
import s from "./unitPanel.module.css";

export interface UnitPanelProps {
  pcode: string;
  indicator: Indicator | null;
  year: number | null;
  /** Back to the ranking (closes the panel, keeps the column open). */
  onBack: () => void;
  onSource: (src: Source) => void;
  /** Observed rank of this unit by school year (units with a value at that level), when it has one. */
  ranks: Map<number, { rank: number; n: number }>;
}

type State =
  | { status: "loading" }
  | { status: "error"; message: string; notFound: boolean }
  | { status: "ok"; card: UnitCard; source: Source };

const ACCENT = "#2c5a85";
const INK = "#16191d";
const MUTED = "#5d646c";
const RULE = "#d6d9dd";
const RULE_STRONG = "#9aa1a8";

const nfDelta = numberFormat({ maximumFractionDigits: 1, signDisplay: "exceptZero" });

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

export default function UnitPanel({ pcode, indicator, year, onBack, onSource, ranks }: UnitPanelProps) {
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

  return <Loaded card={state.card} source={state.source} indicator={indicator} year={year} ranks={ranks} titleRef={titleRef} />;
}

function Loaded({
  card,
  source,
  indicator,
  year,
  ranks,
  titleRef,
}: {
  card: UnitCard;
  source: Source;
  indicator: Indicator | null;
  year: number | null;
  ranks: Map<number, { rank: number; n: number }>;
  titleRef: RefObject<HTMLHeadingElement | null>;
}) {
  const unit = indicator?.unit ?? "";
  const series = [...((indicator && card.series[indicator.id]) || [])].sort((a, b) => a.year - b.year);
  const observed = series.filter((p) => p.kind === "observed" && p.value != null);
  const forecasts = series.filter((p) => p.kind === "forecast");
  const lastObs = observed.length ? observed[observed.length - 1].year : null;

  // Observed year shown: the atlas year when this unit has it, else the last observed year before it.
  const ref =
    observed.find((p) => p.year === year) ??
    [...observed].reverse().find((p) => year == null || p.year <= year) ??
    observed[observed.length - 1] ??
    null;
  const prev = ref ? observed.find((p) => p.year === ref.year - 1) : undefined;
  const delta = ref?.value != null && prev?.value != null ? ref.value - prev.value : null;
  const rank = ref ? (ranks.get(ref.year) ?? null) : null;

  // Model slots: the school year after the last observed one.
  const fcYear = forecasts[0]?.year ?? (lastObs != null ? lastObs + 1 : year != null ? year + 1 : null);
  const fc = forecasts.find((p) => p.year === fcYear) ?? null;
  const fiche = card.fiche ?? null;
  const risk = riskIndex(fiche?.risk_class);
  const fcN = fiche?.n ?? rank?.n ?? null;

  // Notes (exceptional values) get letters a, b, c in year order.
  const letters = new Map<number, string>();
  observed.forEach((p) => {
    if (p.note) letters.set(p.year, String.fromCharCode(97 + letters.size));
  });

  const levelLabel = LEVEL_LABEL[card.level] ?? "Unité";
  const parents = [...card.parents].reverse().map((p) => `${(LEVEL_LABEL[p.level] ?? "").toLowerCase()} ${p.name}`);
  const idLine = [card.level === "region13" ? `${levelLabel} (découpage d'avant 2025)` : `${levelLabel} ${card.pcode}`, ...parents].join(", ");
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
  const isRate = unit === "%";

  return (
    <article className={s.panel} aria-labelledby="unit-title">
      <header className={s.head}>
        <div className={s.headText}>
          <h2 id="unit-title" ref={titleRef} tabIndex={-1} className={s.name}>
            {card.name}
          </h2>
          <p className={s.meta}>
            {idLine}
            {former && (
              <>
                <br />
                Avant 2025 : {former}
              </>
            )}
          </p>
        </div>
        <Link className={s.button} href={`/fiche/${encodeURIComponent(card.pcode)}`} target="_blank" rel="noopener">
          <svg viewBox="0 0 24 24" aria-hidden="true" className={s.icon}>
            <path d="M7 9V4h10v5M7 17H5a1 1 0 0 1-1-1v-5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v5a1 1 0 0 1-1 1h-2M7 14h10v6H7z" />
          </svg>
          Fiche imprimable<span className="visually-hidden"> (nouvel onglet)</span>
        </Link>
      </header>
      {estimated && (
        <p className={s.est}>
          {levelLabel} créée en 2025 : valeurs estimées depuis l&apos;ancien découpage, au prorata de la surface.
        </p>
      )}

      {!indicator ? (
        <p className={s.status}>Chargement de l&apos;indicateur...</p>
      ) : observed.length === 0 && forecasts.length === 0 ? (
        <section className={s.section}>
          <p className={s.status}>
            Pas de valeur pour « {indicator.label} » dans cette unité. L&apos;indicateur n&apos;est peut-être pas
            publié à ce niveau : choisissez-en un autre dans les réglages.
          </p>
        </section>
      ) : (
        <>
          <section className={s.section} aria-labelledby="obs-title">
            <h3 id="obs-title" className={s.h3}>
              Observé, {schoolYear(ref?.year)}
            </h3>
            <p className={s.indicator}>{indicator.label}</p>
            <div className={s.kpis}>
              <div>
                <span className={s.k}>{isRate ? "Taux" : "Valeur"}</span>
                <span className={s.v}>
                  {fmt(ref?.value, unit)}
                  {ref?.note ? <NoteMark letter={letters.get(ref.year)} /> : null}
                </span>
              </div>
              <div>
                <span className={s.k}>Sur un an</span>
                <span className={s.v}>
                  {delta == null ? "n.d." : `${nfDelta.format(delta)}${isRate ? "\u00a0pt" : unit ? `\u00a0${unit}` : ""}`}
                </span>
              </div>
              <div>
                <span className={s.k}>Rang observé</span>
                <span className={s.v}>
                  {rank ? (
                    <>
                      <Ordinal n={rank.rank} /> <small>sur {rank.n}</small>
                    </>
                  ) : (
                    "n.d."
                  )}
                </span>
              </div>
            </div>
          </section>

          <section className={s.section} aria-labelledby="fc-title">
            <h3 id="fc-title" className={s.h3}>
              Prévision {schoolYear(fcYear)}
              {(!fc || !fiche) && <span className={s.waitTag}>{WAITING}</span>}
            </h3>
            <div className={s.fcGrid}>
              <ForecastSlot label={`${isRate ? "Taux" : "Valeur"} prévu${isRate ? "" : "e"}`} pending={fc?.value == null}>
                {fc?.value != null ? (
                  fmt(fc.value, unit)
                ) : (
                  <>
                    <Blank />
                    {isRate ? "\u00a0%" : ""}
                  </>
                )}
              </ForecastSlot>
              <ForecastSlot label="Intervalle de prévision" pending={fc?.lo == null || fc?.hi == null}>
                {fc?.lo != null && fc?.hi != null ? (
                  `${fmt1(fc.lo)} à ${fmt(fc.hi, unit)}`
                ) : (
                  <>
                    <Blank small /> à <Blank small />
                    {isRate ? "\u00a0%" : ""}
                  </>
                )}
              </ForecastSlot>
              <ForecastSlot label="Rang prévu" pending={fiche?.rank == null}>
                {fiche?.rank != null ? (
                  <>
                    <Ordinal n={fiche.rank} /> <small>sur {fcN ?? "n.d."}</small>
                  </>
                ) : (
                  <>
                    <Blank small />
                    <sup>e</sup> <small>sur {fcN ?? "n.d."}</small>
                  </>
                )}
              </ForecastSlot>
              <ForecastSlot label="Classe de risque" pending={risk < 0}>
                <RiskScale value={risk} />
              </ForecastSlot>
            </div>
          </section>

          <section className={s.section}>
            <AudioSummary audio={card.audio} source={source} />
          </section>

          <section className={s.section} aria-labelledby="evo-title">
            <h3 id="evo-title" className={s.h3}>
              Évolution
              <span className={s.muted}>{unit ? `en ${unit}` : ""}</span>
            </h3>
            <Evolution
              name={card.name}
              indicator={indicator}
              observed={observed}
              forecasts={forecasts}
              fcYear={fcYear}
              current={ref?.year ?? null}
              letters={letters}
            />
          </section>

          <section className={`${s.section} ${s.last}`} aria-labelledby="table-title">
            <h3 id="table-title" className={s.h3}>
              Valeurs par année
            </h3>
            <ValuesTable
              observed={observed}
              forecasts={forecasts}
              fcYear={fcYear}
              current={ref?.year ?? null}
              unit={unit}
              letters={letters}
            />
            {estimated && (
              <p className={s.small}>
                * valeur estimée ({levelLabel.toLowerCase()} créée en 2025), répartie depuis l&apos;ancien découpage.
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
  fcYear,
  current,
  letters,
}: {
  name: string;
  indicator: Indicator;
  observed: SeriesPoint[];
  forecasts: SeriesPoint[];
  fcYear: number | null;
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
  const endYear = Math.max(fcYear ?? firstYear, ...forecasts.map((p) => p.year), lastObsYear ?? firstYear);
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
  const pendingSlot = !hasFc && fcYear != null;
  const shownRange = `${schoolYear(firstYear)} à ${schoolYear(lastObsYear)}`;

  return (
    <>
      <div
        className={s.chart}
        role="img"
        aria-label={`${indicator.label}, ${name}, ${shownRange}${pendingSlot ? `, prévision ${schoolYear(fcYear)} en attente du modèle` : ""}. Valeurs dans le tableau ci-dessous.`}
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
            {pendingSlot && (
              <ReferenceArea
                x1={fcYear! - 0.4}
                x2={fcYear! + 0.4}
                y1={scale.min}
                y2={scale.max}
                fill={`url(#${hatchId})`}
                fillOpacity={1}
                stroke={RULE_STRONG}
                strokeDasharray="3 2"
                ifOverflow="hidden"
              />
            )}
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
        ) : pendingSlot ? (
          <span>
            <i className={s.kHatch} aria-hidden="true" />
            {schoolYear(fcYear)} : prévision et intervalle en attente du modèle.
          </span>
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
  fcYear,
  current,
  unit,
  letters,
}: {
  observed: SeriesPoint[];
  forecasts: SeriesPoint[];
  fcYear: number | null;
  current: number | null;
  unit: string;
  letters: Map<number, string>;
}) {
  const rows = [...observed, ...forecasts].sort((a, b) => a.year - b.year);
  const hasInterval = rows.some((p) => p.lo != null && p.hi != null);
  const pending = forecasts.length === 0 && fcYear != null;
  const cols = hasInterval ? 3 : 2;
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
        {pending && (
          <tr className={s.pendingRow}>
            <th scope="row">
              <span>{schoolYear(fcYear)}</span>
            </th>
            <td className={s.r} colSpan={cols - 1}>
              <span>prévision et intervalle en attente du modèle</span>
            </td>
          </tr>
        )}
      </tbody>
    </table>
  );
}
