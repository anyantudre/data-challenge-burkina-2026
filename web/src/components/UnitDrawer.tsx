"use client";

import { useEffect, useState } from "react";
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
import { api, type Source } from "@/lib/api";
import { fmt, LEVEL_LABEL } from "@/lib/format";
import type { Indicator, SeriesPoint, UnitCard } from "@/lib/types";
import s from "./atlas.module.css";

interface Props {
  pcode: string;
  indicator: Indicator | null;
  year: number | null;
  onClose: () => void;
  onSource: (src: Source) => void;
}

type State = { status: "loading" } | { status: "error"; message: string } | { status: "ok"; card: UnitCard };

interface ChartRow {
  year: number;
  obs: number | null;
  fc: number | null;
  band: [number, number] | null;
  point: SeriesPoint;
}

function toChartRows(series: SeriesPoint[]): ChartRow[] {
  const sorted = [...series].sort((a, b) => a.year - b.year);
  const lastObsYear = Math.max(-Infinity, ...sorted.filter((p) => p.kind === "observed").map((p) => p.year));
  return sorted.map((p) => {
    const isFc = p.kind === "forecast";
    return {
      year: p.year,
      obs: !isFc ? p.value : null,
      // the forecast line starts at the last observed point so the two lines join
      fc: isFc || p.year === lastObsYear ? p.value : null,
      band: p.lo != null && p.hi != null ? [p.lo, p.hi] : p.year === lastObsYear && p.value != null ? [p.value, p.value] : null,
      point: p,
    };
  });
}

function ChartTooltip({ active, payload, unit }: { active?: boolean; payload?: { payload: ChartRow }[]; unit: string }) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload.point;
  return (
    <div className={s.tooltip}>
      <p>
        <strong>{p.year}</strong> · {p.kind === "forecast" ? "prévision" : "observé"}
      </p>
      <p>{fmt(p.value, unit)}</p>
      {p.lo != null && p.hi != null && (
        <p>
          intervalle : {fmt(p.lo)} – {fmt(p.hi)}
        </p>
      )}
      {p.is_estimated && <p>valeur estimée (province créée en 2025)</p>}
    </div>
  );
}

const nfAxis = new Intl.NumberFormat("fr-FR", { notation: "compact", maximumFractionDigits: 1 });

