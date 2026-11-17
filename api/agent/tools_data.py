"""Read-only data tools of the assistant.

They read fct_indicator, dim_unit and dim_indicator through `_query` of api.main, and the model
summary (modele_evaluation.json); nothing else. Arguments are validated by the contract
(api/agent/schemas.py) before they get here; existence of pcodes, indicators and years is checked
here. Every output carries `sources`; every text field is one line of at most 120 characters,
control characters removed. Values flagged by `_note` give an `n.d.` delta, never a number.
"""

from __future__ import annotations

import re
import statistics
import unicodedata
from difflib import SequenceMatcher
from typing import Any

from api.agent import schemas as S

MAX_TEXT = S.LIMITS["label_chars"]
_CTRL = re.compile(r"[\x00-\x1f\x7f-\x9f\u200b-\u200f\u2028-\u202e\u2060-\u2064\ufeff]")
CLOSED_PREFIX = "ecoles_fermees"
MAIN_INDS = ["abandon_primaire", "taux_achevement_primaire", "redoublement_primaire",
             "tbs_primaire", "ecoles_fermees_primaire_province", "pdi_enfants", "pop_5_14"]
LEVEL_FR = {"region": "région", "province": "province", "commune": "commune",
            "region13": "ancienne région"}
# Units of a count: the value is a whole number (384 écoles, never 384,0); rates keep one decimal.
COUNT_UNITS = {"écoles", "élèves", "habitants", "personnes", "enfants"}
SRC_UNITS = "dim_unit"
SRC_MODEL = "modele_evaluation.json"


class ToolError(Exception):
    """Refused call: unknown unit or indicator, year not available. Message in French."""


def M():
    """api.main, imported at call time: api.main imports this package at its end."""
    from api import main

    return main


def clean(text: Any, limit: int = MAX_TEXT) -> str | None:
    """One line, control and invisible characters removed, cut to `limit` characters."""
    if text is None:
        return None
    s = _CTRL.sub(" ", str(text))
    s = re.sub(r"\s+", " ", s).strip()
    from pipeline.common.empreintes import contains_marker

    if contains_marker(s):
        return "[texte retiré]"
    return s[:limit]


def fold(text: str) -> str:
    """Lower case, accents removed, punctuation as spaces."""
    s = unicodedata.normalize("NFKD", text or "").encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", " ", s).strip()


def school_year(y: int | None) -> str | None:
    """2023 -> "2023/24", the way the interface writes a school year."""
    return None if y is None else f"{y}/{str(y + 1)[2:]}"


def r2(x: float | None) -> float | None:
    """Value as the interface shows it: one decimal, half up (api.main._round1), so that the
    assistant quotes 12,3 % where the map shows 12,3 % (12.25 would read 12,2 otherwise)."""
    return None if x is None else M()._round1(float(x))


def is_count(unit: Any) -> bool:
    return (clean(unit, 20) or "").strip().lower() in COUNT_UNITS


def as_count(x: float | None) -> int | None:
    """A count as the interface writes it: a whole number, half up."""
    if x is None:
        return None
    from decimal import ROUND_HALF_UP, Decimal

    return int(Decimal(str(float(x))).quantize(Decimal(1), rounding=ROUND_HALF_UP))


def counts_whole(items: list[dict], keys: tuple[str, ...] = ("valeur", "bas", "haut")) -> None:
    """Values of a count indicator as whole numbers, in place."""
    for it in items:
        for k in keys:
            if isinstance(it.get(k), (int, float)) and not isinstance(it.get(k), bool):
                it[k] = as_count(it[k])


def level_total(level: str, parent: str | None = None, all_units: dict[str, dict] | None = None) -> int:
    """Number of units of `level` (inside `parent` when given): the base of a coverage."""
    all_units = all_units or units()
    if parent:
        return len(children(unit_or_fail(parent, all_units), level, all_units))
    return sum(1 for u in all_units.values() if u["level"] == level)


