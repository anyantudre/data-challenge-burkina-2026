"""Province fiches in French, written from fixed sentence templates filled with warehouse numbers.

No free text generation: every number comes from the warehouse, every sentence from a template
below, so the text can be checked and translated once. Output: data/gold/audio/<pcode>.json with
`text_fr` (and later `text_mos`, `file` once translated and voiced), one file per 2025 province.
"""

from __future__ import annotations

import json

import duckdb

from pipeline.common.bronze import DATA, GOLD

OUT = GOLD / "audio"


def _pct(v: float | None) -> str:
    return "non publié" if v is None else f"{v:.1f}".replace(".", ",") + " %"


def _year(t: int) -> str:
    return f"{t}-{t + 1}"


def fiche(r: dict) -> str:
    t = r["annee"]
    lines = [f"Province {r['nom']}, région {r['region']}."]
    lines.append(
        f"Pendant l'année scolaire {_year(t)}, {_pct(r['abandon_t'])} des élèves du primaire ont quitté l'école "
        f"avant la fin de l'année."
    )
    if r["abandon_f"] is not None and r["abandon_g"] is not None:
        lines.append(f"Chez les filles : {_pct(r['abandon_f'])}. Chez les garçons : {_pct(r['abandon_g'])}.")
    if r["abandon_prev"] is not None and r["abandon_t"] is not None:
        diff = r["abandon_t"] - r["abandon_prev"]
        if abs(diff) < 1:
            lines.append(f"C'est presque le même niveau que l'année précédente ({_pct(r['abandon_prev'])}).")
        elif diff > 0:
            lines.append(f"C'est plus que l'année précédente, où le taux était de {_pct(r['abandon_prev'])}.")
        else:
            lines.append(f"C'est moins que l'année précédente, où le taux était de {_pct(r['abandon_prev'])}.")
    if r["epm"] is not None:
        lines.append(f"Il y a en moyenne {round(r['epm'])} élèves par enseignant.")
    if r["fermees"]:
        lines.append(f"{int(r['fermees'])} écoles primaires étaient fermées pour raison de sécurité.")
    lines.append("Parents, enseignants et responsables locaux : chaque enfant gardé à l'école compte.")
    return " ".join(lines)


def run() -> dict:
    OUT.mkdir(parents=True, exist_ok=True)
    with duckdb.connect(str(DATA / "warehouse.duckdb"), read_only=True) as con:
        last = con.execute("select max(annee) from feat_province_annee where label_disponible").fetchone()[0]
        rows = con.execute(
            """
            with f as (select * from feat_province_annee where annee = ?)
            select b.province_pcode as pcode, u.name as nom, u.region_name as region, f.annee,
                   max(f.y_abandon) filter (where f.sexe = 'T') as abandon_t,
                   max(f.y_abandon) filter (where f.sexe = 'F') as abandon_f,
                   max(f.y_abandon) filter (where f.sexe = 'G') as abandon_g,
                   max(f.abandon_lag1) filter (where f.sexe = 'T') as abandon_prev,
                   max(f.eleves_par_maitre) as epm,
                   max(f.ecoles_fermees) as fermees
            from f
            join bridge_province_2025 b using (province_pcode_old)
            join dim_unit u on u.pcode = b.province_pcode and u.level = 'province'
            group by all
            """,
            [last],
        ).fetchall()
        cols = ["pcode", "nom", "region", "annee", "abandon_t", "abandon_f", "abandon_g", "abandon_prev", "epm", "fermees"]
    n = 0
    for row in rows:
        r = dict(zip(cols, row))
        path = OUT / f"{r['pcode']}.json"
        meta = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
        text = fiche(r)
        if meta.get("text_fr") != text:  # new French text: the translation and audio must be redone
            meta = {"lang": "mos", "text_fr": text}
        meta.update({"pcode": r["pcode"], "annee": r["annee"]})
        path.write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")
        n += 1
    return {"fiches": n, "annee": last}


if __name__ == "__main__":
    print(run())
