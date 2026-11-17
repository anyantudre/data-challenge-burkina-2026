"use client";
// "Modèle et fiabilité": every figure comes from GET /model (data/gold/modele_evaluation.json and
// residus_backtest.json). Nothing is shown before the API answers. The section opens on a short
// conclusion for decision makers (same wording as the limits of the printable report); the
// comparison of the candidates is folded. The page stays in French.
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { api, ApiError, type ModelSummary } from "@/lib/api";
import { fmt1, numberFormat, schoolYear } from "@/lib/format";
import { translate, type Vars } from "@/lib/i18n";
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

/** Candidates that read the province's own dropout history only (no context variable). */
const HISTORY_ONLY = new Set(["persistance", "moyenne_province", "mediane_province"]);

const pt = (v: number | null | undefined) => (v == null ? "n.d." : `${fmt1(v)}\u00a0pt`);
const signedPt = (v: number | null | undefined) =>
  v == null ? "n.d." : `${v > 0 ? "+" : v < 0 ? "\u2212" : ""}${fmt1(Math.abs(v))}\u00a0pt`;
const pct = (v: number | null | undefined) => (v == null ? "n.d." : `${fmt1(v * 100)}\u00a0%`);
const years = (ys: number[] | null | undefined) => (ys?.length ? ys.map(schoolYear).join(", ") : "n.d.");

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
  const W = 560;
  const H = 360;
  const pad = { l: 48, r: 12, t: 12, b: 44 };
  const x = (v: number) => pad.l + (v / max) * (W - pad.l - pad.r);
  const y = (v: number) => H - pad.b - (v / max) * (H - pad.t - pad.b);
  const ticks = Array.from({ length: max / 10 + 1 }, (_, i) => i * 10);
  const year = schoolYear(data.annee_test);
  return (
    <figure className={m.figure}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className={m.scatter}
        role="img"
        aria-label={`Taux d'abandon prévu en fonction du taux observé en ${year}, ${pts.length} anciennes provinces. Les points proches de la diagonale sont bien prévus.`}
      >
        {ticks.map((v) => (
          <g key={v}>
            <line x1={x(v)} x2={x(v)} y1={y(0)} y2={y(max)} className={m.grid} />
            <line x1={x(0)} x2={x(max)} y1={y(v)} y2={y(v)} className={m.grid} />
            <text x={x(v)} y={H - pad.b + 18} textAnchor="middle" className={m.tick}>
              {v}
            </text>
            <text x={pad.l - 8} y={y(v) + 4} textAnchor="end" className={m.tick}>
              {v}
            </text>
          </g>
        ))}
        <line x1={x(0)} y1={y(0)} x2={x(max)} y2={y(max)} className={m.diag} />
        {pts.map((p) => (
          <circle key={p.province_nom} cx={x(p.observe)} cy={y(p.prevu)} r={4} className={m.dot}>
            <title>{`${p.province_nom}\u00a0: observé ${fmt1(p.observe)}\u00a0%, prévu ${fmt1(p.prevu)}\u00a0%`}</title>
          </circle>
        ))}
        <text x={(pad.l + W - pad.r) / 2} y={H - 6} textAnchor="middle" className={m.axis}>
          Taux observé en {year} (%)
        </text>
        <text
          x={14}
          y={(pad.t + H - pad.b) / 2}
          textAnchor="middle"
          className={m.axis}
          transform={`rotate(-90 14 ${(pad.t + H - pad.b) / 2})`}
        >
          Taux prévu (%)
        </text>
      </svg>
      <figcaption>
        Chaque point est une ancienne province (taux d&apos;abandon au primaire, filles et garçons). La diagonale marque
        une prévision exacte&nbsp;; un point au-dessus est une surestimation.
      </figcaption>
    </figure>
  );
}

