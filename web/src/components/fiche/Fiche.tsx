"use client";

// Printable unit fiche: an A4 sheet on screen (light like paper, whatever the theme around it),
// one A4 page in print, in black and white. Identity with the situation map, a generated reading
// sentence, key figures of the latest year (each with its own school year), the forecast with its
// interval laid on the risk bands (filled only from forecast rows or `fiche`), four mini-charts
// built from the unit's real series and the sources. Beside it: print, black and white preview.
import Image from "next/image";
import Link from "next/link";
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { api, type Source } from "@/lib/api";
import { FORECAST_PALETTE, RISK_THRESHOLDS, riskIndex, riskIndexOf } from "@/lib/classify";
import { fmt as fmtBase, fmt1 as fmt1Base, ordinal, schoolYear } from "@/lib/format";
import { useLang, useT, type Translator } from "@/lib/i18n";
import { indicatorForRole } from "@/lib/indicators";
import { nfAxis } from "@/lib/series";
import type { GeoLevel, Indicator, IndicatorValues, Level, SeriesPoint, UnitCard } from "@/lib/types";
import { rankRanges } from "@/lib/uncertainty";
import { rankItems, useModelInfo, useProvinceTable } from "@/lib/useProvinceTable";
import { Icon } from "@/components/shell/icons";
import MtNotice from "@/components/shell/MtNotice";
import { Button, buttonClass } from "@/components/ui/Button";
import ThemeToggle from "@/components/ui/ThemeToggle";
import { observedRank } from "./ficheRank";
import f from "./fiche.module.css";

type State =
  | { status: "loading" }
  | { status: "error"; message: string }
  | {
      status: "ok";
      card: UnitCard;
      indicators: Indicator[];
      /** Dropout values of every unit of the same level (ranks, median); null when unavailable. */
      values: IndicatorValues | null;
      geo: GeoLevel | null;
      source: Source;
    };


// ---------- small helpers ----------

const byYear = (a: { year: number }, b: { year: number }) => a.year - b.year;

function observed(series: SeriesPoint[] | undefined): SeriesPoint[] {
  return (series ?? []).filter((p) => p.kind === "observed" && p.value != null).sort(byYear);
}

/** "2e" with a superscript suffix. */
function Ord({ n }: { n: number }) {
  const s = ordinal(n);
  return (
    <>
      {n}
      <sup>{s.slice(String(n).length)}</sup>
    </>
  );
}

/** Signed difference in points, one decimal: "+2,8 pt", "-0,4 pt". */
function points(d: number): string {
  const v = Math.round(d * 10) / 10;
  return `${v > 0 ? "+" : v < 0 ? "\u2212" : ""}${fmt1(Math.abs(v))}\u00a0pt`;
}

/** Minus sign U+2212 for negative numbers. */
const minus = (s: string) => s.replace(/^-/, "\u2212");
const fmt = (v: number | null | undefined, unit?: string) => minus(fmtBase(v, unit));
const fmt1 = (v: number | null | undefined) => minus(fmt1Base(v));

/** Counted units in the singular for 0 and 1 ("0 école", "1 personne"), French rule. */
const COUNT_UNITS = new Set(["écoles", "personnes", "habitants", "élèves"]);
function fmtCount(v: number | null | undefined, unit?: string): string {
  if (v != null && unit && COUNT_UNITS.has(unit) && Math.abs(v) < 2) return fmt(v, unit.slice(0, -1));
  return fmt(v, unit);
}

/** Levels with their own words in the "fiche" namespace (niveau.*, niveaux.*). */
const LEVEL_KEYS = new Set(["region", "region13", "province", "commune"]);

// ---------- key figures of context (each with its own latest year) ----------

interface ContextSpec {
  ids: string[];
  /** Key of the label in the "fiche" namespace. */
  label: string;
  /** Replaces the school year when the measure is dated otherwise. */
  dated?: string;
  /** Key of the remark in the "fiche" namespace. */
  remark?: string;
}

const CONTEXT: ContextSpec[] = [
  { ids: ["taux_achevement_primaire"], label: "contexte.achevement" },
  { ids: ["eleves_par_maitre_primaire"], label: "contexte.eleves_par_enseignant" },
  {
    ids: ["ecoles_fermees_primaire_province", "ecoles_fermees_primaire"],
    label: "contexte.ecoles_fermees",
    remark: "contexte.ecoles_fermees_remarque",
  },
  // CONASUR stopped publishing the situation by commune after March 2023: later school years
  // carry that last situation (see docs/sources/contexte.md).
  { ids: ["pdi_total"], label: "contexte.pdi", remark: "contexte.pdi_remarque" },
  { ids: ["pop_5_14", "wp_pop_5_14"], label: "contexte.population" },
  // One measure (2019), repeated every year in the data.
  { ids: ["incidence_pauvrete"], label: "contexte.pauvrete", dated: "2019" },
];

interface ContextRow {
  id: string;
  label: string;
  value: string;
  when: string;
  remark: string;
  estimated: boolean;
}

// ---------- mini-charts ----------

interface ChartSeries {
  id: string;
  name: string;
  points: SeriesPoint[];
}

interface ChartSpec {
  key: string;
  title: string;
  unit: string;
  kind: "line" | "bars";
  series: ChartSeries[];
  /** Missing years inside the series range are "non publié" (closed schools). */
  notPublished?: boolean;
  /** Shows the forecast column (dropout only). */
  forecast?: boolean;
  caption?: string;
}

function niceStep(max: number): number {
  const raw = max / 4;
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= raw) return m * p;
  return 10 * p;
}

/**
 * Second series (boys): a lighter blue of the observed ramp, dashed with hollow dots, so it reads
 * in grey print too (the forecast keeps the orange-red). Its label uses the darkest step.
 */
const SECOND = "var(--obs-3)";
const SECOND_INK = "var(--obs-4)";

/** Units written by this file, shown translated in the chart heads (API units are shown as they are). */
const UNIT_KEY: Record<string, string> = { "écoles": "ecoles.unite", personnes: "personnes.unite", "élèves": "eleves.unite" };

