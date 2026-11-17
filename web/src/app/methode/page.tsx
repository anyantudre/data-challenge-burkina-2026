import type { Metadata } from "next";
import AppShell from "@/components/shell/AppShell";
import AgentEval from "./AgentEval";
import BackToMap from "./BackToMap";
import { ClipSchema, Layers, LevelsAndClasses, SourceCoverage, SplitSchema, StarSchema } from "./Figures";
import Ico from "./Ico";
import { ApiSample, ModelCandidates, ModelConclusion, ModelInterval, ModelProvider, ModelStatus } from "./ModelSection";
import Pipeline from "./Pipeline";
import Reveal from "./Reveal";
import { Toc, TocFolded } from "./Toc";
import m from "./methode.module.css";

// "Méthode et sources": the processing chain told step by step. Every statement follows the
// pipeline as documented in README.md and docs/ (sources, year convention, 2025 division,
// clipping, rebuilt rate, AlphaEarth). Keep it in sync when the pipeline changes.
// The assistant's corpus (pipeline/assistant/construire_corpus.py) reads the text written inside
// each top-level <section id="..."> of this file: keep the prose here, sections not nested, and
// the ids unchanged (deep links of the atlas, the navigation and the citations).

export const metadata: Metadata = {
  title: "Méthode et sources",
  description:
    "Définitions, convention d'année, origine des données, découpage 2025, modèle, limites et reproductibilité de l'atlas du risque de décrochage scolaire.",
};

interface SourceItem {
  what: string;
  who: string;
  when: string;
  where: string;
  note: string;
}

const SOURCES: SourceItem[] = [
  {
    what: "Taux d'abandon et de redoublement",
    who: "DGESS, annuaires statistiques de l'enseignement primaire 2017/18 à 2024/25",
    when: "années scolaires 2016/17 à 2023/24",
    where: "45 anciennes provinces, par classe et par sexe",
    note: "Tableau des taux de promotion, de redoublement et d'abandon ; effectifs par classe des mêmes annuaires pour la pondération.",
  },
  {
    what: "Effectifs, admission, scolarisation, achèvement, CEP",
    who: "DGESS, fichier statistique du préscolaire et du primaire remis aux participants",
    when: "2015/16 à 2024/25",
    where: "13 anciennes régions",
    note: "Base officielle du concours, affichée au niveau « régions avant 2025 ».",
  },
  {
    what: "Achèvement, scolarisation et élèves par enseignant par province ; écoles fermées",
    who: "INSD, annuaires statistiques régionaux 2024",
    when: "2013/14 à 2023/24 ; écoles fermées pour insécurité de 2020 à 2024",
    where: "province et commune",
    note: "Écoles fermées publiées pour certaines provinces seulement. Environ 3 100 valeurs incohérentes du tableau imprimé sont écartées, sans être devinées.",
  },
  {
    what: "Contours administratifs",
    who: "OCHA HDX, COD-AB v03 (valide depuis le 1er août 2025)",
    when: "découpage 2025",
    where: "17 régions, 47 provinces, 351 communes",
    note: "Noms, limites et codes officiels, avec les anciens codes qui relient les deux découpages.",
  },
  {
    what: "Population de 5 à 14 ans",
    who: "OCHA HDX, COD-PS ; WorldPop R2025A (100 m)",
    when: "2023 et 2024 (COD-PS) ; 2020 à 2026 (WorldPop)",
    where: "anciennes provinces (COD-PS) ; communes (WorldPop)",
    note: "Estimations et projections, pas un recensement annuel. Écart entre les deux sources de 1,5 % au plus au niveau national.",
  },
  {
    what: "Personnes déplacées internes",
    who: "CONASUR, via OCHA HDX",
    when: "situations de janvier 2019 à mars 2023",
    where: "commune",
    note: "Pour chaque année scolaire, la dernière situation connue au 31 octobre. Aucune situation par commune n'a été publiée après mars 2023.",
  },
  {
    what: "Incidence de la pauvreté",
    who: "INSD, profils régionaux de pauvreté",
    when: "2019",
    where: "34 provinces sur 45",
    note: "Une seule mesure ; les 11 provinces sans valeur publiée restent sans valeur (pas de reprise de la valeur régionale).",
  },
  {
    what: "Variables d'environnement",
    who: "AlphaEarth (plongements satellitaires annuels), via Google Earth Engine",
    when: "2017 à 2025",
    where: "commune",
    note: "Moyenne des 64 bandes par commune, résumée par une analyse en composantes principales calculée sur les seules années d'apprentissage. Entrées du modèle, non cartographiées.",
  },
];

