"use client";
// "Modèle et fiabilité" and "Intervalle et rang probable": every figure comes from GET /model
// (data/gold/modele_evaluation.json and residus_backtest.json), loaded once by ModelProvider and
// read by each block. Nothing is shown before the API answers. The model section opens on a short
// conclusion for decision makers (same wording as the limits of the printable report); the full
// comparison of the candidates is folded. Texts: messages/<lang>/methode.json and assistant.json.
import { createContext, useContext, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { api, ApiError, type ModelSummary } from "@/lib/api";
import { fmt1, numberFormat, schoolYear } from "@/lib/format";
import { useT } from "@/lib/i18n";
import Reveal from "./Reveal";
import m from "./methode.module.css";

const nf2 = numberFormat({ minimumFractionDigits: 2, maximumFractionDigits: 2 });
const nfInt = numberFormat({ maximumFractionDigits: 0 });

/** Catalogue keys of the candidates' names. */
const MODEL_LABEL: Record<string, string> = {
  persistance: "modele.nom.persistance",
  moyenne_province: "modele.nom.moyenne_province",
  mediane_province: "modele.nom.mediane_province",
  ridge: "modele.nom.ridge",
  gbm: "modele.nom.gbm",
  gbm_robuste: "modele.nom.gbm_robuste",
};
/** Short names for the bars, where the long ones do not fit. */
const MODEL_SHORT: Record<string, string> = {
  persistance: "modele.court.persistance",
  moyenne_province: "modele.court.moyenne_province",
  mediane_province: "modele.court.mediane_province",
  ridge: "modele.court.ridge",
  gbm: "modele.court.gbm",
  gbm_robuste: "modele.court.gbm_robuste",
};

/** Candidates that read the province's own dropout history only (no context variable). */
const HISTORY_ONLY = new Set(["persistance", "moyenne_province", "mediane_province"]);
/** First observed school year of the atlas (yearbook 2017/18). */
const FIRST_YEAR = 2016;
/** Risk class thresholds of the dropout rate (%). */
const THRESHOLDS = [5, 10, 20];

const pt = (v: number | null | undefined) => (v == null ? "n.d." : `${fmt1(v)} pt`);
const signedPt = (v: number | null | undefined) =>
  v == null ? "n.d." : `${v > 0 ? "+" : v < 0 ? "−" : ""}${fmt1(Math.abs(v))} pt`;
const pct = (v: number | null | undefined) => (v == null ? "n.d." : `${fmt1(v * 100)} %`);
const years = (ys: number[] | null | undefined) => (ys?.length ? ys.map(schoolYear).join(", ") : "n.d.");
const vi = (i: number) => ({ "--i": i }) as CSSProperties;

// ---------- data ----------

type ModelState = { data: ModelSummary | null; error: string | null };
const ModelContext = createContext<ModelState>({ data: null, error: null });
const useModel = () => useContext(ModelContext);

export function ModelProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<ModelState>({ data: null, error: null });
  useEffect(() => {
    const ctrl = new AbortController();
    api
      .model(ctrl.signal)
      .then((r) => setState({ data: r.data, error: null }))
      .catch((err) => {
        if (!ctrl.signal.aborted) setState({ data: null, error: err instanceof ApiError ? err.message : String(err) });
      });
    return () => ctrl.abort();
  }, []);
  return <ModelContext.Provider value={state}>{children}</ModelContext.Provider>;
}

/** Loading or unavailable, said once at the top of the model section. */
export function ModelStatus() {
  const t = useT("methode");
  const { data, error } = useModel();
  if (data) return null;
  if (error) {
    return (
      <p className={m.notice} role="status">
        {t("modele.indisponible")}
      </p>
    );
  }
  return (
    <p className={m.notice} role="status" aria-live="polite">
      {t("modele.chargement")}
    </p>
  );
}

// ---------- model section ----------

