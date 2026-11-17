"use client";
// Command bar (Ctrl+K or /): one field that finds a unit (same search as UnitSearch: accents and
// case ignored, names before 2025, communes) or a command (views, years, decision tools, pages,
// interface). A modal dialog: arrows move, Enter runs, Escape closes and gives the focus back.
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { fold, matchVia, searchUnits } from "@/components/UnitSearch";
import { useT } from "@/lib/i18n";
import type { Level, UnitProperties } from "@/lib/types";
import { Icon, type ShellIcon } from "./icons";
import s from "./shell.module.css";

export type CommandGroup = "vue" | "annees" | "decider" | "aller" | "interface";

export interface ShellCommand {
  id: string;
  group: CommandGroup;
  label: string;
  icon: ShellIcon;
  /** Short text at the end of the line (keys or a precision). */
  hint?: string;
  keys?: string[];
  /** Offered only once something is typed (the years: the list stays short when empty). */
  onQueryOnly?: boolean;
  run: () => void;
}

/** Units the command bar can open (the atlas page gives them). */
export interface CommandUnits {
  units: UnitProperties[];
  level: Level;
  onSelect: (pcode: string) => void;
  /** Units of another level offered after (the 13 former regions), named by `extraLabel`. */
  extra?: UnitProperties[];
  extraLabel?: (name: string) => string;
}

interface Item {
  id: string;
  group: CommandGroup | "unites";
  label: string;
  icon: ShellIcon;
  hint?: string;
  keys?: string[];
  run: () => void;
}

const ORDER: Item["group"][] = ["unites", "vue", "annees", "decider", "aller", "interface"];
const MAX_UNITS = 8;
const MAX_ITEMS = 40;

export interface CommandPaletteProps {
  commands: ShellCommand[];
  units?: CommandUnits | null;
  onClose: () => void;
}

export default function CommandPalette({ commands, units, onClose }: CommandPaletteProps) {
  const t = useT("shell");
  const ta = useT("atlas");
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const items = useMemo<Item[]>(() => {
    const q = fold(query);
    const out: Item[] = [];
    if (q && units) {
      const own = searchUnits(units.units, query, MAX_UNITS);
      const extraSet = new Set((units.extra ?? []).map((u) => u.pcode));
      const more = units.extra?.length && own.length < MAX_UNITS ? searchUnits(units.extra, query, MAX_UNITS - own.length) : [];
      for (const u of [...own, ...more]) {
        const via = extraSet.has(u.pcode) ? null : matchVia(u, query);
        out.push({
          id: `u-${u.pcode}`,
          group: "unites",
          label: extraSet.has(u.pcode) && units.extraLabel ? units.extraLabel(u.name) : via
            ? ta(via.kind === "former" ? "recherche.ex" : "recherche.commune", { nom: u.name, autre: via.text })
            : u.name,
          icon: "unite",
          hint: !extraSet.has(u.pcode) && units.level !== "region" && units.level !== "region13" ? (u.adm1_name ?? undefined) : undefined,
          run: () => units.onSelect(u.pcode),
        });
      }
    }
    for (const c of commands) {
      if (q ? !fold(`${c.label} ${c.hint ?? ""}`).includes(q) : c.onQueryOnly) continue;
      out.push(c);
    }
    return out.sort((a, b) => ORDER.indexOf(a.group) - ORDER.indexOf(b.group)).slice(0, MAX_ITEMS);
  }, [query, commands, units, ta]);

  const current = Math.min(active, Math.max(0, items.length - 1));
  const optId = (i: number) => `${id}-opt-${i}`;

  useEffect(() => {
    listRef.current?.querySelector(`#${optId(current)}`)?.scrollIntoView({ block: "nearest" });
    // optId depends on id only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current]);

  const run = (it: Item | undefined) => {
    if (!it) return;
    onClose();
    it.run();
  };

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") setActive(items.length ? (current + 1) % items.length : 0);
    else if (e.key === "ArrowUp") setActive(items.length ? (current - 1 + items.length) % items.length : 0);
    else if (e.key === "Home" && !query) setActive(0);
    else if (e.key === "End" && !query) setActive(Math.max(0, items.length - 1));
    else if (e.key === "Enter") run(items[current]);
    else if (e.key === "Escape") onClose();
    // The field is the only stop of the dialog: Tab stays in it.
    else if (e.key !== "Tab") return;
    e.preventDefault();
    e.stopPropagation();
  };

  let lastGroup: Item["group"] | null = null;
  return (
    <div
      className={s.paletteBack}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className={s.palette} role="dialog" aria-modal="true" aria-label={t("commande.titre")}>
        <div className={s.paletteIn}>
          <Icon name="search" />
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            autoComplete="off"
            spellCheck={false}
            aria-expanded="true"
            aria-controls={`${id}-list`}
            aria-autocomplete="list"
            aria-activedescendant={items.length ? optId(current) : undefined}
            aria-label={t("commande.champ")}
            placeholder={t("commande.champ")}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            onKeyDown={onKey}
          />
          <kbd>{t("touche.echap")}</kbd>
        </div>
        <ul ref={listRef} id={`${id}-list`} role="listbox" aria-label={t("commande.resultats_titre")} className={s.paletteList}>
          {items.map((it, i) => {
            const head = it.group !== lastGroup ? it.group : null;
            lastGroup = it.group;
            return [
              head ? (
                <li key={`g-${head}`} role="presentation" className={s.paletteGroup}>
                  {t(`commande.groupe.${head}`)}
                </li>
              ) : null,
              <li
                key={it.id}
                id={optId(i)}
                role="option"
                aria-selected={i === current}
                className={s.paletteOption}
                onMouseMove={() => i !== current && setActive(i)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => run(it)}
              >
                <Icon name={it.icon} />
                <span className={s.paletteLabel}>{it.label}</span>
                {it.hint || it.keys?.length ? (
                  <span className={s.paletteHint}>
                    {it.hint}
                    {it.keys?.map((k) => (
                      <kbd key={k}>{k}</kbd>
                    ))}
                  </span>
                ) : null}
              </li>,
            ];
          })}
          {items.length === 0 ? (
            <li role="presentation" className={s.paletteEmpty}>
              {t("commande.aucun")}
            </li>
          ) : null}
        </ul>
        <div className={s.paletteFoot} aria-hidden="true">
          <span>
            <kbd>↑</kbd>
            <kbd>↓</kbd> {t("commande.pied.choisir")}
          </span>
          <span>
            <kbd>{t("touche.entree")}</kbd> {t("commande.pied.lancer")}
          </span>
          <span>
            <kbd>Ctrl</kbd>
            <kbd>K</kbd> {t("commande.ou")} <kbd>/</kbd> {t("commande.pied.ouvrir")}
          </span>
        </div>
        <p className="visually-hidden" role="status" aria-live="polite">
          {query ? t("commande.resultats", { count: items.length }) : ""}
        </p>
      </div>
    </div>
  );
}
