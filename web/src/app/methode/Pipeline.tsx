"use client";
// Signature of the page: the processing chain, from the sources to the Mooré voice. The thread
// draws itself (clip-path) and the stations hatch one by one when the figure comes into view;
// the station of the section being read stays marked. Each station links to its section.
import { useRef, type CSSProperties } from "react";
import { useInView } from "motion/react";
import {
  ChartLineUp,
  Sparkle,
  Database,
  Function as FunctionIcon,
  PlugsConnected,
  Ranking,
  Stack,
  Translate,
  TreeStructure,
  type Icon,
} from "@phosphor-icons/react";
import { useT } from "@/lib/i18n";
import { SECTIONS, useActiveSection, type SectionId } from "./sections";
import m from "./methode.module.css";

interface Step {
  href: string;
  section: SectionId;
  /** Catalogue keys (messages/<lang>/methode.json). */
  title: string;
  detail: string;
  icon: Icon;
  forecast?: boolean;
}

const STEPS: Step[] = [
  {
    href: "sources",
    section: "sources",
    title: "etapes.sources.titre",
    detail: "etapes.sources.detail",
    icon: Database,
  },
  {
    href: "chaine",
    section: "chaine",
    title: "etapes.chaine.titre",
    detail: "etapes.chaine.detail",
    icon: Stack,
  },
  {
    href: "entrepot",
    section: "chaine",
    title: "etapes.entrepot.titre",
    detail: "etapes.entrepot.detail",
    icon: TreeStructure,
  },
  {
    href: "modele-fiabilite",
    section: "modele-fiabilite",
    title: "etapes.modele-fiabilite.titre",
    detail: "etapes.modele-fiabilite.detail",
    icon: FunctionIcon,
  },
  {
    href: "incertitude",
    section: "incertitude",
    title: "etapes.incertitude.titre",
    detail: "etapes.incertitude.detail",
    icon: ChartLineUp,
    forecast: true,
  },
  {
    href: "rang",
    section: "incertitude",
    title: "etapes.rang.titre",
    detail: "etapes.rang.detail",
    icon: Ranking,
  },
  { href: "api", section: "api", title: "etapes.api.titre", detail: "etapes.api.detail", icon: PlugsConnected },
  {
    href: "usage-ia",
    section: "usage-ia",
    title: "etapes.usage-ia.titre",
    detail: "etapes.usage-ia.detail",
    icon: Sparkle,
  },
  {
    href: "traduction",
    section: "usage-ia",
    title: "etapes.traduction.titre",
    detail: "etapes.traduction.detail",
    icon: Translate,
  },
];

// Thread through the station centres: one column per station, dots alternately high and low.
const COLS = STEPS.length;
const yAt = (i: number) => (i % 2 ? 72 : 28);
const THREAD = STEPS.slice(1).reduce(
  (d, _, k) => {
    const x0 = k * 100 + 50;
    const x1 = x0 + 100;
    return `${d} C${x0 + 50} ${yAt(k)} ${x0 + 50} ${yAt(k + 1)} ${x1} ${yAt(k + 1)}`;
  },
  `M50 ${yAt(0)}`,
);

export default function Pipeline() {
  const t = useT("methode");
  const ref = useRef<HTMLElement>(null);
  const inView = useInView(ref, { once: true, amount: 0.35 });
  const active = SECTIONS[useActiveSection()]?.id;
  return (
    <figure ref={ref} className={m.pipe} data-reveal="" data-in={inView ? "" : undefined} aria-labelledby="pipe-cap">
      <div className={m.pipeTrack}>
        <svg className={m.pipeBg} viewBox={`0 0 ${COLS * 100} 100`} preserveAspectRatio="none" aria-hidden="true">
          <path d={THREAD} />
        </svg>
        <svg className={m.pipeThread} viewBox={`0 0 ${COLS * 100} 100`} preserveAspectRatio="none" aria-hidden="true">
          <path d={THREAD} />
        </svg>
        <span className={m.pipeRail} aria-hidden="true" />
        <ol className={m.nodes}>
          {STEPS.map((s, i) => {
            const I = s.icon;
            return (
              <li
                key={s.href}
                className={m.node}
                style={{ "--i": i } as CSSProperties}
                data-fc={s.forecast ? "" : undefined}
                data-active={active === s.section ? "" : undefined}
              >
                <a href={`#${s.href}`}>
                  <span className={m.nodeDot}>
                    <I size={24} aria-hidden="true" />
                  </span>
                  <span className={m.nodeTxt}>
                    <b>{t(s.title)}</b>
                    <small>{t(s.detail)}</small>
                  </span>
                </a>
              </li>
            );
          })}
        </ol>
      </div>
      <figcaption id="pipe-cap" className={m.pipeCap}>
        <span>{t("etapes.legende")}</span>
      </figcaption>
    </figure>
  );
}
