"use client";
// Index of the printable fiches: 47 provinces grouped by region, then the 17 regions, with an
// accent-insensitive search. In Mooré, a speaker link beside each name opens the unit in the atlas,
// where its audio summary plays; one sentence above the list carries the mentions.
import Honest from "@/components/Honest";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Icon } from "@/components/shell/icons";
import { api, ApiError } from "@/lib/api";
import { useLang, useT } from "@/lib/i18n";
import m from "./fiches.module.css";

interface Unit {
  pcode: string;
  name: string;
  regionPcode?: string;
  regionName?: string;
}

/** Lower case, no accents, no apostrophes: "Kénédougou" and "kenedougou" match. */
export function fold(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[''`’-]/g, " ")
    .toLowerCase()
    .trim();
}

const byName = (a: Unit, b: Unit) => a.name.localeCompare(b.name, "fr");

/** Runs `fn` on every item with at most `n` calls in flight. */
async function pool<T>(items: T[], n: number, fn: (x: T) => Promise<void>) {
  let i = 0;
  const worker = async () => {
    while (i < items.length) await fn(items[i++]);
  };
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, worker));
}

export default function FichesIndex() {
  const t = useT("shell");
  const tc = useT("common");
  const { lang } = useLang();
  const [provinces, setProvinces] = useState<Unit[] | null>(null);
  const [regions, setRegions] = useState<Unit[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [audio, setAudio] = useState<Set<string>>(new Set());
  const [q, setQ] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const ctrl = new AbortController();
    setError(null);
    Promise.all([api.geo("province", ctrl.signal), api.geo("region", ctrl.signal)])
      .then(([p, r]) => {
        setProvinces(
          p.data.features
            .map((f) => ({
              pcode: f.properties.pcode,
              name: f.properties.name,
              regionPcode: f.properties.adm1_pcode,
              regionName: f.properties.adm1_name,
            }))
            .sort(byName),
        );
        setRegions(r.data.features.map((f) => ({ pcode: f.properties.pcode, name: f.properties.name })).sort(byName));
      })
      .catch((err) => {
        if (ctrl.signal.aborted) return;
        setError(err instanceof ApiError ? err.message : String(err));
      });
    return () => ctrl.abort();
  }, [attempt]);

  // Audio summaries: in Mooré one HEAD request per unit (a speaker link each), a few at a time,
  // after the list is drawn; in French a single request decides whether to mention them.
  useEffect(() => {
    if (!provinces || !regions) return;
    const ctrl = new AbortController();
    const found = new Set<string>();
    const units = [...provinces, ...regions].map((u) => u.pcode);
    const all = lang === "mos" ? units : units.slice(0, 1);
    void pool(all, 6, async (pcode) => {
      if (ctrl.signal.aborted) return;
      if (await api.hasAudio(pcode, ctrl.signal)) found.add(pcode);
    }).then(() => {
      if (!ctrl.signal.aborted) setAudio(new Set(found));
    });
    return () => ctrl.abort();
  }, [provinces, regions, lang]);

  const needle = fold(q);
  const match = (u: Unit) => !needle || fold(u.name).includes(needle) || fold(u.regionName ?? "").includes(needle);

  const groups = useMemo(() => {
    if (!provinces) return [];
    const map = new Map<string, { pcode: string; name: string; units: Unit[] }>();
    for (const u of provinces) {
      const key = u.regionPcode ?? "";
      if (!map.has(key)) map.set(key, { pcode: key, name: u.regionName ?? "", units: [] });
      map.get(key)!.units.push(u);
    }
    return [...map.values()].sort((a, b) => a.name.localeCompare(b.name, "fr"));
  }, [provinces]);

  const shownGroups = groups.map((g) => ({ ...g, units: g.units.filter(match) })).filter((g) => g.units.length);
  const shownRegions = (regions ?? []).filter(match);
  const count = shownGroups.reduce((n, g) => n + g.units.length, 0) + shownRegions.length;
  const loading = !error && (!provinces || !regions);

  // The language follows every link (the fiche stays in French, its back link and the atlas do not).
  const langQs = lang === "fr" ? "" : `?lang=${lang}`;
  const item = (u: Unit, level: "province" | "region") => {
    // In Mooré, a speaker link beside the name opens the unit in the atlas, where the player is.
    const audioHref =
      lang === "mos" && audio.has(u.pcode)
        ? `/?${new URLSearchParams({ lang, unit: u.pcode, onglet: "unite", ...(level === "region" ? { level } : {}) }).toString()}#resume-audio`
        : null;
    return (
      <li key={u.pcode} className={m.row}>
        <Link className={m.link} href={`/fiche/${encodeURIComponent(u.pcode)}${langQs}`}>
          <span className={m.name}>{u.name}</span>
          <Icon name="chevron" size={16} className={m.go} />
        </Link>
        {audioHref ? (
          <Link className={m.audio} href={audioHref} aria-label={t("fiches.audio_lien", { nom: u.name })} {...t.attrs("fiches.audio_lien", { nom: u.name })}>
            <Icon name="audio" size={20} />
          </Link>
        ) : null}
      </li>
    );
  };

  return (
    <div className={m.page}>
      <header className={m.head}>
        <h1 {...t.attrs("fiches.titre")}>{t("fiches.titre")}</h1>
        <p className={m.lead}>{t("fiches.intro")}</p>
        <Link className={m.liste} href={`/rapport${langQs}`}>
          <Icon name="fiches" size={22} className={m.listeIcon} />
          <span className={m.listeText}>
            <span className={m.listeTitle} {...t.attrs("fiches.liste_lien")}>
              {t("fiches.liste_lien")}
            </span>
            <span className={m.listeHelp} {...t.attrs("fiches.liste_aide")}>
              {t("fiches.liste_aide")}
            </span>
          </span>
          <Icon name="chevron" size={16} className={m.go} />
        </Link>
        {audio.size ? (
          <p className={m.note}>
            <Icon name="audio" size={18} className={m.noteIcon} />
            <span>
              <b {...t.attrs("fiches.audio")}>{t("fiches.audio")}</b>
              {"\u00a0: "}
              <span {...t.attrs(lang === "mos" ? "fiches.audio_ouvre" : "fiches.audio_atlas")}>
                {t(lang === "mos" ? "fiches.audio_ouvre" : "fiches.audio_atlas")}
              </span>{" "}
              <span className="badge-mt">
                <Honest ns="common" k="voix" />
              </span>{" "}
              <span className="badge-mt">
                <Honest ns="common" k="mt" />
              </span>
            </span>
          </p>
        ) : null}
        <div className={m.search}>
          <label htmlFor="fiches-q" className={m.searchLabel}>
            {t("fiches.recherche")}
          </label>
          <div className={m.searchBox}>
            <Icon name="search" size={18} className={m.searchIcon} />
            <input
              id="fiches-q"
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              aria-describedby="fiches-q-aide fiches-count"
              autoComplete="off"
              spellCheck={false}
            />
          </div>
          <p id="fiches-q-aide" className={m.hint}>
            {t("fiches.recherche_aide")}
          </p>
        </div>
        <p id="fiches-count" className={m.count} role="status" aria-live="polite">
          {loading ? tc("etat.chargement") : error ? "" : t("fiches.resultats", { count })}
        </p>
      </header>

      {error ? (
        <div className={m.error} role="alert">
          <p>{tc("etat.erreur")}</p>
          <button type="button" className={m.retry} onClick={() => setAttempt((a) => a + 1)}>
            {tc("action.reessayer")}
          </button>
        </div>
      ) : null}

      {!loading && !error && count === 0 ? <p className={m.empty}>{t("fiches.aucune", { q })}</p> : null}

      <section
        id="provinces"
        aria-labelledby="h-provinces"
        className={m.block}
        hidden={!loading && !error && !shownGroups.length}
      >
        <h2 id="h-provinces">{t("fiches.provinces")}</h2>
        {loading ? <p className={m.skeleton} aria-hidden="true" /> : null}
        <div className={m.groups}>
          {shownGroups.map((g) => (
            <section key={g.pcode} className={m.group} aria-labelledby={`g-${g.pcode}`}>
              <h3 id={`g-${g.pcode}`}>{t("fiches.region_de", { nom: g.name })}</h3>
              <ul className={m.list}>{g.units.map((u) => item(u, "province"))}</ul>
            </section>
          ))}
        </div>
      </section>

      <section
        id="regions"
        aria-labelledby="h-regions"
        className={m.block}
        hidden={!loading && !error && !shownRegions.length}
      >
        <h2 id="h-regions">{t("fiches.regions")}</h2>
        <ul className={`${m.list} ${m.cols}`}>{shownRegions.map((u) => item(u, "region"))}</ul>
      </section>
    </div>
  );
}