/** Three sentences: errors and top 10, meaning of the interval, unstable forecasts. */
function Conclusion({ data }: { data: ModelSummary }) {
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
              largeur: data.intervalle.largeur_mediane != null ? nfInt.format(Math.round(data.intervalle.largeur_mediane)) : "n.d.",
              annee: schoolYear(data.annee_test),
              rappel: best?.test?.rappel_top10 != null ? nfInt.format(Math.round(best.test.rappel_top10 * 10)) : "n.d.",
            })
          : tr("page.limite_modele_sans")}
      </p>
      {niveau != null && couverture != null && (
        <p>
          {tr("methode.conclusion_intervalle", {
            niveau: `${Math.round(niveau * 100)}\u00a0%`,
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

export default function ModelSection({ intro }: { intro?: ReactNode }) {
  const [data, setData] = useState<ModelSummary | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    api
      .model(ctrl.signal)
      .then((r) => setData(r.data))
      .catch((err) => {
        if (!ctrl.signal.aborted) setError(err instanceof ApiError ? err.message : String(err));
      });
    return () => ctrl.abort();
  }, []);

  if (error) {
    return (
      <>
        {intro}
        <p className={m.notice} role="status">
          Les résultats du modèle ne sont pas disponibles pour le moment. Ils sont lus sur le serveur de données,
          jamais recopiés dans la page.
        </p>
      </>
    );
  }
  if (!data) {
    return (
      <>
        {intro}
        <p className={m.notice} role="status" aria-live="polite">
          Chargement des résultats du modèle…
        </p>
      </>
    );
  }

  const best = data.candidats.find((c) => c.retenu);
  const test = schoolYear(data.annee_test);
  const it = data.intervalle;
  const itTest = data.intervalle_test;
  return (
    <>
      <Conclusion data={data} />
      {intro}
      <p>
        {data.candidats.length === 6 ? "Six" : data.candidats.length} candidats ont été comparés, des plus simples (dernière valeur connue, moyenne ou médiane de la province) à
        des régressions sur l&apos;historique et le contexte. Le choix se fait sur les années d&apos;apprentissage
        seulement&nbsp;: chaque candidat prévoit {years(data.annees_backtest)} à partir des années précédentes, et
        l&apos;erreur moyenne la plus faible l&apos;emporte. Le modèle retenu est la{" "}
        <strong>{(MODEL_LABEL[data.modele_retenu] ?? data.modele_retenu).toLowerCase()}</strong>. L&apos;année {test}{" "}
        est gardée de côté pour le test ci-dessous.
      </p>
      {HISTORY_ONLY.has(data.modele_retenu) ? (
        <p>
          Ce modèle n&apos;utilise que les taux d&apos;abandon passés de la province&nbsp;: aucune variable de
          contexte de l&apos;INSD n&apos;y entre. Les écoles fermées pour insécurité, publiées par l&apos;INSD par
          année civile, sont écartées de tous les candidats. Pour s&apos;en servir, il faudrait prendre l&apos;année
          civile précédente&nbsp;: le chiffre de l&apos;année civile 2024 tombe pendant l&apos;année scolaire
          2024/25 et n&apos;était pas connu à la rentrée.
        </p>
      ) : null}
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
                <td>{c.test?.spearman == null ? "n.d." : nf2.format(c.test.spearman).replace("-", "\u2212")}</td>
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
        Biais&nbsp;: écart moyen signé, positif quand le modèle surestime. Corrélation de rang&nbsp;: 1 si l&apos;ordre
        des provinces est parfaitement retrouvé, 0 s&apos;il est sans rapport. Top 10 retrouvé&nbsp;: nombre des 10
        provinces les plus touchées en {test} que le modèle place aussi dans ses 10 premières. Erreur en
        apprentissage&nbsp;: erreur moyenne sur {years(data.annees_backtest)}, qui a servi au choix.
      </p>
      </details>

      <Scatter data={data} />

      <h3 className={m.h3}>Incertitude</h3>
      <p>
        La prévision est donnée avec un intervalle à {it.niveau == null ? "n.d." : `${Math.round(it.niveau * 100)}\u00a0%`},
        tiré des erreurs du modèle sur {years(it.annees_calibration)}. Il est large, environ{" "}
        {it.largeur_mediane == null ? "n.d." : `${Math.round(it.largeur_mediane)}\u00a0points`} pour une province médiane,
        parce que ces années comptent des chocs (fermetures d&apos;écoles, déplacements). Sur l&apos;année de test,{" "}
        {pct(itTest.couverture)} des valeurs réelles tombent dans l&apos;intervalle calculé de la même façon à partir de{" "}
        {years(itTest.annees_calibration)}.
      </p>
      <p>
        Cet intervalle est le même pour toutes les provinces, à l&apos;échelle près&nbsp;: une seule paire de quantiles
        d&apos;erreurs est appliquée à chaque prévision. Il dit l&apos;ampleur de l&apos;incertitude en général, pas
        quelles provinces sont plus incertaines que d&apos;autres. C&apos;est pourquoi l&apos;atlas montre plutôt un
        intervalle de rang et signale comme instable une prévision qui repose sur une série comptant au moins deux
        années atypiques.
      </p>
    </>
  );
}
