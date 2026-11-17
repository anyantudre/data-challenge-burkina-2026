// Indicator helpers: "family" matching (to swap an indicator that does not exist at a
// level for its closest sibling) and the roles used by the printable fiche.
import type { Indicator, Level, SeriesPoint } from "./types";

const GENDER = /_(filles|garcons)(?=_|$)/;

/** Gender variant of an indicator id: "filles", "garcons" or "" (total). */
export function genderOf(id: string): string {
  return GENDER.exec(id)?.[1] ?? "";
}

/** Id without gender suffix nor source prefix (`wp_`) nor `_demo`: abandon_primaire_filles -> abandon_primaire. */
export function baseOf(id: string): string {
  return id.replace(GENDER, "").replace(/^wp_/, "").replace(/_demo$/, "");
}

// Tokens that qualify a measure without naming it (rate, share, parity index, new).
const QUALIFIERS = new Set(["taux", "part", "ips", "nouveaux"]);
// Synonyms between the two sources: TAP = taux d'achèvement du primaire; new CP1 enrolment ~ enrolment.
const FAMILY_ALIAS: Record<string, string> = { tap: "achevement", inscrits: "effectif" };

/** Broad family: the first meaningful token (abandon, achevement, tbs, density, ecoles...). */
export function familyOf(id: string): string {
  const first = baseOf(id).split("_").find((p) => !QUALIFIERS.has(p)) ?? id;
  return FAMILY_ALIAS[first] ?? first;
}

/**
 * Indicator to show at `level` when `wanted` is requested. Returns `wanted` when it exists there,
 * else the closest sibling (same base and gender, same base, same family), else the first one.
 */
export function closestAtLevel(wanted: Indicator | null, all: Indicator[], level: Level): Indicator | null {
  const avail = all.filter((i) => i.levels.includes(level));
  if (!wanted) return avail[0] ?? all[0] ?? null;
  if (wanted.levels.includes(level)) return wanted;
  const base = baseOf(wanted.id);
  const gender = genderOf(wanted.id);
  const fam = familyOf(wanted.id);
  return (
    avail.find((i) => baseOf(i.id) === base && genderOf(i.id) === gender) ??
    avail.find((i) => baseOf(i.id) === base && genderOf(i.id) === "") ??
    avail.find((i) => familyOf(i.id) === fam && genderOf(i.id) === gender) ??
    avail.find((i) => familyOf(i.id) === fam) ??
    avail[0] ??
    null
  );
}

/** The model forecasts the primary dropout rates (total, girls, boys) per province; regions are rebuilt from the provinces. */
export function isForecastable(indicator: Indicator | null | undefined, level: Level | string | null | undefined): boolean {
  return !!indicator && indicator.id.startsWith("abandon_primaire") && !!level && level !== "commune";
}

/**
 * Indicator shown at `level` for the requested one: the same, or null when it is not published there.
 * No silent fallback: the reader picks another indicator (closestAtLevel gives a suggestion).
 */
export function indicatorAtLevel(wanted: Indicator | null, all: Indicator[], level: Level): Indicator | null {
  if (!wanted) return all.find((i) => i.levels.includes(level)) ?? null;
  return wanted.levels.includes(level) ? wanted : null;
}

// ---------- fiche ----------

export type FicheRole =
  | "abandon"
  | "abandon_filles"
  | "abandon_garcons"
  | "redoublement"
  | "eleves_par_maitre"
  | "ecoles_fermees"
  | "pdi";

export const FICHE_ROLES: { role: FicheRole; label: string }[] = [
  { role: "abandon", label: "Taux d'abandon (ensemble)" },
  { role: "abandon_filles", label: "Taux d'abandon (filles)" },
  { role: "abandon_garcons", label: "Taux d'abandon (garçons)" },
  { role: "redoublement", label: "Taux de redoublement" },
  { role: "eleves_par_maitre", label: "Élèves par enseignant" },
  { role: "ecoles_fermees", label: "Écoles fermées" },
  { role: "pdi", label: "Personnes déplacées internes" },
];

function matchesRole(id: string, role: FicheRole): boolean {
  const g = genderOf(id);
  switch (role) {
    case "abandon":
      return id.includes("abandon") && g === "";
    case "abandon_filles":
      return id.includes("abandon") && g === "filles";
    case "abandon_garcons":
      return id.includes("abandon") && g === "garcons";
    case "redoublement":
      return id.includes("redoublement") && g === "";
    case "eleves_par_maitre":
      return /eleves_par_(maitre|enseignant)/.test(id);
    case "ecoles_fermees":
      return id.includes("ecoles_fermees");
    case "pdi":
      return /(^|_)(pdi|idp|deplace)/.test(id) && g === "";
  }
}

/** Indicator id filling `role` among the series of a unit (primary-school one first). */
export function indicatorForRole(role: FicheRole, ids: string[]): string | null {
  const hits = ids.filter((id) => matchesRole(id, role));
  hits.sort((a, b) => Number(b.includes("primaire")) - Number(a.includes("primaire")) || a.length - b.length);
  return hits[0] ?? null;
}

/** Latest observed point with a value (falls back to the latest point of any kind). */
export function latestObserved(series: SeriesPoint[]): SeriesPoint | null {
  const withValue = series.filter((p) => p.value != null).sort((a, b) => a.year - b.year);
  const obs = withValue.filter((p) => p.kind === "observed");
  return obs[obs.length - 1] ?? withValue[withValue.length - 1] ?? null;
}