const axisLabel = (v: number) => (Math.abs(v) >= 1000 ? nfAxis.format(v) : fmt1(v));
const shortYear = (y: number) => schoolYear(y);

/** One letter per distinct (year, note) across the sheet; each note is listed once, under the first chart that shows it. */
interface SheetNotes {
  letter: Map<string, string>;
  list: { key: string; letter: string; year: number; value: number | null; unit: string; text: string; chart: string }[];
}
const noteKey = (p: SeriesPoint) => `${p.year}|${p.note}`;

function collectNotes(charts: ChartSpec[], years: number[]): SheetNotes {
  const out: SheetNotes = { letter: new Map(), list: [] };
  for (const c of charts)
    for (const s of c.series)
      for (const p of s.points)
        if (p.kind === "observed" && p.note && p.value != null && years.includes(p.year) && !out.letter.has(noteKey(p))) {
          const letter = String.fromCharCode(97 + out.list.length);
          out.letter.set(noteKey(p), letter);
          out.list.push({ key: noteKey(p), letter, year: p.year, value: p.value, unit: c.unit, text: p.note, chart: c.key });
        }
  return out;
}

function MiniChart({
  spec,
  years,
  fcYear,
  sheetNotes,
}: {
  spec: ChartSpec;
  years: number[];
  fcYear: number | null;
  sheetNotes: SheetNotes;
}) {
  const t = useT("fiche");
  const uid = useId().replace(/:/g, "");
  const W = 330;
  const H = 112;
  const m = { l: 32, r: 8, t: 14, b: 18 };
  const iw = W - m.l - m.r;
  const ih = H - m.t - m.b;
  const n = years.length;
  const step = iw / Math.max(1, n);
  const x = (y: number) => m.l + (years.indexOf(y) + 0.5) * step;
  const inRange = (p: SeriesPoint) => years.includes(p.year) && p.value != null;

  const all: number[] = [];
  for (const s of spec.series)
    for (const p of s.points)
      if (inRange(p)) {
        all.push(p.value!);
        if (p.hi != null) all.push(p.hi);
      }
  const maxV = Math.max(1, ...all);
  const st = niceStep(maxV);
  const top = Math.ceil(maxV / st) * st;
  const ys = (v: number) => m.t + ih - (Math.max(0, v) / top) * ih;
  const ticks: number[] = [];
  for (let v = 0; v <= top + st / 2; v += st) ticks.push(v);

  const notes = sheetNotes.list.filter((x) => x.chart === spec.key);
  // letters already drawn at a given year (two series sharing a note get one mark)
  const drawn = new Set<string>();

  const main = spec.series[0];
  const lastObs = observed(main.points).filter(inRange).at(-1) ?? null;
  const fcPoint =
    spec.forecast && fcYear != null
      ? main.points.find((p) => p.kind === "forecast" && p.year === fcYear && p.value != null) ?? null
      : null;

  const names = spec.series.map((s) => s.name);
  const label = t("graph.aria", {
    titre: spec.title,
    series: names.length === 2 ? t("graph.series_deux", { a: names[0], b: names[1] }) : names.join(", "),
    debut: shortYear(years[0]),
    fin: shortYear(years[n - 1]),
  });

  const out: ReactNode[] = [];
  // forecast column, behind everything
  if (fcPoint) {
    out.push(<rect key="fcz" className={f.fcZone} x={x(fcPoint.year) - step / 2} y={m.t} width={step} height={ih} />);
  }
  // grid and y axis
  ticks.forEach((v) => {
    out.push(
      <g key={`t${v}`}>
        <line className={f.gl} x1={m.l} x2={W - m.r} y1={ys(v)} y2={ys(v)} />
        <text className={f.ax} x={m.l - 4} y={ys(v) + 3} textAnchor="end">
          {axisLabel(v)}
        </text>
      </g>,
    );
  });
  // x axis labels (every other year, always the last)
  years.forEach((y, i) => {
    if (i % 2 === 0 || i === n - 1)
      out.push(
        <text key={`x${y}`} className={f.ax} x={x(y)} y={H - 4} textAnchor="middle">
          {shortYear(y)}
        </text>,
      );
  });


  if (spec.kind === "bars") {
    const s = main;
    const pts = s.points.filter(inRange);
    const first = pts[0]?.year;
    const last = pts.at(-1)?.year;
    years.forEach((y) => {
      const p = pts.find((q) => q.year === y);
      const bw = step * 0.62;
      const bx = x(y) - bw / 2;
      if (p) {
        const isLast = y === last;
        out.push(
          <g key={`b${y}`}>
            <rect className={isLast ? f.barLast : f.bar} x={bx} y={ys(p.value!)} width={bw} height={m.t + ih - ys(p.value!)} />
            {(top < 1000 || isLast) && (
              <text className={f.barVal} x={x(y)} y={ys(p.value!) - 3} textAnchor="middle">
                {top < 1000 ? fmt1(p.value) : fmt(p.value)}
              </text>
            )}
          </g>,
        );
      } else if (spec.notPublished && first != null && last != null && y > first && y < last) {
        out.push(
          <g key={`np${y}`}>
            <rect className={f.np} x={bx} y={m.t + ih - 12} width={bw} height={12} fill={`url(#h${uid})`} />
            <text className={f.ax} x={x(y)} y={m.t + ih - 15} textAnchor="middle">
              {t("graph.np")}
            </text>
          </g>,
        );
      }
    });
    out.push(<line key="base" className={f.base} x1={m.l} x2={W - m.r} y1={m.t + ih} y2={m.t + ih} />);
  } else {
    spec.series.forEach((s, si) => {
      const pts = observed(s.points).filter(inRange);
      // break the line where a year is missing
      let d = "";
      let prev: number | null = null;
      for (const p of pts) {
        const cmd = prev != null && years.indexOf(p.year) === years.indexOf(prev) + 1 ? "L" : "M";
        d += `${cmd}${x(p.year).toFixed(1)},${ys(p.value!).toFixed(1)}`;
        prev = p.year;
      }
      out.push(<path key={`l${s.id}`} className={si === 0 ? f.ln : f.ln2} style={si === 0 ? undefined : { stroke: SECOND }} d={d} />);
      pts.forEach((p) => {
        const nk = p.note ? noteKey(p) : "";
        const letter = nk && !drawn.has(nk) ? sheetNotes.letter.get(nk) : undefined;
        if (letter) drawn.add(nk);
        out.push(
          <g key={`p${s.id}${p.year}`}>
            <circle
              className={si === 0 && !p.note ? f.dot : f.dot2}
              style={si === 0 ? undefined : { stroke: SECOND }}
              cx={x(p.year)}
              cy={ys(p.value!)}
              r={si === 0 ? 2.2 : 1.8}
            />
            {letter && (
              <text className={f.noteMark} x={x(p.year) + 4} y={ys(p.value!) - 4}>
                {letter}
              </text>
            )}
          </g>,
        );
      });
    });
    // Two series: direct labels at the end of each line, kept apart (readable in grey print).
    if (spec.series.length === 2) {
      const ends = spec.series.map((s) => observed(s.points).filter(inRange).at(-1) ?? null);
      // A note letter at the last point takes that place: the key above the chart is enough then.
      if (ends[0] && ends[1] && !ends[0].note && !ends[1].note) {
        const ya = ys(ends[0].value!);
        const yb = ys(ends[1].value!);
        const gap = 11;
        const mid = (ya + yb) / 2;
        let [la, lb] = Math.abs(ya - yb) >= gap ? [ya, yb] : ya <= yb ? [mid - gap / 2, mid + gap / 2] : [mid + gap / 2, mid - gap / 2];
        // stay above the x axis labels
        const over = Math.max(la, lb) - (m.t + ih - 5);
        if (over > 0) [la, lb] = [la - over, lb - over];
        [la, lb].forEach((ly, si) => {
          const end = ends[si]!;
          out.push(
            <text key={`end${si}`} className={f.endLabel} x={x(end.year) + 5} y={ly + 3} style={si === 0 ? undefined : { fill: SECOND_INK }}>
              {spec.series[si].name}
            </text>,
          );
        });
      }
    }
    if (lastObs && spec.series.length === 1 && !fcPoint) {
      // Value of the last point, placed where it does not cross the line that comes into it: above
      // the point, else below it (when the x axis labels leave room), else right-aligned on the
      // chart's edge; a label that collides everywhere is left out (the table gives the value).
      const text = fmt(lastObs.value, spec.unit === "%" ? "%" : undefined);
      const xv = x(lastObs.year);
      const yv = ys(lastObs.value!);
      const w = text.length * 5.6;
      const pts = observed(main.points).filter(inRange);
      const prev = pts.length > 1 && years.indexOf(pts[pts.length - 2].year) === years.indexOf(lastObs.year) - 1 ? pts[pts.length - 2] : null;
      const crosses = (x0: number, x1: number, y0: number, y1: number) => {
        if (!prev) return false;
        const ax = x(prev.year);
        const ay = ys(prev.value!);
        for (let k = 0; k <= 24; k++) {
          const px = ax + ((xv - ax) * k) / 24;
          const py = ay + ((yv - ay) * k) / 24;
          if (px >= x0 - 1 && px <= x1 + 1 && py >= y0 - 1 && py <= y1 + 1) return true;
        }
        return false;
      };
      const axisTop = m.t + ih + 4;
      const spots: { x: number; y: number; anchor: "middle" | "end" }[] = [
        { x: xv, y: yv - 6, anchor: "middle" },
        { x: xv, y: yv + 12, anchor: "middle" },
        { x: W - 1, y: yv - 6, anchor: "end" },
      ];
      const spot = spots.find((c) => {
        const x0 = c.anchor === "middle" ? c.x - w / 2 : c.x - w;
        const x1 = c.anchor === "middle" ? c.x + w / 2 : c.x;
        const y0 = c.y - 9;
        return y0 >= 0 && c.y <= axisTop && x1 <= W && !crosses(x0, x1, y0, c.y + 2);
      });
      if (spot) {
        out.push(
          <text key="lastv" className={f.lastVal} x={spot.x} y={spot.y} textAnchor={spot.anchor}>
            {text}
          </text>,
        );
      }
    }
    if (fcPoint && lastObs) {
      // Forecast fan: from the last observed point to the 80 % interval of the forecast year.
      const x0 = x(lastObs.year).toFixed(1);
      const y0 = ys(lastObs.value!).toFixed(1);
      const x1 = x(fcPoint.year).toFixed(1);
      out.push(
        <g key="fc">
          {fcPoint.lo != null && fcPoint.hi != null && (
            <>
              <path className={f.fan} d={`M${x0},${y0}L${x1},${ys(fcPoint.hi).toFixed(1)}L${x1},${ys(fcPoint.lo).toFixed(1)}Z`} />
              <g className={f.fcBand}>
                <line x1={x(fcPoint.year)} x2={x(fcPoint.year)} y1={ys(fcPoint.lo)} y2={ys(fcPoint.hi)} />
                <line x1={x(fcPoint.year) - 4} x2={x(fcPoint.year) + 4} y1={ys(fcPoint.lo)} y2={ys(fcPoint.lo)} />
                <line x1={x(fcPoint.year) - 4} x2={x(fcPoint.year) + 4} y1={ys(fcPoint.hi)} y2={ys(fcPoint.hi)} />
              </g>
            </>
          )}
          <path
            className={f.lnFc}
            d={`M${x(lastObs.year).toFixed(1)},${ys(lastObs.value!).toFixed(1)}L${x(fcPoint.year).toFixed(1)},${ys(fcPoint.value!).toFixed(1)}`}
          />
          <circle className={f.dotFc} cx={x(fcPoint.year)} cy={ys(fcPoint.value!)} r={2.6} />
        </g>,
      );
    }
  }

  return (
    <figure className={f.chartBox}>
      <figcaption className={f.chartHead}>
        <h3>{spec.title}</h3>
        <span>{spec.unit === "%" ? t("graph.en_pct") : UNIT_KEY[spec.unit] ? t(UNIT_KEY[spec.unit]) : spec.unit}</span>
      </figcaption>
      {spec.series.length > 1 && (
        <p className={f.chartKey}>
          {spec.series.map((s, i) => (
            <span key={s.id}>
              <i className={i === 0 ? f.kLine : f.kDash} style={i === 0 ? undefined : { borderTopColor: SECOND }} aria-hidden="true" />{" "}
              {s.name}
            </span>
          ))}
        </p>
      )}
      <svg className={f.chart} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>
        <defs>
          <pattern id={`h${uid}`} width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width="5" height="5" fill="var(--nodata-bg)" />
            <line x1="0" y1="0" x2="0" y2="5" stroke="var(--nodata-line)" strokeWidth="1.4" />
          </pattern>
        </defs>
        {out}
      </svg>
      {notes.length > 0 && (
        <ol className={f.notes}>
          {notes.map((x) => (
            <li key={x.key}>
              <b>{x.letter}</b> {schoolYear(x.year)} ({fmt(x.value, x.unit === "%" ? "%" : undefined)})&nbsp;: {x.text}
            </li>
          ))}
        </ol>
      )}
      {spec.caption && <p className={f.cap}>{spec.caption}</p>}
      {fcPoint && (
        <p className={f.cap}>
          {fcPoint.lo != null && fcPoint.hi != null
            ? fcPoint.hi >= 100
              ? t("graph.prevision_ecretee", { annee: schoolYear(fcPoint.year), valeur: fmt(fcPoint.value, "%"), bas: fmt(fcPoint.lo, "%") })
              : t("graph.prevision_intervalle", {
                  annee: schoolYear(fcPoint.year),
                  valeur: fmt(fcPoint.value, "%"),
                  bas: fmt1(fcPoint.lo),
                  haut: fmt(fcPoint.hi, "%"),
                })
            : t("graph.prevision", { annee: schoolYear(fcPoint.year), valeur: fmt(fcPoint.value, "%") })}
        </p>
      )}
    </figure>
  );
}

