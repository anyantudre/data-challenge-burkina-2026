"use client";
// Printable list of provinces, one A4 page, to attach to a note: /rapport without `i`.
// - default: provinces whose 2024/25 forecast has the risk class « très élevé » (read in the API);
// - critere=vigilance|priorite: the preset of the filter, evaluated by lib/screen.ts (same rule);
// - liste=<pcodes>: those provinces only (identifiers checked, at most MAX_ROWS rows).
// Every value is the atlas's: forecast rows of GET /indicators/abandon_primaire/values, rank and
// probable rank from the province table and GET /model (rankItems + rankRanges, same pcode order
// and seed as the atlas), estimated pairs from sharedEstimates. The page follows the reader's language.
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { api } from "@/lib/api";
import { FILTER_PRESETS, isPcode, type FilterPreset } from "@/lib/agentTypes";
import { RISK_THRESHOLDS } from "@/lib/classify";
import { ordinal, schoolYear } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { joinNames, rankUnits, sharedEstimates } from "@/lib/ranking";
import { evaluate, PRESET_FILTERS } from "@/lib/screen";
import { THEME_PARAM } from "@/lib/theme";
import type { ValueRow } from "@/lib/types";
import { rankRanges } from "@/lib/uncertainty";
import { fmtRate, rankItems, useModelInfo, useProvinceTable } from "@/lib/useProvinceTable";
import { loadModelQuality, modelLimit, type ModelQuality } from "./modelQuality";
import MtNotice from "@/components/shell/MtNotice";
import Toolbar from "./Toolbar";
import r from "./rapport.module.css";

const IND = "abandon_primaire";
/** Rows that still fit one A4 page with the header and the limits. */
const MAX_ROWS = 20;
const VERY_HIGH = "très élevé";

type Mode = { kind: "defaut" } | { kind: "preset"; preset: FilterPreset } | { kind: "liste"; pcodes: string[] };