/** Three sentences: errors and top 10, meaning of the interval, unstable forecasts. */
export function ModelConclusion() {
  const t = useT("methode");
  const tr = useT("assistant");
  const { data } = useModel();
  if (!data) return null;
  const best = data.candidats.find((c) => c.retenu);
  const mae = best?.test?.mae;
  const bt = data.annees_backtest;
  const niveau = data.intervalle.niveau;
  const couverture = data.intervalle_test.couverture;
  return (
    <div className={m.conclusion}>
      <p>
        {mae != null
          ? tr("page.limite_modele", {
              mae: fmt1(mae),
              mae_backtest: best?.mae_backtest != null ? fmt1(best.mae_backtest) : "n.d.",
              annees_backtest:
                bt.length > 1
                  ? t("couverture.de_a", { debut: schoolYear(bt[0]), fin: schoolYear(bt[bt.length - 1]) })
                  : "n.d.",
              largeur:
                data.intervalle.largeur_mediane != null
                  ? nfInt.format(Math.round(data.intervalle.largeur_mediane))
                  : "n.d.",
              annee: schoolYear(data.annee_test),
              rappel: best?.test?.rappel_top10 != null ? nfInt.format(Math.round(best.test.rappel_top10 * 10)) : "n.d.",
            })
          : tr("page.limite_modele_sans")}
      </p>
      {niveau != null && couverture != null && (
        <p>
          {tr("methode.conclusion_intervalle", {
            niveau: `${Math.round(niveau * 100)} %`,
            chances: Math.round(niveau * 10),
            annee: schoolYear(data.annee_test),
            couverture: pct(couverture),
          })}
        </p>
      )}
      <p>{tr("methode.conclusion_instable")}</p>
    </div>
  );
}

/** Role of each school year: learning only, backtest (choice of the model), test, forecast. */
function YearRoles({ data }: { data: ModelSummary }) {
  const t = useT("methode");
  const last = data.annee_prevision ?? data.annee_test ?? FIRST_YEAR;
  const ys = Array.from({ length: Math.max(0, last - FIRST_YEAR + 1) }, (_, i) => FIRST_YEAR + i);
  const role = (y: number) =>
    y === data.annee_prevision ? "pv" : y === data.annee_test ? "ts" : data.annees_backtest.includes(y) ? "bt" : "ap";
  return (
    <div className={m.yearsWrap}>
      <ol className={m.years} aria-label={t("roles.aria")}>
        {ys.map((y) => (
          <li key={y} data-role={role(y)}>
            <span>{schoolYear(y)}</span>
            <span className={m.srOnly}>, {t(`roles.${role(y)}`)}</span>
          </li>
        ))}
      </ol>
      <p className={m.key} aria-hidden="true">
        <span>
          <i data-role="ap" />
          {t("roles.cle_ap")}
        </span>
        <span>
          <i data-role="bt" />
          {t("roles.cle_bt")}
        </span>
        <span>
          <i data-role="ts" />
          {t("roles.cle_ts")}
        </span>
        <span>
          <i data-role="pv" />
          {t("roles.cle_pv")}
        </span>
      </p>
    </div>
  );
}

/** Mean absolute error of each candidate on the backtest years (bars) and on the test year. */
function ErrorBars({ data }: { data: ModelSummary }) {
  const t = useT("methode");
  const max = Math.max(1, ...data.candidats.map((c) => c.mae_backtest ?? 0));
  return (
    <Reveal as="figure" className={m.fig}>
      <figcaption>
        <b>{t("erreurs.titre")}</b>
        <span>{t("erreurs.sous_titre")}</span>
      </figcaption>
      <div
        className={m.mae}
        role="table"
        aria-label={t("erreurs.aria")}
      >
        <div className={m.maeHead} role="row">
          <span role="columnheader">{t("erreurs.candidat")}</span>
          <span aria-hidden="true" />
          <span role="columnheader" className={m.numCell}>
            {t("erreurs.backtest")}
          </span>
          <span role="columnheader" className={m.numCell}>
            {t("erreurs.test")}
          </span>
        </div>
        {data.candidats.map((c, i) => (
          <div key={c.model} className={m.maeRow} data-retenu={c.retenu ? "" : undefined} role="row">
            <span role="rowheader">
              {MODEL_SHORT[c.model] ? t(MODEL_SHORT[c.model]) : c.model}
              {c.retenu ? <span className={m.kept}>{t("modele.retenu")}</span> : null}
            </span>
            <span className={m.track} aria-hidden="true">
              <i style={{ ...vi(i), width: `${((c.mae_backtest ?? 0) / max) * 100}%` }} />
            </span>
            <span role="cell" className={m.numCell}>
              {fmt1(c.mae_backtest)}
            </span>
            <span role="cell" className={`${m.numCell} ${m.muted}`}>
              {fmt1(c.test?.mae)}
            </span>
          </div>
        ))}
      </div>
      <p className={m.small}>
        {t("erreurs.note", { annees: years(data.annees_backtest), annee: schoolYear(data.annee_test) })}
      </p>
    </Reveal>
  );
}