// ---------- situation map ----------

type Ring = number[][];

function rings(geom: GeoLevel["features"][number]["geometry"]): Ring[] {
  if (!geom) return [];
  if (geom.type === "Polygon") return geom.coordinates as Ring[];
  if (geom.type === "MultiPolygon") return (geom.coordinates as Ring[][]).flat();
  return [];
}

function SituationMap({ geo, pcode, name }: { geo: GeoLevel; pcode: string; name: string }) {
  const paths = useMemo(() => {
    let x0 = Infinity,
      x1 = -Infinity,
      y0 = Infinity,
      y1 = -Infinity;
    for (const ft of geo.features)
      for (const r of rings(ft.geometry))
        for (const [lon, lat] of r) {
          if (lon < x0) x0 = lon;
          if (lon > x1) x1 = lon;
          if (lat < y0) y0 = lat;
          if (lat > y1) y1 = lat;
        }
    const k = Math.cos((((y0 + y1) / 2) * Math.PI) / 180);
    const W = 200;
    const s = W / ((x1 - x0) * k);
    const H = (y1 - y0) * s;
    const list = geo.features.map((ft) => {
      let d = "";
      for (const r of rings(ft.geometry)) {
        let px = NaN,
          py = NaN,
          seg = "";
        for (const [lon, lat] of r) {
          const X = (lon - x0) * k * s;
          const Y = (y1 - lat) * s;
          if (seg && Math.abs(X - px) < 0.7 && Math.abs(Y - py) < 0.7) continue;
          seg += `${seg ? "L" : "M"}${X.toFixed(1)},${Y.toFixed(1)}`;
          px = X;
          py = Y;
        }
        d += `${seg}Z`;
      }
      return { pcode: ft.properties.pcode, d };
    });
    return { list, W, H };
  }, [geo]);
  const t = useT("fiche");
  const on = paths.list.find((p) => p.pcode === pcode);
  return (
    <figure className={f.loc}>
      <svg viewBox={`-2 -2 ${paths.W + 4} ${paths.H + 4}`} role="img" aria-label={t("carte.aria", { nom: name })}>
        {paths.list.map((p) => (
          <path key={p.pcode} d={p.d} className={f.locUnit} />
        ))}
        {on && <path d={on.d} className={f.locOn} />}
      </svg>
      <figcaption>{t("carte.legende")}</figcaption>
    </figure>
  );
}

