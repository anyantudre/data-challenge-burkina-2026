"use client";
// Sections of the Méthode page, in reading order (ids are deep-link targets of the atlas, the
// navigation and the assistant's citations: never rename one), and the section being read.
import { useEffect, useState } from "react";

export const SECTIONS = [
  { id: "montre", label: "Ce que montre l'atlas" },
  { id: "annee", label: "Convention d'année" },
  { id: "sources", label: "Sources" },
  { id: "chaine", label: "Chaîne et entrepôt" },
  { id: "decoupage", label: "Découpage 2025" },
  { id: "ecretage", label: "Écrêtage à 0" },
  { id: "modele-fiabilite", label: "Modèle et fiabilité" },
  { id: "incertitude", label: "Intervalle et rang" },
  { id: "api", label: "API" },
  { id: "usage-ia", label: "Usage de l'IA" },
  { id: "limites", label: "Limites" },
  { id: "sources-licences", label: "Licences" },
  { id: "code", label: "Code et reproductibilité" },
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
