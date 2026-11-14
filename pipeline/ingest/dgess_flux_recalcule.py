"""Signed promotion, repetition and dropout rates rebuilt from enrolment and repeaters.

UNESCO reconstructed-cohort method, for grade g and the transition t -> t+1:
    promotion_g   = (E[g+1, t+1] - R[g+1, t+1]) / E[g, t]
    redoublement_g = R[g, t+1] / E[g, t]
    abandon_g     = 100 - promotion_g - redoublement_g    (in %, not clipped: can be negative)
E = pupils, R = repeaters, from `dgess_effectifs.parquet` (province level).
CM2 has a repetition rate only (pupils leave the cycle through the CEP).

Convention (checked in `compare_published`): the rates printed in the yearbook of school
year N describe the transition N-1 -> N. So a recomputed rate for t -> t+1 is stored with
`annee = t + 1`, and joins the published `dgess_flux_pdf` rows on the same `annee`.
`annee_depart` keeps t. `ratio_effectif` = total pupils of the province in t+1 / in t; far
from 1 it signals schools closing or reopening (insecurity), where a signed rate built from
aggregates is not a cohort flow (e.g. Banwa 2022/23: 295 pupils, then 12 855).
"""

from __future__ import annotations

import numpy as np
import pandas as pd

from pipeline.common.bronze import SILVER
from pipeline.ingest.dgess_flux import GRADES

OUT = SILVER / "dgess_flux_recalcule.parquet"


def recompute(eff: pd.DataFrame, level: str = "province") -> pd.DataFrame:
    e = eff[(eff.level == level) & eff.classe.isin(GRADES)]
    e = e.set_index(["pcode_old", "annee", "sexe", "classe"])[["eleves", "redoublants"]].astype(float)
    wide = e.unstack("classe")  # columns (measure, classe)
    rows = []
    for (pc, t, s), cur in wide.iterrows():
        nxt_key = (pc, t + 1, s)
        if nxt_key not in wide.index:
            continue
        nxt = wide.loc[nxt_key]
        for gi, g in enumerate(GRADES):
            E = cur[("eleves", g)]
            if not E or np.isnan(E):
                continue
            rep = nxt[("redoublants", g)] / E * 100
            if gi < 5:
                g1 = GRADES[gi + 1]
                prom = (nxt[("eleves", g1)] - nxt[("redoublants", g1)]) / E * 100
                ab = 100 - prom - rep
            else:
                prom = ab = np.nan
            rows.append({"pcode_old": pc, "annee": t + 1, "annee_depart": t, "classe": g, "sexe": s,
                         "taux_promotion_recalc": prom, "taux_redoublement_recalc": rep, "taux_abandon_recalc": ab})
    out = pd.DataFrame(rows)
    # province enrolment ratio t+1 / t (all grades, both sexes): flags schools closing or reopening
    tot = eff[(eff.level == level) & (eff.classe == "ENSEMBLE") & (eff.sexe == "T")]
    tot = tot.set_index(["pcode_old", "annee"]).eleves.astype(float)
    if len(out):
        a = tot.reindex(list(zip(out.pcode_old, out.annee))).to_numpy()
        b = tot.reindex(list(zip(out.pcode_old, out.annee_depart))).to_numpy()
        out["ratio_effectif"] = a / b
    return out


def compare_published(eff: pd.DataFrame, pub: pd.DataFrame) -> dict:
    """Share of published rates matched (|diff| <= 0.1 pt) by each candidate convention."""
    rec = recompute(eff)
    out = {}
    pub = pub[pub.level == "province"]
    for lag, name in ((0, "N-1->N"), (1, "N->N+1")):
        r = rec.assign(annee=rec.annee - lag)  # lag 1: transition N -> N+1 labelled N
        m = pub.merge(r, on=["pcode_old", "annee", "classe", "sexe"])
        res = {}
        for col, p in (("taux_redoublement_recalc", "taux_redoublement"), ("taux_promotion_recalc", "taux_promotion"),
                       ("taux_abandon_recalc", "taux_abandon")):
            d = (m[col] - m[p]).abs().dropna()
            res[p] = {"n": int(len(d)), "share_le_0_1": round(float((d <= 0.1).mean()), 4),
                      "median_abs_diff": round(float(d.median()), 3)}
        un = m[(m.taux_abandon > 0)]  # published dropout not clipped to 0
        d = (un.taux_abandon_recalc - un.taux_abandon).abs().dropna()
        res["taux_abandon_non_ecrete"] = {"n": int(len(d)), "share_le_0_1": round(float((d <= 0.1).mean()), 4),
                                          "median_abs_diff": round(float(d.median()), 3)}
        out[name] = res
    return out


def run() -> dict:
    eff = pd.read_parquet(SILVER / "dgess_effectifs.parquet")
    rec = recompute(eff)
    rec = rec.sort_values(["pcode_old", "annee", "classe", "sexe"]).reset_index(drop=True)
    rec.to_parquet(OUT, index=False)
    res = {"rows": len(rec), "years": rec.groupby("annee").pcode_old.nunique().to_dict(),
           "ratio_outside_0_8_1_25": round(float(((rec.ratio_effectif < 0.8) | (rec.ratio_effectif > 1.25)).mean()), 4),
           "negative_dropout_share": round(float((rec.taux_abandon_recalc < 0).mean()), 4)}
    pub_path = SILVER / "dgess_flux_pdf.parquet"
    if pub_path.exists():
        res["convention"] = compare_published(eff, pd.read_parquet(pub_path))
    return res


if __name__ == "__main__":
    import json

    print(json.dumps(run(), indent=1))