def coverage_text(n: int, total: int, level: str) -> str | None:
    """« données disponibles pour 4 provinces sur 47 » when some units have no value, else None."""
    if total <= 0 or n >= total:
        return None
    name = LEVEL_FR.get(level, level)
    return f"données disponibles pour {n} {name}{'s' if n > 1 else ''} sur {total}"


def src_ind(ind: str) -> str:
    return f"fct_indicator:{ind}"


# --------------------------------------------------------------------------- lookups


def units() -> dict[str, dict]:
    rows = M()._query("select * from dim_unit")
    return {r["pcode"]: r for r in rows}


def unit_or_fail(pcode: str, all_units: dict[str, dict] | None = None) -> dict:
    u = (all_units or units()).get(pcode)
    if u is None:
        raise ToolError(f"unité inconnue : {pcode}")
    return u


def indicators() -> dict[str, dict]:
    rows = M()._query("select indicator_id, label, unit, source, higher_is_worse from dim_indicator")
    return {r["indicator_id"]: r for r in rows}


def indicator_or_fail(ind: str, inds: dict[str, dict] | None = None) -> dict:
    d = (inds or indicators()).get(ind)
    if d is None:
        raise ToolError(f"indicateur inconnu : {ind}")
    return d


def ind_brief(d: dict) -> dict:
    return {"id": d["indicator_id"], "libelle": clean(d["label"]), "unite": clean(d["unit"], 20),
            "source": clean(d["source"]), "hausse_defavorable": bool(d["higher_is_worse"])}


def unit_brief(u: dict) -> dict:
    out = {"pcode": u["pcode"], "nom": clean(u["name"]), "niveau": u["level"]}
    if u.get("region_name"):
        out["region"] = clean(u["region_name"])
    if u.get("province_name") and u["level"] == "commune":
        out["province"] = clean(u["province_name"])
    if u.get("former_region_name") and u["level"] != "region13":
        out["ancienne_region"] = clean(u["former_region_name"])
    return out


def children(parent: dict, level: str, all_units: dict[str, dict]) -> set[str]:
    """Units of `level` inside `parent` (a region, a former region or a province)."""
    p = parent["pcode"]
    out = set()
    for u in all_units.values():
        if u["level"] != level:
            continue
        if parent["level"] == "region" and u.get("region_pcode") == p:
            out.add(u["pcode"])
        elif parent["level"] == "province" and u.get("province_pcode") == p:
            out.add(u["pcode"])
        elif parent["level"] == "region13" and fold(u.get("former_region_name") or "") == fold(parent["name"]):
            out.add(u["pcode"])
    return out


def forecast_year(ind: str = "abandon_primaire") -> int | None:
    rows = M()._query("select max(year) as y from fct_indicator where kind = 'forecast' and indicator_id = ?", [ind])
    return rows[0]["y"] if rows else None


def ind_rows(ind: str, level: str) -> list[dict]:
    """Rows of one indicator at one level, with notes (as /indicators/{id}/values)."""
    m = M()
    rows = m._query(
        "select pcode, year, value, lo, hi, kind, is_estimated from fct_indicator "
        "where indicator_id = ? and level = ? order by pcode, year", [ind, level])
    for r in rows:
        r["note"] = m._note(ind, r["value"], r["kind"])
        r["risk_class"] = m._risk(ind, r["value"], r["kind"])
    m._flag_regions(ind, level, rows)
    by: dict[str, list[dict]] = {}
    for r in rows:
        by.setdefault(r["pcode"], []).append(r)
    for unit_rows in by.values():
        m._plausibilite(ind, unit_rows)
    return rows


def point(r: dict) -> dict:
    out: dict[str, Any] = {"annee": r["year"], "annee_scolaire": school_year(r["year"]),
                           "valeur": r2(r["value"]), "type": r["kind"]}
    if r.get("lo") is not None or r.get("hi") is not None:
        out["bas"], out["haut"] = r2(r["lo"]), r2(r["hi"])
    if r.get("is_estimated"):
        out["estimee"] = True
    if r.get("note"):
        out["signalee"] = True
        out["note"] = clean(r["note"])
    if r.get("risk_class"):
        out["classe_risque"] = r["risk_class"]
    out.update(_bounds_flags(r))
    if r.get("instable"):
        out["instable"] = True
        out["annees_signalees"] = r.get("annees_signalees", [])
    return out