function readMode(q: URLSearchParams): Mode {
  const liste = (q.get("liste") ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(isPcode);
  if (liste.length) return { kind: "liste", pcodes: [...new Set(liste)] };
  const c = q.get("critere");
  if ((FILTER_PRESETS as readonly string[]).includes(c ?? "")) return { kind: "preset", preset: c as FilterPreset };
  return { kind: "defaut" };
}

interface Line {
  pcode: string;
  name: string;
  region: string | null;
  row: ValueRow;
  rank: number;
  n: number;
  p10: number | null;
  p90: number | null;
  /** Names of the provinces sharing the same estimated forecast. */
  sharedWith: string[];
}

export default function ListeRapport() {
  const t = useT("assistant");
  const td = useT("decision");
  const tc = useT("common");
  const q = useSearchParams();
  const mode = useMemo(() => readMode(new URLSearchParams(q.toString())), [q]);
  const table = useProvinceTable();
  const modelInfo = useModelInfo();
  const [rows, setRows] = useState<ValueRow[] | null>(null);
  const [quality, setQuality] = useState<ModelQuality | null>(null);
  const [error, setError] = useState(false);
  const [href, setHref] = useState("");

  useEffect(() => {
    const ctrl = new AbortController();
    // The link to quote, without the screen theme of whoever printed it.
    const url = new URL(window.location.href);
    url.searchParams.delete(THEME_PARAM);
    setHref(url.toString());
    Promise.all([api.values(IND, "province", ctrl.signal), loadModelQuality(ctrl.signal)])
      .then(([v, m]) => {
        setRows(v.data.rows);
        setQuality(m);
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setError(true);
      });
    return () => ctrl.abort();
  }, []);

  const ready = table.status === "ready" && modelInfo != null && rows != null;
  const view = useMemo(() => {
    if (table.status !== "ready" || !modelInfo || !rows) return null;
    const d = table.data;
    const y = d.forecastYear;
    const fc = new Map(rows.filter((x) => x.kind === "forecast" && x.year === y && x.value != null).map((x) => [x.pcode, x]));
    const units = d.provinces.map((p) => ({ pcode: p.pcode, name: p.name, adm1_name: p.regionName ?? undefined }));
    const ranges = rankRanges(rankItems(d.table, d.pcodes, y), modelInfo.residuals);
    const shared = sharedEstimates(rankUnits(units, fc, d.indicators[IND] ?? null));

    let chosen: string[];
    let nonEvaluables = 0;
    if (mode.kind === "liste") chosen = mode.pcodes.filter((p) => fc.has(p));
    else if (mode.kind === "preset") {
      const res = evaluate(d.table, PRESET_FILTERS[mode.preset], y, d.pcodes);
      chosen = res.retenues;
      nonEvaluables = res.nonEvaluables.length;
    } else chosen = [...fc.values()].filter((x) => x.risk_class === VERY_HIGH).map((x) => x.pcode);

    const lines: Line[] = chosen
      .filter((p) => fc.has(p) && ranges[p])
      .map((p) => {
        const meta = d.byPcode[p];
        const rg = ranges[p];
        const group = shared.find((g) => g.pcodes.includes(p));
        return {
          pcode: p,
          name: meta?.name ?? p,
          region: meta?.regionName ?? null,
          row: fc.get(p)!,
          rank: rg.rank,
          n: rg.n,
          p10: modelInfo.residuals ? rg.p10 : null,
          p90: modelInfo.residuals ? rg.p90 : null,
          sharedWith: group ? group.names.filter((_, i) => group.pcodes[i] !== p) : [],
        };
      })
      .sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name, "fr"));
    const asked = mode.kind === "liste" ? mode.pcodes.length : lines.length;
    return {
      y,
      lines: lines.slice(0, MAX_ROWS),
      hidden: Math.max(0, lines.length - MAX_ROWS),
      missing: mode.kind === "liste" ? asked - lines.length : 0,
      nonEvaluables,
      demo: d.source === "demo",
    };
  }, [table, modelInfo, rows, mode]);

  const year = view ? schoolYear(view.y) : "";
  const title =
    mode.kind === "liste"
      ? t("page.liste.titre_selection")
      : mode.kind === "preset"
        ? t("page.liste.titre_preset", { nom: td(`filtre.${mode.preset}`) })
        : t("page.liste.titre_defaut");
  const critere = !view
    ? ""
    : mode.kind === "liste"
      ? t("page.liste.critere_liste")
      : mode.kind === "preset"
        ? t("page.liste.critere_preset", {
            regle:
              mode.preset === "vigilance"
                ? td("filtre.vigilance_regle", { annee: year })
                : td("filtre.priorite_regle", { annee: year, debut: schoolYear(view.y - 3), fin: schoolYear(view.y - 1) }),
          })
        : t("page.liste.critere_defaut", { annee: year, seuil: RISK_THRESHOLDS[RISK_THRESHOLDS.length - 1] });
  const today = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric" }).format(new Date());
  const anyUnstable = !!view?.lines.some((l) => l.row.instable);

  return (
    <div className={r.page}>
      <MtNotice />
      <Toolbar demo={!!view?.demo} canPrint={!!view} />
      <main>
        <article className={r.sheet}>
          <header className={r.head}>
            <h1 className={r.title}>{title}</h1>
            {view && <p className={r.sub}>{t("page.liste.sous_titre", { annee: year })}</p>}
            <p className={r.meta}>{t("page.liste.genere", { date: today })}</p>
          </header>

          {error || table.status === "error" ? (
            <p className={r.state} role="alert">
              {t("page.erreur")}
            </p>
          ) : !ready || !view ? (
            <p className={r.state} role="status">
              {t("page.chargement")}
            </p>
          ) : (
            <>
              <p className={r.warn}>{td("filtre.a_verifier")}</p>
              <p className={r.crit}>
                {critere} {t("page.liste.compte", { count: view.lines.length + view.hidden })}
                {view.nonEvaluables > 0 ? ` ${t("page.liste.non_evaluables", { count: view.nonEvaluables })}` : ""}
                {view.missing > 0 ? ` ${t("page.liste.absentes", { count: view.missing })}` : ""}
              </p>

              {view.lines.length === 0 ? (
                <p className={r.state}>{t("page.liste.aucune", { annee: year })}</p>
              ) : (
                <table className={`${r.table} ${r.liste}`}>
                  <thead>
                    <tr>
                      <th scope="col">{t("page.liste.province")}</th>
                      <th scope="col">{t("page.prevu", { annee: year })}</th>
                      <th scope="col">{t("page.intervalle")}</th>
                      <th scope="col">{t("page.liste.rang")}</th>
                      <th scope="col">{t("page.liste.remarques")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {view.lines.map((l) => (
                      <tr key={l.pcode}>
                        <th scope="row">
                          <span className={r.val}>{l.name}</span>
                          {l.region && <span className={`${r.year} ${r.region}`}>{t("page.region_de", { nom: l.region })}</span>}
                        </th>
                        <td data-k={t("page.prevu", { annee: year })}>
                          <span className={r.val}>{fmtRate(l.row.value)}</span>
                        </td>
                        <td data-k={t("page.intervalle")}>
                          {l.row.lo != null && l.row.hi != null
                            ? l.row.hi >= 100
                              ? `${t("page.plus_de", { lo: fmtRate(l.row.lo) })} (${t("page.borne_ecretee")})`
                              : t("page.de_a", { lo: fmtRate(l.row.lo), hi: fmtRate(l.row.hi) })
                            : t("page.nd")}
                        </td>
                        <td data-k={t("page.liste.rang")}>
                          {t("page.rang_sur", { rang: ordinal(l.rank), n: l.n })}
                          {l.p10 != null && l.p90 != null && (
                            <span className={`${r.year} ${r.prob}`}>
                              {t("page.liste.probable", { p10: ordinal(l.p10), p90: ordinal(l.p90) })}
                            </span>
                          )}
                        </td>
                        <td data-k={t("page.liste.remarques")}>
                          {l.row.is_estimated && (
                            <span className={r.flag}>
                              {l.sharedWith.length
                                ? t("page.liste.estimee_partage", { autres: joinNames(l.sharedWith) })
                                : t("page.estimee")}
                            </span>
                          )}
                          {l.row.instable && <span className={r.flag}>{tc("mention.instable")}</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              {view.hidden > 0 && <p className={r.note}>{t("page.liste.tronquee", { count: view.hidden })}</p>}

              <section className={r.sec} aria-labelledby="l-limites">
                <h2 id="l-limites" className={r.h2}>
                  {t("page.limites")}
                </h2>
                <ul className={r.limits}>
                  <li>{modelLimit(t, quality)}</li>
                  {quality?.level != null && quality.coverage != null && (
                    <li>
                      {t("methode.conclusion_intervalle", {
                        niveau: `${Math.round(quality.level * 100)}\u00a0%`,
                        chances: Math.round(quality.level * 10),
                        annee: schoolYear(quality.testYear),
                        couverture: fmtRate(quality.coverage * 100),
                      })}
                    </li>
                  )}
                  {anyUnstable && <li>{t("methode.conclusion_instable")}</li>}
                </ul>
                <p className={r.foot}>
                  {t("page.sources")} <Link href="/methode#modele-fiabilite">{t("page.methode")}</Link>
                  {href ? (
                    <>
                      <br />
                      <span className={r.url}>{t("page.liste.lien", { url: href })}</span>
                    </>
                  ) : null}
                </p>
              </section>
            </>
          )}
        </article>
      </main>
    </div>
  );
}
