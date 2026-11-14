"use client";

// Printable unit fiche (A4 portrait): identity, key figures for the latest year,
// dropout series with forecast, risk class and audio summary when the API provides them.
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  XAxis,
  YAxis,
} from "recharts";
import { api, mediaUrl, type Source } from "@/lib/api";
import { fmt, LEVEL_LABEL, LEVEL_LABEL_PLURAL } from "@/lib/format";
import { FICHE_ROLES, indicatorForRole, latestObserved } from "@/lib/indicators";
import { nfAxis, toChartRows } from "@/lib/series";
import type { Indicator, SeriesPoint, UnitCard } from "@/lib/types";
import f from "./fiche.module.css";

type State =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ok"; card: UnitCard; indicators: Indicator[]; source: Source };

const DATA_CREDIT = "Données : DGESS, INSD, OCHA HDX, WorldPop";

interface KeyRow {
  id: string;
  label: string;
  unit: string;
  source: string;
  point: SeriesPoint;
}

function capitalize(x: string): string {
  return x ? x[0].toLocaleUpperCase("fr-FR") + x.slice(1) : x;
}

export default function Fiche({ pcode }: { pcode: string }) {
  const [state, setState] = useState<State>({ status: "loading" });

  useEffect(() => {
    const ctrl = new AbortController();
    setState({ status: "loading" });
    Promise.all([api.unit(pcode, ctrl.signal), api.indicators(ctrl.signal)])
      .then(([u, ind]) => {
        setState({
          status: "ok",
          card: u.data,
          indicators: ind.data,
          source: u.source === "demo" || ind.source === "demo" ? "demo" : "api",
        });
      })
      .catch((err: unknown) => {
        if (ctrl.signal.aborted) return;
        setState({ status: "error", message: err instanceof Error ? err.message : String(err) });
      });
    return () => ctrl.abort();
  }, [pcode]);

  const card = state.status === "ok" ? state.card : null;
  const byId = useMemo(
    () => new Map((state.status === "ok" ? state.indicators : []).map((i) => [i.id, i])),
    [state],
  );

  // The browser uses the document title as the default PDF file name.
  useEffect(() => {
    if (card) document.title = `Fiche ${card.name} (${card.pcode})`;
  }, [card]);

  const keyRows: KeyRow[] = useMemo(() => {
    if (!card) return [];
    const ids = Object.keys(card.series);
    const out: KeyRow[] = [];
    for (const { role, label } of FICHE_ROLES) {
      const id = indicatorForRole(role, ids);
      if (!id) continue;
      const point = latestObserved(card.series[id]);
      if (!point) continue;
      const ind = byId.get(id);
      out.push({ id, label, unit: ind?.unit ?? "", source: ind?.source ?? "", point });
    }
    return out;
  }, [card, byId]);

  const dropoutId = card ? indicatorForRole("abandon", Object.keys(card.series)) : null;
  const dropout = dropoutId && card ? card.series[dropoutId] : [];
  const dropoutInd = dropoutId ? byId.get(dropoutId) : undefined;
  const chartRows = toChartRows(dropout.filter((p) => p.value != null));
  const hasFc = chartRows.some((r) => r.point.kind === "forecast");
  const hasBand = chartRows.some((r) => r.point.lo != null && r.point.hi != null);

  const sources = [...new Set([...keyRows.map((r) => r.source), dropoutInd?.source ?? ""].filter(Boolean))];
  const anyEstimated = keyRows.some((r) => r.point.is_estimated) || dropout.some((p) => p.is_estimated);

  const former = card?.former && card.level !== "region13"
    ? [
        card.former.region ? `région ${card.former.region}` : null,
        card.former.province ? `province ${card.former.province}` : null,
      ]
        .filter(Boolean)
        .join(", ")
    : "";

  const today = new Intl.DateTimeFormat("fr-FR", { dateStyle: "long" }).format(new Date());

  return (
    <div className={f.page}>
      <div className={f.toolbar}>
        <Link href={card ? `/?level=${card.level}&unit=${encodeURIComponent(card.pcode)}` : "/"} className={f.back}>
          Retour à l&apos;atlas
        </Link>
        <span className={f.spacer} />
        {state.status === "ok" && state.source === "demo" && (
          <span className={f.demo}>Données de démonstration, sans valeur statistique</span>
        )}
        <button type="button" className={f.print} onClick={() => window.print()} disabled={!card}>
          Imprimer / PDF
        </button>
      </div>

      <article className={f.sheet} aria-busy={state.status === "loading"}>
        {state.status === "loading" && <p className={f.status}>Chargement de la fiche…</p>}
        {state.status === "error" && (
          <p className={f.error} role="alert">
            Fiche indisponible pour {pcode} : {state.message}
          </p>
        )}

        {card && (
          <>
            <header className={f.head}>
              <p className={f.kicker}>
                Atlas du risque de décrochage scolaire · Burkina Faso
                <span className={f.kickerRight}>Fiche {LEVEL_LABEL[card.level]?.toLowerCase() ?? "unité"}</span>
              </p>
              <h1>{card.name}</h1>
              <dl className={f.identity}>
                <div>
                  <dt>Niveau</dt>
                  <dd>{LEVEL_LABEL[card.level] ?? card.level}</dd>
                </div>
                <div>
                  <dt>Code</dt>
                  <dd className={f.code}>{card.pcode}</dd>
                </div>
                {card.parents.map((p) => (
                  <div key={p.pcode}>
                    <dt>{LEVEL_LABEL[p.level] ?? p.level}</dt>
                    <dd>{p.name}</dd>
                  </div>
                ))}
                {former && (
                  <div>
                    <dt>Ancien découpage</dt>
                    <dd>{former}</dd>
                  </div>
                )}
              </dl>
            </header>

            <section className={f.block}>
              <h2>Chiffres clés</h2>
              {keyRows.length === 0 ? (
                <p className={f.note}>Aucun des indicateurs clés n&apos;est renseigné pour cette unité.</p>
              ) : (
                <table className={f.table}>
                  <thead>
                    <tr>
                      <th scope="col">Indicateur</th>
                      <th scope="col" className={f.num}>
                        Valeur
                      </th>
                      <th scope="col">Unité</th>
                      <th scope="col" className={f.num}>
                        Année
                      </th>
                      <th scope="col">Source</th>
                    </tr>
                  </thead>
                  <tbody>
                    {keyRows.map((r) => (
                      <tr key={r.id}>
                        <th scope="row">{r.label}</th>
                        <td className={f.num}>
                          {fmt(r.point.value)}
                          {r.point.is_estimated ? <abbr title="valeur estimée (province créée en 2025)">*</abbr> : null}
                        </td>
                        <td>{r.unit}</td>
                        <td className={f.num}>
                          {r.point.year}
                          {r.point.kind === "forecast" ? " (prév.)" : ""}
                        </td>
                        <td className={f.src}>{r.source}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <p className={f.note}>Dernière année observée pour chaque indicateur.</p>
            </section>

            <section className={f.block}>
              <h2>{dropoutInd?.label ?? "Taux d'abandon"} : évolution</h2>
              {chartRows.length === 0 ? (
                <p className={f.note}>Pas de série du taux d&apos;abandon pour cette unité.</p>
              ) : (
                <>
                  <div className={f.chart}>
                    <ResponsiveContainer width="100%" height="100%">
                      <ComposedChart data={chartRows} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
                        <CartesianGrid stroke="#e3e5e8" vertical={false} />
                        <XAxis
                          dataKey="year"
                          type="number"
                          domain={["dataMin", "dataMax"]}
                          ticks={chartRows.map((r) => r.year)}
                          tickFormatter={(v: number) => String(v)}
                          tick={{ fontSize: 11, fill: "#3b4148" }}
                          stroke="#9aa1a8"
                          padding={{ left: 10, right: 10 }}
                        />
                        <YAxis
                          width={44}
                          tick={{ fontSize: 11, fill: "#3b4148" }}
                          stroke="#9aa1a8"
                          tickFormatter={(v: number) => nfAxis.format(v)}
                          domain={["auto", "auto"]}
                        />
                        {hasBand && (
                          <Area dataKey="band" stroke="none" fill="#2c5a85" fillOpacity={0.16} isAnimationActive={false} />
                        )}
                        <Line
                          dataKey="obs"
                          stroke="#2c5a85"
                          strokeWidth={2}
                          dot={{ r: 2.5, fill: "#2c5a85", stroke: "#2c5a85" }}
                          isAnimationActive={false}
                          connectNulls={false}
                        />
                        {hasFc && (
                          <Line
                            dataKey="fc"
                            stroke="#2c5a85"
                            strokeWidth={2}
                            strokeDasharray="5 4"
                            dot={{ r: 2.5, fill: "#fff", stroke: "#2c5a85", strokeWidth: 1.5 }}
                            isAnimationActive={false}
                            connectNulls={false}
                          />
                        )}
                      </ComposedChart>
                    </ResponsiveContainer>
                  </div>
                  <p className={f.chartKey}>
                    <span>
                      <i className={f.kLine} /> observé
                    </span>
                    {hasFc && (
                      <span>
                        <i className={f.kDash} /> prévision
                      </span>
                    )}
                    {hasBand && (
                      <span>
                        <i className={f.kBand} /> intervalle de prévision
                      </span>
                    )}
                    <span className={f.chartUnit}>{dropoutInd?.unit ? `En ${dropoutInd.unit}` : ""}</span>
                  </p>
                </>
              )}
            </section>

            {card.fiche?.risk_class && (
              <section className={f.block}>
                <h2>Classe de risque</h2>
                <div className={f.risk}>
                  <p className={f.riskClass}>{capitalize(card.fiche.risk_class)}</p>
                  {card.fiche.rank != null && card.fiche.n != null && (
                    <p className={f.riskRank}>
                      Rang {card.fiche.rank} sur {card.fiche.n}{" "}
                      {(LEVEL_LABEL_PLURAL[card.level] ?? "unités").toLowerCase()}
                    </p>
                  )}
                </div>
                <p className={f.note}>Classe et rang calculés à partir des prévisions.</p>
              </section>
            )}

            {card.audio?.url && state.status === "ok" && (
              <section className={f.block}>
                <h2>Résumé audio</h2>
                <audio className={f.audio} controls preload="none" src={mediaUrl(card.audio.url, state.source)}>
                  Votre navigateur ne lit pas l&apos;audio HTML5.
                </audio>
                <dl className={f.audioText}>
                  {card.audio.text_fr && (
                    <div>
                      <dt>Français</dt>
                      <dd lang="fr">{card.audio.text_fr}</dd>
                    </div>
                  )}
                  {card.audio.text_mos && (
                    <div>
                      <dt>Mooré</dt>
                      <dd lang="mos">{card.audio.text_mos}</dd>
                    </div>
                  )}
                </dl>
              </section>
            )}

            <footer className={f.foot}>
              {anyEstimated && (
                <p>* Valeur estimée : province créée en 2025, valeur répartie depuis l&apos;ancien découpage.</p>
              )}
              {sources.length > 0 && (
                <p>
                  <strong>Sources des indicateurs</strong> : {sources.join(" ; ")}.
                </p>
              )}
              <p>
                <strong>{DATA_CREDIT}</strong>. Fiche produite le {today}.
                {state.status === "ok" && state.source === "demo" ? " Données de démonstration synthétiques." : ""}
              </p>
            </footer>
          </>
        )}
      </article>
    </div>
  );
}
