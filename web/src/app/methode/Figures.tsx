// Illustrations of the Méthode page that carry no measured value: periods and levels of the
// sources, class thresholds, schemas of the 2025 division, of the clipping and of the warehouse.
// Each plays once when it comes into view (Reveal); the motion lives in methode.module.css.
// Texts: messages/<lang>/methode.json (the arrays below hold catalogue keys).
"use client";
import type { CSSProperties } from "react";
import { useT } from "@/lib/i18n";
import Reveal from "./Reveal";
import m from "./methode.module.css";

const vi = (i: number) => ({ "--i": i }) as CSSProperties;

// ---------- sources: time coverage ----------

type Kind = "concours" | "ouverte" | "autre";
const COVERAGE: { what: string; who: string; from: number; to: number; kind: Kind; lic?: string }[] = [
  {
    what: "couverture.abandon.quoi",
    who: "couverture.abandon.qui",
    from: 2016,
    to: 2023,
    kind: "concours",
  },
  {
    what: "couverture.effectifs.quoi",
    who: "couverture.effectifs.qui",
    from: 2015,
    to: 2024,
    kind: "concours",
  },
  {
    what: "couverture.insd.quoi",
    who: "couverture.insd.qui",
    from: 2013,
    to: 2023,
    kind: "concours",
  },
  {
    what: "couverture.contours.quoi",
    who: "couverture.contours.qui",
    from: 2025,
    to: 2025,
    kind: "ouverte",
    lic: "CC BY-IGO",
  },
  {
    what: "couverture.population.quoi",
    who: "couverture.population.qui",
    from: 2020,
    to: 2026,
    kind: "ouverte",
    lic: "CC BY 4.0",
  },
  { what: "couverture.deplaces.quoi", who: "couverture.deplaces.qui", from: 2019, to: 2023, kind: "autre" },
  { what: "couverture.pauvrete.quoi", who: "couverture.pauvrete.qui", from: 2019, to: 2019, kind: "autre" },
  {
    what: "couverture.environnement.quoi",
    who: "couverture.environnement.qui",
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
  const t = useT("methode");
  return (
    <Reveal as="figure" className={m.fig}>
      <figcaption>
        <b>{t("couverture.titre")}</b>
        <span>{t("couverture.periode", { debut: Y0, fin: Y1 })}</span>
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
                <b>{t(s.what)}</b>
                <small>
                  {t(s.who)}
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
                <span className={m.srOnly}>{one ? `${s.from}` : t("couverture.de_a", { debut: s.from, fin: s.to })}</span>
              </div>
            </div>
          );
        })}
      </div>
      <p className={m.covKey}>
        <span>
          <i data-kind="concours" aria-hidden="true" />
          {t("couverture.cle_concours")}
        </span>
        <span>
          <i data-kind="ouverte" aria-hidden="true" />
          {t("couverture.cle_ouverte")}
        </span>
        <span>
          <i data-kind="autre" aria-hidden="true" />
          {t("couverture.cle_autre")}
        </span>
      </p>
    </Reveal>
  );
}

// ---------- what the atlas shows: levels and classes ----------

const LEVELS: [number, string][] = [
  [17, "niveaux.regions_2025"],
  [13, "niveaux.regions_avant_2025"],
  [47, "niveaux.provinces"],
  [351, "niveaux.communes"],
];
const CLASSES: [string, string][] = [
  ["classes.tres_eleve", "classes.tres_eleve.plage"],
  ["classes.eleve", "classes.eleve.plage"],
  ["classes.modere", "classes.modere.plage"],
  ["classes.faible", "classes.faible.plage"],
];

export function LevelsAndClasses() {
  const t = useT("methode");
  return (
    <Reveal as="figure" className={`${m.fig} ${m.wide}`}>
      <figcaption>
        <b>{t("niveaux.titre")}</b>
        <span>{t("niveaux.sous_titre")}</span>
      </figcaption>
      <div className={m.lvlRow}>
        <ul className={m.levels}>
          {LEVELS.map(([n, label], i) => (
            <li key={label} style={vi(i)}>
              <b>{n}</b>
              {t(label)}
            </li>
          ))}
        </ul>
        <table className={m.classes}>
          <thead>
            <tr>
              <th scope="col">{t("classes.col_obs")}</th>
              <th scope="col">{t("classes.col_prevu")}</th>
              <th scope="col">{t("classes.col_classe")}</th>
              <th scope="col">{t("classes.col_taux")}</th>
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
                <th scope="row">{t(name)}</th>
                <td>{t(range)}</td>
              </tr>
            ))}
            <tr>
              <td colSpan={2}>
                <i className={`${m.sw} ${m.swHatch}`} />
              </td>
              <th scope="row">{t("classes.sans_donnee")}</th>
              <td>{t("classes.hachures")}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </Reveal>
  );
}

// ---------- 2025 division ----------