def _bounds_flags(r: dict) -> dict:
    """Forecast bounds clipped by the rate range (0 or 100 %): not a bound of the model."""
    out: dict[str, Any] = {}
    if r.get("kind") == "forecast":
        if r.get("hi") is not None and r["hi"] >= 100:
            out["borne_haute_ecretee"] = True
        if r.get("lo") is not None and r["lo"] <= 0:
            out["borne_basse_ecretee"] = True
    return out


def _estimated_groups(items: list[dict]) -> None:
    """Estimated units sharing one value (the two halves of a former province) get `groupe_estime`."""
    by: dict[Any, list[dict]] = {}
    for it in items:
        if it.get("estimee"):
            by.setdefault(it.get("valeur"), []).append(it)
    for group in by.values():
        if len(group) > 1:
            names = [g["nom"] for g in group]
            for g in group:
                g["groupe_estime"] = {"noms": names, "lecture": "valeur commune de l'ancienne province"}


def _keep_ties(items: list[dict], n: int) -> list[dict]:
    """The first n items, plus every item tied with the n-th (same rank)."""
    if len(items) <= n:
        return items
    last = items[n - 1]["rang"]
    return [it for it in items if it["rang"] <= last]


# --------------------------------------------------------------------------- tools


def find_units(a: S.FindUnitsArgs) -> dict:
    q = fold(a.query)
    if not q:
        raise ToolError("recherche vide")
    scored = []
    for u in units().values():
        if a.level and u["level"] != a.level:
            continue
        name = fold(u["name"] or "")
        if name == q:
            s = 1.0
        elif name.startswith(q) or f" {q}" in f" {name}":
            s = 0.9
        elif q in name:
            s = 0.75
        else:
            s = SequenceMatcher(None, q, name).ratio() * 0.8
        old = fold(u.get("former_region_name") or "") if u["level"] != "region13" else ""
        if old and old == q:
            s = max(s, 0.6)
        if s >= 0.55:
            scored.append((s, u))
    order = {"region13": 0, "region": 1, "province": 2, "commune": 3}
    scored.sort(key=lambda t: (-t[0], order.get(t[1]["level"], 9), t[1]["pcode"]))
    found = []
    for s, u in scored[: a.limit]:
        b = unit_brief(u)
        b["score"] = round(s, 2)
        found.append(b)
    return {"requete": clean(a.query, 80), "unites": found, "n": len(found), "sources": [SRC_UNITS],
            "aide": "Pour une ancienne région (pcode R13_...), passe ce pcode en parent de "
                    "rank_units ou screen_units pour retrouver ses provinces."}


def _delta(rows: list[dict]) -> dict | None:
    obs = [r for r in rows if r["kind"] == "observed" and r["value"] is not None]
    if len(obs) < 2:
        return None
    a, b = obs[-2], obs[-1]
    if b["year"] - a["year"] != 1:
        return None
    if a.get("note") or b.get("note"):
        return {"de": a["year"], "a": b["year"], "variation": "n.d.",
                "raison": "une des deux valeurs est signalée"}
    return {"de": a["year"], "a": b["year"], "variation": r2(b["value"] - a["value"])}


