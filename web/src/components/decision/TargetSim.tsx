"use client";
// Targeting simulator with a fixed envelope of k provinces: top k by forecast rate against top k
// by expected dropouts (lib/volume.ts), the share of expected dropouts each rule covers, and the
// provinces both rules keep. An arbitration aid, never an automatic allocation. The map shows
// either list through mapBus highlight.
import { useEffect, useMemo, useRef, useState } from "react";
import { numberFormat, schoolYear } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { mapBus, useMapState, type MapBus } from "@/lib/mapBus";
import { fmtRate, useModelInfo, useProvinceTable } from "@/lib/useProvinceTable";
import { expectedDropouts, targetSim } from "@/lib/volume";
import AllPupilsNote from "./AllPupilsNote";
import s from "./decision.module.css";

const nfPct = numberFormat({ minimumFractionDigits: 1, maximumFractionDigits: 1 });
const nf0 = numberFormat({ maximumFractionDigits: 0 });
const nf2 = numberFormat({ minimumFractionDigits: 2, maximumFractionDigits: 2 });
const DEFAULT_K = 10;

export interface TargetSimProps {
  bus?: MapBus;
  hideTitle?: boolean;
}

export default function TargetSim({ bus = mapBus, hideTitle }: TargetSimProps) {
  const t = useT("decision");
  const tc = useT("common");
  const state = useMapState(bus);
  const table = useProvinceTable();
  const model = useModelInfo();
  const data = table.status === "ready" ? table.data : null;
  const rows = useMemo(() => (data ? expectedDropouts(data.table, data.forecastYear, data.pcodes) : []), [data]);
  const [k, setK] = useState(DEFAULT_K);
  const kk = Math.min(k, rows.length || DEFAULT_K);
  const sim = useMemo(() => targetSim(rows, kk), [rows, kk]);
  const byP = useMemo(() => new Map(rows.map((r) => [r.pcode, r])), [rows]);
  const name = (p: string) => data?.byPcode[p]?.name ?? p;

  const show = (pcodes: string[], label: string) => {
    if (pcodes.length) bus.apply({ type: "highlight", pcodes, mode: "replace", label });
  };
  const union = useMemo(() => [...new Set([...sim.byRate, ...sim.byVolume])], [sim]);
  const pct = (x: number) => `${nfPct.format(x * 100)}\u00a0%`;
  const estimated = rows.filter((r) => r.estime);
  const byInstable = (p: string) => !!(data && data.table[p]?.abandon_primaire?.[String(data.forecastYear)]?.instable);

  // The map shows the provinces kept by either rule while the simulator is open.
  const shown = useRef("");
  useEffect(() => {
    const key = `${kk}:${union.join(",")}`;
    if (!union.length || shown.current === key) return;
    shown.current = key;
    bus.apply({ type: "highlight", pcodes: union, mode: "replace", label: t("sim.label_commun", { k: kk }) });
  }, [kk, union, bus, t]);

  const list = (ps: string[], key: "taux" | "volume") => (
    <ol className={s.ranked}>
      {ps.map((p) => {
        const r = byP.get(p);
        const both = sim.both.includes(p);
        return (
          <li
            key={p}
            className={both ? s.inBoth : undefined}
            onMouseEnter={() => bus.setHover(p)}
            onMouseLeave={() => bus.setHover(null)}
            style={state.hover === p ? { background: "var(--tint-accent)" } : undefined}
          >
            <span className={both ? s.mark : s.markEmpty} aria-hidden="true" />
            <span style={{ flex: 1, minWidth: 0 }}>
              {name(p)}
              {r?.tauxEstime ? (
                <>
                  {" "}
                  <span className="badge-estime" title={tc("mention.estimee_detail")}>
                    {tc("mention.estimee")}
                  </span>
                </>
              ) : null}
              {r?.estime ? (
                <>
                  {" "}
                  <span className="badge-estime" title={t("sim.base_estimee")}>
                    {t("badge.volume_approche")}
                  </span>
                </>
              ) : null}
              {byInstable(p) ? (
                <>
                  {" "}
                  <span className="badge-instable">{tc("mention.instable")}</span>
                </>
              ) : null}
              {both && <span className="visually-hidden">, {t("sim.commun_marque")}</span>}
            </span>
            <span className={s.muted}>{r ? (key === "taux" ? fmtRate(r.taux) : nf0.format(r.volume)) : ""}</span>
          </li>
        );
      })}
    </ol>
  );

  return (
    <section className={s.panel} aria-label={hideTitle ? t("sim.titre") : undefined} aria-labelledby={hideTitle ? undefined : "sim-title"}>
      {!hideTitle && (
        <h2 id="sim-title" className={s.title}>
          {t("sim.titre")}
        </h2>
      )}
      <p className={s.verify}>{t("sim.avertissement")}</p>
      <AllPupilsNote />
      {table.status === "loading" && <p className={s.muted}>{tc("etat.chargement")}</p>}
      {table.status === "error" && <p className={s.notice}>{tc("etat.erreur")}</p>}

      {data && rows.length > 0 && (
        <>
          <p className={`${s.lead} ${s.small}`}>{t("sim.intro", { k: kk })}</p>
          <div className={s.section}>
            <label className={s.field} htmlFor="sim-k">
              {t("sim.k")}&nbsp;: <strong>{kk}</strong>
            </label>
            <input
              id="sim-k"
              className={s.range}
              type="range"
              min={1}
              max={rows.length}
              step={1}
              value={kk}
              onChange={(e) => setK(Number(e.target.value))}
            />
          </div>

          <div className={s.columns} aria-live="polite">
            <div className={s.section}>
              <h3 className={s.sectionTitle}>{t("sim.par_taux", { k: kk })}</h3>
              <p className={s.share}>{t("sim.part", { part: pct(sim.shareRate) })}</p>
              {list(sim.byRate, "taux")}
            </div>
            <div className={s.section}>
              <h3 className={s.sectionTitle}>{t("sim.par_volume", { k: kk })}</h3>
              <p className={s.share}>{t("sim.part", { part: pct(sim.shareVolume) })}</p>
              {list(sim.byVolume, "volume")}
            </div>
          </div>

          <p className={s.small}>
            <span className={s.mark} style={{ display: "inline-block", marginRight: 6 }} aria-hidden="true" />
            {t("sim.commun", { count: sim.both.length })}
          </p>
          {estimated.length > 0 && (
            <p className={`${s.small} ${s.muted}`}>
              <span className="badge-estime">{t("badge.volume_approche")}</span>{" "}
              {t("sim.note_base", { count: estimated.length, ratio: nf2.format(estimated[0].ratio ?? 0) })}
            </p>
          )}

          <div className={s.actions}>
            <button type="button" className={s.button} onClick={() => show(sim.byRate, t("sim.label_taux", { k: kk }))}>
              {t("sim.voir_taux")}
            </button>
            <button type="button" className={s.button} onClick={() => show(sim.byVolume, t("sim.label_volume", { k: kk }))}>
              {t("sim.voir_volume")}
            </button>
            <button type="button" className={s.buttonQuiet} onClick={() => show(union, t("sim.label_commun", { k: kk }))}>
              {t("sim.voir_commun")}
            </button>
          </div>

          {model?.rappelTop10 != null && model.anneeTest != null && (
            <p className={`${s.small} ${s.muted}`}>
              {t("sim.rappel", { annee: schoolYear(model.anneeTest), n: Math.round(model.rappelTop10 * 10) })}
            </p>
          )}
        </>
      )}
    </section>
  );
}
