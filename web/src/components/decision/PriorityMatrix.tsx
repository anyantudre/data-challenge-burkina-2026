"use client";
// Prioritisation matrix, forecast rate against expected dropouts (lib/volume.ts). Four named
// quadrants with adjustable thresholds (10 % and the median volume by default). Hovering a point
// or a list row sets mapBus.hover; the map does the same, so both views stay in step. A click
// opens the unit. Hollow point: volume estimated from the 5 to 14 population.
import { useMemo, useState } from "react";
import {
  CartesianGrid,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { PALETTE } from "@/lib/classify";
import { numberFormat, schoolYear } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { mapBus, useMapState, type MapBus } from "@/lib/mapBus";
import { fmtRate, useProvinceTable, yearLabel } from "@/lib/useProvinceTable";
import { expectedDropouts, median, quadrantOf, type Quadrant, type VolumeRow } from "@/lib/volume";
import s from "./decision.module.css";

const QUADRANTS: Quadrant[] = ["urgence", "poche", "masse", "veille"];
const QUADRANT_KEY: Record<Quadrant, string> = { urgence: "urgence", poche: "poche", masse: "masse", veille: "veille" };
const nf0 = numberFormat({ maximumFractionDigits: 0 });
const nfAxis = numberFormat({ notation: "compact", maximumFractionDigits: 1 });
const MUTED = "#5d646c";
const RULE = "#d6d9dd";
const RULE_STRONG = "#9aa1a8";
const INK = "#16191d";

export interface PriorityMatrixProps {
  bus?: MapBus;
  hideTitle?: boolean;
}

interface Point extends VolumeRow {
  name: string;
}

function parseNumber(v: string): number | null {
  const n = Number(v.replace(/\s| /g, "").replace(",", "."));
  return v.trim() !== "" && Number.isFinite(n) ? n : null;
}

export default function PriorityMatrix({ bus = mapBus, hideTitle }: PriorityMatrixProps) {
  const t = useT("decision");
  const tc = useT("common");
  const state = useMapState(bus);
  const table = useProvinceTable();
  const data = table.status === "ready" ? table.data : null;

  const points: Point[] = useMemo(() => {
    if (!data) return [];
    return expectedDropouts(data.table, data.forecastYear, data.pcodes).map((r) => ({ ...r, name: data.byPcode[r.pcode]?.name ?? r.pcode }));
  }, [data]);

  const medVol = useMemo(() => median(points.map((p) => p.volume)), [points]);
  const [tx, setTx] = useState(10);
  const [vyUser, setVyUser] = useState<number | null>(null);
  const vy = vyUser ?? (medVol != null ? Math.round(medVol) : 0);

  const maxX = Math.max(25, ...points.map((p) => p.taux));
  const maxY = Math.max(1, ...points.map((p) => p.volume));
  const xTop = Math.ceil(maxX / 5) * 5;
  const yTop = (() => {
    const step = 10 ** Math.floor(Math.log10(maxY));
    return Math.ceil(maxY / step) * step;
  })();

  const groups = useMemo(() => {
    const g: Record<Quadrant, Point[]> = { urgence: [], poche: [], masse: [], veille: [] };
    for (const p of points) g[quadrantOf(p, tx, vy)].push(p);
    for (const q of QUADRANTS) g[q].sort((a, b) => b.volume - a.volume);
    return g;
  }, [points, tx, vy]);

  const fy = data?.forecastYear ?? null;
  const solid = points.filter((p) => !p.estime);
  const hollow = points.filter((p) => p.estime);

  const select = (p: string) => bus.apply({ type: "select_unit", pcode: p });

  const dot = (fill: boolean) =>
    function DotShape(props: { cx?: number; cy?: number; payload?: Point }) {
      const p = props.payload;
      if (props.cx == null || props.cy == null || !p) return <g />;
      const on = state.hover === p.pcode;
      return (
        <circle
          cx={props.cx}
          cy={props.cy}
          r={on ? 7 : 5}
          fill={fill ? PALETTE[3] : "#fff"}
          stroke={on ? INK : PALETTE[4]}
          strokeWidth={on ? 2.5 : 1.5}
          style={{ cursor: "pointer" }}
          onMouseEnter={() => bus.setHover(p.pcode)}
          onMouseLeave={() => bus.setHover(null)}
          onClick={() => select(p.pcode)}
        />
      );
    };

  const base = (p: Point) =>
    p.base === "effectif"
      ? t("matrice.base_effectif", { n: nf0.format(p.baseValue), annee: yearLabel("effectif_primaire", p.baseYear) })
      : t("matrice.base_pop", { n: nf0.format(p.baseValue), annee: yearLabel("pop_5_14", p.baseYear) });

  const hovered = state.hover ? points.find((p) => p.pcode === state.hover) : null;

  return (
    <section className={s.panel} aria-label={hideTitle ? t("matrice.titre") : undefined} aria-labelledby={hideTitle ? undefined : "mx-title"}>
      {!hideTitle && (
        <h2 id="mx-title" className={s.title}>
          {t("matrice.titre")}
        </h2>
      )}
      {fy != null && <p className={`${s.lead} ${s.small}`}>{t("matrice.intro", { annee: schoolYear(fy) })}</p>}
      {table.status === "loading" && <p className={s.muted}>{tc("etat.chargement")}</p>}
      {table.status === "error" && <p className={s.notice}>{tc("etat.erreur")}</p>}

      {data && (
        <>
          <div className={s.thresholds}>
            <label className={s.field}>
              {t("matrice.seuil_taux")} (%)
              <input
                className={s.number}
                type="text"
                inputMode="decimal"
                defaultValue={numberFormat({ maximumFractionDigits: 1 }).format(tx)}
                onChange={(e) => {
                  const v = parseNumber(e.target.value);
                  if (v !== null) setTx(v);
                }}
              />
            </label>
            <label className={s.field}>
              {t("matrice.seuil_volume")}
              <input
                className={s.number}
                type="text"
                inputMode="numeric"
                defaultValue={nf0.format(vy)}
                key={medVol ?? "m"}
                onChange={(e) => {
                  const v = parseNumber(e.target.value);
                  if (v !== null) setVyUser(v);
                }}
              />
              {medVol != null && <span className={s.coverage}>{t("matrice.median", { v: nf0.format(medVol) })}</span>}
            </label>
          </div>

          <div className={s.chartTall} role="img" aria-label={t("matrice.alt", { n: points.length })}>
            <ResponsiveContainer width="100%" height="100%">
              <ScatterChart margin={{ top: 8, right: 12, bottom: 18, left: 0 }}>
                <CartesianGrid stroke={RULE} />
                <ReferenceArea x1={tx} x2={xTop} y1={vy} y2={yTop} fill="#eaf0f6" fillOpacity={1} stroke="none" ifOverflow="hidden" />
                <XAxis
                  type="number"
                  dataKey="taux"
                  domain={[0, xTop]}
                  tickFormatter={(v: number) => `${nfAxis.format(v)}`}
                  tick={{ fontSize: 11, fill: MUTED }}
                  stroke={RULE_STRONG}
                  label={{ value: `${t("matrice.x")} (%)`, position: "insideBottom", offset: -12, fontSize: 11, fill: MUTED }}
                />
                <YAxis
                  type="number"
                  dataKey="volume"
                  domain={[0, yTop]}
                  width={44}
                  tickFormatter={(v: number) => nfAxis.format(v)}
                  tick={{ fontSize: 11, fill: MUTED }}
                  stroke={RULE_STRONG}
                />
                <ReferenceLine x={tx} stroke={INK} strokeDasharray="4 3" ifOverflow="hidden" />
                <ReferenceLine y={vy} stroke={INK} strokeDasharray="4 3" ifOverflow="hidden" />
                <ReferenceArea
                  x1={tx}
                  x2={xTop}
                  y1={yTop}
                  y2={yTop}
                  stroke="none"
                  fill="none"
                  label={{ value: t("matrice.urgence"), position: "insideTopRight", fontSize: 12, fill: INK, fontWeight: 600 }}
                  ifOverflow="visible"
                />
                <ReferenceArea
                  x1={tx}
                  x2={xTop}
                  y1={0}
                  y2={0}
                  stroke="none"
                  fill="none"
                  label={{ value: t("matrice.poche"), position: "insideBottomRight", fontSize: 12, fill: INK, fontWeight: 600 }}
                  ifOverflow="visible"
                />
                <ReferenceArea
                  x1={0}
                  x2={tx}
                  y1={yTop}
                  y2={yTop}
                  stroke="none"
                  fill="none"
                  label={{ value: t("matrice.masse"), position: "insideTopLeft", fontSize: 12, fill: INK, fontWeight: 600 }}
                  ifOverflow="visible"
                />
                <ReferenceArea
                  x1={0}
                  x2={tx}
                  y1={0}
                  y2={0}
                  stroke="none"
                  fill="none"
                  label={{ value: t("matrice.veille"), position: "insideBottomLeft", fontSize: 12, fill: INK, fontWeight: 600 }}
                  ifOverflow="visible"
                />
                <Tooltip
                  isAnimationActive={false}
                  cursor={false}
                  content={({ active, payload }) => {
                    const p = active ? (payload?.[0]?.payload as Point | undefined) : undefined;
                    if (!p) return null;
                    return (
                      <div className={s.tooltip}>
                        <strong>{p.name}</strong>
                        <div>{t("matrice.tooltip_taux", { v: fmtRate(p.taux) })}</div>
                        <div>{t("matrice.tooltip_volume", { v: nf0.format(p.volume) })}</div>
                        <div className={s.muted}>{base(p)}</div>
                      </div>
                    );
                  }}
                />
                <Scatter data={solid} shape={dot(true)} isAnimationActive={false} />
                <Scatter data={hollow} shape={dot(false)} isAnimationActive={false} />
              </ScatterChart>
            </ResponsiveContainer>
          </div>
          <p className={s.coverage}>{t("matrice.estime")}</p>
          <p className={s.small} aria-live="polite">
            {hovered ? (
              <>
                <strong>{hovered.name}</strong>&nbsp;: {fmtRate(hovered.taux)}, {nf0.format(hovered.volume)} ({base(hovered)})
              </>
            ) : (
              <span className={s.muted}>&nbsp;</span>
            )}
          </p>

          <div className={s.quadrants}>
            {QUADRANTS.map((q) => (
              <details key={q} className={s.details} open={q === "urgence"}>
                <summary>
                  <span className={s.quadrantTitle}>
                    <strong>{t(`matrice.${QUADRANT_KEY[q]}`)}</strong>
                    <span className={s.muted}>
                      ({groups[q].length}), {t(`matrice.${QUADRANT_KEY[q]}_def`)}
                    </span>
                  </span>
                </summary>
                {groups[q].length ? (
                  <ul className={s.unitRows}>
                    {groups[q].map((p) => (
                      <li key={p.pcode}>
                        <button
                          type="button"
                          className={s.unitRow}
                          data-hover={state.hover === p.pcode}
                          onClick={() => select(p.pcode)}
                          onMouseEnter={() => bus.setHover(p.pcode)}
                          onMouseLeave={() => bus.setHover(null)}
                          onFocus={() => bus.setHover(p.pcode)}
                          onBlur={() => bus.setHover(null)}
                        >
                          <span className={s.unitRowMain}>
                            {p.name}
                            <span className={s.unitRowSub}>{base(p)}</span>
                          </span>
                          <span className={s.unitRowValue}>
                            {fmtRate(p.taux)}
                            <span className={s.unitRowSub}>{nf0.format(p.volume)}</span>
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className={s.muted}>{t("matrice.aucun")}</p>
                )}
              </details>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
