"use client";
// Chart sent by the assistant (ChartSpec): every value comes from the server, the front only draws.
// `line`: curves over the school years (4 at most), forecast dashed, 80 % interval as a band when
// there is one curve, flagged values as hollow points. `bar` and `range`: one row per unit, at the
// latest year of each series, with the interval as a whisker. Series colours are tokens of the
// module (--chart-s1 to --chart-s4, from the observed blue and the forecast red), the forecast
// year sits on a pale forecast band; source under the chart, values in a table for screen readers
// and the curious.
import { useId } from "react";
import { Area, CartesianGrid, ComposedChart, Line, ReferenceArea, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { ChartPoint, ChartSeries, ChartSpec } from "@/lib/agentTypes";
import { fmt as fmtBase, fmt1, numberFormat, schoolYear } from "@/lib/format";
import { chartScale } from "@/lib/series";
import { useT } from "@/lib/i18n";
import s from "./assistant.module.css";

const INK = "var(--ink)";
const MUTED = "var(--muted)";
const RULE = "var(--rule)";
const RULE_STRONG = "var(--rule-strong)";
// Series colours (assistant.module.css, .chartFig); the fourth curve is also dotted.
const SERIES_COLORS = ["var(--chart-s1)", "var(--chart-s2)", "var(--chart-s3)", "var(--chart-s4)"];
const SERIES_DASH = [undefined, undefined, undefined, "2 3"];

const unitSuffix = (unit: string) => (unit === "%" ? "%" : unit || undefined);

// Rates always keep one decimal (« 21,0 % », not « 21 % »), as everywhere in the atlas text.
const nfRate = numberFormat({ minimumFractionDigits: 1, maximumFractionDigits: 1 });
function fmt(v: number | null | undefined, unit?: string): string {
  if (unit === "%" && v != null && Number.isFinite(v)) return `${nfRate.format(v)}\u00a0%`;
  return fmtBase(v, unit);
}

/** `names`: always name the curves in the key, even a single one (a report with several zones). */
export default function ChartBlock({ chart, names = false }: { chart: ChartSpec; names?: boolean }) {
  const t = useT("assistant");
  const tc = useT("common");
  const titleId = useId();
  const series = chart.series.filter((x) => x.points?.length);
  if (!series.length) return null;
  return (
    <figure className={s.chartFig} aria-labelledby={titleId}>
      <figcaption id={titleId} className={s.chartTitle}>
        {chart.title}
        {chart.unit && <span className={s.chartUnit}> ({chart.unit})</span>}
      </figcaption>
      {chart.kind === "line" ? <Lines series={series.slice(0, 4)} unit={chart.unit} title={chart.title} names={names} /> : <Rows series={series} unit={chart.unit} kind={chart.kind} />}
      <p className={s.chartSource}>{tc("source.label", { source: chart.source })}</p>
      <details className={s.chartData}>
        <summary>{t("graphique.valeurs")}</summary>
        <DataTable series={series} unit={chart.unit} />
      </details>
    </figure>
  );
}

// ---------- line ----------

interface LineRow {
  year: number;
  [key: string]: number | null | [number, number] | undefined;
}

function Lines({ series, unit, title, names }: { series: ChartSeries[]; unit: string; title: string; names: boolean }) {
  const t = useT("assistant");
  const years = [...new Set(series.flatMap((x) => x.points.map((p) => p.year)))].sort((a, b) => a - b);
  const single = series.length === 1;
  // Exceptional values (more than 1.6 times the others) would flatten every curve: the scale is
  // cut below them and the point is drawn at the top edge with its real value.
  const all = series.flatMap((x) => x.points.map((p) => p.value).filter((v): v is number => v != null));
  const bands = single ? series[0].points.flatMap((p) => (p.lo != null && p.hi != null ? [p.lo, p.hi] : [])) : [];
  const sorted = [...all].sort((a, b) => b - a);
  const restMax = Math.max(sorted[1] ?? 0, ...bands);
  const cap = sorted.length > 3 && restMax > 0 && sorted[0] > 1.6 * restMax ? restMax * 1.15 : null;
  const scale = chartScale([...all.filter((v) => cap == null || v <= cap), ...bands], cap);

  const rows: LineRow[] = years.map((year) => {
    const row: LineRow = { year };
    series.forEach((x, i) => {
      const obs = x.points.filter((p) => p.kind === "observed");
      const lastObs = obs.length ? obs[obs.length - 1].year : null;
      const p = x.points.find((q) => q.year === year);
      const clip = (v: number | null | undefined) => (v == null ? null : cap != null && v > cap ? scale.max : v);
      row[`o${i}`] = p?.kind === "observed" ? clip(p.value) : null;
      const fc = x.points.find((q) => q.year === year && q.kind === "forecast");
      row[`f${i}`] = fc ? clip(fc.value) : year === lastObs && x.points.some((q) => q.kind === "forecast") ? clip(p?.value) : null;
      if (single) {
        row.band = fc?.lo != null && fc?.hi != null ? [Math.min(fc.lo, scale.max), Math.min(fc.hi, scale.max)] : year === lastObs && p?.value != null && fc == null && x.points.some((q) => q.lo != null) ? [clip(p.value)!, clip(p.value)!] : undefined;
      }
    });
    return row;
  });
  const hasFc = series.some((x) => x.points.some((p) => p.kind === "forecast"));
  const hasBand = single && bands.length > 0;
  const hasFlag = series.some((x) => x.points.some((p) => p.signale));
  const ticks = years.length > 5 ? years.filter((_, i) => i % 2 === 0) : years;
  const first = years[0];
  const last = years[years.length - 1];
  // The forecast stretch, from the last observed year to the forecast year.
  const fcFrom = hasFc ? Math.max(...series.flatMap((x) => x.points.filter((p) => p.kind === "observed").map((p) => p.year)), first) : null;

  return (
    <>
      <div className={s.chartBox} role="img" aria-label={t("graphique.aria", { titre: title, debut: schoolYear(first), fin: schoolYear(last) })}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={rows} margin={{ top: 14, right: 10, bottom: 0, left: 0 }}>
            <CartesianGrid stroke={RULE} vertical={false} />
            {fcFrom != null && fcFrom < last && (
              <ReferenceArea x1={fcFrom} x2={last + 0.4} fill="var(--fc-1)" fillOpacity={0.45} stroke="none" ifOverflow="hidden" />
            )}
            <XAxis
              dataKey="year"
              type="number"
              domain={[first - 0.4, last + 0.4]}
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
            <Tooltip content={<LineTip series={series} unit={unit} />} cursor={{ stroke: RULE_STRONG, strokeWidth: 1 }} isAnimationActive={false} />
            {hasBand && <Area dataKey="band" stroke="none" fill={SERIES_COLORS[0]} fillOpacity={0.2} isAnimationActive={false} />}
            {series.map((x, i) => (
              <Line
                key={`o${i}`}
                dataKey={`o${i}`}
                stroke={SERIES_COLORS[i]}
                strokeWidth={2}
                strokeDasharray={SERIES_DASH[i]}
                strokeLinejoin="round"
                connectNulls={false}
                isAnimationActive={false}
                dot={(props: DotProps) => <SeriesDot key={`d${i}-${props.index}`} {...props} serie={x} color={SERIES_COLORS[i]} cap={cap} unit={unit} />}
                activeDot={{ r: 4, fill: SERIES_COLORS[i], stroke: "var(--surface)", strokeWidth: 1.5 }}
              />
            ))}
            {hasFc &&
              series.map((x, i) => (
                <Line
                  key={`f${i}`}
                  dataKey={`f${i}`}
                  stroke={SERIES_COLORS[i]}
                  strokeWidth={2}
                  strokeDasharray="5 4"
                  connectNulls={false}
                  isAnimationActive={false}
                  dot={{ r: 3, fill: "var(--surface)", stroke: SERIES_COLORS[i], strokeWidth: 1.5 }}
                  activeDot={false}
                />
              ))}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <ul className={s.chartKey}>
        {(!single || names) &&
          series.map((x, i) => (
            <li key={x.pcode}>
              <svg className={s.keyLine} viewBox="0 0 24 8" aria-hidden="true">
                <path d="M1 4h22" stroke={SERIES_COLORS[i]} strokeWidth="2" strokeDasharray={SERIES_DASH[i]} />
              </svg>
              {x.name}
            </li>
          ))}
        {hasFc && (
          <li>
            <svg className={s.keyLine} viewBox="0 0 24 8" aria-hidden="true">
              <path d="M1 4h22" stroke={INK} strokeWidth="2" strokeDasharray="5 4" />
            </svg>
            {t("graphique.prevision")}
          </li>
        )}
        {hasBand && (
          <li>
            <span className={s.keyBand} aria-hidden="true" />
            {t("graphique.intervalle")}
          </li>
        )}
        {hasFlag && (
          <li>
            <svg className={s.keyLine} viewBox="0 0 24 8" aria-hidden="true">
              <circle cx="12" cy="4" r="3" fill="var(--surface)" stroke={INK} strokeWidth="1.5" />
            </svg>
            {t("graphique.signalee")}
          </li>
        )}
        {cap != null && <li>{t("graphique.coupee", { valeur: fmt(scale.max, unitSuffix(unit)) })}</li>}
      </ul>
    </>
  );
}

interface DotProps {
  cx?: number;
  cy?: number;
  index?: number;
  payload?: LineRow;
}

function SeriesDot({ cx, cy, payload, serie, color, cap, unit }: DotProps & { serie: ChartSeries; color: string; cap: number | null; unit: string }) {
  if (cx == null || cy == null || !payload) return <g />;
  const p = serie.points.find((q) => q.year === payload.year && q.kind === "observed");
  if (!p || p.value == null) return <g />;
  if (cap != null && p.value > cap) {
    return (
      <g>
        <path d={`M${cx - 5},${cy + 4}L${cx},${cy - 4}L${cx + 5},${cy + 4}Z`} fill={p.signale ? "var(--surface)" : color} stroke={color} strokeWidth={1.5} />
        <text x={cx + 8} y={cy + 4} fontSize={11} fontWeight={600} fill={INK} stroke="var(--surface)" strokeWidth={3} paintOrder="stroke">
          {fmt(p.value, unitSuffix(unit))}
        </text>
      </g>
    );
  }
  return p.signale ? <circle cx={cx} cy={cy} r={3.5} fill="var(--surface)" stroke={color} strokeWidth={1.75} /> : <circle cx={cx} cy={cy} r={2.6} fill={color} stroke="var(--surface)" strokeWidth={1.2} />;
}

function LineTip({ active, label, series, unit }: { active?: boolean; label?: number; series: ChartSeries[]; unit: string }) {
  const t = useT("assistant");
  if (!active || label == null) return null;
  const items = series
    .map((x, i) => ({ x, i, p: x.points.find((q) => q.year === label) }))
    .filter((it): it is { x: ChartSeries; i: number; p: ChartPoint } => !!it.p);
  if (!items.length) return null;
  return (
    <div className={s.tip}>
      <p className={s.tipYear}>{schoolYear(label)}</p>
      {items.map(({ x, i, p }) => (
        <p key={x.pcode} className={s.tipRow}>
          <span className={s.tipSwatch} style={{ background: SERIES_COLORS[i] }} aria-hidden="true" />
          {series.length > 1 && <span>{x.name}&nbsp;: </span>}
          <b>{fmt(p.value, unitSuffix(unit))}</b>
          {p.kind === "forecast" && <span> ({t("graphique.prevu")})</span>}
          {p.lo != null && p.hi != null && (
            <span className={s.tipNote}>{t("graphique.intervalle_valeurs", { lo: fmt1(p.lo), hi: fmt(p.hi, unitSuffix(unit)) })}</span>
          )}
          {p.signale && <span className={s.tipNote}>{t("graphique.signalee")}</span>}
        </p>
      ))}
    </div>
  );
}

// ---------- bar and range ----------

function latest(points: ChartPoint[]): ChartPoint | null {
  const xs = points.filter((p) => p.value != null).sort((a, b) => a.year - b.year);
  return xs.length ? xs[xs.length - 1] : null;
}

function Rows({ series, unit, kind }: { series: ChartSeries[]; unit: string; kind: "bar" | "range" }) {
  const t = useT("assistant");
  const rows = series
    .map((x) => ({ x, p: latest(x.points) }))
    .filter((r): r is { x: ChartSeries; p: ChartPoint } => r.p != null)
    .sort((a, b) => (b.p.value ?? 0) - (a.p.value ?? 0));
  if (!rows.length) return null;
  const top = Math.max(...rows.map((r) => Math.max(r.p.value ?? 0, r.p.hi ?? 0)));
  const scale = chartScale([0, top]);
  const max = scale.max || 1;
  const pct = (v: number) => `${Math.max(0, Math.min(100, (v / max) * 100))}%`;
  const years = [...new Set(rows.map((r) => r.p.year))];
  const kinds = new Set(rows.map((r) => r.p.kind));
  const hasInterval = rows.some((r) => r.p.lo != null && r.p.hi != null);
  return (
    <>
      {years.length === 1 && (
        <p className={s.rowsYear}>
          {schoolYear(years[0])}
          {kinds.size === 1 && kinds.has("forecast") ? `, ${t("graphique.prevu")}` : ""}
        </p>
      )}
      <ul className={s.rows}>
        {rows.map(({ x, p }) => (
          <li key={x.pcode} className={s.row}>
            <span className={s.rowName}>{x.name}</span>
            <span className={s.rowTrack}>
              {kind === "bar" ? (
                <span className={s.rowBar} data-kind={p.kind} style={{ width: pct(p.value ?? 0) }} />
              ) : (
                <span className={s.rowDot} data-kind={p.kind} style={{ left: pct(p.value ?? 0) }} />
              )}
              {p.lo != null && p.hi != null && (
                <span className={s.rowWhisker} style={{ left: pct(p.lo), width: `calc(${pct(p.hi)} - ${pct(p.lo)})` }} />
              )}
            </span>
            <span className={s.rowValue}>
              {fmt(p.value, unitSuffix(unit))}
              {p.signale ? "*" : ""}
            </span>
          </li>
        ))}
      </ul>
      <div className={s.rowsAxis} aria-hidden="true">
        <span>{fmt1(0)}</span>
        <span>{fmt(max, unitSuffix(unit))}</span>
      </div>
      {hasInterval && (
        <ul className={s.chartKey}>
          <li>
            <span className={s.keyWhisker} aria-hidden="true" />
            {t("graphique.intervalle")}
          </li>
        </ul>
      )}
    </>
  );
}

// ---------- values ----------

function DataTable({ series, unit }: { series: ChartSeries[]; unit: string }) {
  const t = useT("assistant");
  return (
    <div className={s.tableWrap}>
      <table className={s.table}>
        <thead>
          <tr>
            <th scope="col">{t("graphique.zone")}</th>
            <th scope="col">{t("graphique.annee")}</th>
            <th scope="col">{t("graphique.valeur")}</th>
            <th scope="col">{t("graphique.intervalle_court")}</th>
          </tr>
        </thead>
        <tbody>
          {series.flatMap((x) =>
            x.points.map((p) => (
              <tr key={`${x.pcode}-${p.year}-${p.kind}`}>
                <th scope="row">{x.name}</th>
                <td>
                  {schoolYear(p.year)}
                  {p.kind === "forecast" ? ` (${t("graphique.prevu")})` : ""}
                </td>
                <td>
                  {fmt(p.value, unitSuffix(unit))}
                  {p.signale ? ` (${t("graphique.signalee_court")})` : ""}
                </td>
                <td>{p.lo != null && p.hi != null ? t("graphique.intervalle_valeurs", { lo: fmt1(p.lo), hi: fmt(p.hi, unitSuffix(unit)) }) : ""}</td>
              </tr>
            )),
          )}
        </tbody>
      </table>
    </div>
  );
}