export default function UnitDrawer({ pcode, indicator, year, onClose, onSource }: Props) {
  const [state, setState] = useState<State>({ status: "loading" });

  useEffect(() => {
    const ctrl = new AbortController();
    setState({ status: "loading" });
    api
      .unit(pcode, ctrl.signal)
      .then((r) => {
        onSource(r.source);
        setState({ status: "ok", card: r.data });
      })
      .catch((err: unknown) => {
        if (ctrl.signal.aborted) return;
        setState({ status: "error", message: err instanceof Error ? err.message : String(err) });
      });
    return () => ctrl.abort();
  }, [pcode, onSource]);

  // Escape closes the drawer.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const card = state.status === "ok" ? state.card : null;
  const series = card && indicator ? (card.series[indicator.id] ?? []) : [];
  const rows = toChartRows(series);
  const hasFc = rows.some((r) => r.point.kind === "forecast");
  const hasBand = rows.some((r) => r.point.lo != null);
  const former = card?.former
    ? (["region", "province"] as const)
        .map((k) => (card.former?.[k] ? `${k === "region" ? "région" : "province"} ${card.former[k]}` : null))
        .filter(Boolean)
        .join(", ")
    : "";

  return (
    <aside className={s.drawer} aria-labelledby="unit-title" aria-live="polite">
      <div className={s.drawerHead}>
        <h2 id="unit-title">
          <span className={s.levelTag}>{card ? LEVEL_LABEL[card.level] : "Unité"}</span>
          {card ? card.name : state.status === "loading" ? "Chargement…" : "Unité introuvable"}
        </h2>
        <button type="button" className={s.close} onClick={onClose} aria-label="Fermer la fiche">
          ×
        </button>
      </div>

      {state.status === "error" && <p className={s.error}>{state.message}</p>}

      {card && (
        <>
          <dl className={s.facts}>
            <dt>Code</dt>
            <dd className={s.code}>{card.pcode}</dd>
            {card.parents.map((p) => (
              <FactPair key={p.pcode} term={LEVEL_LABEL[p.level]} value={p.name} />
            ))}
            {former && <FactPair term="Ancien découpage" value={former} />}
          </dl>

          <h3>{indicator?.label ?? "Indicateur"}</h3>
          <p className={s.chartSub}>
            {indicator?.unit ? `En ${indicator.unit}. ` : ""}
            {indicator?.source ? `Source : ${indicator.source}.` : ""}
          </p>

          {rows.length === 0 ? (
            <p className={s.note}>Pas de donnée pour cette unité et cet indicateur.</p>
          ) : (
            <>
              <div className={s.chartBox}>
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={rows} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
                    <CartesianGrid stroke="#e3e5e8" vertical={false} />
                    <XAxis
                      dataKey="year"
                      type="number"
                      domain={["dataMin", "dataMax"]}
                      ticks={rows.map((r) => r.year)}
                      tickFormatter={(v: number) => String(v)}
                      tick={{ fontSize: 11, fill: "#3b4148" }}
                      stroke="#9aa1a8"
                      padding={{ left: 10, right: 10 }}
                    />
                    <YAxis
                      width={48}
                      tick={{ fontSize: 11, fill: "#3b4148" }}
                      stroke="#9aa1a8"
                      tickFormatter={(v: number) => nfAxis.format(v)}
                      domain={["auto", "auto"]}
                    />
                    <Tooltip content={<ChartTooltip unit={indicator?.unit ?? ""} />} />
                    {hasBand && (
                      <Area
                        dataKey="band"
                        stroke="none"
                        fill="#2c5a85"
                        fillOpacity={0.16}
                        isAnimationActive={false}
                        connectNulls={false}
                      />
                    )}
                    {year != null && <ReferenceLine x={year} stroke="#16191d" strokeWidth={1} strokeDasharray="2 2" />}
                    <Line
                      dataKey="obs"
                      stroke="#2c5a85"
                      strokeWidth={2}
                      dot={{ r: 3, fill: "#2c5a85", stroke: "#2c5a85" }}
                      isAnimationActive={false}
                      connectNulls={false}
                    />
                    {hasFc && (
                      <Line
                        dataKey="fc"
                        stroke="#2c5a85"
                        strokeWidth={2}
                        strokeDasharray="5 4"
                        dot={{ r: 3, fill: "#fff", stroke: "#2c5a85", strokeWidth: 1.5 }}
                        isAnimationActive={false}
                        connectNulls={false}
                      />
                    )}
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
              <div className={s.chartKey} aria-hidden="true">
                <span>
                  <i className={s.kLine} /> observé
                </span>
                {hasFc && (
                  <span>
                    <i className={s.kDash} /> prévision
                  </span>
                )}
                {hasBand && (
                  <span>
                    <i className={s.kBand} /> intervalle de prévision
                  </span>
                )}
              </div>

              <table className={s.table}>
                <caption>Valeurs par année</caption>
                <thead>
                  <tr>
                    <th scope="col">Année</th>
                    <th scope="col">Valeur</th>
                    <th scope="col">Intervalle</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(({ point: p }) => (
                    <tr
                      key={p.year}
                      className={[p.kind === "forecast" ? s.fcRow : "", p.year === year ? s.cur : ""].join(" ")}
                    >
                      <td>
                        {p.year}
                        {p.kind === "forecast" ? " (prév.)" : ""}
                      </td>
                      <td>
                        {fmt(p.value, indicator?.unit)}
                        {p.is_estimated ? (
                          <abbr title="valeur estimée (province créée en 2025)" style={{ marginLeft: 3 }}>
                            *
                          </abbr>
                        ) : null}
                      </td>
                      <td>{p.lo != null && p.hi != null ? `${fmt(p.lo)} – ${fmt(p.hi)}` : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {rows.some((r) => r.point.is_estimated) && (
                <p className={s.note}>* valeur estimée (province créée en 2025), répartie depuis l&apos;ancien découpage.</p>
              )}
            </>
          )}
        </>
      )}
    </aside>
  );
}

function FactPair({ term, value }: { term: string; value: string }) {
  return (
    <>
      <dt>{term}</dt>
      <dd>{value}</dd>
    </>
  );
}