// ---------- the fiche ----------

export default function Fiche({ pcode }: { pcode: string }) {
  const t = useT("fiche");
  const [state, setState] = useState<State>({ status: "loading" });
  const [today, setToday] = useState("");
  // Black and white preview of the printed page; the sheet is revealed from the left (clip-path).
  const [mono, setMono] = useState(false);
  const sheetRef = useRef<HTMLElement>(null);
  const toggleMono = () => {
    setMono((v) => !v);
    const el = sheetRef.current;
    if (el && !window.matchMedia("(prefers-reduced-motion: reduce)").matches)
      el.animate([{ clipPath: "inset(0 100% 0 0)" }, { clipPath: "inset(0)" }], { duration: 520, easing: "cubic-bezier(0.16, 1, 0.3, 1)" });
  };

  useEffect(() => {
    setToday(new Intl.DateTimeFormat("fr-FR", { dateStyle: "long" }).format(new Date()));
  }, []);

  useEffect(() => {
    const ctrl = new AbortController();
    const { signal } = ctrl;
    setState({ status: "loading" });
    (async () => {
      const [u, ind] = await Promise.all([api.unit(pcode, signal), api.indicators(signal)]);
      const card = u.data;
      const abId = indicatorForRole("abandon", Object.keys(card.series));
      const geoLevel: Level = card.level;
      const [vals, geo] = await Promise.all([
        abId ? api.values(abId, card.level, signal).catch(() => null) : Promise.resolve(null),
        api.geo(geoLevel, signal).catch(() => null),
      ]);
      if (signal.aborted) return;
      const demo = [u, ind, vals, geo].some((r) => r?.source === "demo");
      setState({
        status: "ok",
        card,
        indicators: ind.data,
        values: vals?.data ?? null,
        geo: geo?.data ?? null,
        source: demo ? "demo" : "api",
      });
    })().catch((err: unknown) => {
      if (signal.aborted) return;
      setState({ status: "error", message: err instanceof Error ? err.message : String(err) });
    });
    return () => ctrl.abort();
  }, [pcode]);

  const card = state.status === "ok" ? state.card : null;

  // The browser uses the document title as the default PDF file name.
  useEffect(() => {
    if (card) document.title = t("titre_document", { nom: card.name, code: card.pcode });
  }, [card, t]);

  const view = useMemo(() => {
    if (state.status !== "ok") return null;
    const { card, indicators, values } = state;
    const byId = new Map(indicators.map((i) => [i.id, i]));
    const ids = Object.keys(card.series);
    const abId = indicatorForRole("abandon", ids);
    const abInd = abId ? byId.get(abId) : undefined;
    const ab = abId ? card.series[abId] : [];
    const abObs = observed(ab);
    const cur = abObs.at(-1) ?? null;
    const prev = cur ? abObs.find((p) => p.year === cur.year - 1) ?? null : null;
    const fcYear = cur ? cur.year + 1 : null;
    const fc = fcYear != null ? ab.find((p) => p.kind === "forecast" && p.year === fcYear && p.value != null) ?? null : null;
    // Observed rank as in the atlas: units of the map layer, values with a note left out.
    const units = state.geo ? state.geo.features.map((ft) => ft.properties) : [];
    const rank = cur && values && units.length ? observedRank(units, values.rows, cur.year, card.pcode, abInd ?? null) : null;
    const med = rank?.median ?? null;

    // Forecast rank and risk class come from the API, as in the atlas.
    const fcRank =
      card.fiche?.rank != null && card.fiche.n != null ? { rank: card.fiche.rank, n: card.fiche.n, tie: !!card.fiche.tie } : null;
    const riskClass = card.fiche?.risk_class ?? fc?.risk_class ?? null;
    const unstable = card.fiche?.instable ? (card.fiche.annees_signalees ?? []) : null;

    // context rows
    const context: ContextRow[] = [];
    for (const c of CONTEXT) {
      const id = c.ids.find((i) => observed(card.series[i]).length > 0);
      if (!id) continue;
      const p = observed(card.series[id]).at(-1)!;
      const ind = byId.get(id);
      context.push({
        id,
        label: t(c.label),
        value: fmtCount(p.value, ind?.unit),
        when: c.dated ?? schoolYear(p.year),
        remark: c.remark ? t(c.remark) : "",
        estimated: !!p.is_estimated,
      });
    }
    const whenSet = new Set([cur ? schoolYear(cur.year) : null, ...context.map((r) => r.when)].filter(Boolean));

    // chart x range: from the first dropout year to the forecast year
    const firstYear = abObs[0]?.year ?? 2016;
    const lastYear = fcYear ?? Math.max(firstYear, ...ids.flatMap((i) => observed(card.series[i]).map((p) => p.year)));
    const years: number[] = [];
    for (let y = firstYear; y <= lastYear && years.length < 12; y++) years.push(y);

    const S = (id: string | null, name: string): ChartSeries | null =>
      id && card.series[id] ? { id, name, points: [...card.series[id]].sort(byYear) } : null;
    const enough = (s: ChartSeries | null) =>
      !!s && s.points.filter((p) => p.kind === "observed" && p.value != null && years.includes(p.year)).length >= 2;
    const startNote = (s: ChartSeries) => {
      const first = observed(s.points).find((p) => years.includes(p.year));
      return first && first.year > years[0] ? t("graph.depuis", { annee: schoolYear(first.year) }) : undefined;
    };

    const candidates: (ChartSpec | null)[] = [];
    const sAb = S(abId, t("serie.ensemble"));
    if (enough(sAb))
      candidates.push({ key: "ab", title: t("graph.taux_abandon"), unit: "%", kind: "line", series: [sAb!], forecast: true });
    const sF = S(indicatorForRole("abandon_filles", ids), t("serie.filles"));
    const sG = S(indicatorForRole("abandon_garcons", ids), t("serie.garcons"));
    if (enough(sF) && enough(sG)) {
      const lf = observed(sF!.points).at(-1);
      const lg = observed(sG!.points).find((p) => p.year === lf?.year);
      candidates.push({
        key: "fg",
        title: t("graph.filles_garcons"),
        unit: "%",
        kind: "line",
        series: [sF!, sG!],
        caption:
          lf && lg && lf.value != null && lg.value != null
            ? t("graph.ecart", { annee: schoolYear(lf.year), ecart: points(lf.value - lg.value) })
            : undefined,
      });
    }
    const fermId = ["ecoles_fermees_primaire_province", "ecoles_fermees_primaire"].find((i) => card.series[i]) ?? null;
    const sFerm = S(fermId, t("serie.ecoles_fermees"));
    const fermPts = sFerm ? observed(sFerm.points).filter((p) => years.includes(p.year)) : [];
    const fermGap =
      fermPts.length > 1 && fermPts.at(-1)!.year - fermPts[0].year + 1 > fermPts.length;
    if (enough(sFerm))
      candidates.push({
        key: "ferm",
        title: t("graph.ecoles_fermees"),
        unit: "écoles",
        kind: "bars",
        series: [sFerm!],
        notPublished: true,
        caption: [startNote(sFerm!), fermGap ? t("graph.np_note") : null]
          .filter(Boolean)
          .join(" "),
      });
    const lineSpec = (id: string | null, title: string, unitFallback: string): ChartSpec | null => {
      const s = S(id, title);
      if (!enough(s)) return null;
      return { key: id!, title, unit: byId.get(id!)?.unit ?? unitFallback, kind: "line", series: [s!], caption: startNote(s!) };
    };
    candidates.push(lineSpec(indicatorForRole("eleves_par_maitre", ids), t("graph.eleves_par_enseignant"), "élèves"));
    candidates.push(lineSpec(ids.includes("taux_achevement_primaire") ? "taux_achevement_primaire" : null, t("graph.achevement"), "%"));
    const sPdi = S(ids.includes("pdi_total") ? "pdi_total" : null, t("serie.pdi"));
    if (enough(sPdi))
      candidates.push({
        key: "pdi",
        title: t("graph.pdi"),
        unit: "personnes",
        kind: "bars",
        series: [sPdi!],
        caption: [startNote(sPdi!), t("graph.pdi_note")].filter(Boolean).join(" "),
      });
    candidates.push(lineSpec(indicatorForRole("redoublement", ids), t("graph.redoublement"), "%"));
    const charts = candidates.filter((c): c is ChartSpec => c != null).slice(0, 4);

    // sources actually used on the sheet
    const used = new Set<string>([
      ...(abId ? [abId] : []),
      ...context.map((r) => r.id),
      ...charts.flatMap((c) => c.series.map((s) => s.id)),
    ]);
    const sources = [...new Set([...used].map((i) => byId.get(i)?.source).filter((s): s is string => !!s))];

    const notes = collectNotes(charts, years);
    const estimated = !!cur?.is_estimated;
    return {
      notes, abInd, cur, prev, fc, fcYear, rank, med, fcRank, riskClass, unstable, context, whenSet, years, charts, sources, estimated };
  }, [state, t]);

  const levelKey = card ? (LEVEL_KEYS.has(card.level) ? card.level : "unite") : "province";
  const levelWord = t(`niveau.${levelKey}`);
  const levelPlural = t(`niveaux.${levelKey}`);
  const region = card?.parents.find((p) => p.level === "region") ?? card?.parents[0] ?? null;
  const former =
    card?.former && card.level !== "region13"
      ? [
          card.former.region ? t("ancien.region", { nom: card.former.region }) : null,
          card.former.province && card.level !== "region" ? t("ancien.province", { nom: card.former.province }) : null,
        ]
          .filter(Boolean)
          .join(", ")
      : "";
  const demo = state.status === "ok" && state.source === "demo";
  // Back to the atlas on this unit, in the reader's language.
  const tc = useT("common");
  const ts = useT("shell");
  const { lang } = useLang();
  const backQs = new URLSearchParams({ unit: card?.pcode ?? pcode });
  if (lang !== "fr") backQs.set("lang", lang);
  const backHref = `/?${backQs.toString()}`;

  // reading sentence, generated from the data only
  let reading: ReactNode = null;
  if (card && view?.cur) {
    const { cur, prev, rank, med } = view;
    reading = (
      <>
        {t("lecture.debut", { annee: schoolYear(cur.year) })} <b>{fmt(cur.value, "%")}</b>
        {rank?.rank != null ? (
          <>
            , <Ord n={rank.rank} /> {t("lecture.rang_sur", { n: rank.n, niveaux: levelPlural })}
          </>
        ) : rank ? (
          <>, {t("lecture.non_classee")}</>
        ) : null}
        .{prev && prev.value != null && !prev.note ? ` ${t("lecture.precedent", { valeur: fmt(prev.value, "%"), annee: schoolYear(prev.year) })}` : ""}
        {med != null && rank
          ? rank.flagged > 0
            ? ` ${t("lecture.mediane_classees", { n: rank.n, niveaux: levelPlural, valeur: fmt(med, "%") })}`
            : ` ${t("lecture.mediane", { niveaux: levelPlural, valeur: fmt(med, "%") })}`
          : ""}
        {view.estimated && card.former?.province
          ? ` ${t("lecture.estimee", { niveau: levelWord, nom: card.former.province })}`
          : ""}
        {cur.note ? ` ${cur.note}` : ""}
      </>
    );
  }


  const fc = view?.fc ?? null;
  const fcIdx = view ? riskIndex(view.riskClass) : -1;

  return (
    <div className={f.page}>
      <MtNotice />
      <header className={f.toolbar}>
        <Link href={backHref} className={f.brand} aria-label={ts("marque.accueil")}>
          <Image className={f.logoLight} src="/brand/logo.svg" alt="" width={107} height={28} unoptimized />
          <Image className={f.logoDark} src="/brand/logo-dark.svg" alt="" width={107} height={28} unoptimized />
        </Link>
        <span className={f.spacer} />
        {demo && (
          <span className={f.demo} role="status">
            {t("demo")}
          </span>
        )}
        <Link href={backHref} className={buttonClass({ variant: "ghost", className: f.hideSm })} {...tc.attrs("action.retour_carte")}>
          <Icon name="carte" size="md" />
          {tc("action.retour_carte")}
        </Link>
        <ThemeToggle />
      </header>

      <main className={f.layout}>
        <article
          ref={sheetRef}
          className={`${f.sheet} ${mono ? f.mono : ""}`}
          aria-busy={state.status === "loading"}
          aria-label={t("aria.feuille")}
        >
          {state.status === "loading" && <p className={f.status}>{t("etat.chargement")}</p>}
          {state.status === "error" && (
            <p className={f.error} role="alert">
              {t("etat.erreur", { code: pcode, message: state.message })}
            </p>
          )}

          {card && view && (
            <>
              <div className={f.top}>
                <Image className={f.topLogo} src="/brand/logo.svg" alt={t("logo_alt")} width={137} height={36} unoptimized />
                <span className={f.topMeta}>
                  {today ? t("haut.fiche_date", { niveau: levelWord, date: today }) : t("haut.fiche", { niveau: levelWord })}
                </span>
              </div>

              <header className={f.head}>
                <div className={f.ident}>
                  <h1>{card.name}</h1>
                  <dl className={f.meta}>
                    {region && region.pcode !== card.pcode && (
                      <div>
                        <dt>{tc(LEVEL_KEYS.has(region.level) ? `niveau.${region.level}` : "niveau.region")}</dt>
                        <dd>{region.name}</dd>
                      </div>
                    )}
                    <div>
                      <dt>{t("meta.code")}</dt>
                      <dd>{card.pcode}</dd>
                    </div>
                    {former && (
                      <div>
                        <dt>{t("meta.avant_2025")}</dt>
                        <dd>{former}</dd>
                      </div>
                    )}
                    {view.estimated && (
                      <div>
                        <dt>{t("meta.valeurs")}</dt>
                        <dd>{t("meta.estimees")}</dd>
                      </div>
                    )}
                  </dl>
                  {reading && <p className={f.reading}>{reading}</p>}
                </div>
                {state.status === "ok" && state.geo && <SituationMap geo={state.geo} pcode={card.pcode} name={card.name} />}
              </header>

              {view.cur ? (
                <section className={f.band} aria-label={t("bande.aria")}>
                  <div>
                    <span className={f.k}>{t("bande.taux", { annee: schoolYear(view.cur.year) })}</span>
                    <span className={f.v}>{fmt(view.cur.value, "%")}</span>
                    <span className={f.d}>{t("bande.classes")}</span>
                  </div>
                  <div>
                    <span className={f.k}>{t("bande.sur_un_an")}</span>
                    <span className={f.v}>
                      {view.prev?.value != null && view.cur.value != null && !view.prev.note && !view.cur.note
                        ? points(view.cur.value - view.prev.value)
                        : tc("mention.nd")}
                    </span>
                    <span className={f.d}>
                      {view.prev?.note || view.cur.note
                        ? t("bande.variation_signalee")
                        : t("bande.par_rapport", { annee: schoolYear(view.cur.year - 1) })}
                    </span>
                  </div>
                  <div>
                    <span className={f.k}>{t("bande.rang")}</span>
                    <span className={f.v}>
                      {view.rank?.rank != null ? (
                        <>
                          <Ord n={view.rank.rank} /> <small>{t("rang.sur", { n: view.rank.n })}</small>
                        </>
                      ) : view.rank ? (
                        t("bande.non_classee")
                      ) : (
                        tc("mention.nd")
                      )}
                    </span>
                    <span className={f.d}>
                      {view.rank && view.rank.rank == null
                        ? t("bande.rang_signalee")
                        : view.rank && view.rank.flagged > 0
                          ? t("bande.rang_lecture_signalees", { count: view.rank.flagged, niveau: levelWord, niveaux: levelPlural })
                          : t("bande.rang_lecture")}
                    </span>
                  </div>
                  <div>
                    <span className={f.k}>{t("bande.mediane", { niveaux: levelPlural })}</span>
                    <span className={f.v}>{fmt(view.med, "%")}</span>
                    <span className={f.d}>
                      {view.rank && view.rank.flagged > 0
                        ? t("bande.mediane_classees", { annee: schoolYear(view.cur.year), n: view.rank.n })
                        : schoolYear(view.cur.year)}
                    </span>
                  </div>
                </section>
              ) : (
                <p className={f.reading}>{t("bande.pas_de_taux")}</p>
              )}

              {view.fcYear != null && fc && (
                <section className={f.fcSec} aria-label={t("prevision.titre", { annee: schoolYear(view.fcYear) })}>
                  <div className={f.fcMain}>
                    <h2>{t("prevision.titre", { annee: schoolYear(view.fcYear) })}</h2>
                    <p className={f.fcLine}>
                      <span className={f.bigFc}>{fmt(fc.value, "%")}</span>
                      {view.riskClass && (
                        <span className={f.risk}>
                          <i className={f.sw} style={{ background: fcIdx >= 0 ? FORECAST_PALETTE[fcIdx] : undefined }} aria-hidden="true" />
                          {t("prevision.risque", { classe: riskWord(tc, view.riskClass) })}
                        </span>
                      )}
                      {view.unstable && <span className="badge-instable">{tc("mention.instable")}</span>}
                    </p>
                    {fc.lo != null && fc.hi != null && fc.value != null && <Interval lo={fc.lo} v={fc.value} hi={fc.hi} />}
                    <p className={f.fcText}>
                      {fc.lo != null && fc.hi != null ? (
                        <>
                          {t("prevision.intervalle")}{" "}
                          <b>
                            {fc.hi >= 100
                              ? t("prevision.plus_de", { bas: fmt(fc.lo, "%") })
                              : t("prevision.de_a", { bas: fmt1(fc.lo), haut: fmt(fc.hi, "%") })}
                          </b>
                          , {t("prevision.chances", { classes: possibleClasses(t, tc, fc.lo, fc.hi) })}
                        </>
                      ) : (
                        t("prevision.intervalle_nd")
                      )}{" "}
                      {t("prevision.rang")}{" "}
                      {view.fcRank ? (
                        <>
                          <b>
                            <Ord n={view.fcRank.rank} /> {t("rang.sur", { n: view.fcRank.n })}
                          </b>
                          {view.fcRank.tie ? <> {t("rang.ex_aequo")}</> : null}
                          {card.level === "province" && <ProbableRank pcode={card.pcode} />}.
                        </>
                      ) : (
                        tc("mention.nd")
                      )}
                    </p>
                    {view.unstable && (
                      <p className={f.fcText}>
                        {t("prevision.instable", { n: view.unstable.length, annees: view.unstable.map((y) => schoolYear(y)).join(", ") })}
                      </p>
                    )}
                  </div>
                  {view.cur?.value != null && !view.cur.note && (
                    <div className={f.fcSide}>
                      <Pupils n={view.cur.value} />
                      <p className={f.fcText}>
                        <b>{t("prevision.eleves_sur_100", { n: Math.round(view.cur.value) })}</b>{" "}
                        {t("prevision.ont_quitte", { annee: schoolYear(view.cur.year) })}
                      </p>
                    </div>
                  )}
                </section>
              )}

              {view.context.length > 0 && (
                <section className={f.ctx} aria-labelledby="fiche-contexte">
                  <div className={f.secHead}>
                    <h2 id="fiche-contexte">{t("contexte.titre")}</h2>
                    <span>
                      {view.whenSet.size > 1 ? t("contexte.derniere_valeur_diverse") : t("contexte.derniere_valeur")}
                    </span>
                  </div>
                  <dl className={f.ctxGrid}>
                    {view.context.map((r) => (
                      <div key={r.id}>
                        <dt>{r.label}</dt>
                        <dd>
                          <span className={f.num}>
                            {r.value}
                            {r.estimated ? <abbr title={t("contexte.valeur_estimee")}>*</abbr> : null}
                          </span>{" "}
                          <span className={f.when}>{r.when}</span>
                          {r.remark && <span className={f.remark}>{r.remark}</span>}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </section>
              )}

              {view.charts.length > 0 && (
                <section className={f.charts} aria-label={t("graph.aria_section")}>
                  {view.charts.map((c) => (
                    <MiniChart key={c.key} spec={c} years={view.years} fcYear={view.fcYear} sheetNotes={view.notes} />
                  ))}
                </section>
              )}

              <footer className={f.foot}>
                <p>
                  <b>{t("pied.sources")}</b> {view.sources.join(" ; ")}
                  {view.sources.length ? " ; " : ""}
                  {t("pied.contours")}
                </p>
                <p>
                  <b>{t("pied.lecture_titre")}</b>{" "}
                  {t("pied.lecture", {
                    annee: schoolYear(view.cur?.year ?? 2023),
                    annuaire: schoolYear((view.cur?.year ?? 2023) + 1),
                  })}
                  {view.context.some((r) => r.estimated) ? ` ${t("pied.estimee")}` : ""}
                  {demo ? ` ${t("demo")}.` : ""}
                </p>
              </footer>
            </>
          )}
        </article>

        <aside className={f.aside} aria-label={t("actions.aria")}>
          <div className={f.card}>
            <h2>{t("actions.titre")}</h2>
            <Button variant="primary" icon="print" onClick={() => window.print()} disabled={!card}>
              {t("actions.imprimer")}
            </Button>
            <Button icon="report" aria-pressed={mono} onClick={toggleMono} disabled={!card}>
              {t("actions.noir_blanc")}
            </Button>
            <Link href={backHref} className={buttonClass({ variant: "ghost" })} {...tc.attrs("action.retour_carte")}>
              <Icon name="carte" size="md" />
              {tc("action.retour_carte")}
            </Link>
          </div>
          <div className={f.card}>
            <h2>{t("impression.titre")}</h2>
            <ul>
              <li>{t("impression.a4")}</li>
              <li>{t("impression.noir_blanc")}</li>
              <li>{t("impression.traits")}</li>
              <li>{t("impression.clair")}</li>
              <li>{t("impression.boutons")}</li>
            </ul>
          </div>
        </aside>
      </main>
    </div>
  );
}

/** Keys of the risk classes in the "common" namespace, in the order of the classes (lib/classify). */
const RISK_KEYS = ["risque.faible", "risque.modere", "risque.eleve", "risque.tres_eleve"] as const;

/** Risk class word in the reader's language (the class from the API is French). */
function riskWord(tc: Translator, cls: string): string {
  const i = riskIndex(cls);
  return i >= 0 ? tc(RISK_KEYS[i]) : cls;
}

/** Class words a forecast interval spans: "modéré à très élevé". */
function possibleClasses(t: Translator, tc: Translator, lo: number, hi: number): string {
  const a = Math.max(0, riskIndexOf(lo));
  const b = Math.max(a, riskIndexOf(Math.min(hi, 99.9)));
  return a === b ? tc(RISK_KEYS[a]) : t("prevision.classes_de_a", { a: tc(RISK_KEYS[a]), b: tc(RISK_KEYS[b]) });
}

/**
 * The forecast interval laid on the four risk bands (thresholds 5, 10 and 20 %), point for the
 * forecast. The scale reaches the next multiple of 20 above the upper bound (40 % at least, 100 %
 * at most); the sentence under it carries the exact values.
 */
function Interval({ lo, v, hi }: { lo: number; v: number; hi: number }) {
  const t = useT("fiche");
  const max = Math.min(100, Math.max(40, Math.ceil(hi / 20) * 20));
  const p = (x: number) => `${Math.max(0, Math.min(100, (x / max) * 100)).toFixed(2)}%`;
  const edges = [0, ...RISK_THRESHOLDS, max];
  const label = t("intervalle.aria", { valeur: fmt(v, "%"), bas: fmt1(lo), haut: fmt(Math.min(hi, 100), "%") });
  return (
    <div className={f.ivlWrap}>
      <div className={f.ivl} role="img" aria-label={label}>
        <div className={f.bands}>
          {edges.slice(0, -1).map((a, i) => (
            <span key={a} style={{ width: `${((edges[i + 1] - a) / max) * 100}%`, background: FORECAST_PALETTE[i] }} />
          ))}
        </div>
        <div className={f.span} style={{ left: p(lo), width: `calc(${p(hi)} - ${p(lo)})` }} />
        <div className={f.pt} style={{ left: p(v) }} />
      </div>
      <div className={f.scale} aria-hidden="true">
        {[0, ...RISK_THRESHOLDS].map((x) => (
          <span key={x} style={{ left: p(x) }}>
            {x}
          </span>
        ))}
        <span style={{ left: "100%" }}>{max}&nbsp;%</span>
      </div>
    </div>
  );
}

/** One hundred pupils, the observed share of them filled (rounded); the sentence beside says it. */
function Pupils({ n }: { n: number }) {
  const k = Math.max(0, Math.min(100, Math.round(n)));
  return (
    <div className={f.pupils} aria-hidden="true">
      {Array.from({ length: 100 }, (_, i) => (
        <i key={i} className={i < k ? f.on : undefined} style={i < k ? { animationDelay: `${i * 14}ms` } : undefined} />
      ))}
    </div>
  );
}

/**
 * Probable forecast rank (10th to 90th percentile of the seeded draws), computed exactly as in the
 * atlas: same province table, same pcode order, same residuals of GET /model, same seed. Nothing
 * is shown until everything is loaded, nor when /model gives no residuals.
 */
function ProbableRank({ pcode }: { pcode: string }) {
  const t = useT("fiche");
  const table = useProvinceTable();
  const model = useModelInfo();
  const range = useMemo(() => {
    if (table.status !== "ready" || !model?.residuals) return null;
    const d = table.data;
    return rankRanges(rankItems(d.table, d.pcodes, d.forecastYear), model.residuals)[pcode] ?? null;
  }, [table, model, pcode]);
  if (!range) return null;
  return (
    <>
      , {t("prevision.probablement_entre")} <Ord n={range.p10} /> {t("prevision.et")} <Ord n={range.p90} />
    </>
  );
}
