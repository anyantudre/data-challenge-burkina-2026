"use client";
// Printable comparison report (A4), opened from the assistant (make_report). The URL carries only
// identifiers (u: pcodes, i: indicators, t: title); every value is fetched from the API again:
// GET /indicators, GET /units/{pcode} for each zone, GET /model for the quality of the forecast.
// Sections: context, comparison table, series, forecast with its interval and class, limits.
// The report stays in French, like the printable fiche.
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import ChartBlock from "@/components/assistant/ChartBlock";
import { API_URL, api, ApiError, type Source } from "@/lib/api";
import { parseReportParams, type ChartSpec } from "@/lib/agentTypes";
import { fmt as fmtBase, numberFormat, schoolYear } from "@/lib/format";
import { LangProvider, useT } from "@/lib/i18n";
import type { Indicator, SeriesPoint, UnitCard } from "@/lib/types";
import r from "./rapport.module.css";

const nfRate = numberFormat({ minimumFractionDigits: 1, maximumFractionDigits: 1 });
const nfInt = numberFormat({ maximumFractionDigits: 0 });

/** Rates keep one decimal; other units use the atlas formatter. */
function fmt(v: number | null | undefined, unit?: string): string {
  if (unit === "%" && v != null && Number.isFinite(v)) return `${nfRate.format(v)}\u00a0%`;
  return fmtBase(v, unit);
}

const FORECAST_IND = "abandon_primaire";

interface ModelQuality {
  mae: number | null;
  /** Mean error over the backtest years (2020/21 to 2022/23, years of shocks). */
  maeBacktest: number | null;
  backtestYears: number[];
  /** Median width of the 80 % forecast interval, in points. */
  width: number | null;
  spearman: number | null;
  recallTop10: number | null;
  testYear: number | null;
  forecastYear: number | null;
}

interface Loaded {
  units: UnitCard[];
  missing: string[];
  indicators: Map<string, Indicator>;
  model: ModelQuality | null;
  source: Source;
}

async function loadModel(signal: AbortSignal): Promise<ModelQuality | null> {
  try {
    const res = await fetch(`${API_URL}/model`, { signal, headers: { Accept: "application/json" } });
    if (!res.ok) return null;
    const m = (await res.json()) as {
      annee_test?: number;
      annee_prevision?: number;
      annees_backtest?: number[];
      intervalle?: { largeur_mediane?: number | null };
      candidats?: { retenu?: boolean; mae_backtest?: number | null; test?: { mae?: number; spearman?: number; rappel_top10?: number } }[];
    };
    const best = m.candidats?.find((c) => c.retenu);
    const kept = best?.test;
    if (!kept) return null;
    return {
      mae: kept.mae ?? null,
      maeBacktest: best?.mae_backtest ?? null,
      backtestYears: m.annees_backtest ?? [],
      width: m.intervalle?.largeur_mediane ?? null,
      spearman: kept.spearman ?? null,
      recallTop10: kept.rappel_top10 ?? null,
      testYear: m.annee_test ?? null,
      forecastYear: m.annee_prevision ?? null,
    };
  } catch {
    return null;
  }
}

const lastObserved = (pts: SeriesPoint[] | undefined) =>
  [...(pts ?? [])].filter((p) => p.kind === "observed" && p.value != null).sort((a, b) => a.year - b.year).pop() ?? null;
const forecastOf = (pts: SeriesPoint[] | undefined) =>
  [...(pts ?? [])].filter((p) => p.kind === "forecast" && p.value != null).sort((a, b) => a.year - b.year).pop() ?? null;

export default function Rapport() {
  return (
    <LangProvider lang="fr">
      <Report />
    </LangProvider>
  );
}