def unit_profile(a: S.UnitProfileArgs) -> dict:
    m = M()
    all_units = units()
    u = unit_or_fail(a.pcode, all_units)
    inds = indicators()
    wanted = a.inds or MAIN_INDS
    for i in a.inds:
        indicator_or_fail(i, inds)
    series: dict[str, list[dict]] = {}
    for r in m._query(
        "select indicator_id, year, value, lo, hi, kind, is_estimated from fct_indicator "
        "where pcode = ? order by indicator_id, year", [a.pcode]):
        ind = r.pop("indicator_id")
        if ind not in wanted:
            continue
        r["note"] = m._note(ind, r["value"], r["kind"])
        r["risk_class"] = m._risk(ind, r["value"], r["kind"])
        series.setdefault(ind, []).append(r)
    out_inds = []
    for ind in wanted:
        rows = series.get(ind)
        if not rows:
            continue
        m._flag_region_unit(ind, a.pcode, rows)
        m._plausibilite(ind, rows)
        d = inds.get(ind)
        entry: dict[str, Any] = {"indicateur": ind, "libelle": clean(d["label"]) if d else ind,
                                 "unite": clean(d["unit"], 20) if d else None,
                                 "serie": [point(r) for r in rows[-9:]]}
        if d and is_count(d["unit"]):
            counts_whole(entry["serie"])
        delta = _delta(rows)
        if delta:
            if d and is_count(d["unit"]) and isinstance(delta.get("variation"), float):
                delta["variation"] = as_count(delta["variation"])
            entry["variation_derniere_annee"] = delta
        if ind.startswith(CLOSED_PREFIX):
            entry["lecture"] = "valeur annuelle des annuaires INSD, rangée sous l'année scolaire qui commence la même année, date de mesure non précisée ; un critère de filtre sur l'année A lit la valeur de A-1"
        out_inds.append(entry)
    fiche = m._forecast_card(u["level"], u["pcode"])
    if fiche is not None:
        flagged = m._annees_signalees(series.get(m.DROPOUT_PREFIX, []))
        fiche = {"classe_risque": fiche["risk_class"], "rang": fiche["rank"], "sur": fiche["n"],
                 "annee": fiche["year"], "annees_signalees": flagged,
                 "instable": len(flagged) >= m.INSTABLE_MIN}
    estimated = any(r.get("is_estimated") for rows in series.values() for r in rows)
    return {"unite": unit_brief(u), "indicateurs": out_inds, "fiche_prevision": fiche,
            "estimee": estimated,
            "sources": [SRC_UNITS, *[src_ind(e["indicateur"]) for e in out_inds],
                        *([SRC_MODEL] if fiche else [])]}


def _quantiles(values: list[float]) -> dict:
    if not values:
        return {"n": 0}
    vs = sorted(values)
    q = statistics.quantiles(vs, n=4, method="inclusive") if len(vs) >= 2 else [vs[0]] * 3
    return {"n": len(vs), "mediane": r2(q[1]), "q1": r2(q[0]), "q3": r2(q[2]),
            "min": r2(vs[0]), "max": r2(vs[-1])}


def rank_units(a: S.RankUnitsArgs) -> dict:
    all_units = units()
    d = indicator_or_fail(a.ind)
    rows = ind_rows(a.ind, a.level)
    if not rows:
        raise ToolError(f"{a.ind} n'existe pas au niveau {LEVEL_FR[a.level]}")
    years = sorted({r["year"] for r in rows})
    year = a.year if a.year is not None else years[-1]
    if year not in years:
        raise ToolError(f"année {year} indisponible pour {a.ind} (années : {years[0]} à {years[-1]})")
    keep = None
    if a.parent:
        keep = children(unit_or_fail(a.parent, all_units), a.level, all_units)
    sel = [r for r in rows if r["year"] == year and r["value"] is not None
           and (keep is None or r["pcode"] in keep)]
    sel.sort(key=lambda r: (r["value"], r["pcode"]), reverse=(a.order == "desc"))
    ranked, prev, rank = [], None, 0
    for i, r in enumerate(sel):
        if r["value"] != prev:
            rank, prev = i + 1, r["value"]
        u = all_units.get(r["pcode"], {})
        item = {"rang": rank, "pcode": r["pcode"], "nom": clean(u.get("name")), **point(r)}
        item.pop("annee", None)
        item.pop("annee_scolaire", None)
        ranked.append(item)
    out = {"indicateur": ind_brief(d), "niveau": a.level, "annee": year, "annee_scolaire": school_year(year),
           "type": sel[0]["kind"] if sel else None, "ordre": a.order,
           "parent": unit_brief(all_units[a.parent]) if a.parent else None,
           "stats": _quantiles([r["value"] for r in sel]),
           "unites": _keep_ties(ranked, a.n), "signalees": sum(1 for r in sel if r.get("note")),
           "sources": [src_ind(a.ind), SRC_UNITS]}
    out["n_classees"] = len(sel)
    out["n_affichees"] = len(out["unites"])
    # Units of the level (in the parent) without a value that year: a partial ranking is said so.
    out["n_total"] = level_total(a.level, a.parent, all_units)
    cov = coverage_text(len(sel), out["n_total"], a.level)
    if cov:
        out["couverture"] = cov + " : classement partiel, pas un classement de toutes les unités"
    if is_count(d["unit"]):
        counts_whole(out["unites"])
        counts_whole([out["stats"]], ("mediane", "q1", "q3", "min", "max"))
    _estimated_groups(out["unites"])
    if a.ind.startswith(CLOSED_PREFIX):
        out["lecture"] = "valeur annuelle des annuaires INSD, rangée sous l'année scolaire qui commence la même année, date de mesure non précisée ; un critère de filtre sur l'année A lit la valeur de A-1"
    return out


