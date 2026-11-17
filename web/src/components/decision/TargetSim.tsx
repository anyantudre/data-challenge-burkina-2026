"use client";
// Targeting simulator with a fixed envelope of k provinces: top k by forecast rate against top k
// by expected dropouts (lib/volume.ts), the share of expected dropouts each rule covers, and the
// provinces both rules keep. An arbitration aid, never an automatic allocation. The map shows
// either list through mapBus highlight.
import { useMemo, useState, type CSSProperties } from "react";
import { numberFormat, schoolYear } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { mapBus, useMapState, type MapBus } from "@/lib/mapBus";
import { fmtRate, useModelInfo, useProvinceTable } from "@/lib/useProvinceTable";
import { expectedDropouts, targetSim } from "@/lib/volume";
import { Icon } from "@/components/shell/icons";
import { buttonClass } from "@/components/ui/Button";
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

  // The map changes only on the reader's click (buttons under the lists), never on opening.

  // Share of the expected dropouts a rule covers: the words, then a bar that grows to it.
  const share = (x: number, kind: "rate" | "volume") => (
    <div className={s.share}>
      <p>{t("sim.part_couverte", { part: pct(x) })}</p>
      <span className={s.shareBar} aria-hidden="true">
        <i className={kind === "rate" ? s.shareRate : s.shareVolume} style={{ "--s": Math.max(0, Math.min(1, x)) } as CSSProperties} />
      </span>
    </div>
  );

  const list = (ps: string[], key: "taux" | "volume") => (
    <ol className={s.ranked}>
      {ps.map((p) => {
        const r = byP.get(p);
        const both = sim.both.includes(p);
        return (
          <li
            key={p}
            className={both ? s.inBoth : undefined}
            data-hover={state.hover === p}
            onMouseEnter={() => bus.setHover(p)}
            onMouseLeave={() => bus.setHover(null)}
          >
            <span className={s.simName}>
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
                  <span
                    className="badge-estime"
                    title={
                      r.effectifAncien !== undefined
                        ? t("sim.base_ancienne", { annee: schoolYear(r.effectifAncien) })
                        : t("sim.base_estimee")
                    }
                  >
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
            </span>
            {both && (
              <span className={s.bothTag}>
                <span className="visually-hidden">, </span>
                {t("sim.commun_marque")}
              </span>
            )}
            <span className={s.simValue}>{r ? (key === "taux" ? fmtRate(r.taux) : nf0.format(r.volume)) : ""}</span>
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
      <p className={s.verify}>
        <Icon name="methode.limites" size="sm" className={s.verifyIcon} />
        <span>{t("sim.avertissement")}</span>
      </p>
      <AllPupilsNote />
      {table.status === "loading" && <p className={s.muted}>{tc("etat.chargement")}</p>}
      {table.status === "error" && <p className={s.notice}>{tc("etat.erreur")}</p>}

      {data && rows.length > 0 && (
        <>
          <p className={`${s.lead} ${s.small}`}>{t("sim.intro", { k: kk })}</p>
          <div className={s.section}>
            <label className={s.sliderLabel} htmlFor="sim-k">
              <span>{t("sim.k")}</span>
              <b>{kk}</b>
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
              {list(sim.byRate, "taux")}
              {share(sim.shareRate, "rate")}
            </div>
            <div className={s.section}>
              <h3 className={s.sectionTitle}>{t("sim.par_volume", { k: kk })}</h3>
              {list(sim.byVolume, "volume")}
              {share(sim.shareVolume, "volume")}
            </div>
          </div>

          <p className={s.small}>
            <span className={s.bothTag}>{t("sim.commun_marque")}</span> {t("sim.commun", { count: sim.both.length })}
          </p>
          {estimated.length > 0 && (
            <p className={`${s.small} ${s.muted}`}>
              <span className="badge-estime">{t("badge.volume_approche")}</span>{" "}
              {t("sim.note_base", { count: estimated.length, ratio: nf2.format(estimated[0].ratio ?? 0) })}
            </p>
          )}

          <div className={s.actions}>
            <button type="button" className={buttonClass({ size: "sm" })} onClick={() => show(sim.byRate, t("sim.label_taux", { k: kk }))}>
              {t("sim.voir_taux")}
            </button>
            <button type="button" className={buttonClass({ size: "sm" })} onClick={() => show(sim.byVolume, t("sim.label_volume", { k: kk }))}>
              {t("sim.voir_volume")}
            </button>
            <button type="button" className={buttonClass({ size: "sm" })} onClick={() => show(union, t("sim.label_commun", { k: kk }))}>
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
