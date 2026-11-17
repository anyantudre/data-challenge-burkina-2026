"use client";
// Comparator of the basket (Sélection tab): 2 to 4 zones from mapBus.basket. Dropout curves
// 2016/17 to the latest observed year (flagged values hollow), forecast with its 80 % interval
// (regions: the API forecast, without interval) and rank interval (provinces only), latest value of the other indicators with its year, total
// 5 to 14 population and a population weighted rate marked "approximation", CSV export.
// Every figure comes from GET /units/{pcode} or the province table; nothing is computed by a model.
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { DownloadSimple } from "@phosphor-icons/react";
import { CartesianGrid, Line, LineChart, ReferenceArea, ReferenceDot, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { api } from "@/lib/api";
import { LIMITS } from "@/lib/agentTypes";
import { fmt, numberFormat, schoolYear } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { latestObserved } from "@/lib/indicators";
import { mapBus, useMapState, type MapBus } from "@/lib/mapBus";
import { chartScale } from "@/lib/series";
import { rankRanges, type RankRangeResult } from "@/lib/uncertainty";
import { fmtRate, rankItems, useModelInfo, useProvinceTable, yearLabel } from "@/lib/useProvinceTable";
import type { UnitCard } from "@/lib/types";
import { buttonClass, IconButton } from "@/components/ui/Button";
import AllPupilsNote from "./AllPupilsNote";
import RankRange from "./RankRange";
import s from "./decision.module.css";

const DROPOUT = "abandon_primaire";
const FIRST_YEAR = 2016;
/** Rows of the table, after the two dropout rows. */
const OTHER_INDICATORS = [
  "redoublement_primaire",
  "taux_achevement_primaire",
  "eleves_par_maitre_primaire",
  "incidence_pauvrete",
  "pdi_total",
  "ecoles_fermees_primaire_province",
  "effectif_primaire",
  "pop_5_14",
] as const;

/** Series colours (local tokens of decision.module.css, derived from the two ramps) and markers:
    told apart by the marker shape too. */
const COLORS = ["var(--s1)", "var(--s2)", "var(--s3)", "var(--s4)"];
const SHAPES = ["circle", "square", "triangle", "diamond"] as const;
type Shape = (typeof SHAPES)[number];

const RISK_KEY: Record<string, string> = {
  faible: "risque.faible",
  "modéré": "risque.modere",
  "élevé": "risque.eleve",
  "très élevé": "risque.tres_eleve",
};

const nf0 = numberFormat({ maximumFractionDigits: 0 });
const MUTED = "var(--muted)";
const RULE = "var(--rule)";
const RULE_STRONG = "var(--rule-strong)";

// ---------- unit cards, cached for the session ----------

const cardCache = new Map<string, Promise<UnitCard>>();
function loadCard(pcode: string): Promise<UnitCard> {
  let p = cardCache.get(pcode);
  if (!p) {
    p = api.unit(pcode).then((r) => r.data);
    p.catch(() => cardCache.delete(pcode));
    cardCache.set(pcode, p);
  }
  return p;
}

type CardState = { status: "loading" } | { status: "error" } | { status: "ready"; card: UnitCard };

function useCards(pcodes: readonly string[]): Record<string, CardState> {
  const [cards, setCards] = useState<Record<string, CardState>>({});
  const key = pcodes.join(",");
  useEffect(() => {
    let alive = true;
    for (const p of key ? key.split(",") : []) {
      loadCard(p)
        .then((card) => alive && setCards((c) => ({ ...c, [p]: { status: "ready", card } })))
        .catch(() => alive && setCards((c) => ({ ...c, [p]: { status: "error" } })));
    }
    return () => {
      alive = false;
    };
  }, [key]);
  return cards;
}

// ---------- markers ----------

function Marker({ shape, x, y, r, color, hollow }: { shape: Shape; x: number; y: number; r: number; color: string; hollow: boolean }) {
  const fill = hollow ? "var(--surface)" : color;
  const common = { fill, stroke: color, strokeWidth: 1.5 };
  if (shape === "square") return <rect x={x - r} y={y - r} width={2 * r} height={2 * r} {...common} />;
  if (shape === "triangle") return <path d={`M${x} ${y - r * 1.2}L${x + r * 1.1} ${y + r * 0.8}L${x - r * 1.1} ${y + r * 0.8}Z`} {...common} />;
  if (shape === "diamond") return <path d={`M${x} ${y - r * 1.25}L${x + r * 1.25} ${y}L${x} ${y + r * 1.25}L${x - r * 1.25} ${y}Z`} {...common} />;
  return <circle cx={x} cy={y} r={r} {...common} />;
}

function Swatch({ i }: { i: number }) {
  return (
    <svg className={s.swatch} viewBox="0 0 22 14" aria-hidden="true" focusable="false">
      <line x1={0} x2={22} y1={7} y2={7} stroke={COLORS[i]} strokeWidth={2} />
      <Marker shape={SHAPES[i]} x={11} y={7} r={4} color={COLORS[i]} hollow={false} />
    </svg>
  );
}

// ---------- CSV ----------

function csvCell(v: string): string {
  return /[";\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

function toCsv(cards: UnitCard[], inds: readonly string[]): string {
  const head = ["pcode", "zone", "indicateur", "annee_scolaire", "valeur", "type", "borne_basse", "borne_haute", "estimee", "note"];
  const lines = [head.join(";")];
  const num = (v: number | null | undefined) => (v == null ? "" : String(v).replace(".", ","));
  for (const c of cards) {
    for (const ind of inds) {
      for (const p of c.series[ind] ?? []) {
        lines.push(
          [
            c.pcode,
            c.name,
            ind,
            yearLabel(ind, p.year),
            num(p.value),
            p.kind === "forecast" ? "prevision" : "observe",
            num(p.lo),
            num(p.hi),
            p.is_estimated ? "oui" : "non",
            p.note ?? "",
          ]
            .map((x) => csvCell(String(x)))
            .join(";"),
        );
      }
    }
  }
  return String.fromCharCode(0xfeff) + lines.join("\r\n") + "\r\n";
}

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ---------- component ----------

export interface ComparatorProps {
  bus?: MapBus;
  hideTitle?: boolean;
  /** Units offered for a one-click start when the basket is empty (the most affected ones). */
  suggestions?: { pcode: string; name: string }[];
}

export default function Comparator({ bus = mapBus, hideTitle, suggestions = [] }: ComparatorProps) {
  const t = useT("decision");
  const tc = useT("common");
  const state = useMapState(bus);
  const basket = state.basket;
  const table = useProvinceTable();
  const data = table.status === "ready" ? table.data : null;
  const model = useModelInfo();
  const cards = useCards(basket);
  const [notice, setNotice] = useState<string | null>(null);
  // Map shown at the 2025 regions: regions are added as such, at the level the reader is looking at.
  const regionLevel = useSearchParams()?.get("level") === "region";

  const ready = basket.map((p) => cards[p]).filter((c): c is { status: "ready"; card: UnitCard } => c?.status === "ready");
  const zoneCards = ready.map((c) => c.card);
  const fy = data?.forecastYear ?? null;

  const ranks: Record<string, RankRangeResult> = useMemo(() => {
    if (!data || !model) return {};
    return rankRanges(rankItems(data.table, data.pcodes, data.forecastYear), model.residuals);
  }, [data, model]);

  const name = (p: string) =>
    (cards[p]?.status === "ready" ? (cards[p] as { card: UnitCard }).card.name : null) ?? data?.byPcode[p]?.name ?? p;

  const regions = useMemo(() => {
    if (!data) return [] as { pcode: string; name: string; provinces: string[] }[];
    const m = new Map<string, { pcode: string; name: string; provinces: string[] }>();
    for (const p of data.provinces) {
      if (!p.region) continue;
      const r = m.get(p.region) ?? { pcode: p.region, name: p.regionName ?? p.region, provinces: [] };
      r.provinces.push(p.pcode);
      m.set(p.region, r);
    }
    return [...m.values()].sort((a, b) => a.name.localeCompare(b.name, "fr"));
  }, [data]);

  const addProvince = (p: string) => {
    if (!p || basket.includes(p)) return;
    const r = bus.apply({ type: "toggle_basket", pcode: p });
    setNotice(r.truncated ? t("panier.plein") : null);
  };
  const addRegion = (rp: string) => {
    const r = regions.find((x) => x.pcode === rp);
    if (!r) return;
    const res = bus.apply({ type: "add_to_basket", pcodes: r.provinces });
    setNotice(res.truncated ? t("panier.tronque") : null);
  };

  // ----- chart data -----
  const lastObs = useMemo(() => {
    let y = FIRST_YEAR;
    for (const c of zoneCards) for (const p of c.series[DROPOUT] ?? []) if (p.kind === "observed" && p.value != null) y = Math.max(y, p.year);
    return y;
  }, [zoneCards]);
  const endYear = fy != null && fy > lastObs ? fy : lastObs;

  const rows = useMemo(() => {
    const out: Record<string, number | null | boolean>[] = [];
    for (let y = FIRST_YEAR; y <= lastObs; y++) {
      const row: Record<string, number | null | boolean> = { year: y };
      zoneCards.forEach((c, i) => {
        const p = (c.series[DROPOUT] ?? []).find((q) => q.year === y && q.kind === "observed");
        row[`v${i}`] = p?.value ?? null;
        row[`n${i}`] = !!p?.note;
      });
      out.push(row);
    }
    return out;
  }, [zoneCards, lastObs]);

  // The forecast of a region is the one of the API (same source as the Unité panel), never recomputed.
  const forecasts = zoneCards.map((c) =>
    fy == null ? null : ((c.series[DROPOUT] ?? []).find((p) => p.kind === "forecast" && p.year === fy) ?? null),
  );

  const allValues: number[] = [];
  for (const r of rows) zoneCards.forEach((_, i) => typeof r[`v${i}`] === "number" && allValues.push(r[`v${i}`] as number));
  for (const f of forecasts) if (f?.value != null) allValues.push(f.value, f.lo ?? f.value, f.hi ?? f.value);
  const scale = chartScale(allValues.length ? allValues : [0, 10]);

  // ----- totals -----
  const pops = zoneCards.map((c) => latestObserved(c.series.pop_5_14 ?? []));
  const popTotal = pops.reduce((sum, p) => sum + (p?.value ?? 0), 0);
  const popYear = pops.reduce((y, p) => Math.max(y, p?.year ?? 0), 0);
  const rates = zoneCards.map((c) => latestObserved(c.series[DROPOUT] ?? []));
  const rateYear = rates.reduce((y, p) => Math.max(y, p?.year ?? 0), 0);
  // zones with an unflagged rate of the common year and a population; the others are named
  const usable = zoneCards.map((_, i) => rates[i]?.value != null && !rates[i]?.note && rates[i]?.year === rateYear && !!pops[i]?.value);
  const usablePop = zoneCards.reduce((sum, _, i) => sum + (usable[i] ? (pops[i]!.value as number) : 0), 0);
  const weighted =
    usablePop > 0
      ? zoneCards.reduce((sum, _, i) => sum + (usable[i] ? (rates[i]!.value as number) * (pops[i]!.value as number) : 0), 0) / usablePop
      : null;
  const leftOut = zoneCards.filter((_, i) => !usable[i]).map((c) => c.name);

  // provinces created in 2025 sharing the forecast of their former province
  const sharedGroups = useMemo(() => {
    const g = new Map<string, string[]>();
    zoneCards.forEach((c, i) => {
      const f = forecasts[i];
      const former = c.former?.province;
      if (!f?.is_estimated || !former) return;
      const k = `${former}:${f.value}`;
      g.set(k, [...(g.get(k) ?? []), c.name]);
    });
    return [...g.values()].filter((names) => names.length > 1);
  }, [zoneCards, forecasts]);

  const cell = (c: UnitCard, ind: string) => {
    const p = latestObserved(c.series[ind] ?? []);
    if (!p || p.value == null) return <span className={s.muted}>{tc("mention.nd")}</span>;
    const unit = data?.indicators[ind]?.unit;
    const v = unit === "%" ? fmtRate(p.value) : fmt(p.value);
    return (
      <>
        {p.note ? (
          <span className={s.flag} title={p.note}>
            {v}
          </span>
        ) : (
          v
        )}
        <span className={s.cellYear} title={p.is_estimated ? tc("mention.estimee_detail") : undefined}>
          {yearLabel(ind, p.year)}
          {p.is_estimated && <span className={s.est}>, {tc("mention.estimee")}</span>}
        </span>
      </>
    );
  };

  const indLabel = (id: string) => {
    const k = `critere.${id}`;
    const v = t(k);
    return v === k ? (data?.indicators[id]?.label ?? id) : v;
  };

  // Rows where no zone has a value are left out of the table and named in one line.
  const shownIndicators = OTHER_INDICATORS.filter((ind) => zoneCards.some((c) => latestObserved(c.series[ind] ?? [])?.value != null));
  const emptyIndicators = OTHER_INDICATORS.filter((ind) => !shownIndicators.includes(ind));

  const exportCsv = () => download("comparaison-zones.csv", toCsv(zoneCards, [DROPOUT, ...OTHER_INDICATORS]));

  const hoverProps = (p: string) => ({
    onMouseEnter: () => bus.setHover(p),
    onMouseLeave: () => bus.setHover(null),
  });

  return (
    <section className={s.panel} aria-label={hideTitle ? t("panier.titre") : undefined} aria-labelledby={hideTitle ? undefined : "cmp-title"}>
      {!hideTitle && (
        <h2 id="cmp-title" className={s.title}>
          {t("panier.titre")}
        </h2>
      )}

      <AllPupilsNote />

      {basket.length > 0 && (
        <ul className={s.basketList}>
          {basket.map((p) => {
            const i = basket.indexOf(p);
            const st = cards[p];
            return (
              <li key={p} className={s.basketItem} {...hoverProps(p)}>
                <span className={s.basketName}>
                  <Swatch i={i} />
                  <span>
                    {name(p)}
                    {st?.status === "loading" || !st ? (
                      <span className={s.unitRowSub}>{t("panier.chargement", { nom: name(p) })}</span>
                    ) : st.status === "error" ? (
                      <span className={s.unitRowSub}>{t("panier.erreur", { nom: name(p) })}</span>
                    ) : null}
                  </span>
                </span>
                <IconButton
                  icon="close"
                  label={t("panier.retirer", { nom: name(p) })}
                  onClick={() => bus.apply({ type: "remove_from_basket", pcode: p })}
                />
              </li>
            );
          })}
        </ul>
      )}

      {basket.length < 2 && <p className={s.lead}>{basket.length === 0 ? t("panier.vide") : t("panier.un")}</p>}
      {basket.length < 2 && suggestions.some((u) => !basket.includes(u.pcode)) && (
        <div className={s.actions}>
          <button
            type="button"
            className={buttonClass({ size: "sm", className: s.wrapButton })}
            onClick={() => bus.apply({ type: "add_to_basket", pcodes: suggestions.map((u) => u.pcode) })}
          >
            {t("panier.ajout_rapide", { noms: suggestions.map((u) => u.name).join(", ") })}
          </button>
        </div>
      )}

      {basket.length < LIMITS.basket && data && (
        <div className={s.adders}>
          {regionLevel && (
            <label className={s.field}>
              {t("panier.ajouter_region_seule")}
              <select className={s.select} value="" onChange={(e) => addProvince(e.target.value)}>
                <option value="">{t("panier.choisir")}</option>
                {regions
                  .filter((r) => !basket.includes(r.pcode))
                  .map((r) => (
                    <option key={r.pcode} value={r.pcode}>
                      {r.name}
                    </option>
                  ))}
              </select>
            </label>
          )}
          <label className={s.field}>
            {t("panier.ajouter_province")}
            <select className={s.select} value="" onChange={(e) => addProvince(e.target.value)}>
              <option value="">{t("panier.choisir")}</option>
              {[...data.provinces]
                .sort((a, b) => a.name.localeCompare(b.name, "fr"))
                .filter((p) => !basket.includes(p.pcode))
                .map((p) => (
                  <option key={p.pcode} value={p.pcode}>
                    {p.name}
                  </option>
                ))}
            </select>
          </label>
          <label className={s.field}>
            {t("panier.ajouter_region")}
            <select className={s.select} value="" onChange={(e) => addRegion(e.target.value)}>
              <option value="">{t("panier.choisir")}</option>
              {regions.map((r) => (
                <option key={r.pcode} value={r.pcode}>
                  {r.name} ({r.provinces.length})
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
      {notice && (
        <p className={s.notice} role="status">
          {notice}
        </p>
      )}

      {zoneCards.length >= 2 && (
        <>
          <div className={s.section}>
            <h3 className={s.sectionTitle}>
              {t("panier.courbes", { debut: schoolYear(FIRST_YEAR), fin: schoolYear(lastObs) })}
            </h3>
            <div
              className={s.chart}
              role="img"
              aria-label={t("panier.courbes_alt", {
                noms: zoneCards.map((c) => c.name).join(", "),
                debut: schoolYear(FIRST_YEAR),
                fin: schoolYear(lastObs),
                annee: schoolYear(fy),
              })}
            >
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={rows} margin={{ top: 10, right: 10, bottom: 0, left: 0 }}>
                  <CartesianGrid stroke={RULE} vertical={false} />
                  {fy != null && fy > lastObs && forecasts.some(Boolean) && (
                    <ReferenceArea x1={fy - 0.5} x2={fy + 0.5} fill="var(--fc-1)" fillOpacity={0.55} stroke="none" ifOverflow="hidden" />
                  )}
                  <XAxis
                    dataKey="year"
                    type="number"
                    domain={[FIRST_YEAR - 0.5, endYear + 0.5]}
                    ticks={Array.from({ length: endYear - FIRST_YEAR + 1 }, (_, k) => FIRST_YEAR + k).filter((y) => (y - FIRST_YEAR) % 2 === 0 || y === endYear)}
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
                    tickFormatter={(v: number) => numberFormat({ maximumFractionDigits: 1 }).format(v)}
                    tick={{ fontSize: 11, fill: MUTED }}
                    stroke={RULE_STRONG}
                    tickLine={false}
                    axisLine={false}
                  />
                  <Tooltip
                    isAnimationActive={false}
                    cursor={{ stroke: RULE_STRONG, strokeWidth: 1 }}
                    content={({ active, label }) =>
                      active && typeof label === "number" ? (
                        <div className={s.tooltip}>
                          <strong>{schoolYear(label)}</strong>
                          {zoneCards.map((c, i) => {
                            const r = rows.find((x) => x.year === label);
                            const v = r?.[`v${i}`];
                            return (
                              <div key={c.pcode}>
                                {c.name}&nbsp;: {typeof v === "number" ? fmtRate(v) : tc("mention.nd")}
                                {r?.[`n${i}`] ? ` (${tc("mention.signalee")})` : ""}
                              </div>
                            );
                          })}
                        </div>
                      ) : null
                    }
                  />
                  {zoneCards.map((c, i) => (
                    <Line
                      key={c.pcode}
                      dataKey={`v${i}`}
                      name={c.name}
                      stroke={COLORS[i]}
                      strokeWidth={state.hover === c.pcode ? 3 : 2}
                      isAnimationActive={false}
                      connectNulls={false}
                      onMouseEnter={() => bus.setHover(c.pcode)}
                      onMouseLeave={() => bus.setHover(null)}
                      dot={(props: { cx?: number; cy?: number; index?: number; payload?: Record<string, unknown> }) =>
                        props.cx == null || props.cy == null || props.payload?.[`v${i}`] == null ? (
                          <g key={`d${i}-${props.index}`} />
                        ) : (
                          <Marker
                            key={`d${i}-${props.index}`}
                            shape={SHAPES[i]}
                            x={props.cx}
                            y={props.cy}
                            r={3.5}
                            color={COLORS[i]}
                            hollow={!!props.payload?.[`n${i}`]}
                          />
                        )
                      }
                      activeDot={false}
                    />
                  ))}
                  {fy != null &&
                    forecasts.map((f, i) => {
                      if (!f || f.value == null) return null;
                      const x = fy + (i - (zoneCards.length - 1) / 2) * 0.14;
                      // Dashed link from the last observed point, when it is the year before.
                      const last = fy === lastObs + 1 ? rows[rows.length - 1]?.[`v${i}`] : null;
                      return (
                        <g key={`fc${i}`}>
                          {typeof last === "number" && (
                            <ReferenceLine
                              segment={[
                                { x: lastObs, y: last },
                                { x, y: f.value },
                              ]}
                              stroke={COLORS[i]}
                              strokeWidth={1.5}
                              strokeDasharray="4 3"
                              ifOverflow="hidden"
                            />
                          )}
                          {f.lo != null && f.hi != null && (
                            <ReferenceLine
                              segment={[
                                { x, y: f.lo },
                                { x, y: Math.min(f.hi, scale.max) },
                              ]}
                              stroke={COLORS[i]}
                              strokeWidth={2}
                              ifOverflow="hidden"
                            />
                          )}
                          <ReferenceDot
                            x={x}
                            y={f.value}
                            r={4}
                            ifOverflow="hidden"
                            shape={(p: { cx?: number; cy?: number }) => (
                              <Marker shape={SHAPES[i]} x={p.cx ?? 0} y={p.cy ?? 0} r={4.5} color={COLORS[i]} hollow={false} />
                            )}
                          />
                        </g>
                      );
                    })}
                </LineChart>
              </ResponsiveContainer>
            </div>
            <ul className={s.legendNotes}>
              <li>{t("panier.legende_creux")}</li>
              {fy != null && forecasts.some(Boolean) && <li>{t("panier.legende_intervalle", { annee: schoolYear(fy) })}</li>}
            </ul>
          </div>

          {sharedGroups.map((names) => (
            <p key={names.join()} className={s.notice}>
              {t("panier.non_independantes", { noms: names.join(" et ") })}
            </p>
          ))}

          {/* Scrolls sideways in a narrow panel: reachable with the keyboard (WCAG 2.1.1). */}
          <div className={s.tableWrap} tabIndex={0} role="region" aria-label={t("panier.tableau_defilable")}>
            <table className={s.table}>
              <caption>{t("panier.tableau")}</caption>
              <thead>
                <tr>
                  <th scope="col">{t("panier.indicateur")}</th>
                  {zoneCards.map((c, i) => (
                    <th key={c.pcode} scope="col" {...hoverProps(c.pcode)}>
                      <span className={s.colHead}>
                        <Swatch i={i} />
                        {c.name}
                      </span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr>
                  <th scope="row">{t("critere.abandon_observe")}</th>
                  {zoneCards.map((c) => (
                    <td key={c.pcode}>{cell(c, DROPOUT)}</td>
                  ))}
                </tr>
                {fy != null && (
                  <tr>
                    <th scope="row">{t("panier.prevu", { annee: schoolYear(fy) })}</th>
                    {zoneCards.map((c, i) => {
                      const f = forecasts[i];
                      if (!f || f.value == null) return <td key={c.pcode}><span className={s.muted}>{tc("mention.nd")}</span></td>;
                      const rk = ranks[c.pcode];
                      const risk = f.risk_class ? RISK_KEY[f.risk_class] : null;
                      return (
                        <td key={c.pcode}>
                          {fmtRate(f.value)}
                          {f.lo != null && f.hi != null ? (
                            <span className={s.cellYear}>{t("panier.intervalle", { lo: fmtRate(f.lo), hi: fmtRate(f.hi) })}</span>
                          ) : c.level !== "province" ? (
                            <span className={s.cellYear}>{t("panier.intervalle_region")}</span>
                          ) : null}
                          {f.instable && (
                            <span className={s.cellYear}>
                              <span className="badge-instable">{tc("mention.instable")}</span>
                            </span>
                          )}
                          {risk && (
                            <span className={s.cellYear} title={f.is_estimated ? tc("mention.estimee_detail") : undefined}>
                              {tc(risk)}
                              {f.is_estimated && <span className={s.est}>, {tc("mention.estimee")}</span>}
                            </span>
                          )}
                          {rk && <span className={s.cellYear}>{t("panier.rang_court", { rang: rk.rank, p10: rk.p10, p90: rk.p90 })}</span>}
                        </td>
                      );
                    })}
                  </tr>
                )}
                {shownIndicators.map((ind) => (
                  <tr key={ind}>
                    <th scope="row">{indLabel(ind)}</th>
                    {zoneCards.map((c) => (
                      <td key={c.pcode}>{cell(c, ind)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {emptyIndicators.length > 0 && (
            <p className={`${s.small} ${s.muted}`}>{t("panier.sans_donnee", { indicateurs: emptyIndicators.map(indLabel).join(", ") })}</p>
          )}

          {Object.keys(ranks).length > 0 && forecasts.some(Boolean) && (
            <div className={s.section}>
              {zoneCards.map((c) =>
                ranks[c.pcode] ? (
                  <div key={c.pcode}>
                    <strong>{c.name}</strong>
                    <RankRange {...ranks[c.pcode]} />
                  </div>
                ) : null,
              )}
              <p className={`${s.small} ${s.muted}`}>{t("rang.methode", { tirages: nf0.format(1000) })}</p>
            </div>
          )}

          <div className={s.totals}>
            <p>{t("panier.total_pop", { n: nf0.format(popTotal) })} ({schoolYear(popYear || null)})</p>
            <p>
              {weighted != null ? t("panier.taux_pondere", { annee: schoolYear(rateYear), taux: fmtRate(weighted) }) : t("panier.taux_pondere_nd")}
              {weighted != null && (
                <span className={s.tag} title={t("panier.approximation_detail")}>
                  {t("panier.approximation")}
                </span>
              )}
            </p>
            {weighted != null && <p className={`${s.small} ${s.muted}`}>{t("panier.approximation_detail")}</p>}
            {weighted != null && leftOut.length > 0 && (
              <p className={`${s.small} ${s.muted}`}>{t("panier.taux_pondere_exclues", { noms: leftOut.join(", ") })}</p>
            )}
          </div>
        </>
      )}

      {basket.length > 0 && (
        <div className={s.actions}>
          {zoneCards.length >= 1 && (
            <button type="button" className={buttonClass({ size: "sm" })} onClick={exportCsv}>
              <DownloadSimple size={16} aria-hidden="true" />
              {t("panier.csv")}
            </button>
          )}
          <button type="button" className={buttonClass({ variant: "ghost", size: "sm" })} onClick={() => bus.apply({ type: "clear", cible: "basket" })}>
            {t("panier.vider")}
          </button>
        </div>
      )}
    </section>
  );
}