def compare_units(a: S.CompareUnitsArgs) -> dict:
    all_units = units()
    inds = indicators()
    us = [unit_or_fail(p, all_units) for p in a.pcodes]
    for i in a.inds:
        indicator_or_fail(i, inds)
    m = M()
    table = []
    for ind in a.inds:
        line: dict[str, Any] = {"indicateur": ind, "libelle": clean(inds[ind]["label"]),
                                "unite": clean(inds[ind]["unit"], 20), "valeurs": []}
        for u in us:
            rows = m._query(
                "select year, value, lo, hi, kind, is_estimated from fct_indicator "
                "where indicator_id = ? and pcode = ? order by year", [ind, u["pcode"]])
            for r in rows:
                r["note"] = m._note(ind, r["value"], r["kind"])
                r["risk_class"] = m._risk(ind, r["value"], r["kind"])
            m._flag_region_unit(ind, u["pcode"], rows)
            m._plausibilite(ind, rows)
            if a.year is not None:
                pick = [r for r in rows if r["year"] == a.year]
            else:  # latest observed and the forecast, when there is one
                obs = [r for r in rows if r["kind"] == "observed" and r["value"] is not None]
                pick = obs[-1:] + [r for r in rows if r["kind"] == "forecast"]
            pts = [point(r) for r in pick]
            if is_count(inds[ind]["unit"]):
                counts_whole(pts)
            line["valeurs"].append({"pcode": u["pcode"], "nom": clean(u["name"]), "points": pts})
        table.append(line)
    return {"unites": [unit_brief(u) for u in us], "comparaison": table,
            "sources": [SRC_UNITS, *[src_ind(i) for i in a.inds]]}


# ---------- multi-criteria filter: same rules as web/src/lib/screen.ts and the shared cases ----


def _cells(inds: list[str]) -> dict[str, dict[str, dict[int, dict]]]:
    """pcode -> indicator -> year -> row, provinces only, notes applied."""
    out: dict[str, dict[str, dict[int, dict]]] = {}
    for ind in dict.fromkeys(inds):
        for r in ind_rows(ind, "province"):
            out.setdefault(r["pcode"], {}).setdefault(ind, {})[r["year"]] = r
    return out


def _cell_value(cells, pcode, ind, year) -> float | None:
    r = cells.get(pcode, {}).get(ind, {}).get(year)
    if r is None or r["value"] is None or r.get("note"):
        return None
    return r["value"]


def _latest_observed(cells, pcode, ind) -> float | None:
    rows = cells.get(pcode, {}).get(ind, {})
    years = [y for y, r in rows.items() if r["kind"] == "observed"]
    return _cell_value(cells, pcode, ind, max(years)) if years else None


def _criterion_value(cells, pcode, c: S.Critere) -> float | None:
    if c.annee is None:
        return _latest_observed(cells, pcode, c.indicateur)
    year = c.annee - 1 if c.indicateur.startswith(CLOSED_PREFIX) else c.annee
    return _cell_value(cells, pcode, c.indicateur, year)


