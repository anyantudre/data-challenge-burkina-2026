"use client";
// "Méthode et sources": the processing chain told step by step. Every statement follows the
// pipeline as documented in README.md and docs/ (sources, year convention, 2025 division,
// clipping, rebuilt rate, AlphaEarth). Keep it in sync when the pipeline changes.
// The text lives in messages/fr/methode.json (Mooré: generated, see pipeline/moore/traduire_ui.py).
// The assistant's corpus (pipeline/assistant/construire_corpus.py) reads each top-level
// <section id> of this file and resolves its catalogue keys in French: keep sections not
// nested, keys written literally, and the ids unchanged (deep links of the atlas, the navigation
// and the citations).
import { useLang, useT } from "@/lib/i18n";
import AgentEval from "./AgentEval";
import BackToMap from "./BackToMap";
import { ClipSchema, Layers, LevelsAndClasses, SourceCoverage, SplitSchema, StarSchema } from "./Figures";
import Ico from "./Ico";
import { ApiSample, ModelCandidates, ModelConclusion, ModelInterval, ModelProvider, ModelStatus } from "./ModelSection";
import Pipeline from "./Pipeline";
import Reveal from "./Reveal";
import { Toc, TocFolded } from "./Toc";
import m from "./methode.module.css";

const SOURCES = ["abandon", "effectifs", "insd", "contours", "population", "deplaces", "pauvrete", "environnement"] as const;

