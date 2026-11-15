import type { Metadata } from "next";
import Link from "next/link";
import m from "./methode.module.css";

// "Méthode et sources" (direction B), static reading page. Every statement follows the
// pipeline as documented in README.md and docs/ (sources, year convention, 2025 division,
// clipping, rebuilt rate, AlphaEarth). Keep it in sync when the pipeline changes.

export const metadata: Metadata = {
  title: "Méthode et sources",
  description:
    "Définitions, convention d'année, origine des données, découpage 2025, limites et reproductibilité de l'atlas du risque de décrochage scolaire.",
};

const TOC: [string, string][] = [
  ["montre", "Ce que montre l'atlas"],
  ["annee", "Convention d'année"],
  ["sources", "D'où viennent les données"],
  ["decoupage", "Découpage 2025 et provinces estimées"],
  ["ecretage", "Écrêtage à 0 et taux recalculé"],
  ["modele", "Le modèle de prévision"],
  ["limites", "Limites"],
  ["code", "Code et reproductibilité"],
];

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
    note: "Tableau des taux de promotion, de redoublement et d'abandon\u00a0; effectifs par classe des mêmes annuaires pour la pondération.",
  },
  {
    what: "Effectifs, admission, scolarisation, achèvement, CEP",
    who: "DGESS, fichier statistique du préscolaire et du primaire remis aux participants",
    when: "2015/16 à 2024/25",
    where: "13 anciennes régions",
    note: "Base officielle du concours, affichée au niveau «\u00a0régions avant 2025\u00a0».",
  },
  {
    what: "Achèvement, scolarisation et élèves par enseignant par province\u00a0; écoles fermées",
    who: "INSD, annuaires statistiques régionaux 2024",
    when: "2013/14 à 2023/24\u00a0; écoles fermées pour insécurité de 2020 à 2024",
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
    who: "OCHA HDX, COD-PS\u00a0; WorldPop R2025A (100 m)",
    when: "2023 et 2024 (COD-PS)\u00a0; 2020 à 2026 (WorldPop)",
    where: "anciennes provinces (COD-PS)\u00a0; communes (WorldPop)",
    note: "Estimations et projections, pas un recensement annuel. Écart entre les deux sources de 1,5\u00a0% au plus au niveau national.",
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
    note: "Une seule mesure\u00a0; la valeur régionale est reprise pour les provinces non publiées.",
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
    <div className={m.page}>
      <a className={m.skip} href="#doc">
        Aller au contenu
      </a>
      <header className={m.top}>
        <div className={m.brand}>
          <p className={m.brandTitle}>Atlas du risque de décrochage scolaire</p>
          <p className={m.brandSub}>Burkina Faso, découpage administratif 2025</p>
        </div>
        <Link className={m.back} href="/">
          <svg viewBox="0 0 24 24" aria-hidden="true" className={m.ico}>
            <path d="M5 12h14M5 12l6 6M5 12l6-6" />
          </svg>
          Retour à l&apos;atlas
        </Link>
      </header>

      <main className={m.doc} id="doc">
        <h1>Méthode et sources</h1>
        <p className={m.lead}>
          Définitions, conventions et origine de chaque donnée affichée dans l&apos;atlas et dans les fiches
          province.
        </p>

        <nav className={m.toc} aria-label="Sommaire">
          <p className={m.tocHead}>Sur cette page</p>
          <ol>
            {TOC.map(([id, label]) => (
              <li key={id}>
                <a href={`#${id}`}>{label}</a>
              </li>
            ))}
          </ol>
        </nav>

        <section id="montre" aria-labelledby="h-montre">
          <h2 id="h-montre">Ce que montre l&apos;atlas</h2>
          <dl className={m.defs}>
            <dt>Indicateur principal</dt>
            <dd>
              Taux d&apos;abandon au primaire, du CP1 au CM1&nbsp;: part des élèves inscrits dans une classe qui ne
              sont ni promus ni redoublants l&apos;année suivante. Pour chaque province, c&apos;est la moyenne des taux
              publiés par la DGESS pour les cinq classes, pondérée par les effectifs de chaque classe en début
              d&apos;année. Le CM2 n&apos;a pas de taux d&apos;abandon publié.
            </dd>
            <dt>Autres indicateurs</dt>
            <dd>
              Une quarantaine au total&nbsp;: abandon des filles et des garçons, redoublement, admission,
              scolarisation, achèvement, élèves par enseignant, écoles fermées, population de 5 à 14 ans,
              personnes déplacées internes, pauvreté en 2019. Chacun n&apos;existe qu&apos;aux niveaux où sa source le
              publie.
            </dd>
            <dt>Niveaux</dt>
            <dd>
              Régions 2025 (17), régions avant 2025 (13), provinces (47) et communes (351). Les taux
              d&apos;abandon et de redoublement des régions sont recalculés à partir des provinces, pondérés par les
              effectifs, et jamais répartis à partir d&apos;un taux régional.
            </dd>
            <dt>Classes de couleur</dt>
            <dd>
              Cinq classes par quantiles, calculées une seule fois sur toutes les années de l&apos;indicateur au
              niveau affiché. Une même couleur garde le même sens d&apos;une année à l&apos;autre.
            </dd>
            <dt>Pas de donnée</dt>
            <dd>Hachures grises. Une valeur absente n&apos;est jamais remplacée par zéro.</dd>
          </dl>
        </section>

        <section id="annee" aria-labelledby="h-annee">
          <h2 id="h-annee">Convention d&apos;année</h2>
          <p>
            Un abandon ne se constate qu&apos;à la rentrée suivante&nbsp;: les taux imprimés dans l&apos;annuaire
            d&apos;une année décrivent le passage de l&apos;année précédente à celle-ci. Le recalcul des taux à
            partir des effectifs confirme ce sens. L&apos;atlas affiche toujours l&apos;année scolaire pendant
            laquelle les élèves ont quitté l&apos;école.
          </p>
          <div className={m.tblwrap}>
            <table className={m.tbl}>
              <thead>
                <tr>
                  <th scope="col">Année affichée</th>
                  <th scope="col">Clé dans les données</th>
                  <th scope="col">Annuaire qui la publie</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>2016/17</td>
                  <td>2016</td>
                  <td>2017/18</td>
                </tr>
                <tr>
                  <td>2022/23</td>
                  <td>2022</td>
                  <td>2023/24</td>
                </tr>
                <tr>
                  <td>2023/24</td>
                  <td>2023</td>
                  <td>2024/25</td>
                </tr>
                <tr>
                  <td>2024/25</td>
                  <td>2024</td>
                  <td>
                    <span className={m.wait}>Prévision du modèle</span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <p>
            Les données de contexte suivent la même clé. Les déplacés internes sont la dernière situation
            connue au 31 octobre. Les écoles fermées sont la valeur annuelle des annuaires de l&apos;INSD, rangée
            sous l&apos;année scolaire qui commence la même année&nbsp;; l&apos;INSD ne précise pas la date de la
            mesure.
          </p>
        </section>

        <section id="sources" aria-labelledby="h-sources">
          <h2 id="h-sources">D&apos;où viennent les données</h2>
          <p>
            Les données remises par les organisateurs du concours passent en premier. Une source extérieure
            n&apos;est ajoutée que si elle est publique, sous licence ouverte et utile à une question précise.
          </p>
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

        <section id="decoupage" aria-labelledby="h-decoupage">
          <h2 id="h-decoupage">Découpage 2025 et provinces estimées</h2>
          <dl className={m.defs}>
            <dt>Découpage 2025</dt>
            <dd>
              17 régions et 47 provinces depuis la réforme d&apos;août 2025. Les annuaires antérieurs sont publiés
              en 45 provinces et 13 régions. La province est la clé stable entre les deux découpages&nbsp;: chaque
              région de 2025 est une réunion de provinces entières.
            </dd>
            <dt>Provinces estimées</dt>
            <dd>
              Deux anciennes provinces, le Soum et la Tapoa, ont été scindées en deux provinces chacune. Ces
              quatre provinces n&apos;ont pas de série propre&nbsp;: elles reprennent le taux de l&apos;ancienne province
              dont elles sont issues, et leurs effectifs sont répartis selon la part de la population de 5 à 14
              ans (WorldPop 2024). Sur la carte, leur contour est en pointillé.
            </dd>
            <dt>Conséquence</dt>
            <dd>
              Deux provinces issues de la même ancienne province affichent le même taux&nbsp;: l&apos;écart entre
              elles n&apos;est pas mesuré.
            </dd>
          </dl>
        </section>

        <section id="ecretage" aria-labelledby="h-ecretage">
          <h2 id="h-ecretage">Écrêtage à 0 et taux recalculé</h2>
          <dl className={m.defs}>
            <dt>Taux ramené à 0</dt>
            <dd>
              Le taux d&apos;abandon est calculé par différence&nbsp;: 100 moins la promotion moins le redoublement.
              Quand une classe reçoit plus d&apos;élèves qu&apos;elle n&apos;en perd (arrivées, retours, élèves déplacés),
              le résultat est négatif et l&apos;annuaire publie 0. C&apos;est le cas d&apos;environ une classe sur cinq.
            </dd>
            <dt>Lecture d&apos;un 0</dt>
            <dd>
              Un taux de 0&nbsp;% indique que les entrées ont compensé les sorties&nbsp;; des élèves ont pu
              quitter l&apos;école la même année. La courbe et l&apos;infobulle affichent alors une note.
            </dd>
            <dt>Taux recalculé</dt>
            <dd>
              Le taux est aussi reconstitué à partir des effectifs et des redoublants de deux annuaires
              successifs (méthode de l&apos;UNESCO dite de la cohorte reconstituée), sans le ramener à 0. Il
              n&apos;est retenu que si l&apos;effectif de la province n&apos;a ni doublé ni diminué de moitié d&apos;une année
              sur l&apos;autre. Il sert de contrôle et de variable pour le modèle&nbsp;; il n&apos;est pas cartographié.
            </dd>
            <dt>Années atypiques</dt>
            <dd>
              Quand de nombreuses écoles ferment ou rouvrent, les effectifs d&apos;une province varient fortement et
              un taux calculé sur les totaux ne décrit plus le parcours des élèves. Le taux de ces années est
              alors très élevé ou nul. Une note accompagne tout taux d&apos;abandon publié à 0 et tout taux de
              50&nbsp;% ou plus.
            </dd>
          </dl>
        </section>

        <section id="modele" aria-labelledby="h-modele">
          <h2 id="h-modele">Le modèle de prévision</h2>
          <p>
            Le modèle prévoit le taux d&apos;abandon de l&apos;année scolaire 2024/25 pour chacune des 45 anciennes
            provinces, pour les filles, les garçons et l&apos;ensemble. Il n&apos;utilise que des données connues au
            début de l&apos;année. Les 47 provinces de 2025 et les régions sont ensuite obtenues comme pour les
            valeurs observées.
          </p>
          <dl className={m.defs}>
            <dt>Choix du modèle</dt>
            <dd>
              Six candidats ont été comparés, des plus simples (dernière valeur connue, moyenne ou médiane de la
              province) à des régressions sur l&apos;historique et les variables de contexte. Le choix se fait sur les années
              d&apos;apprentissage seulement&nbsp;: chaque candidat prévoit 2020/21, 2021/22 et 2022/23 à partir des
              années précédentes, et l&apos;erreur moyenne la plus faible l&apos;emporte. La médiane des taux passés
              de la province a gagné. Elle résiste mieux que les autres aux années de fermetures d&apos;écoles.
            </dd>
            <dt>Fiabilité</dt>
            <dd>
              Sur l&apos;année 2023/24, gardée de côté pour le test, l&apos;erreur moyenne est de 4,1 points de
              pourcentage. Le classement prévu suit le classement réel (corrélation de rang de 0,57) et retrouve 7
              des 10 provinces les plus touchées.
            </dd>
            <dt>Intervalle</dt>
            <dd>
              Intervalle à 80&nbsp;%, tiré des erreurs du modèle sur les années 2021/22 à 2023/24. Il est large,
              environ 25 points pour une province médiane, parce que ces années comptent des chocs. Sur l&apos;année
              de test, 91&nbsp;% des valeurs réelles tombent dans l&apos;intervalle calculé de la même façon.
              L&apos;intervalle figure dans le panneau et la fiche, pas sur la carte.
            </dd>
            <dt>Rang et classe de risque</dt>
            <dd>
              Le rang prévu classe les unités d&apos;un même niveau du taux prévu le plus élevé au plus faible.
              La classe de risque suit le taux prévu : faible sous 5&nbsp;%, modéré de 5 à 10&nbsp;%, élevé de 10 à
              20&nbsp;%, très élevé à 20&nbsp;% et plus.
            </dd>
          </dl>
        </section>

        <section id="limites" aria-labelledby="h-limites">
          <h2 id="h-limites">Limites</h2>
          <dl className={m.defs}>
            <dt>Déclarations</dt>
            <dd>
              Les annuaires reposent sur les déclarations des écoles. Une école fermée ne déclare pas ses
              effectifs.
            </dd>
            <dt>Non publié</dt>
            <dd>
              Les écoles fermées ne sont publiées que pour certaines provinces et certaines années. «&nbsp;Non
              publié&nbsp;» ne veut pas dire zéro.
            </dd>
            <dt>Contexte daté</dt>
            <dd>
              Personnes déplacées internes&nbsp;: dernière situation par commune en mars 2023. Pauvreté&nbsp;: mesure
              de 2019. Ces valeurs sont reprises telles quelles pour les années suivantes.
            </dd>
            <dt>Échelle</dt>
            <dd>
              Une valeur ou une prévision décrit une province entière, pas la situation d&apos;une école ou
              d&apos;un élève.
            </dd>
          </dl>
        </section>

        <section id="code" aria-labelledby="h-code">
          <h2 id="h-code">Code et reproductibilité</h2>
          <dl className={m.defs}>
            <dt>Chaîne de traitement</dt>
            <dd>
              Des scripts versionnés vont des fichiers d&apos;origine jusqu&apos;à la carte. Ils copient chaque
              fichier avec son adresse, son empreinte et sa licence, notent chaque correction dans un journal
              (valeur lue, valeur retenue, règle), puis construisent et testent les tables de l&apos;entrepôt&nbsp;:
              unicité des clés, sommes, conservation de la population, plages de valeurs, absence de fuite
              d&apos;information vers le modèle.
            </dd>
            <dt>Reproduire</dt>
            <dd>
              Chaque relance reconstruit toutes les tables. Les sources publiques se téléchargent seules&nbsp;;
              les fichiers remis par les organisateurs du concours ne sont pas redistribués et se placent à la
              main. Les variables AlphaEarth demandent un compte Google Earth Engine.
            </dd>
            <dt>Accès</dt>
            <dd>Le code est remis avec la soumission au concours.</dd>
          </dl>
        </section>

        <footer className={m.foot}>
          <span>Atlas du risque de décrochage scolaire, page «&nbsp;Méthode et sources&nbsp;»</span>
          <Link href="/">Retour à l&apos;atlas</Link>
        </footer>
      </main>
    </div>
  );
}