def _preset(cells, pcode, preset: str, y: int) -> bool | None:
    prev = _cell_value(cells, pcode, "abandon_primaire", y)
    if prev is None:
        return None
    if preset == "vigilance":
        return prev >= 10
    if prev >= 20:
        return True
    if prev < 10:
        return False
    a, b = _cell_value(cells, pcode, "abandon_primaire", y - 1), _cell_value(cells, pcode, "abandon_primaire", y - 3)
    if a is None or b is None:
        return None
    return a > b


def screen(filtre: S.FilterSpec, pcodes: list[str], cells, y: int | None) -> dict:
    """Pure evaluation over `cells` (see _cells), provinces sorted by pcode."""
    out: dict[str, Any] = {"retenues": [], "exclues": [], "non_evaluables": [], "enfants5_14": 0}
    for pcode in sorted(pcodes):
        checks: list[tuple[str, bool | None]] = []
        if filtre.preset:
            checks.append(("abandon_primaire", None if y is None else _preset(cells, pcode, filtre.preset, y)))
        for c in filtre.criteres:
            v = _criterion_value(cells, pcode, c)
            ok = None if v is None else (v >= c.seuil if c.op == ">=" else v <= c.seuil)
            checks.append((c.indicateur, ok))
        failed, missing = False, []
        for ind, ok in checks:
            if ok is False:
                failed = True
            elif ok is None and ind not in missing:
                missing.append(ind)
        if failed:
            out["exclues"].append(pcode)
        elif missing:
            out["non_evaluables"].append({"pcode": pcode, "criteres_manquants": missing})
        else:
            out["retenues"].append(pcode)
            out["enfants5_14"] += _latest_observed(cells, pcode, "pop_5_14") or 0
    return out


def screen_units(a: S.ScreenUnitsArgs) -> dict:
    all_units = units()
    inds = indicators()
    for c in a.filtre.criteres:
        indicator_or_fail(c.indicateur, inds)
    provinces = [p for p, u in all_units.items() if u["level"] == "province"]
    if a.parent:
        keep = children(unit_or_fail(a.parent, all_units), "province", all_units)
        provinces = [p for p in provinces if p in keep]
    y = forecast_year()
    needed = ["abandon_primaire", "pop_5_14", *[c.indicateur for c in a.filtre.criteres]]
    cells = _cells(needed)
    res = screen(a.filtre, provinces, cells, y)

    def brief(p: str) -> dict:
        b = {"pcode": p, "nom": clean(all_units[p]["name"])}
        fc = _cell_value(cells, p, "abandon_primaire", y) if y else None
        if fc is not None:
            b["prevision_abandon"] = r2(fc)
        for c in a.filtre.criteres:
            v = _criterion_value(cells, p, c)
            if v is not None:
                b[c.indicateur] = as_count(v) if is_count(inds[c.indicateur]["unit"]) else r2(v)
        return b

    out = {"filtre": a.filtre.model_dump(), "annee_prevision": y,
           "parent": unit_brief(all_units[a.parent]) if a.parent else None,
           "n_provinces": len(provinces),
           "n_retenues": len(res["retenues"]),
           "n_non_evaluables": len(res["non_evaluables"]),
           "lecture": f"{len(res['retenues'])} province(s) retenue(s) sur {len(provinces)}",
           "retenues": [brief(p) for p in res["retenues"]],
           "exclues": res["exclues"],
           "non_evaluables": res["non_evaluables"],
           "enfants5_14": round(res["enfants5_14"]),
           "sources": [SRC_UNITS, *[src_ind(i) for i in dict.fromkeys(needed)]]}
    if a.filtre.preset:
        out["mention"] = "à vérifier sur le terrain"
    return out