export default function MethodeContent() {
  const t = useT("methode");
  const { lang } = useLang();
  return (
    <ModelProvider>
      <article className={m.doc}>
        <header className={m.hero}>
          <BackToMap />
          <p className={m.eyebrow}>{t("tete.p1")}</p>
          <h1>{t("tete.h11")}</h1>
          <p className={m.lead}>
            {t("tete.p2")}
          </p>
          <p className={m.meta}>
            {lang === "fr" ? <span className={m.chip}>{t("tete.span1")}</span> : null}
            <span className={m.chip}>{t("tete.span2")}</span>
          </p>
          <TocFolded />
        </header>

        <Pipeline />

        <div className={m.body}>
          <Toc />
          <div className={m.content}>
            <section id="montre" aria-labelledby="h-montre" className={m.sec}>
              <h2 id="h-montre">{t("montre.h21")}</h2>
              <dl className={m.cards}>
                <div className={m.cardWide}>
                  <dt id="definition">{t("montre.dt1")}</dt>
                  <dd>
                    {t("montre.dd1")}
                  </dd>
                </div>
                <div>
                  <dt>{t("montre.dt2")}</dt>
                  <dd>
                    {t("montre.dd2")}
                  </dd>
                </div>
                <div>
                  <dt>{t("montre.dt3")}</dt>
                  <dd>
                    {t("montre.dd3")}
                  </dd>
                </div>
                <div>
                  <dt>{t("montre.dt4")}</dt>
                  <dd>
                    {t("montre.dd4")}
                  </dd>
                </div>
                <div>
                  <dt>{t("montre.dt5")}</dt>
                  <dd>{t("montre.dd5")}</dd>
                </div>
              </dl>
              <LevelsAndClasses />
            </section>

            <section id="annee" aria-labelledby="h-annee" className={m.sec}>
              <h2 id="h-annee">{t("annee.h21")}</h2>
              <p className={m.leadSm}>
                {t("annee.p1")}
              </p>
              <Reveal as="figure" className={m.fig}>
                <figcaption>
                  <b>{t("annee.b1")}</b>
                </figcaption>
                <table className={m.flow}>
                  <thead>
                    <tr>
                      <th scope="col">{t("annee.th1")}</th>
                      <th scope="col">{t("annee.th2")}</th>
                      <th scope="col">{t("annee.th3")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td>2017/18</td>
                      <td>2016</td>
                      <td>2016/17</td>
                    </tr>
                    <tr>
                      <td>2023/24</td>
                      <td>2022</td>
                      <td>2022/23</td>
                    </tr>
                    <tr>
                      <td>2024/25</td>
                      <td>2023</td>
                      <td>2023/24</td>
                    </tr>
                    <tr data-fc="">
                      <td>{t("annee.td1")}</td>
                      <td>2024</td>
                      <td>2024/25</td>
                    </tr>
                  </tbody>
                </table>
              </Reveal>
              <p className={m.prose}>
                {t("annee.p2")}
              </p>
            </section>

            <section id="sources" aria-labelledby="h-sources" className={m.sec}>
              <h2 id="h-sources">{t("sources.h21")}</h2>
              <p className={m.leadSm}>
                {t("sources.p1")}
              </p>
              <SourceCoverage />
              <ul className={m.sources}>
                {SOURCES.map((s) => (
                  <li key={s}>
                    <h3>{t(`sources.liste.${s}.what`)}</h3>
                    <dl>
                      <div>
                        <dt>{t("sources.dt_source")}</dt>
                        <dd>{t(`sources.liste.${s}.who`)}</dd>
                      </div>
                      <div>
                        <dt>{t("sources.dt_periode")}</dt>
                        <dd>{t(`sources.liste.${s}.when`)}</dd>
                      </div>
                      <div>
                        <dt>{t("sources.dt_niveau")}</dt>
                        <dd>{t(`sources.liste.${s}.where`)}</dd>
                      </div>
                    </dl>
                    <p>{t(`sources.liste.${s}.note`)}</p>
                  </li>
                ))}
              </ul>
            </section>

            <section id="chaine" aria-labelledby="h-chaine" className={m.sec}>
              <h2 id="h-chaine">{t("chaine.h21")}</h2>
              <p className={m.leadSm}>
                {t("chaine.p1")}
              </p>
              <Layers />
              <div id="entrepot" className={m.split}>
                <StarSchema />
                <div className={m.checksCol}>
                  <p>
                    {t("chaine.p2")}
                  </p>
                  <ul className={m.checks}>
                    <li>
                      <Ico name="check" className={m.checkIco} />
                      {t("chaine.li1")}
                    </li>
                    <li>
                      <Ico name="check" className={m.checkIco} />
                      {t("chaine.li2")}
                    </li>
                    <li>
                      <Ico name="check" className={m.checkIco} />
                      {t("chaine.li3")}
                    </li>
                    <li>
                      <Ico name="check" className={m.checkIco} />
                      {t("chaine.li4")}
                    </li>
                    <li>
                      <Ico name="check" className={m.checkIco} />
                      {t("chaine.li5")}
                    </li>
                  </ul>
                  <p className={m.journal} aria-label={t("chaine.aria1")}>
                    <span>{t("chaine.span1")}</span>
                    <span>{t("chaine.span2")}</span>
                    <span data-k="rule">{t("chaine.span3")}</span>
                  </p>
                </div>
              </div>
            </section>

            <section id="decoupage" aria-labelledby="h-decoupage" className={m.sec}>
              <h2 id="h-decoupage">{t("decoupage.h21")}</h2>
              <div className={m.split}>
                <dl className={m.defs}>
                  <dt>{t("decoupage.dt1")}</dt>
                  <dd>
                    {t("decoupage.dd1")}
                  </dd>
                  <dt>{t("decoupage.dt2")}</dt>
                  <dd>
                    {t("decoupage.dd2")}
                  </dd>
                  <dt>{t("decoupage.dt3")}</dt>
                  <dd>
                    {t("decoupage.dd3")}
                  </dd>
                </dl>
                <SplitSchema />
              </div>
            </section>

            <section id="ecretage" aria-labelledby="h-ecretage" className={m.sec}>
              <h2 id="h-ecretage">{t("ecretage.h21")}</h2>
              <div className={m.split}>
                <ClipSchema />
                <dl className={m.defs}>
                  <dt>{t("ecretage.dt1")}</dt>
                  <dd>
                    {t("ecretage.dd1")}
                  </dd>
                  <dt>{t("ecretage.dt2")}</dt>
                  <dd>
                    {t("ecretage.dd2")}
                  </dd>
                </dl>
              </div>
              <dl className={m.cards}>
                <div>
                  <dt>{t("ecretage.dt3")}</dt>
                  <dd>
                    {t("ecretage.dd3")}
                  </dd>
                </div>
                <div>
                  <dt>{t("ecretage.dt4")}</dt>
                  <dd>
                    {t("ecretage.dd4")}
                  </dd>
                </div>
              </dl>
            </section>

            <section id="modele-fiabilite" aria-labelledby="h-modele" className={m.sec}>
              <h2 id="h-modele">{t("modele-fiabilite.h21")}</h2>
              <ModelStatus />
              <ModelConclusion />
              <p className={m.prose}>
                {t("modele-fiabilite.p1")}
              </p>
              <ModelCandidates />
            </section>

            <section id="incertitude" aria-labelledby="h-incertitude" className={m.sec}>
              <h2 id="h-incertitude">{t("incertitude.h21")}</h2>
              <ModelInterval />
              <p className={m.prose}>
                {t("incertitude.p1")}
              </p>
              <div id="rang" className={m.rang}>
                <dl className={m.defs}>
                  <dt>{t("incertitude.dt1")}</dt>
                  <dd>
                    {t("incertitude.dd1")}
                  </dd>
                </dl>
                <p className={m.mention}>
                  <span className={m.small}>{t("incertitude.span1")}</span>
                  <span className={m.chipWarn}>
                    <Ico name="warning" className={m.chipIco} />
                    {t("incertitude.span2")}
                  </span>
                </p>
              </div>
            </section>

            <section id="api" aria-labelledby="h-api" className={m.sec}>
              <h2 id="h-api">{t("api.h21")}</h2>
              <p className={m.leadSm}>
                {t("api.p1")}
              </p>
              <div className={m.split}>
                <ul className={m.routes}>
                  <li>
                    <code>/geo/{"{niveau}"}</code>
                    <span>{t("api.span1")}</span>
                  </li>
                  <li>
                    <code>/indicators</code>
                    <span>{t("api.span2")}</span>
                  </li>
                  <li>
                    <code>/units/{"{pcode}"}</code>
                    <span>{t("api.span3")}</span>
                  </li>
                  <li>
                    <code>/model</code>
                    <span>{t("api.span4")}</span>
                  </li>
                  <li>
                    <code>/agent/chat</code>
                    <span>{t("api.span5")}</span>
                  </li>
                </ul>
                <ApiSample />
              </div>
            </section>

            <section id="usage-ia" aria-labelledby="h-ia" className={m.sec}>
              <h2 id="h-ia">{t("usage-ia.h21")}</h2>
              <dl className={m.ia}>
                <div>
                  <dt>
                    <Ico name="assistant" className={m.iaIco} />
                    {t("usage-ia.dt1")}
                  </dt>
                  <dd>
                    {t("usage-ia.dd1")}
                    <span className={m.notice2}>
                      {t("usage-ia.span1")}
                    </span>
                  </dd>
                </div>
                <div>
                  <dt>
                    <Ico name="eval" className={m.iaIco} />
                    {t("usage-ia.dt2")}
                  </dt>
                  <dd>
                    <AgentEval />
                  </dd>
                </div>
                <div id="traduction">
                  <dt>
                    <Ico name="translate" className={m.iaIco} />
                    {t("usage-ia.dt3")}
                  </dt>
                  <dd>
                    {t("usage-ia.dd2")}
                  </dd>
                </div>
                <div>
                  <dt>
                    <Ico name="voice" className={m.iaIco} />
                    {t("usage-ia.dt4")}
                  </dt>
                  <dd>
                    {t("usage-ia.dd3")}
                  </dd>
                </div>
                <div>
                  <dt>
                    <Ico name="licence" className={m.iaIco} />
                    {t("usage-ia.dt5")}
                  </dt>
                  <dd>{t("usage-ia.dd4")}</dd>
                </div>
              </dl>
            </section>

            <section id="limites" aria-labelledby="h-limites" className={m.sec}>
              <h2 id="h-limites">{t("limites.h21")}</h2>
              <dl className={m.limits}>
                <div>
                  <dt>
                    <Ico name="warning" className={m.limIco} />
                    {t("limites.dt1")}
                  </dt>
                  <dd>
                    {t("limites.dd1")}
                  </dd>
                </div>
                <div>
                  <dt>
                    <Ico name="warning" className={m.limIco} />
                    {t("limites.dt2")}
                  </dt>
                  <dd>
                    {t("limites.dd2")}
                  </dd>
                </div>
                <div>
                  <dt>
                    <Ico name="warning" className={m.limIco} />
                    {t("limites.dt3")}
                  </dt>
                  <dd>
                    {t("limites.dd3")}
                  </dd>
                </div>
                <div>
                  <dt>
                    <Ico name="warning" className={m.limIco} />
                    {t("limites.dt4")}
                  </dt>
                  <dd>
                    {t("limites.dd4")}
                  </dd>
                </div>
                <div>
                  <dt>
                    <Ico name="warning" className={m.limIco} />
                    {t("limites.dt5")}
                  </dt>
                  <dd>
                    {t("limites.dd5")}
                  </dd>
                </div>
                <div>
                  <dt>
                    <Ico name="warning" className={m.limIco} />
                    {t("limites.dt6")}
                  </dt>
                  <dd>
                    {t("limites.dd6")}
                  </dd>
                </div>
                <div>
                  <dt>
                    <Ico name="warning" className={m.limIco} />
                    {t("limites.dt7")}
                  </dt>
                  <dd>
                    {t("limites.dd7")}
                  </dd>
                </div>
              </dl>
            </section>

            <section id="sources-licences" aria-labelledby="h-licences" className={m.sec}>
              <h2 id="h-licences">{t("sources-licences.h21")}</h2>
              <p className={m.leadSm}>
                {t("sources-licences.p1")}
              </p>
              <div className={m.tblwrap} tabIndex={0} role="region" aria-label={t("sources-licences.aria1")}>
                <table className={m.tbl}>
                  <thead>
                    <tr>
                      <th scope="col">{t("sources-licences.th1")}</th>
                      <th scope="col">{t("sources-licences.th2")}</th>
                      <th scope="col">{t("sources-licences.th3")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td>{t("sources-licences.td1")}</td>
                      <td>{t("sources-licences.td2")}</td>
                      <td>
                        <a href="https://creativecommons.org/licenses/by/3.0/igo/" rel="noopener noreferrer">
                          CC BY-IGO
                        </a>
                      </td>
                    </tr>
                    <tr>
                      <td>{t("sources-licences.td3")}</td>
                      <td>{t("sources-licences.td4")}</td>
                      <td>
                        <a href="https://hub.worldpop.org/data/licence.txt" rel="noopener noreferrer">
                          CC BY 4.0
                        </a>
                      </td>
                    </tr>
                    <tr>
                      <td>{t("sources-licences.td5")}</td>
                      <td>{t("sources-licences.td6")}</td>
                      <td>
                        <a href="https://creativecommons.org/licenses/by/4.0/" rel="noopener noreferrer">
                          CC BY 4.0
                        </a>
                      </td>
                    </tr>
                    <tr>
                      <td>{t("sources-licences.td7")}</td>
                      <td>{t("sources-licences.td8")}</td>
                      <td>{t("sources-licences.td9")}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <p className={m.prose}>
                {t("sources-licences.p2")}
              </p>
            </section>

            <section id="code" aria-labelledby="h-code" className={m.sec}>
              <h2 id="h-code">{t("code.h21")}</h2>
              <dl className={m.defs}>
                <dt>{t("code.dt1")}</dt>
                <dd>
                  {t("code.dd1")}
                </dd>
                <dt>{t("code.dt2")}</dt>
                <dd>{t("code.dd2")}</dd>
              </dl>
              <Reveal as="div" className={m.term}>
                <p className={m.prompt}>make all</p>
                <ol>
                  <li>
                    <b>ingest</b>
                    <span>{t("code.span1")}</span>
                  </li>
                  <li>
                    <b>features</b>
                    <span>{t("code.span2")}</span>
                  </li>
                  <li>
                    <b>forecast</b>
                    <span>{t("code.span3")}</span>
                  </li>
                  <li>
                    <b>transform</b>
                    <span>{t("code.span4")}</span>
                  </li>
                  <li>
                    <b>model</b>
                    <span>{t("code.span5")}</span>
                  </li>
                  <li>
                    <b>transform-forecast</b>
                    <span>{t("code.span6")}</span>
                  </li>
                  <li>
                    <b>residus</b>
                    <span>{t("code.span7")}</span>
                  </li>
                </ol>
              </Reveal>
            </section>
          </div>
        </div>

        <footer className={m.foot}>
          <span>{t("pied.span1")}</span>
        </footer>
      </article>
    </ModelProvider>
  );
}