export function SplitSchema() {
  const t = useT("methode");
  const rows = ["Soum", "Tapoa"];
  return (
    <Reveal as="figure" className={m.fig}>
      <figcaption>
        <b>{t("scission.titre")}</b>
        <span>{t("scission.schema")}</span>
      </figcaption>
      <div className={m.splitRows}>
        {rows.map((name, r) => (
          <div key={name} className={m.splitRow} style={vi(r)}>
            <span className={m.splitOld}>
              <b>{name}</b>
              <small>{t("scission.ancienne")}</small>
            </span>
            <span className={m.splitArrow} aria-hidden="true" />
            <span className={m.splitNew}>
              <span>{t("scission.estimee")}</span>
              <span>{t("scission.estimee")}</span>
            </span>
          </div>
        ))}
      </div>
      <p className={m.small}>
        {t("scission.note")}
      </p>
    </Reveal>
  );
}

// ---------- clipping at 0 ----------

export function ClipSchema() {
  const t = useT("methode");
  return (
    <Reveal as="figure" className={m.fig}>
      <figcaption>
        <b>{t("ecretage_schema.titre")}</b>
        <span>{t("ecretage_schema.sous_titre")}</span>
      </figcaption>
      <div className={m.stack}>
        <p className={m.small}>{t("ecretage_schema.courant")}</p>
        <div className={m.bar100} role="img" aria-label={t("ecretage_schema.aria_courant")}>
          <span data-k="p" style={{ ...vi(0), flexBasis: "56%" }}>
            {t("ecretage_schema.promus")}
          </span>
          <span data-k="r" style={{ ...vi(1), flexBasis: "24%" }}>
            {t("ecretage_schema.redoublants")}
          </span>
          <span data-k="a" style={{ ...vi(2), flexBasis: "20%" }}>
            {t("ecretage_schema.abandon")}
          </span>
        </div>
        <p className={m.small}>
          {t("ecretage_schema.negatif")}
        </p>
        <div
          className={`${m.bar100} ${m.over}`}
          role="img"
          aria-label={t("ecretage_schema.aria_negatif")}
        >
          <span data-k="p" style={{ ...vi(3), flexBasis: "70%" }}>
            {t("ecretage_schema.promus")}
          </span>
          <span data-k="r" style={{ ...vi(4), flexBasis: "30%" }}>
            {t("ecretage_schema.redoublants")}
          </span>
          <b className={m.zero}>{t("ecretage_schema.publie_0")}</b>
        </div>
      </div>
    </Reveal>
  );
}

// ---------- warehouse ----------

const LAYERS: [string, string, string][] = [
  ["bronze", "Bronze", "couches.bronze"],
  ["silver", "Silver", "couches.silver"],
  ["gold", "Gold", "couches.gold"],
];

export function Layers() {
  const t = useT("methode");
  return (
    <Reveal as="ol" className={m.layers}>
      {LAYERS.map(([k, name, what], i) => (
        <li key={k} data-k={k} style={vi(i)}>
          <b>{name}</b>
          <span>{t(what)}</span>
        </li>
      ))}
    </Reveal>
  );
}

export function StarSchema() {
  const t = useT("methode");
  const tables: { x: number; y: number; name: string; what: string; core?: boolean }[] = [
    { x: 10, y: 20, name: "dim_province", what: "etoile.dim_province" },
    { x: 150, y: 104, name: "fct_flux_scolaire", what: "etoile.fct_flux_scolaire", core: true },
    { x: 290, y: 20, name: "mart_abandon_province", what: "etoile.mart_abandon_province" },
    { x: 290, y: 188, name: "feat_province_annee", what: "etoile.feat_province_annee" },
  ];
  return (
    <Reveal as="figure" className={`${m.fig} ${m.star}`}>
      <figcaption>
        <b>{t("etoile.titre")}</b>
        <span>{t("etoile.sous_titre")}</span>
      </figcaption>
      <svg
        viewBox="0 0 470 250"
        role="img"
        aria-label={t("etoile.aria")}
      >
        <path className={m.edge} style={vi(0)} d="M180 46 C 235 46, 235 70, 235 104" />
        <path className={m.edge} style={vi(1)} d="M235 104 C 235 70, 250 46, 290 46" />
        <path className={m.edge} style={vi(2)} d="M375 72 L 375 188" />
        {tables.map((tb, i) => (
          <g key={tb.name} className={m.tblNode} data-core={tb.core ? "" : undefined} style={vi(i)}>
            <rect x={tb.x} y={tb.y} width={170} height={52} rx={10} />
            <text x={tb.x + 12} y={tb.y + 22} className={m.tblName}>
              {tb.name}
            </text>
            <text x={tb.x + 12} y={tb.y + 40} className={m.tblWhat}>
              {t(tb.what)}
            </text>
          </g>
        ))}
      </svg>
    </Reveal>
  );
}
