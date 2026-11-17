"use client";

// Unit search: an ARIA 1.2 combobox (input + listbox), accent and case insensitive ("Kossi"
// finds Kossi, "bale" finds Balé). Arrows move, Enter selects, Escape closes then clears.
// Reusable by the assistant to designate a zone: `onSelect` receives the pcode.
import { useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useT } from "@/lib/i18n";
import type { Level, UnitProperties } from "@/lib/types";
import s from "./unitSearch.module.css";

export interface UnitSearchProps {
  units: UnitProperties[];
  level: Level;
  onSelect: (pcode: string) => void;
  /** Visible label; defaults to « Rechercher une unité ». */
  label?: string;
  /**
   * Units of another level offered after the units of the level (the 13 former regions), shown
   * with `extraLabel` (« Nord (ancienne région, avant 2025) »). `onSelect` receives their pcode.
   */
  extra?: UnitProperties[];
  extraLabel?: (name: string) => string;
}

const MAX = 8;

/** Lower case, without accents nor punctuation: "Balé" and "bale" match. */
export function fold(v: string): string {
  return v
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, " ")
    .trim()
    .toLowerCase();
}

const startsOrWord = (n: string, q: string): number => (n.startsWith(q) ? 0 : n.split(" ").some((w) => w.startsWith(q)) ? 1 : -1);

/** Why a unit matched when its name does not: its name before 2025, or one of its communes. */
export function matchVia(u: UnitProperties, query: string): { kind: "former" | "commune"; text: string } | null {
  const q = fold(query);
  if (!q || fold(u.name).includes(q)) return null;
  if (u.former && startsOrWord(fold(u.former), q) >= 0) return { kind: "former", text: u.former };
  const c = (u.communes ?? []).find((x) => fold(x).startsWith(q));
  return c ? { kind: "commune", text: c } : null;
}

/**
 * Units whose name matches, names starting with the query first; then the name before 2025
 * (« Nord » finds Yaadga, ex-Nord), the communes (« Ouaga » finds Kadiogo), the parents.
 */
export function searchUnits(units: UnitProperties[], query: string, max = MAX): UnitProperties[] {
  const q = fold(query);
  if (!q) return [];
  const scored: { u: UnitProperties; score: number }[] = [];
  for (const u of units) {
    const n = fold(u.name);
    const own = startsOrWord(n, q);
    const former = u.former ? startsOrWord(fold(u.former), q) : -1;
    const score =
      own >= 0
        ? own
        : former === 0
          ? 1.5
          : n.includes(q)
            ? 2
            : former === 1
              ? 2.2
              : (u.communes ?? []).some((c) => fold(c).startsWith(q))
                ? 2.5
                : fold(`${u.adm1_name ?? ""} ${u.adm2_name ?? ""}`).includes(q)
                  ? 3
                  : -1;
    if (score >= 0) scored.push({ u, score });
  }
  scored.sort((a, b) => a.score - b.score || a.u.name.localeCompare(b.u.name, "fr"));
  return scored.slice(0, max).map((x) => x.u);
}

export default function UnitSearch({ units, level, onSelect, label, extra, extraLabel }: UnitSearchProps) {
  const t = useT("atlas");
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);

  const results = useMemo(() => {
    const own = searchUnits(units, query);
    if (!extra?.length || own.length >= MAX) return own;
    return [...own, ...searchUnits(extra, query, MAX - own.length)];
  }, [units, extra, query]);
  const extraSet = useMemo(() => new Set((extra ?? []).map((u) => u.pcode)), [extra]);
  const expanded = open && query.trim().length > 0;
  const optId = (i: number) => `${id}-opt-${i}`;

  const choose = (u: UnitProperties) => {
    onSelect(u.pcode);
    setQuery(u.name);
    setOpen(false);
    setActive(-1);
  };

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setOpen(true);
      setActive((a) => (results.length ? (a + 1) % results.length : -1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setOpen(true);
      setActive((a) => (results.length ? (a <= 0 ? results.length - 1 : a - 1) : -1));
    } else if (e.key === "Enter") {
      const u = results[active] ?? (results.length === 1 ? results[0] : undefined);
      if (expanded && u) {
        e.preventDefault();
        choose(u);
      }
    } else if (e.key === "Escape") {
      // First Escape closes the list, the second clears the field; the atlas never sees them.
      if (expanded) {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        setActive(-1);
      } else if (query) {
        e.preventDefault();
        e.stopPropagation();
        setQuery("");
      }
    }
  };

  const levelWord = t(`niveaux.${level}`).toLowerCase();
  const optionName = (u: UnitProperties) => {
    if (extraSet.has(u.pcode) && extraLabel) return extraLabel(u.name);
    const via = matchVia(u, query);
    if (!via) return u.name;
    return t(via.kind === "former" ? "recherche.ex" : "recherche.commune", { nom: u.name, autre: via.text });
  };

  return (
    <div className={s.search}>
      <label className={s.label} htmlFor={`${id}-input`}>
        {label ?? t("recherche.label")}
      </label>
      <div className={s.box}>
        <input
          ref={inputRef}
          id={`${id}-input`}
          className={s.input}
          type="text"
          role="combobox"
          autoComplete="off"
          spellCheck={false}
          aria-autocomplete="list"
          aria-expanded={expanded}
          aria-controls={`${id}-list`}
          aria-activedescendant={expanded && active >= 0 ? optId(active) : undefined}
          aria-describedby={`${id}-hint`}
          placeholder={t("recherche.placeholder", { n: units.length, niveau: levelWord })}
          value={query}
          disabled={units.length === 0}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
            setActive(-1);
          }}
          onFocus={() => query && setOpen(true)}
          onBlur={() => window.setTimeout(() => setOpen(false), 120)}
          onKeyDown={onKey}
        />
        {query && (
          <button
            type="button"
            className={s.clear}
            aria-label={t("recherche.effacer")}
            onClick={() => {
              setQuery("");
              setActive(-1);
              inputRef.current?.focus();
            }}
          >
            <span aria-hidden="true">×</span>
          </button>
        )}
      </div>
      <p id={`${id}-hint`} className="visually-hidden">
        {t("recherche.aide")}
      </p>
      <ul id={`${id}-list`} role="listbox" aria-label={t("recherche.resultats")} className={s.list} hidden={!expanded}>
        {results.map((u, i) => (
          <li
            key={u.pcode}
            id={optId(i)}
            role="option"
            aria-selected={i === active}
            className={`${s.option} ${i === active ? s.active : ""}`}
            // mousedown: choose before the input's blur closes the list
            onMouseDown={(e) => {
              e.preventDefault();
              choose(u);
            }}
            onMouseEnter={() => setActive(i)}
          >
            <span className={s.name}>{optionName(u)}</span>
            {u.adm1_name && level !== "region" && level !== "region13" && !extraSet.has(u.pcode) ? (
              <span className={s.parent}>{u.adm1_name}</span>
            ) : null}
          </li>
        ))}
        {expanded && results.length === 0 && (
          <li role="option" aria-selected={false} aria-disabled="true" className={s.none}>
            {t("recherche.aucun")}
          </li>
        )}
      </ul>
      <p className="visually-hidden" role="status" aria-live="polite">
        {expanded ? t("recherche.n_resultats", { count: results.length }) : ""}
      </p>
    </div>
  );
}
