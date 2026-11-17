"use client";
// "Modèle et fiabilité" and "Intervalle et rang probable": every figure comes from GET /model
// (data/gold/modele_evaluation.json and residus_backtest.json), loaded once by ModelProvider and
// read by each block. Nothing is shown before the API answers. The model section opens on a short
// conclusion for decision makers (same wording as the limits of the printable report); the full
// comparison of the candidates is folded. The page stays in French.
import { createContext, useContext, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { api, ApiError, type ModelSummary } from "@/lib/api";
import { fmt1, numberFormat, schoolYear } from "@/lib/format";
import { translate, type Vars } from "@/lib/i18n";
import Reveal from "./Reveal";
import m from "./methode.module.css";

const nf2 = numberFormat({ minimumFractionDigits: 2, maximumFractionDigits: 2 });
const nfInt = numberFormat({ maximumFractionDigits: 0 });
const tr = (key: string, vars?: Vars) => translate("fr", "assistant", key, vars).text;

const MODEL_LABEL: Record<string, string> = {
  persistance: "Dernière valeur connue",
  moyenne_province: "Moyenne des taux passés de la province",
  mediane_province: "Médiane des taux passés de la province",
  ridge: "Régression ridge sur l'historique et le contexte",
  gbm: "Gradient boosting",
  gbm_robuste: "Gradient boosting, perte robuste",
};
/** Short names for the bars, where the long ones do not fit. */
const MODEL_SHORT: Record<string, string> = {
  persistance: "Dernière valeur",
  moyenne_province: "Moyenne province",
  mediane_province: "Médiane province",
  ridge: "Ridge",
  gbm: "Gradient boosting",
  gbm_robuste: "Boosting robuste",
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
  const { data, error } = useModel();
  if (data) return null;
  if (error) {
    return (
      <p className={m.notice} role="status">
        Les résultats du modèle ne sont pas disponibles pour le moment. Ils sont lus sur le serveur de données, jamais
        recopiés dans la page.
      </p>
    );
  }
  return (
    <p className={m.notice} role="status" aria-live="polite">
      Chargement des résultats du modèle…
    </p>
  );
}

// ---------- model section ----------

/** Three sentences: errors and top 10, meaning of the interval, unstable forecasts. */
export function ModelConclusion() {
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
              annees_backtest: bt.length > 1 ? `${schoolYear(bt[0])} à ${schoolYear(bt[bt.length - 1])}` : "n.d.",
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
  const last = data.annee_prevision ?? data.annee_test ?? FIRST_YEAR;
  const ys = Array.from({ length: Math.max(0, last - FIRST_YEAR + 1) }, (_, i) => FIRST_YEAR + i);
  const role = (y: number) =>
    y === data.annee_prevision ? "pv" : y === data.annee_test ? "ts" : data.annees_backtest.includes(y) ? "bt" : "ap";
  const name = { ap: "apprentissage", bt: "backtest", ts: "test", pv: "prévision" } as const;
  return (
    <div className={m.yearsWrap}>
      <ol className={m.years} aria-label="Rôle de chaque année scolaire">
        {ys.map((y) => (
          <li key={y} data-role={role(y)}>
            <span>{schoolYear(y)}</span>
            <span className={m.srOnly}>, {name[role(y)]}</span>
          </li>
        ))}
      </ol>
      <p className={m.key} aria-hidden="true">
        <span>
          <i data-role="ap" />
          apprentissage seulement
        </span>
        <span>
          <i data-role="bt" />
          backtest, choix du modèle
        </span>
        <span>
          <i data-role="ts" />
          test, gardée de côté
        </span>
        <span>
          <i data-role="pv" />
          prévision
        </span>
      </p>
    </div>
  );
}

/** Mean absolute error of each candidate on the backtest years (bars) and on the test year. */
function ErrorBars({ data }: { data: ModelSummary }) {
  const max = Math.max(1, ...data.candidats.map((c) => c.mae_backtest ?? 0));
  return (
    <Reveal as="figure" className={m.fig}>
      <figcaption>
        <b>Erreur absolue moyenne de chaque candidat</b>
        <span>en points de taux</span>
      </figcaption>
      <div
        className={m.mae}
        role="table"
        aria-label="Erreur absolue moyenne par candidat, au backtest et sur l'année de test"
      >
        <div className={m.maeHead} role="row">
          <span role="columnheader">Candidat</span>
          <span aria-hidden="true" />
          <span role="columnheader" className={m.numCell}>
            backtest
          </span>
          <span role="columnheader" className={m.numCell}>
            test
          </span>
        </div>
        {data.candidats.map((c, i) => (
          <div key={c.model} className={m.maeRow} data-retenu={c.retenu ? "" : undefined} role="row">
            <span role="rowheader">
              {MODEL_SHORT[c.model] ?? c.model}
              {c.retenu ? <span className={m.kept}>retenu</span> : null}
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
        L&apos;erreur moyenne la plus faible sur {years(data.annees_backtest)} l&apos;emporte&nbsp;; la colonne
        «&nbsp;test&nbsp;» mesure l&apos;année {schoolYear(data.annee_test)}, gardée de côté.
      </p>
    </Reveal>
  );
}

function Scatter({ data }: { data: ModelSummary }) {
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
        <b>Observé contre prévu, test {year}</b>
        <span>{pts.length} anciennes provinces</span>
      </figcaption>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className={m.chart}
        role="img"
        aria-label={`Taux d'abandon prévu en fonction du taux observé en ${year}, ${pts.length} anciennes provinces. Les points proches de la diagonale sont bien prévus.`}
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
          prévu = observé
        </text>
        {pts.map((p, i) => (
          <circle key={p.province_nom} cx={x(p.observe)} cy={y(p.prevu)} r={4} className={m.dot} style={vi(i)}>
            <title>{`${p.province_nom} : observé ${fmt1(p.observe)} %, prévu ${fmt1(p.prevu)} %`}</title>
          </circle>
        ))}
        <text x={(pad.l + W - pad.r) / 2} y={H - 4} textAnchor="middle" className={m.axis}>
          Taux observé en {year} (%)
        </text>
        <text
          x={12}
          y={(pad.t + H - pad.b) / 2}
          textAnchor="middle"
          className={m.axis}
          transform={`rotate(-90 12 ${(pad.t + H - pad.b) / 2})`}
        >
          Taux prévu (%)
        </text>
      </svg>
      <p className={m.small}>
        Chaque point est une ancienne province (taux d&apos;abandon au primaire, filles et garçons). La diagonale marque
        une prévision exacte&nbsp;; un point au-dessus est une surestimation.
      </p>
    </Reveal>
  );
}

/** Candidates, how the choice is made, year roles, error bars, scatter, folded score table. */
export function ModelCandidates() {
  const { data } = useModel();
  if (!data) return null;
  const best = data.candidats.find((c) => c.retenu);
  const test = schoolYear(data.annee_test);
  return (
    <>
      <div className={m.prose}>
        <p>
          {data.candidats.length === 6 ? "Six" : data.candidats.length} candidats ont été comparés, des plus simples
          (dernière valeur connue, moyenne ou médiane de la province) à des régressions sur l&apos;historique et le
          contexte. Le choix se fait sur les années d&apos;apprentissage seulement&nbsp;: chaque candidat prévoit{" "}
          {years(data.annees_backtest)} à partir des années précédentes, et l&apos;erreur moyenne la plus faible
          l&apos;emporte. Le modèle retenu est la{" "}
          <strong>{(MODEL_LABEL[data.modele_retenu] ?? data.modele_retenu).toLowerCase()}</strong>. L&apos;année {test}{" "}
          est gardée de côté pour le test ci-dessous.
        </p>
        {HISTORY_ONLY.has(data.modele_retenu) ? (
          <p>
            Ce modèle n&apos;utilise que les taux d&apos;abandon passés de la province&nbsp;: aucune variable de
            contexte de l&apos;INSD n&apos;y entre. Les écoles fermées pour insécurité, publiées par l&apos;INSD par
            année civile, sont écartées de tous les candidats. Pour s&apos;en servir, il faudrait prendre l&apos;année
            civile précédente&nbsp;: le chiffre de l&apos;année civile 2024 tombe pendant l&apos;année scolaire 2024/25
            et n&apos;était pas connu à la rentrée.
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
          aria-label={`Scores des six candidats sur l'année de test ${test}`}
        >
          <table className={`${m.tbl} ${m.num}`}>
            <caption className={m.caption}>
              Scores sur l&apos;année de test {test}, {best?.test?.n ?? "n.d."} anciennes provinces
            </caption>
            <thead>
              <tr>
                <th scope="col">Candidat</th>
                <th scope="col">Erreur moyenne</th>
                <th scope="col">Corrélation de rang</th>
                <th scope="col">Top 10 retrouvé</th>
                <th scope="col">Biais</th>
                <th scope="col">Erreur en apprentissage</th>
              </tr>
            </thead>
            <tbody>
              {data.candidats.map((c) => (
                <tr key={c.model} data-retenu={c.retenu ? "true" : undefined}>
                  <th scope="row">
                    {MODEL_LABEL[c.model] ?? c.model}
                    {c.retenu ? <span className={m.kept}>retenu</span> : null}
                  </th>
                  <td>{pt(c.test?.mae)}</td>
                  <td>{c.test?.spearman == null ? "n.d." : nf2.format(c.test.spearman).replace("-", "−")}</td>
                  <td>{c.test?.rappel_top10 == null ? "n.d." : `${Math.round(c.test.rappel_top10 * 10)} sur 10`}</td>
                  <td>{signedPt(c.test?.biais)}</td>
                  <td>{pt(c.mae_backtest)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className={m.small}>
          Erreur moyenne&nbsp;: écart absolu moyen entre taux prévu et taux observé, en points de pourcentage.
          Biais&nbsp;: écart moyen signé, positif quand le modèle surestime. Corrélation de rang&nbsp;: 1 si
          l&apos;ordre des provinces est parfaitement retrouvé, 0 s&apos;il est sans rapport. Top 10 retrouvé&nbsp;:
          nombre des 10 provinces les plus touchées en {test} que le modèle place aussi dans ses 10 premières. Erreur en
          apprentissage&nbsp;: erreur moyenne sur {years(data.annees_backtest)}, qui a servi au choix.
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
          Les {n} fourchettes à {niveau} de l&apos;année de test {year}
        </b>
        <span>provinces rangées par taux prévu</span>
      </figcaption>
      <div className={m.ivlWrap}>
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className={m.chart}
          role="img"
          aria-label={`Fourchette de prévision de chaque ancienne province en ${year}, calculée à partir de ${years(
            data.intervalle_test.annees_calibration,
          )}, et taux observé : ${k} valeurs réelles sur ${n} tombent dans leur fourchette.`}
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
              <title>{`${r.nom} : prévu ${fmt1(r.prevu)} %, fourchette ${fmt1(r.lo)} à ${fmt1(r.hi)} %, observé ${fmt1(r.obs)} %`}</title>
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
            Une colonne par ancienne province, taux en échelle log1p
          </text>
        </svg>
        <div className={m.cover}>
          <p>
            <span className={m.bignum}>{pct(couverture)}</span>
            <span className={m.small}>
              des valeurs réelles de {year} tombent dans leur fourchette, soit {k} provinces sur {n}.
            </span>
          </p>
          <ul className={m.legend}>
            <li>
              <i className={m.lgBar} aria-hidden="true" />
              fourchette à {niveau}
            </li>
            <li>
              <i className={m.lgMid} aria-hidden="true" />
              taux prévu
            </li>
            <li>
              <i className={m.lgIn} aria-hidden="true" />
              observé, dans la fourchette
            </li>
            <li>
              <i className={m.lgOut} aria-hidden="true" />
              observé, hors de la fourchette
            </li>
          </ul>
        </div>
      </div>
      <p className={m.small}>
        Fonds de couleur&nbsp;: classes de risque (faible, modéré, élevé, très élevé). Une fourchette qui traverse un
        seuil laisse plusieurs classes possibles.
      </p>
    </Reveal>
  );
}

/** Width and calibration of the interval, then the test-year figure. */
export function ModelInterval() {
  const { data } = useModel();
  if (!data) return null;
  const it = data.intervalle;
  const itTest = data.intervalle_test;
  return (
    <>
      <div className={m.prose}>
        <p>
          La prévision est donnée avec un intervalle à {it.niveau == null ? "n.d." : `${Math.round(it.niveau * 100)} %`}
          , tiré des erreurs du modèle sur {years(it.annees_calibration)}. Il est large, environ{" "}
          {it.largeur_mediane == null ? "n.d." : `${Math.round(it.largeur_mediane)} points`} pour une province médiane,
          parce que ces années comptent des chocs (fermetures d&apos;écoles, déplacements). Sur l&apos;année de test,{" "}
          {pct(itTest.couverture)} des valeurs réelles tombent dans l&apos;intervalle calculé de la même façon à partir
          de {years(itTest.annees_calibration)}.
        </p>
      </div>
      <TestIntervals data={data} />
    </>
  );
}

// ---------- API section ----------

/** Abridged GET /model answer, as this page received it. */
export function ApiSample() {
  const { data } = useModel();
  if (!data) return null;
  const k = (s: string) => <span className={m.codeKey}>&quot;{s}&quot;</span>;
  const num = (v: number | null) => (v == null ? "null" : String(Math.round(v * 100) / 100));
  return (
    <figure className={m.codeFig}>
      <pre className={m.code} tabIndex={0} aria-label="Réponse abrégée de GET /model, reçue par cette page">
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
        {k("candidats")}: [ <span className={m.codeCom}>{data.candidats.length} candidats, abrégé</span> ]{"\n}"}
      </pre>
      <figcaption className={m.small}>Réponse abrégée, telle que cette page l&apos;a reçue du serveur.</figcaption>
    </figure>
  );
}