def model_quality() -> dict | None:
    ev = M()._read_json("modele_evaluation.json")
    if ev is None:
        return None
    best = ev.get("modele_retenu")
    t = next((r for r in ev.get("test", {}).get(best, []) if r.get("sexe") == "T"), None) or {}
    it = ev.get("intervalle", {})
    out = {"modele": clean(best), "annee_test": (ev.get("annee_test") or [None])[0],
           "mae_test": r2(t.get("mae")),
           "spearman_test": None if t.get("spearman") is None else round(t["spearman"], 3),
           "provinces_test": t.get("n"),
           "couverture_intervalle_test": r2(100 * it["couverture_test"]) if it.get("couverture_test") is not None else None,
           "niveau_intervalle": 80,
           # The test year is calm; the backtest years (2020/21 to 2022/23) carry the shocks.
           "mae_backtest": r2((ev.get("selection_mae_backtest") or {}).get(best)),
           "annees_backtest": [school_year(y) for y in ev.get("annees_backtest", [])],
           "largeur_mediane_intervalle": r2((ev.get("intervalle_prevision") or {}).get("largeur_mediane")),
           "lecture": "erreurs en points de taux ; l'année de test est calme : l'erreur des années de "
                      "contrôle et la largeur de l'intervalle à 80 % sont les mesures à retenir"}
    if t.get("rappel_top10") is not None:
        out["top10_retrouvees"] = f"{round(t['rappel_top10'] * 10)}/10"
        out["top10_retrouvees_n"] = round(t["rappel_top10"] * 10)
    return M()._finite(out)


def forecast(a: S.ForecastArgs) -> dict:
    m = M()
    all_units = units()
    for p in a.pcodes:
        u = unit_or_fail(p, all_units)
        if u["level"] != a.level:
            raise ToolError(f"{p} est une {LEVEL_FR[u['level']]}, pas une {LEVEL_FR[a.level]}")
    y = forecast_year()
    rows = [r for r in ind_rows(m.DROPOUT_PREFIX, a.level) if r["kind"] == "forecast" and r["year"] == y
            and r["value"] is not None]
    rows.sort(key=lambda r: (-r["value"], r["pcode"]))
    ranks, prev, rank = {}, None, 0
    for i, r in enumerate(rows):
        if r["value"] != prev:
            rank, prev = i + 1, r["value"]
        ranks[r["pcode"]] = rank
    pick = [r for r in rows if not a.pcodes or r["pcode"] in a.pcodes]
    items = []
    for r in pick:
        u = all_units.get(r["pcode"], {})
        items.append({"pcode": r["pcode"], "nom": clean(u.get("name")), "valeur": r2(r["value"]),
                      "bas": r2(r["lo"]), "haut": r2(r["hi"]), "classe_risque": r["risk_class"],
                      "rang": ranks[r["pcode"]], **({"estimee": True} if r.get("is_estimated") else {}),
                      "instable": bool(r.get("instable")), "annees_signalees": r.get("annees_signalees", []),
                      **_bounds_flags(r)})
    _estimated_groups(items)
    return {"indicateur": m.DROPOUT_PREFIX, "annee": y, "annee_scolaire": school_year(y),
            "niveau": a.level, "sur": len(rows),
            "intervalle": "intervalle de prévision à 80 % (jamais « intervalle de confiance »)",
            "lecture": "instable = au moins 2 années signalées dans la série : à dire ; "
                       "borne écrêtée = limite de 0 ou 100 %, pas une borne du modèle",
            "previsions": items,
            "classes": "faible < 5, modéré 5 à 10, élevé 10 à 20, très élevé 20 et plus",
            "qualite_modele": model_quality(),
            "sources": [src_ind(m.DROPOUT_PREFIX), SRC_UNITS, SRC_MODEL]}


def search_docs(a: S.SearchDocsArgs) -> dict:
    from api.agent import docsearch

    hits = docsearch.search(a.query, a.k)
    return {"requete": clean(a.query, 200), "passages": hits,
            "sources": [f"doc:{h['id']}" for h in hits]}


DATA_TOOLS = {
    "find_units": find_units, "unit_profile": unit_profile, "rank_units": rank_units,
    "compare_units": compare_units, "screen_units": screen_units, "forecast": forecast,
    "search_docs": search_docs,
}