function Scatter({ data }: { data: ModelSummary }) {
  const t = useT("methode");
  const pts = data.points_test.filter((p) => p.observe != null && p.prevu != null) as {
    province_nom: string;
    observe: number;
    prevu: number;
  }[];
  const max = useMemo(() => {
    const top = Math.max(10, ...pts.map((p) => Math.max(p.observe, p.prevu)));
    return Math.ceil(top / 10) * 10;
  }, [pts]);
  if (pts.length < 3) return null;
  const W = 400;
  const H = 320;
  const pad = { l: 40, r: 10, t: 10, b: 40 };
  const x = (v: number) => pad.l + (v / max) * (W - pad.l - pad.r);
  const y = (v: number) => H - pad.b - (v / max) * (H - pad.t - pad.b);
  const ticks = Array.from({ length: max / 10 + 1 }, (_, i) => i * 10);
  const year = schoolYear(data.annee_test);
  return (
    <Reveal as="figure" className={m.fig}>
      <figcaption>
        <b>{t("nuage.titre", { annee: year })}</b>
        <span>{t("nuage.sous_titre", { count: pts.length })}</span>
      </figcaption>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className={m.chart}
        role="img"
        aria-label={t("nuage.aria", { annee: year, count: pts.length })}
      >
        {ticks.map((v) => (
          <g key={v}>
            <line x1={x(v)} x2={x(v)} y1={y(0)} y2={y(max)} className={m.grid} />
            <line x1={x(0)} x2={x(max)} y1={y(v)} y2={y(v)} className={m.grid} />
            <text x={x(v)} y={H - pad.b + 16} textAnchor="middle" className={m.tick}>
              {v}
            </text>
            <text x={pad.l - 6} y={y(v) + 4} textAnchor="end" className={m.tick}>
              {v}
            </text>
          </g>
        ))}
        <line x1={x(0)} y1={y(0)} x2={x(max)} y2={y(max)} className={m.diag} />
        <text x={x(max) - 4} y={y(max) + 14} textAnchor="end" className={m.tick}>
          {t("nuage.diagonale")}
        </text>
        {pts.map((p, i) => (
          <circle key={p.province_nom} cx={x(p.observe)} cy={y(p.prevu)} r={4} className={m.dot} style={vi(i)}>
            <title>{t("nuage.point", { nom: p.province_nom, observe: fmt1(p.observe), prevu: fmt1(p.prevu) })}</title>
          </circle>
        ))}
        <text x={(pad.l + W - pad.r) / 2} y={H - 4} textAnchor="middle" className={m.axis}>
          {t("nuage.axe_x", { annee: year })}
        </text>
        <text
          x={12}
          y={(pad.t + H - pad.b) / 2}
          textAnchor="middle"
          className={m.axis}
          transform={`rotate(-90 12 ${(pad.t + H - pad.b) / 2})`}
        >
          {t("nuage.axe_y")}
        </text>
      </svg>
      <p className={m.small}>
        {t("nuage.note")}
      </p>
    </Reveal>
  );
}