export default function MethodePage() {
  return (
    <AppShell syncMapUrl={false}>
      <ModelProvider>
        <article className={m.doc}>
          <header className={m.hero}>
            <BackToMap />
            <p className={m.eyebrow}>Méthode et sources</p>
            <h1>Des annuaires scolaires à la carte, étape par étape</h1>
            <p className={m.lead}>
              Définitions, conventions et origine de chaque donnée affichée dans l&apos;atlas et dans les fiches
              province. Un entrepôt testé, un modèle évalué sur une année gardée de côté, un assistant qui vérifie ses
              nombres.
            </p>
            <p className={m.meta}>
              <span className={m.chip}>Page rédigée en français</span>
              <span className={m.chip}>Figures du modèle lues sur le serveur de données</span>
            </p>
            <TocFolded />
          </header>

          <Pipeline />

          <div className={m.body}>
            <Toc />
            <div className={m.content}>
              <section id="montre" aria-labelledby="h-montre" className={m.sec}>
                <h2 id="h-montre">Ce que montre l&apos;atlas</h2>
                <dl className={m.cards}>
                  <div className={m.cardWide}>
                    <dt id="definition">Taux d&apos;abandon</dt>
                    <dd>
                      Taux d&apos;abandon au primaire, du CP1 au CM1&nbsp;: part des élèves inscrits dans une classe qui
                      ne sont ni promus ni redoublants l&apos;année suivante. Pour chaque province, c&apos;est la
                      moyenne des taux publiés par la DGESS pour les cinq classes, pondérée par les effectifs de chaque
                      classe en début d&apos;année. Le CM2 n&apos;a pas de taux d&apos;abandon publié.
                    </dd>
                  </div>
                  <div>
                    <dt>Autres indicateurs</dt>
                    <dd>
                      Abandon des filles et des garçons, redoublement, admission, scolarisation, achèvement, élèves par
                      enseignant, écoles fermées, population de 5 à 14 ans, personnes déplacées internes, pauvreté en
                      2019. Chacun n&apos;existe qu&apos;aux niveaux où sa source le publie. La densité, la population
                      et la part des filles parmi les 5 à 14 ans existent aussi d&apos;après WorldPop, source
                      alternative&nbsp;: la liste ne propose cette variante qu&apos;au niveau des communes, où elle est
                      la seule.
                    </dd>
                  </div>
                  <div>
                    <dt>Niveaux</dt>
                    <dd>
                      Régions 2025 (17), régions avant 2025 (13), provinces (47) et communes (351). Les taux
                      d&apos;abandon et de redoublement des régions sont recalculés à partir des provinces, pondérés par
                      les effectifs, et jamais répartis à partir d&apos;un taux régional.
                    </dd>
                  </div>
                  <div>
                    <dt>Classes de couleur</dt>
                    <dd>
                      Taux d&apos;abandon (tous élèves, filles, garçons)&nbsp;: quatre classes de risque (moins de
                      5&nbsp;%, 5 à 10&nbsp;%, 10 à 20&nbsp;%, 20&nbsp;% et plus), les mêmes pour les années observées
                      et pour la prévision 2024/25. La classe se lit sur le taux arrondi à une décimale, celui qui est
                      affiché&nbsp;; une valeur signalée ne reçoit jamais de classe. Autres indicateurs&nbsp;: cinq
                      classes par quantiles, calculées une seule fois sur toutes les années observées de
                      l&apos;indicateur au niveau affiché, pour qu&apos;une même couleur garde le même sens d&apos;une
                      année à l&apos;autre.
                    </dd>
                  </div>
                  <div>
                    <dt>Pas de donnée</dt>
                    <dd>Hachures grises. Une valeur absente n&apos;est jamais remplacée par zéro.</dd>
                  </div>
                </dl>
                <LevelsAndClasses />
              </section>

              <section id="annee" aria-labelledby="h-annee" className={m.sec}>
                <h2 id="h-annee">Convention d&apos;année</h2>
                <p className={m.leadSm}>
                  Un abandon ne se constate qu&apos;à la rentrée suivante&nbsp;: les taux imprimés dans l&apos;annuaire
                  d&apos;une année décrivent le passage de l&apos;année précédente à celle-ci. Le recalcul des taux à
                  partir des effectifs confirme ce sens. L&apos;atlas affiche toujours l&apos;année scolaire pendant
                  laquelle les élèves ont quitté l&apos;école. Les données observées vont de 2016/17 à 2023/24
                  (annuaires 2017/18 à 2024/25).
                </p>
                <Reveal as="figure" className={m.fig}>
                  <figcaption>
                    <b>De l&apos;annuaire à l&apos;année affichée</b>
                  </figcaption>
                  <table className={m.flow}>
                    <thead>
                      <tr>
                        <th scope="col">Annuaire qui la publie</th>
                        <th scope="col">Clé dans les données</th>
                        <th scope="col">Année affichée</th>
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
                        <td>Prévision du modèle</td>
                        <td>2024</td>
                        <td>2024/25</td>
                      </tr>
                    </tbody>
                  </table>
                </Reveal>
                <p className={m.prose}>
                  Les données de contexte suivent la même clé. Les déplacés internes sont la dernière situation connue
                  au 31 octobre. Les écoles fermées sont la valeur annuelle des annuaires de l&apos;INSD, rangée sous
                  l&apos;année scolaire qui commence la même année&nbsp;; l&apos;INSD ne précise pas la date de la
                  mesure.
                </p>
              </section>

              <section id="sources" aria-labelledby="h-sources" className={m.sec}>
                <h2 id="h-sources">D&apos;où viennent les données</h2>
                <p className={m.leadSm}>
                  Les données remises par les organisateurs du concours passent en premier. Une source extérieure
                  n&apos;est ajoutée que si elle est publique, sous licence ouverte et utile à une question précise.
                </p>
                <SourceCoverage />
                <ul className={m.sources}>
                  {SOURCES.map((s) => (
                    <li key={s.what}>
                      <h3>{s.what}</h3>
                      <dl>
                        <div>
                          <dt>Source</dt>
                          <dd>{s.who}</dd>
                        </div>
                        <div>
                          <dt>Période</dt>
                          <dd>{s.when}</dd>
                        </div>
                        <div>
                          <dt>Niveau</dt>
                          <dd>{s.where}</dd>
                        </div>
                      </dl>
                      <p>{s.note}</p>
                    </li>
                  ))}
                </ul>
              </section>

              <section id="chaine" aria-labelledby="h-chaine" className={m.sec}>
                <h2 id="h-chaine">Une chaîne qui se teste elle-même</h2>
                <p className={m.leadSm}>
                  Des scripts versionnés vont des fichiers d&apos;origine jusqu&apos;à la carte, en trois couches.
                </p>
                <Layers />
                <div id="entrepot" className={m.split}>
                  <StarSchema />
                  <div className={m.checksCol}>
                    <p>
                      Ils copient chaque fichier avec son adresse, son empreinte et sa licence, notent chaque correction
                      dans un journal (valeur lue, valeur retenue, règle), puis construisent et testent les tables de
                      l&apos;entrepôt&nbsp;:
                    </p>
                    <ul className={m.checks}>
                      <li>
                        <Ico name="check" className={m.checkIco} />
                        unicité des clés&nbsp;;
                      </li>
                      <li>
                        <Ico name="check" className={m.checkIco} />
                        sommes&nbsp;;
                      </li>
                      <li>
                        <Ico name="check" className={m.checkIco} />
                        conservation de la population&nbsp;;
                      </li>
                      <li>
                        <Ico name="check" className={m.checkIco} />
                        plages de valeurs&nbsp;;
                      </li>
                      <li>
                        <Ico name="check" className={m.checkIco} />
                        absence de fuite d&apos;information vers le modèle.
                      </li>
                    </ul>
                    <p className={m.journal} aria-label="Une ligne du journal de nettoyage">
                      <span>valeur lue</span>
                      <span>valeur retenue</span>
                      <span data-k="rule">règle</span>
                    </p>
                  </div>
                </div>
              </section>

              <section id="decoupage" aria-labelledby="h-decoupage" className={m.sec}>
                <h2 id="h-decoupage">Découpage 2025 et provinces estimées</h2>
                <div className={m.split}>
                  <dl className={m.defs}>
                    <dt>Découpage 2025</dt>
                    <dd>
                      17 régions et 47 provinces depuis la réforme d&apos;août 2025. Les annuaires antérieurs sont
                      publiés en 45 provinces et 13 régions. La province est la clé stable entre les deux
                      découpages&nbsp;: chaque région de 2025 est une réunion de provinces entières.
                    </dd>
                    <dt>Provinces estimées</dt>
                    <dd>
                      Deux anciennes provinces, le Soum et la Tapoa, ont été scindées en deux provinces chacune. Ces
                      quatre provinces n&apos;ont pas de série propre&nbsp;: elles reprennent le taux de l&apos;ancienne
                      province dont elles sont issues, et leurs effectifs sont répartis selon la part de la population
                      de 5 à 14 ans (WorldPop 2024). Sur la carte, leur contour est en pointillé.
                    </dd>
                    <dt>Conséquence</dt>
                    <dd>
                      Deux provinces issues de la même ancienne province affichent le même taux&nbsp;: l&apos;écart
                      entre elles n&apos;est pas mesuré.
                    </dd>
                  </dl>
                  <SplitSchema />
                </div>
              </section>

              <section id="ecretage" aria-labelledby="h-ecretage" className={m.sec}>
                <h2 id="h-ecretage">Écrêtage à 0 et taux recalculé</h2>
                <div className={m.split}>
                  <ClipSchema />
                  <dl className={m.defs}>
                    <dt>Taux ramené à 0</dt>
                    <dd>
                      Le taux d&apos;abandon est calculé par différence&nbsp;: 100 moins la promotion moins le
                      redoublement. Quand une classe reçoit plus d&apos;élèves qu&apos;elle n&apos;en perd (arrivées,
                      retours, élèves déplacés), le résultat est négatif et l&apos;annuaire publie 0. C&apos;est le cas
                      d&apos;environ une classe sur cinq.
                    </dd>
                    <dt>Lecture d&apos;un 0</dt>
                    <dd>
                      Un taux de 0&nbsp;% indique que les entrées ont compensé les sorties&nbsp;; des élèves ont pu
                      quitter l&apos;école la même année. La courbe et l&apos;infobulle affichent alors une note.
                    </dd>
                  </dl>
                </div>
                <dl className={m.cards}>
                  <div>
                    <dt>Taux recalculé</dt>
                    <dd>
                      Le taux est aussi reconstitué à partir des effectifs et des redoublants de deux annuaires
                      successifs (méthode de l&apos;UNESCO dite de la cohorte reconstituée), sans le ramener à 0. Il
                      n&apos;est retenu que si l&apos;effectif de la province n&apos;a ni doublé ni diminué de moitié
                      d&apos;une année sur l&apos;autre. Il sert de contrôle et de variable pour le modèle&nbsp;; il
                      n&apos;est pas cartographié.
                    </dd>
                  </div>
                  <div>
                    <dt>Années atypiques</dt>
                    <dd>
                      Quand de nombreuses écoles ferment ou rouvrent, les effectifs d&apos;une province varient
                      fortement et un taux calculé sur les totaux ne décrit plus le parcours des élèves. Le taux de ces
                      années est alors très élevé ou nul. Une note accompagne tout taux d&apos;abandon publié à 0 et
                      tout taux de 50&nbsp;% ou plus.
                    </dd>
                  </div>
                </dl>
              </section>

              <section id="modele-fiabilite" aria-labelledby="h-modele" className={m.sec}>
                <h2 id="h-modele">Modèle et fiabilité</h2>
                <ModelStatus />
                <ModelConclusion />
                <p className={m.prose}>
                  Le modèle prévoit le taux d&apos;abandon de l&apos;année scolaire 2024/25 pour chacune des 45
                  anciennes provinces, pour les filles, les garçons et l&apos;ensemble. Il n&apos;utilise que des
                  données connues au début de l&apos;année. Les 47 provinces de 2025 et les régions sont ensuite
                  obtenues comme pour les valeurs observées.
                </p>
                <ModelCandidates />
              </section>

              <section id="incertitude" aria-labelledby="h-incertitude" className={m.sec}>
                <h2 id="h-incertitude">Intervalle et rang probable</h2>
                <ModelInterval />
                <p className={m.prose}>
                  Cet intervalle est le même pour toutes les provinces, à l&apos;échelle près&nbsp;: une seule paire de
                  quantiles d&apos;erreurs est appliquée à chaque prévision. Il dit l&apos;ampleur de l&apos;incertitude
                  en général, pas quelles provinces sont plus incertaines que d&apos;autres. C&apos;est pourquoi
                  l&apos;atlas montre plutôt un intervalle de rang et signale comme instable une prévision qui repose
                  sur une série comptant au moins deux années atypiques.
                </p>
                <div id="rang" className={m.rang}>
                  <dl className={m.defs}>
                    <dt>Rang et classe de risque</dt>
                    <dd>
                      Le rang prévu classe les unités d&apos;un même niveau du taux prévu le plus élevé au plus faible.
                      La classe de risque suit le taux prévu&nbsp;: faible sous 5&nbsp;%, modéré de 5 à 10&nbsp;%, élevé
                      de 10 à 20&nbsp;%, très élevé à 20&nbsp;% et plus.
                    </dd>
                  </dl>
                  <p className={m.mention}>
                    <span className={m.small}>Mention dans l&apos;atlas</span>
                    <span className={m.chipWarn}>
                      <Ico name="warning" className={m.chipIco} />
                      prévision instable
                    </span>
                  </p>
                </div>
              </section>

              <section id="api" aria-labelledby="h-api" className={m.sec}>
                <h2 id="h-api">Une API qui sert la carte</h2>
                <p className={m.leadSm}>
                  Une API FastAPI lit les tables de l&apos;entrepôt et répond en JSON&nbsp;; la carte, les fiches,
                  l&apos;assistant et cette page l&apos;interrogent.
                </p>
                <div className={m.split}>
                  <ul className={m.routes}>
                    <li>
                      <code>/geo/{"{niveau}"}</code>
                      <span>contours des régions, provinces et communes (GeoJSON)</span>
                    </li>
                    <li>
                      <code>/indicators</code>
                      <span>liste des indicateurs, puis valeurs par unité et par année</span>
                    </li>
                    <li>
                      <code>/units/{"{pcode}"}</code>
                      <span>fiche d&apos;une unité, toutes ses séries</span>
                    </li>
                    <li>
                      <code>/model</code>
                      <span>candidats, scores, intervalle</span>
                    </li>
                    <li>
                      <code>/agent/chat</code>
                      <span>assistant, réponse en flux</span>
                    </li>
                  </ul>
                  <ApiSample />
                </div>
              </section>

              <section id="usage-ia" aria-labelledby="h-ia" className={m.sec}>
                <h2 id="h-ia">Usage de l&apos;IA dans le produit</h2>
                <dl className={m.ia}>
                  <div>
                    <dt>
                      <Ico name="assistant" className={m.iaIco} />
                      Assistant
                    </dt>
                    <dd>
                      Un modèle de langage hébergé par un service externe (Claude, d&apos;Anthropic&nbsp;; Gemini puis
                      Groq en secours), relié à des outils&nbsp;: la question et le contexte de la carte lui sont
                      envoyés. Le texte est rédigé par ce modèle et peut contenir des erreurs. Les chiffres viennent
                      d&apos;outils qui interrogent les mêmes données que la carte&nbsp;; la réponse est comparée aux
                      résultats de ces outils avant affichage, et un chiffre qui n&apos;y figure pas est souligné comme
                      non vérifié. Les citations et le balisage du modèle sont retirés. Sans connexion au modèle, un
                      mode guidé sans IA propose les mêmes actions sur la carte. L&apos;assistant refuse les questions
                      sans rapport avec l&apos;atlas.
                      <span className={m.notice2}>
                        Le secours Gemini passe par l&apos;offre gratuite de Google, qui peut se servir de ces échanges
                        pour améliorer ses produits&nbsp;: ne saisissez pas de données personnelles dans
                        l&apos;assistant.
                      </span>
                    </dd>
                  </div>
                  <div>
                    <dt>
                      <Ico name="eval" className={m.iaIco} />
                      Évaluation de l&apos;assistant
                    </dt>
                    <dd>
                      <AgentEval />
                    </dd>
                  </div>
                  <div id="traduction">
                    <dt>
                      <Ico name="translate" className={m.iaIco} />
                      Traduction en mooré
                    </dt>
                    <dd>
                      Les libellés courts de l&apos;interface et les résumés des fiches sont traduits par un modèle
                      NLLB-200 600M affiné, chrF++ d&apos;environ 29. Chaque texte mooré porte la mention
                      «&nbsp;traduction automatique, non relue&nbsp;». La page Méthode, les notes et la fiche imprimable
                      restent en français.
                    </dd>
                  </div>
                  <div>
                    <dt>
                      <Ico name="voice" className={m.iaIco} />
                      Voix
                    </dt>
                    <dd>
                      Les résumés audio sont lus par un modèle Kokoro-82M affiné sur une cinquantaine d&apos;heures de
                      mooré, et portent la mention «&nbsp;voix de synthèse&nbsp;». Ils sont générés à l&apos;avance,
                      jamais en direct.
                    </dd>
                  </div>
                  <div>
                    <dt>
                      <Ico name="licence" className={m.iaIco} />
                      Licence des modèles mooré
                    </dt>
                    <dd>CC BY-NC 4.0, usage non commercial.</dd>
                  </div>
                </dl>
              </section>

              <section id="limites" aria-labelledby="h-limites" className={m.sec}>
                <h2 id="h-limites">Limites</h2>
                <dl className={m.limits}>
                  <div>
                    <dt>
                      <Ico name="warning" className={m.limIco} />
                      Provinces estimées
                    </dt>
                    <dd>
                      Les quatre provinces issues de la scission du Soum et de la Tapoa en 2025 n&apos;ont pas de série
                      propre. Elles reprennent le taux de l&apos;ancienne province&nbsp;: l&apos;écart entre elles
                      n&apos;est pas mesuré, et leur rang est partagé.
                    </dd>
                  </div>
                  <div>
                    <dt>
                      <Ico name="warning" className={m.limIco} />
                      Années perturbées
                    </dt>
                    <dd>
                      Les années 2020/21 à 2022/23 comptent de nombreuses fermetures et réouvertures d&apos;écoles. Des
                      taux très élevés ou nuls y reflètent ces mouvements plus que des abandons. Ce sont aussi les
                      années sur lesquelles le modèle a été choisi, ce qui favorise les méthodes les plus stables.
                    </dd>
                  </div>
                  <div>
                    <dt>
                      <Ico name="warning" className={m.limIco} />
                      Écoles fermées en t-1
                    </dt>
                    <dd>
                      Le modèle lit les écoles fermées de l&apos;année précédente, seule valeur connue au début de
                      l&apos;année prévue. Une vague de fermetures en cours d&apos;année n&apos;entre donc pas dans la
                      prévision.
                    </dd>
                  </div>
                  <div>
                    <dt>
                      <Ico name="warning" className={m.limIco} />
                      Déclarations
                    </dt>
                    <dd>
                      Les annuaires reposent sur les déclarations des écoles. Une école fermée ne déclare pas ses
                      effectifs.
                    </dd>
                  </div>
                  <div>
                    <dt>
                      <Ico name="warning" className={m.limIco} />
                      Non publié
                    </dt>
                    <dd>
                      Les écoles fermées ne sont publiées que pour certaines provinces et certaines années. «&nbsp;Non
                      publié&nbsp;» ne veut pas dire zéro.
                    </dd>
                  </div>
                  <div>
                    <dt>
                      <Ico name="warning" className={m.limIco} />
                      Contexte daté
                    </dt>
                    <dd>
                      Personnes déplacées internes&nbsp;: dernière situation par commune en mars 2023. Pauvreté&nbsp;:
                      une seule mesure, de 2019, publiée pour 34 provinces sur 45&nbsp;; les 11 autres restent sans
                      valeur, sans reprise de la valeur régionale. Ces valeurs ne sont pas actualisées pour les années
                      suivantes.
                    </dd>
                  </div>
                  <div>
                    <dt>
                      <Ico name="warning" className={m.limIco} />
                      Échelle
                    </dt>
                    <dd>
                      Une valeur ou une prévision décrit une province entière, pas la situation d&apos;une école ou
                      d&apos;un élève.
                    </dd>
                  </div>
                </dl>
              </section>

              <section id="sources-licences" aria-labelledby="h-licences" className={m.sec}>
                <h2 id="h-licences">Sources et licences</h2>
                <p className={m.leadSm}>
                  Les sources extérieures sont publiques et sous licence ouverte. Les licences ci-dessous sont celles
                  qu&apos;affichent les pages de téléchargement de chaque producteur.
                </p>
                <div className={m.tblwrap} tabIndex={0} role="region" aria-label="Licences des sources extérieures">
                  <table className={m.tbl}>
                    <thead>
                      <tr>
                        <th scope="col">Donnée</th>
                        <th scope="col">Producteur</th>
                        <th scope="col">Licence</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td>Contours administratifs COD-AB v03</td>
                        <td>OCHA, via le Humanitarian Data Exchange (HDX)</td>
                        <td>
                          <a href="https://creativecommons.org/licenses/by/3.0/igo/" rel="noopener noreferrer">
                            CC BY-IGO
                          </a>
                        </td>
                      </tr>
                      <tr>
                        <td>Population de 5 à 14 ans, R2025A (100 m)</td>
                        <td>WorldPop, Université de Southampton</td>
                        <td>
                          <a href="https://hub.worldpop.org/data/licence.txt" rel="noopener noreferrer">
                            CC BY 4.0
                          </a>
                        </td>
                      </tr>
                      <tr>
                        <td>Plongements satellitaires AlphaEarth</td>
                        <td>Google, via Google Earth Engine</td>
                        <td>
                          <a href="https://creativecommons.org/licenses/by/4.0/" rel="noopener noreferrer">
                            CC BY 4.0
                          </a>
                        </td>
                      </tr>
                      <tr>
                        <td>Annuaires, fichiers statistiques et Data Pack</td>
                        <td>DGESS, INSD et organisateurs du concours</td>
                        <td>Usage réservé au concours, fichiers non redistribués</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
                <p className={m.prose}>
                  Attribution affichée sous la carte&nbsp;: «&nbsp;Contours&nbsp;: COD-AB (OCHA)&nbsp;;
                  population&nbsp;: WorldPop&nbsp;». Référence WorldPop&nbsp;: R2025A version v1,
                  doi:10.5258/SOTON/WP00841.
                </p>
              </section>

              <section id="code" aria-labelledby="h-code" className={m.sec}>
                <h2 id="h-code">Code et reproductibilité</h2>
                <dl className={m.defs}>
                  <dt>Reproduire</dt>
                  <dd>
                    Chaque relance reconstruit toutes les tables. Les sources publiques se téléchargent seules&nbsp;;
                    les fichiers remis par les organisateurs du concours ne sont pas redistribués et se placent à la
                    main. Les variables AlphaEarth demandent un compte Google Earth Engine.
                  </dd>
                  <dt>Accès</dt>
                  <dd>Le code est remis avec la soumission au concours.</dd>
                </dl>
                <Reveal as="div" className={m.term}>
                  <p className={m.prompt}>make all</p>
                  <ol>
                    <li>
                      <b>ingest</b>
                      <span>sources vers silver, lecture des PDF et Excel, journal</span>
                    </li>
                    <li>
                      <b>features</b>
                      <span>AlphaEarth, analyse en composantes principales sur les années d&apos;apprentissage</span>
                    </li>
                    <li>
                      <b>forecast</b>
                      <span>prévision déjà présente vers silver</span>
                    </li>
                    <li>
                      <b>transform</b>
                      <span>dbt build&nbsp;: étoile, table de travail, tests</span>
                    </li>
                    <li>
                      <b>model</b>
                      <span>sélection par backtest, test 2023/24, prévision 2024/25</span>
                    </li>
                    <li>
                      <b>transform-forecast</b>
                      <span>la nouvelle prévision entre dans l&apos;entrepôt</span>
                    </li>
                    <li>
                      <b>residus</b>
                      <span>quantiles des erreurs du backtest pour l&apos;intervalle</span>
                    </li>
                  </ol>
                </Reveal>
              </section>
            </div>
          </div>

          <footer className={m.foot}>
            <span>Atlas du risque de décrochage scolaire, page «&nbsp;Méthode et sources&nbsp;»</span>
          </footer>
        </article>
      </ModelProvider>
    </AppShell>
  );
}