function Report() {
  const t = useT("assistant");
  const q = useSearchParams();
  const params = useMemo(() => parseReportParams(new URLSearchParams(q.toString())), [q]);
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const key = `${params.pcodes.join(",")}|${params.inds.join(",")}`;

  useEffect(() => {
    if (!params.pcodes.length || !params.inds.length) return;
    const ctrl = new AbortController();
    setData(null);
    setError(null);
    (async () => {
      try {
        const [inds, model, ...cards] = await Promise.all([
          api.indicators(ctrl.signal),
          loadModel(ctrl.signal),
          ...params.pcodes.map((p) =>
            api.unit(p, ctrl.signal).catch((err) => {
              if (err instanceof ApiError && err.status === 404) return null;
              throw err;
            }),
          ),
        ]);
        if (ctrl.signal.aborted) return;
        const units = cards.flatMap((c) => (c ? [c.data] : []));
        setData({
          units,
          missing: params.pcodes.filter((_, i) => !cards[i]),
          indicators: new Map(inds.data.map((x) => [x.id, x])),
          model,
          source: inds.source,
        });
      } catch {
        if (!ctrl.signal.aborted) setError(t("page.erreur"));
      }
    })();
    return () => ctrl.abort();
    // `key` sums up the parameters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const title = params.title || t("page.titre_defaut");
  const today = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric" }).format(new Date());

  return (
    <div className={r.page}>
      <div className={r.toolbar}>
        <Link href="/" className={r.back}>
          <svg className={r.ico} viewBox="0 0 24 24" aria-hidden="true">
            <path d="M15 5l-7 7 7 7" />
          </svg>
          {t("page.retour")}
        </Link>
        {data?.source === "demo" && <span className={r.demo}>{t("page.demo")}</span>}
        <span className={r.spacer} />
        <button type="button" className={r.print} onClick={() => window.print()} disabled={!data}>
          <svg className={r.ico} viewBox="0 0 24 24" aria-hidden="true">
            <path d="M7 9V3h10v6M7 18H4v-8h16v8h-3M7 14h10v7H7z" />
          </svg>
          {t("page.imprimer")}
        </button>
      </div>

      <article className={r.sheet}>
        <header className={r.head}>
          <h1 className={r.title}>{title}</h1>
          <p className={r.meta}>{t("page.genere", { date: today })}</p>
        </header>

        {!params.pcodes.length || !params.inds.length ? (
          <p className={r.state}>{t("page.lien_invalide")}</p>
        ) : error ? (
          <p className={r.state} role="alert">
            {error}
          </p>
        ) : !data ? (
          <p className={r.state} role="status">
            {t("page.chargement")}
          </p>
        ) : !data.units.length ? (
          <p className={r.state}>{t("page.aucune_zone")}</p>
        ) : (
          <Body data={data} inds={params.inds} />
        )}
      </article>
    </div>
  );
}

function Body({ data, inds }: { data: Loaded; inds: string[] }) {
  const t = useT("assistant");
  const tc = useT("common");
  const { units, indicators, model } = data;
  const known = inds.filter((i) => indicators.has(i));
  const unknown = inds.filter((i) => !indicators.has(i));
  const estimated = units.filter((u) => known.some((i) => (u.series[i] ?? []).some((p) => p.is_estimated)));
  const unstable = units.filter((u) => u.fiche?.instable);
  const flagged = units.flatMap((u) => known.flatMap((i) => (u.series[i] ?? []).filter((p) => p.kind === "observed" && p.note).map((p) => ({ u, i, p }))));
  const withForecast = units.map((u) => ({ u, f: forecastOf(u.series[FORECAST_IND]) })).filter((x) => x.f);
  const fcIndicator = indicators.get(FORECAST_IND);

  const charts: ChartSpec[] = known.flatMap((id) => {
    const ind = indicators.get(id)!;
    const series = units
      .filter((u) => (u.series[id] ?? []).some((p) => p.kind === "observed" && p.value != null))
      .slice(0, 4)
      .map((u) => ({
        pcode: u.pcode,
        name: u.name,
        points: (u.series[id] ?? [])
          .filter((p) => p.kind === "observed")
          .sort((a, b) => a.year - b.year)
          .slice(-20)
          .map((p) => ({ year: p.year, value: p.value, lo: null, hi: null, kind: "observed" as const, signale: !!p.note })),
      }));
    if (!series.length || series.every((x) => x.points.length < 2)) return [];
    return [{ kind: "line" as const, title: ind.label, unit: ind.unit, series, source: ind.source }];
  });

  return (
    <>
      <section className={r.sec} aria-labelledby="r-contexte">
        <h2 id="r-contexte" className={r.h2}>
          {t("page.contexte")}
        </h2>
        <ul className={r.units}>
          {units.map((u) => {
            const region = u.parents.find((p) => p.level === "region");
            return (
              <li key={u.pcode}>
                <span className={r.unitName}>{u.name}</span>
                <span className={r.unitMeta}>
                  {t(`page.niveau.${u.level}`)}
                  {region ? `, ${t("page.region_de", { nom: region.name })}` : ""}
                </span>
                {estimated.includes(u) && (
                  <span className="badge-estime" title={t("page.estimee_detail")}>
                    {t("page.estimee")}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
        {data.missing.length > 0 && <p className={r.note}>{t("page.zones_absentes", { liste: data.missing.join(", ") })}</p>}
        {unknown.length > 0 && <p className={r.note}>{t("page.indicateurs_absents", { liste: unknown.join(", ") })}</p>}
      </section>

      <section className={r.sec} aria-labelledby="r-tableau">
        <h2 id="r-tableau" className={r.h2}>
          {t("page.tableau")}
        </h2>
        <p className={r.lead}>{t("page.tableau_aide")}</p>
        <div className={r.tableWrap}>
          <table className={r.table}>
            <thead>
              <tr>
                <th scope="col">{t("page.indicateur")}</th>
                {units.map((u) => (
                  <th scope="col" key={u.pcode}>
                    {u.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {known.map((id) => {
                const ind = indicators.get(id)!;
                return (
                  <tr key={id}>
                    <th scope="row">{ind.label}</th>
                    {units.map((u) => {
                      const p = lastObserved(u.series[id]);
                      return (
                        <td key={u.pcode}>
                          {p ? (
                            <>
                              <span className={r.val}>{fmt(p.value, ind.unit)}</span>
                              <span className={r.year}>{schoolYear(p.year)}</span>
                              {p.note && <span className={r.flag}>{t("page.signalee")}</span>}
                              {p.is_estimated && <span className={r.flag}>{t("page.estimee")}</span>}
                            </>
                          ) : (
                            <span className={r.nd}>{t("page.nd")}</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {charts.length > 0 && (
        <section className={r.sec} aria-labelledby="r-series">
          <h2 id="r-series" className={r.h2}>
            {t("page.series")}
          </h2>
          <div className={r.charts}>
            {charts.map((c) => (
              <div key={c.title} className={r.chart}>
                <ChartBlock chart={c} names />
              </div>
            ))}
          </div>
        </section>
      )}

      <section className={r.sec} aria-labelledby="r-prevision">
        <h2 id="r-prevision" className={r.h2}>
          {t("page.prevision")}
        </h2>
        {withForecast.length && fcIndicator ? (
          <div className={r.tableWrap}>
            <table className={r.table}>
              <thead>
                <tr>
                  <th scope="col">{t("page.zone")}</th>
                  <th scope="col">{t("page.prevu", { annee: schoolYear(withForecast[0].f!.year) })}</th>
                  <th scope="col">{t("page.intervalle")}</th>
                  <th scope="col">{t("page.classe")}</th>
                  <th scope="col">{t("page.rang")}</th>
                </tr>
              </thead>
              <tbody>
                {withForecast.map(({ u, f }) => (
                  <tr key={u.pcode}>
                    <th scope="row">
                      {u.name}
                      {u.fiche?.instable ? (
                        <>
                          {" "}
                          <span className="badge-instable">{tc("mention.instable")}</span>
                        </>
                      ) : null}
                    </th>
                    <td className={r.val}>{fmt(f!.value, fcIndicator.unit)}</td>
                    <td>
                      {f!.lo != null && f!.hi != null
                        ? f!.hi >= 100
                          ? `${t("page.plus_de", { lo: fmt(f!.lo, fcIndicator.unit) })} (${t("page.borne_ecretee")})`
                          : t("page.de_a", { lo: fmt(f!.lo, fcIndicator.unit), hi: fmt(f!.hi, fcIndicator.unit) })
                        : t("page.nd")}
                    </td>
                    <td>{f!.risk_class ?? u.fiche?.risk_class ?? t("page.nd")}</td>
                    <td>{u.fiche?.rank != null && u.fiche?.n != null ? t("page.rang_sur", { rang: u.fiche.rank, n: u.fiche.n }) : t("page.nd")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className={r.note}>{t("page.pas_de_prevision")}</p>
        )}
      </section>

      <section className={r.sec} aria-labelledby="r-limites">
        <h2 id="r-limites" className={r.h2}>
          {t("page.limites")}
        </h2>
        <ul className={r.limits}>
          <li>
            {model?.mae != null
              ? t("page.limite_modele", {
                  mae: nfRate.format(model.mae),
                  mae_backtest: model.maeBacktest != null ? nfRate.format(model.maeBacktest) : t("page.nd"),
                  annees_backtest:
                    model.backtestYears.length > 1
                      ? `${schoolYear(model.backtestYears[0])} à ${schoolYear(model.backtestYears[model.backtestYears.length - 1])}`
                      : t("page.nd"),
                  largeur: model.width != null ? nfInt.format(Math.round(model.width)) : t("page.nd"),
                  annee: schoolYear(model.testYear),
                  rappel: model.recallTop10 != null ? nfInt.format(model.recallTop10 * 10) : t("page.nd"),
                })
              : t("page.limite_modele_sans")}
          </li>
          <li>{t("page.limite_intervalle")}</li>
          {flagged.length > 0 && <li>{t("page.limite_signalees", { count: flagged.length })}</li>}
          {estimated.length > 0 && <li>{t("page.limite_estimees", { liste: estimated.map((u) => u.name).join(", ") })}</li>}
          {unstable.length > 0 && (
            <li>{t("page.limite_instables", { count: unstable.length, liste: unstable.map((u) => u.name).join(", ") })}</li>
          )}
          <li>{t("page.limite_terrain")}</li>
        </ul>
        <p className={r.foot}>
          {t("page.sources")}{" "}
          <Link href="/methode">{t("page.methode")}</Link>
        </p>
      </section>
    </>
  );
}
