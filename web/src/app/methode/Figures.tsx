// Illustrations of the Méthode page that carry no measured value: periods and levels of the
// sources, class thresholds, schemas of the 2025 division, of the clipping and of the warehouse.
// Each plays once when it comes into view (Reveal); the motion lives in methode.module.css.
import type { CSSProperties } from "react";
import Reveal from "./Reveal";
import m from "./methode.module.css";

const vi = (i: number) => ({ "--i": i }) as CSSProperties;

// ---------- sources: time coverage ----------

type Kind = "concours" | "ouverte" | "autre";
const COVERAGE: { what: string; who: string; from: number; to: number; kind: Kind; lic?: string }[] = [
  {
    what: "Taux d'abandon et de redoublement",
    who: "DGESS, annuaires du primaire",
    from: 2016,
    to: 2023,
    kind: "concours",
  },
  {
    what: "Effectifs, admission, achèvement, CEP",
    who: "DGESS, fichier du concours",
    from: 2015,
    to: 2024,
    kind: "concours",
  },
  {
    what: "Achèvement, enseignants, écoles fermées",
    who: "INSD, annuaires régionaux 2024",
    from: 2013,
    to: 2023,
    kind: "concours",
  },
  {
    what: "Contours administratifs",
    who: "OCHA HDX, COD-AB v03",
    from: 2025,
    to: 2025,
    kind: "ouverte",
    lic: "CC BY-IGO",
  },
  {
    what: "Population de 5 à 14 ans",
    who: "OCHA HDX, COD-PS ; WorldPop",
    from: 2020,
    to: 2026,
    kind: "ouverte",
    lic: "CC BY 4.0",
  },
  { what: "Personnes déplacées internes", who: "CONASUR, via OCHA HDX", from: 2019, to: 2023, kind: "autre" },
  { what: "Incidence de la pauvreté", who: "INSD, profils régionaux", from: 2019, to: 2019, kind: "autre" },
  {
    what: "Variables d'environnement",
    who: "AlphaEarth, Google Earth Engine",
    from: 2017,
    to: 2025,
    kind: "ouverte",
    lic: "CC BY 4.0",
  },
];
const Y0 = 2013;
const Y1 = 2026;
const NY = Y1 - Y0 + 1;

export function SourceCoverage() {
  return (
    <Reveal as="figure" className={m.fig}>
      <figcaption>
        <b>Couverture dans le temps des huit sources</b>
        <span>
          de {Y0} à {Y1}
        </span>
      </figcaption>
      <div className={m.cov} style={{ "--ny": NY } as CSSProperties}>
        <span className={m.covCorner} aria-hidden="true" />
        <div className={m.covYears} aria-hidden="true">
          {Array.from({ length: NY }, (_, i) => (
            <span key={i}>{(Y0 + i) % 2 === 0 ? Y0 + i : ""}</span>
          ))}
        </div>
        {COVERAGE.map((s, i) => {
          const one = s.from === s.to;
          return (
            <div key={s.what} className={m.covRow}>
              <p className={m.covLab}>
                <b>{s.what}</b>
                <small>
                  {s.who}
                  {s.lic ? `, ${s.lic}` : ""}
                </small>
              </p>
              <div className={m.covTrack}>
                <span
                  className={m.covBar}
                  data-kind={s.kind}
                  data-one={one ? "" : undefined}
                  style={{ ...vi(i), "--a": s.from - Y0, "--b": s.to - Y0 + 1 } as CSSProperties}
                />
                <span className={m.srOnly}>{one ? `${s.from}` : `${s.from} à ${s.to}`}</span>
              </div>
            </div>
          );
        })}
      </div>
      <p className={m.covKey}>
        <span>
          <i data-kind="concours" aria-hidden="true" />
          fichiers du concours et annuaires, usage réservé au concours
        </span>
        <span>
          <i data-kind="ouverte" aria-hidden="true" />
          sources publiques sous licence ouverte
        </span>
        <span>
          <i data-kind="autre" aria-hidden="true" />
          autres publications officielles
        </span>
      </p>
    </Reveal>
  );
}

// ---------- what the atlas shows: levels and classes ----------

const LEVELS: [number, string][] = [
  [17, "régions 2025"],
  [13, "régions avant 2025"],
  [47, "provinces"],
  [351, "communes"],
];
const CLASSES: [string, string][] = [
  ["très élevé", "20 % et plus"],
  ["élevé", "10 à 20 %"],
  ["modéré", "5 à 10 %"],
  ["faible", "moins de 5 %"],
];

export function LevelsAndClasses() {
  return (
    <Reveal as="figure" className={`${m.fig} ${m.wide}`}>
      <figcaption>
        <b>Quatre niveaux, quatre classes de risque</b>
        <span>bleu observé, orange prévu</span>
      </figcaption>
      <div className={m.lvlRow}>
        <ul className={m.levels}>
          {LEVELS.map(([n, label], i) => (
            <li key={label} style={vi(i)}>
              <b>{n}</b>
              {label}
            </li>
          ))}
        </ul>
        <table className={m.classes}>
          <thead>
            <tr>
              <th scope="col">Obs.</th>
              <th scope="col">Prévu</th>
              <th scope="col">Classe</th>
              <th scope="col">Taux d&apos;abandon</th>
            </tr>
          </thead>
          <tbody>
            {CLASSES.map(([name, range], i) => (
              <tr key={name}>
                <td>
                  <i className={m.sw} style={{ background: `var(--obs-${4 - i})` }} />
                </td>
                <td>
                  <i className={m.sw} style={{ background: `var(--fc-${4 - i})` }} />
                </td>
                <th scope="row">{name}</th>
                <td>{range}</td>
              </tr>
            ))}
            <tr>
              <td colSpan={2}>
                <i className={`${m.sw} ${m.swHatch}`} />
              </td>
              <th scope="row">pas de donnée</th>
              <td>hachures grises</td>
            </tr>
          </tbody>
        </table>
      </div>
    </Reveal>
  );
}

