"use client";
// Sections of the Méthode page, in reading order (ids are deep-link targets of the atlas, the
// navigation and the assistant's citations: never rename one), with the catalogue key of their
// label (messages/<lang>/methode.json), and the section being read.
import { useEffect, useState } from "react";

export const SECTIONS = [
  { id: "montre", label: "sommaire.montre" },
  { id: "annee", label: "sommaire.annee" },
  { id: "sources", label: "sommaire.sources" },
  { id: "chaine", label: "sommaire.chaine" },
  { id: "decoupage", label: "sommaire.decoupage" },
  { id: "ecretage", label: "sommaire.ecretage" },
  { id: "modele-fiabilite", label: "sommaire.modele-fiabilite" },
  { id: "incertitude", label: "sommaire.incertitude" },
  { id: "api", label: "sommaire.api" },
  { id: "usage-ia", label: "sommaire.usage-ia" },
  { id: "limites", label: "sommaire.limites" },
  { id: "sources-licences", label: "sommaire.sources-licences" },
  { id: "code", label: "sommaire.code" },
] as const;

export type SectionId = (typeof SECTIONS)[number]["id"];

/**
 * Index of the section crossing a reading line at about a third of the viewport (one
 * IntersectionObserver, no scroll listener). Stays on the last section read between two.
 */
export function useActiveSection(): number {
  const [active, setActive] = useState(0);
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const seen = new Map<string, boolean>();
    const obs = new IntersectionObserver(
      (entries) => {
        for (const e of entries) seen.set(e.target.id, e.isIntersecting);
        const i = SECTIONS.findIndex((s) => seen.get(s.id));
        if (i >= 0) setActive(i);
      },
      { rootMargin: "-30% 0px -60% 0px" },
    );
    for (const s of SECTIONS) {
      const el = document.getElementById(s.id);
      if (el) obs.observe(el);
    }
    return () => obs.disconnect();
  }, []);
  return active;
}