/** Candidates, how the choice is made, year roles, error bars, scatter, folded score table. */
export function ModelCandidates() {
  const t = useT("methode");
  const tr = useT("assistant");
  const { data } = useModel();
  if (!data) return null;
  const best = data.candidats.find((c) => c.retenu);
  const test = schoolYear(data.annee_test);
  return (
    <>
      <div className={m.prose}>
        <p>
          {data.candidats.length === 6
            ? t("candidats.intro_six", { annees: years(data.annees_backtest) })
            : t("candidats.intro", { count: data.candidats.length, annees: years(data.annees_backtest) })}{" "}
          <strong>
            {(MODEL_LABEL[data.modele_retenu] ? t(MODEL_LABEL[data.modele_retenu]) : data.modele_retenu).toLowerCase()}
          </strong>
          {t("candidats.retenu_suite", { annee: test })}
        </p>
        {HISTORY_ONLY.has(data.modele_retenu) ? (
          <p>
            {t("candidats.historique")}
          </p>
        ) : null}
      </div>
      <YearRoles data={data} />
      <div className={m.split}>
        <ErrorBars data={data} />
        <Scatter data={data} />
      </div>
      <details className={m.details}>
        <summary>{tr("methode.comparer", { count: data.candidats.length })}</summary>
        <div
          className={m.tblwrap}
          tabIndex={0}
          role="region"
          aria-label={t("scores.aria", { annee: test })}
        >
          <table className={`${m.tbl} ${m.num}`}>
            <caption className={m.caption}>
              {t("scores.legende", { annee: test, n: best?.test?.n ?? "n.d." })}
            </caption>
            <thead>
              <tr>
                <th scope="col">{t("scores.candidat")}</th>
                <th scope="col">{t("scores.erreur")}</th>
                <th scope="col">{t("scores.correlation")}</th>
                <th scope="col">{t("scores.top10")}</th>
                <th scope="col">{t("scores.biais")}</th>
                <th scope="col">{t("scores.apprentissage")}</th>
              </tr>
            </thead>
            <tbody>
              {data.candidats.map((c) => (
                <tr key={c.model} data-retenu={c.retenu ? "true" : undefined}>
                  <th scope="row">
                    {MODEL_LABEL[c.model] ? t(MODEL_LABEL[c.model]) : c.model}
                    {c.retenu ? <span className={m.kept}>{t("modele.retenu")}</span> : null}
                  </th>
                  <td>{pt(c.test?.mae)}</td>
                  <td>{c.test?.spearman == null ? "n.d." : nf2.format(c.test.spearman).replace("-", "−")}</td>
                  <td>{c.test?.rappel_top10 == null ? "n.d." : t("scores.sur_10", { n: Math.round(c.test.rappel_top10 * 10) })}</td>
                  <td>{signedPt(c.test?.biais)}</td>
                  <td>{pt(c.mae_backtest)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className={m.small}>
          {t("scores.note", { annee: test, annees: years(data.annees_backtest) })}
        </p>
      </details>
    </>
  );
}

// ---------- interval section ----------

/** Bounds of a forecast from log1p-scale residual quantiles, as pipeline/model/entrainement.py. */
function bounds(y: number, qLo: number, qHi: number): [number, number] {
  const clip = (v: number) => Math.min(100, Math.max(0, v));
  const base = Math.log1p(y);
  return [Math.min(clip(Math.expm1(base + qLo)), y), Math.max(clip(Math.expm1(base + qHi)), y)];
}

/** The test-year interval of every former province, over the risk class bands. */
function TestIntervals({ data }: { data: ModelSummary }) {
  const t = useT("methode");
  const { q_lo, q_hi, couverture } = data.intervalle_test;
  const rows = useMemo(() => {
    if (q_lo == null || q_hi == null) return [];
    return data.points_test
      .filter((p) => p.observe != null && p.prevu != null)
      .map((p) => {
        const [lo, hi] = bounds(p.prevu as number, q_lo, q_hi);
        const obs = p.observe as number;
        return { nom: p.province_nom, prevu: p.prevu as number, obs, lo, hi, inside: obs >= lo && obs <= hi };
      })
      .sort((a, b) => a.prevu - b.prevu);
  }, [data.points_test, q_lo, q_hi]);
  if (rows.length < 3 || couverture == null) return null;
  const n = rows.length;
  const k = rows.filter((r) => r.inside).length;
  // log1p axis, the scale of the interval: every band then has about the same length.
  const peak = Math.max(...rows.map((r) => Math.max(r.hi, r.obs)));
  const top = [20, 50, 100].find((t) => t >= peak) ?? 100;
  const W = 440;
  const H = 300;
  const pad = { l: 8, r: 44, t: 10, b: 26 };
  const step = (W - pad.l - pad.r) / n;
  const x = (i: number) => pad.l + step * (i + 0.5);
  const y = (v: number) => H - pad.b - (Math.log1p(Math.min(v, top)) / Math.log1p(top)) * (H - pad.t - pad.b);
  const bands = [0, ...THRESHOLDS, top].filter((v, i, a) => v <= top && a.indexOf(v) === i);
  const ticks = [0, 5, 10, 20, 50, 100].filter((v) => v <= top);
  const year = schoolYear(data.annee_test);
  const niveau = data.intervalle.niveau == null ? "n.d." : `${Math.round(data.intervalle.niveau * 100)} %`;
  return (
    <Reveal as="figure" className={m.fig}>
      <figcaption>
        <b>
          {t("fourchettes.titre", { count: n, niveau, annee: year })}
        </b>
        <span>{t("fourchettes.sous_titre")}</span>
      </figcaption>
      <div className={m.ivlWrap}>
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className={m.chart}
          role="img"
          aria-label={t("fourchettes.aria", { annee: year, annees: years(data.intervalle_test.annees_calibration), n: k, total: n })}
        >
          {bands.slice(0, -1).map((v, i) => (
            <rect
              key={v}
              x={pad.l}
              width={W - pad.l - pad.r}
              y={y(bands[i + 1])}
              height={y(v) - y(bands[i + 1])}
              className={m.band}
              data-c={i + 1}
            />
          ))}
          {ticks.map((v) => (
            <text key={v} x={W - pad.r + 6} y={y(v) + 4} className={m.tick}>
              {v}&nbsp;%
            </text>
          ))}
          {rows.map((r, i) => (
            <g key={r.nom} className={m.ivlCol} style={vi(i)}>
              <title>{t("fourchettes.point", { nom: r.nom, prevu: fmt1(r.prevu), bas: fmt1(r.lo), haut: fmt1(r.hi), observe: fmt1(r.obs) })}</title>
              <line x1={x(i)} x2={x(i)} y1={y(r.lo)} y2={y(r.hi)} className={m.ivlBar} />
              <line
                x1={x(i) - step * 0.4}
                x2={x(i) + step * 0.4}
                y1={y(r.prevu)}
                y2={y(r.prevu)}
                className={m.ivlMid}
              />
              <circle cx={x(i)} cy={y(r.obs)} r={3} className={r.inside ? m.obsIn : m.obsOut} />
            </g>
          ))}
          <text x={pad.l} y={H - 6} className={m.axis}>
            {t("fourchettes.axe")}
          </text>
        </svg>
        <div className={m.cover}>
          <p>
            <span className={m.bignum}>{pct(couverture)}</span>
            <span className={m.small}>
              {t("fourchettes.couverture", { annee: year, n: k, total: n })}
            </span>
          </p>
          <ul className={m.legend}>
            <li>
              <i className={m.lgBar} aria-hidden="true" />
              {t("fourchettes.cle_fourchette", { niveau })}
            </li>
            <li>
              <i className={m.lgMid} aria-hidden="true" />
              {t("fourchettes.cle_prevu")}
            </li>
            <li>
              <i className={m.lgIn} aria-hidden="true" />
              {t("fourchettes.cle_dans")}
            </li>
            <li>
              <i className={m.lgOut} aria-hidden="true" />
              {t("fourchettes.cle_hors")}
            </li>
          </ul>
        </div>
      </div>
      <p className={m.small}>
        {t("fourchettes.note")}
      </p>
    </Reveal>
  );
}

/** Width and calibration of the interval, then the test-year figure. */
export function ModelInterval() {
  const t = useT("methode");
  const { data } = useModel();
  if (!data) return null;
  const it = data.intervalle;
  const itTest = data.intervalle_test;
  return (
    <>
      <div className={m.prose}>
        <p>
          {t("intervalle.texte", {
            niveau: it.niveau == null ? "n.d." : `${Math.round(it.niveau * 100)} %`,
            annees: years(it.annees_calibration),
            largeur: it.largeur_mediane == null ? "n.d." : t("intervalle.points", { n: Math.round(it.largeur_mediane) }),
            couverture: pct(itTest.couverture),
            annees_test: years(itTest.annees_calibration),
          })}
        </p>
      </div>
      <TestIntervals data={data} />
    </>
  );
}

// ---------- API section ----------

/** Abridged GET /model answer, as this page received it. */
export function ApiSample() {
  const t = useT("methode");
  const { data } = useModel();
  if (!data) return null;
  const k = (s: string) => <span className={m.codeKey}>&quot;{s}&quot;</span>;
  const num = (v: number | null) => (v == null ? "null" : String(Math.round(v * 100) / 100));
  return (
    <figure className={m.codeFig}>
      <pre className={m.code} tabIndex={0} aria-label={t("api_exemple.aria")}>
        <span className={m.codeCom}>GET /model</span>
        {"\n{\n  "}
        {k("modele_retenu")}: <span className={m.codeStr}>&quot;{data.modele_retenu}&quot;</span>
        {",\n  "}
        {k("annees_backtest")}: [{data.annees_backtest.join(", ")}]{",\n  "}
        {k("annee_test")}: {data.annee_test ?? "null"}
        {",\n  "}
        {k("intervalle")}: {"{ "}
        {k("niveau")}: {num(data.intervalle.niveau)}, {k("echelle")}:{" "}
        <span className={m.codeStr}>&quot;{data.intervalle.echelle ?? ""}&quot;</span>
        {" },\n  "}
        {k("intervalle_test")}: {"{ "}
        {k("couverture")}: {num(data.intervalle_test.couverture)}
        {" },\n  "}
        {k("candidats")}: [ <span className={m.codeCom}>{t("api_exemple.candidats", { count: data.candidats.length })}</span> ]{"\n}"}
      </pre>
      <figcaption className={m.small}>{t("api_exemple.legende")}</figcaption>
    </figure>
  );
}