// ---------- 2025 division ----------

export function SplitSchema() {
  const rows: [string, string][] = [
    ["Soum", "ancienne province"],
    ["Tapoa", "ancienne province"],
  ];
  return (
    <Reveal as="figure" className={m.fig}>
      <figcaption>
        <b>Deux provinces scindées en 2025</b>
        <span>schéma</span>
      </figcaption>
      <div className={m.splitRows}>
        {rows.map(([name, kind], r) => (
          <div key={name} className={m.splitRow} style={vi(r)}>
            <span className={m.splitOld}>
              <b>{name}</b>
              <small>{kind}, une série</small>
            </span>
            <span className={m.splitArrow} aria-hidden="true" />
            <span className={m.splitNew}>
              <span>province estimée</span>
              <span>province estimée</span>
            </span>
          </div>
        ))}
      </div>
      <p className={m.small}>
        Contour en pointillé sur la carte, comme ici. Même taux que l&apos;ancienne province&nbsp;; effectifs répartis
        selon la population de 5 à 14 ans.
      </p>
    </Reveal>
  );
}

// ---------- clipping at 0 ----------

export function ClipSchema() {
  return (
    <Reveal as="figure" className={m.fig}>
      <figcaption>
        <b>Abandon = 100 moins promus moins redoublants</b>
        <span>schéma, sans valeurs</span>
      </figcaption>
      <div className={m.stack}>
        <p className={m.small}>Cas courant&nbsp;: le reste est l&apos;abandon.</p>
        <div className={m.bar100} role="img" aria-label="Promus, redoublants, puis abandon pour le reste">
          <span data-k="p" style={{ ...vi(0), flexBasis: "56%" }}>
            promus
          </span>
          <span data-k="r" style={{ ...vi(1), flexBasis: "24%" }}>
            redoublants
          </span>
          <span data-k="a" style={{ ...vi(2), flexBasis: "20%" }}>
            abandon
          </span>
        </div>
        <p className={m.small}>
          Plus d&apos;entrées que de sorties&nbsp;: le reste est négatif, l&apos;annuaire publie 0 et l&apos;atlas
          affiche une note.
        </p>
        <div
          className={`${m.bar100} ${m.over}`}
          role="img"
          aria-label="Promus et redoublants dépassent 100, taux publié à 0"
        >
          <span data-k="p" style={{ ...vi(3), flexBasis: "70%" }}>
            promus
          </span>
          <span data-k="r" style={{ ...vi(4), flexBasis: "30%" }}>
            redoublants
          </span>
          <b className={m.zero}>publié 0</b>
        </div>
      </div>
    </Reveal>
  );
}

// ---------- warehouse ----------

const LAYERS: [string, string, string][] = [
  ["bronze", "Bronze", "fichiers d'origine et manifeste (adresse, empreinte SHA-256, licence)"],
  ["silver", "Silver", "Parquet nettoyé, découpage d'origine, journal de nettoyage"],
  ["gold", "Gold", "dbt et DuckDB : schéma en étoile, indicateurs, table de travail du modèle"],
];

export function Layers() {
  return (
    <Reveal as="ol" className={m.layers}>
      {LAYERS.map(([k, name, what], i) => (
        <li key={k} data-k={k} style={vi(i)}>
          <b>{name}</b>
          <span>{what}</span>
        </li>
      ))}
    </Reveal>
  );
}

export function StarSchema() {
  const tables: { x: number; y: number; name: string; what: string; core?: boolean }[] = [
    { x: 10, y: 20, name: "dim_province", what: "45 anciennes provinces" },
    { x: 150, y: 104, name: "fct_flux_scolaire", what: "taux par classe et sexe", core: true },
    { x: 290, y: 20, name: "mart_abandon_province", what: "taux d'abandon par province" },
    { x: 290, y: 188, name: "feat_province_annee", what: "table de travail du modèle" },
  ];
  return (
    <Reveal as="figure" className={`${m.fig} ${m.star}`}>
      <figcaption>
        <b>Schéma en étoile, simplifié</b>
        <span>dbt et DuckDB</span>
      </figcaption>
      <svg
        viewBox="0 0 470 250"
        role="img"
        aria-label="La table de faits fct_flux_scolaire, décrite par dim_province, alimente mart_abandon_province, qui alimente la table de travail du modèle feat_province_annee."
      >
        <path className={m.edge} style={vi(0)} d="M180 46 C 235 46, 235 70, 235 104" />
        <path className={m.edge} style={vi(1)} d="M235 104 C 235 70, 250 46, 290 46" />
        <path className={m.edge} style={vi(2)} d="M375 72 L 375 188" />
        {tables.map((t, i) => (
          <g key={t.name} className={m.tblNode} data-core={t.core ? "" : undefined} style={vi(i)}>
            <rect x={t.x} y={t.y} width={170} height={52} rx={10} />
            <text x={t.x + 12} y={t.y + 22} className={m.tblName}>
              {t.name}
            </text>
            <text x={t.x + 12} y={t.y + 40} className={m.tblWhat}>
              {t.what}
            </text>
          </g>
        ))}
      </svg>
    </Reveal>
  );
}
