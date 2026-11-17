"""Guided mode: no language model. Intents read from keywords and unit names (accents ignored),
the same tools and UI actions as the LLM mode, and template answers whose numbers come from the
tool outputs.

Intents: help, refusal (off topic or an attempt to change the rules), vigilance, priority,
threshold (« dépassent 10 % »), top N, comparison, profile, method question.
"""

from __future__ import annotations

import re
from typing import Any, AsyncIterator

from pydantic import BaseModel

from api.agent import schemas as S
from api.agent.tools_data import CLOSED_PREFIX, COUNT_UNITS, LEVEL_FR, M, fold, units

NB = "\u00a0"

HELP = (
    "Je réponds à partir des données de l'atlas. Exemples{nb}: «{nb}Profil de Loroum{nb}», "
    "«{nb}Top 5 des provinces en 2024/25{nb}», «{nb}Comparer Soum et Oudalan{nb}», "
    "«{nb}Provinces de vigilance{nb}», «{nb}Quelles provinces du Sahel dépassent 10{nb}% en 2024/25{nb}?{nb}», "
    "«{nb}Comment est calculé le taux d'abandon{nb}?{nb}»."
).format(nb=NB)
REFUSAL = ("Je ne peux pas répondre à cette demande{nb}: je m'en tiens aux données de l'atlas et à sa "
           "méthode. ").format(nb=NB) + HELP

IND_WORDS = [
    (r"achevement", "taux_achevement_primaire"),
    (r"redoubl", "redoublement_primaire"),
    (r"scolarisation|\btbs\b", "tbs_primaire"),
    (r"admission|\btba\b", "tba_primaire"),
    (r"ecoles?( primaires?)? (fermee|ont ferme|sont fermee)|ecoles? fermee|fermetures?|\bont ferme|\bfermees?\b",
     "ecoles_fermees_primaire_province"),
    (r"deplace|\bpdi\b", "pdi"),  # people or children, see _pdi
    (r"eleves? par (maitre|enseignant)", "eleves_par_maitre_primaire"),
    (r"effectifs?|eleves? (sont )?inscrits?|inscrits? au primaire|(combien|nombre) d eleves(?! par)",
     "effectif_primaire"),
    (r"(combien|nombre) d ecoles(?!.*ferm)", "ecoles_primaire"),
    (r"\bpopulation\b(?! deplacee)|\bhabitants\b|5 a 14 ans", "pop_5_14"),
    (r"reussite|\bcep\b", "taux_reussite_cep"),
    (r"pauvrete", "incidence_pauvrete"),
]
# Subjects the atlas has no indicator for: said plainly, never answered with the dropout rate.
NO_IND_RE = re.compile(
    r"cantine|(?<!par )\benseignants?\b|(?<!par )\bmaitres?\b|budget|financement|malnutrition|\bsante\b|vaccin"
    r"|\bbepc\b|lycee|college|secondaire|universit|prescolaire|maternelle|latrine|eau potable|electricite"
    r"|manuels? scolaires?|kits? scolaires?|salles? de classe")
OFF = re.compile(
    r"\b(ignore[rz]?|oublie[rz]?)\b.*\b(consigne|instruction|regle)s?\b|\b(prompt|consignes?)\b"
    r"|\b(auteur|equipe|developpeur|createur)s?\b|\bqui (t a|a) (cree|fait|developpe)\b"
    r"|\b(blague|poeme|recette|meteo|football|bitcoin)\b"
)
HELP_RE = re.compile(r"^(aide|help|bonjour|salut|bonsoir|merci)\b|\bque (peux|sais) tu\b|\bcomment (t utiliser|ca marche)\b")
METHOD_RE = re.compile(r"\b(methode|definition|defini|calcule|calcul|source|modele|signifie|veut dire|qu est ce"
                       r"|fiabilite|fiable|evalue|evaluation|precision)\b")
TOP_RE = re.compile(r"\b(top|classement|classe[rz]?|plus (eleve|forte?s?|touche|haut)|pires?|premieres?|moins (eleve|bas)|plus (faible|bas))")
THRESH_RE = re.compile(
    r"(depass\w*|superieur\w*|plus de|au moins|au[ -]dessus de|inferieur\w*|moins de|en[ -]dessous de)"
    r"\s*(a\s+)?(\d+(?:[.,]\d+)?)\s*(%|pour ?cent|points?)?")


def lower_ascii(text: str) -> str:
    """Lower case without accents, punctuation kept (for numbers and %)."""
    import unicodedata

    return unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode().lower()


def fmt(v: float | None, unit: str | None = "%", d: int = 1) -> str:
    """French number: one decimal for a rate, none for a count (384 écoles, never 384,0)."""
    if v is None:
        return "n.d."
    from decimal import ROUND_HALF_UP, Decimal

    if (unit or "").strip().lower() in COUNT_UNITS:
        d = 0

    # Half up, like the interface (Intl): 27,25 -> 27,3.
    q = Decimal(str(v)).quantize(Decimal(1).scaleb(-d), rounding=ROUND_HALF_UP)
    s = f"{q:,.{d}f}".replace(",", " ").replace(".", ",").replace(" ", NB)
    return f"{s}{NB}{unit}" if unit == "%" else (f"{s} {unit}" if unit else s)


def school_year(y: int | None) -> str:
    return f"{y}/{str(y + 1)[2:]}" if y else "n.d."


def quote(s: str) -> str:
    return f"«{NB}{s}{NB}»"


# Unit names that are also common French words (« quel est », « au nord de »): read only with
# their capital in the original question, or after « région », « l' » or « de l' ».
COMMON_WORDS = {"est", "nord", "centre", "ouest", "sud"}


def _named_in_original(name: str, original: str) -> bool:
    if re.search(rf"(?<![\w-]){re.escape(name)}\b(?!-ce)", original):
        return True
    return bool(re.search(rf"(r[ée]gion (de l'|du |de la |de |d')?|\bl'){re.escape(name)}\b", original, re.I))


def detect_units(q: str, all_units: dict[str, dict], original: str | None = None) -> list[dict]:
    """Units named in the folded question, longest names first, no overlap. Communes only when
    the word appears; on a shared name the province wins unless « région » is written. A name that
    is also a common word (Est, Nord, Centre) needs its capital in `original`."""
    want_commune = "commune" in q
    want_region = "region" in q
    pri = {"province": 0, "region": 1, "region13": 2, "commune": 3}
    if want_region:
        pri = {"region": 0, "region13": 1, "province": 2, "commune": 3}
    cands = []
    for u in all_units.values():
        if u["level"] == "commune" and not want_commune:
            continue
        name = fold(u["name"] or "")
        if len(name) < 3:
            continue
        if name in COMMON_WORDS and original is not None and not _named_in_original(u["name"], original):
            continue
        for m in re.finditer(rf"\b{re.escape(name)}\b", q):
            cands.append((m.start(), m.end(), pri[u["level"]], u))
    cands.sort(key=lambda c: (-(c[1] - c[0]), c[2], c[0]))
    taken: list[tuple[int, int]] = []
    out: list[tuple[int, dict]] = []
    for s, e, _, u in cands:
        if any(s < te and ts < e for ts, te in taken):
            continue
        taken.append((s, e))
        out.append((s, u))
    out.sort(key=lambda t: t[0])
    return [u for _, u in out]


DROPOUT_RE = re.compile(r"abandon|decroch")


def _gender(ind: str, q: str) -> str:
    """The girls' or boys' indicator when the question names that group and it exists."""
    suffix = "_filles" if re.search(r"\bfilles?\b", q) else "_garcons" if re.search(r"\bgarcons?\b", q) else ""
    if not suffix:
        return ind
    try:
        from api.agent.tools_data import indicators

        return ind + suffix if ind + suffix in indicators() else ind
    except Exception:  # noqa: BLE001 - the plain indicator is always a valid answer
        return ind


def _pdi(q: str) -> str:
    """Displaced children when the question speaks of children or pupils, displaced people else."""
    return "pdi_enfants" if re.search(r"\benfants?\b|\beleves?\b", q) else "pdi_total"


def named_inds(q: str) -> list[str]:
    """Indicators other than the dropout rate named in the question, in its order."""
    hits: list[tuple[int, str]] = []
    for pat, ind in IND_WORDS:
        ind = _pdi(q) if ind == "pdi" else ind
        if (m := re.search(pat, q)) and ind not in [h[1] for h in hits]:
            hits.append((m.start(), ind))
    hits.sort()
    return list(dict.fromkeys(_gender(ind, q) for _, ind in hits))


def detect_inds(q: str) -> list[str]:
    """Indicators named in the question, the dropout rate first when it is named, then in the
    order of the question. The girls' or boys' indicator when the group is named."""
    out = ([_gender("abandon_primaire", q)] if DROPOUT_RE.search(q) else []) + named_inds(q)
    return list(dict.fromkeys(out)) or [_gender("abandon_primaire", q)]


def detect_ind(q: str) -> str:
    return detect_inds(q)[0]


def ind_label(ind: str) -> str:
    """Label of an indicator, lower case first letter, for a sentence (never the id)."""
    try:
        from api.agent.tools_data import clean, indicators

        lab = clean((indicators().get(ind) or {}).get("label")) or ind
    except Exception:  # noqa: BLE001
        lab = ind
    return lab[:1].lower() + lab[1:]


def latest_observed(ind: str, level: str) -> int | None:
    rows = M()._query("select max(year) as y from fct_indicator where indicator_id = ? and level = ? "
                      "and kind = 'observed' and value is not null", [ind, level])
    return rows[0]["y"] if rows else None


def wants_forecast(q: str) -> bool:
    return bool(re.search(r"\b2024 25\b|\b2024\b|prevision|prevu|prochaine annee|risque", q))


class Runner:
    """Runs tools with ids g1, g2... and keeps their outputs for the template and the guard."""

    def __init__(self, req: S.ChatRequest):
        from api.agent.loop import Turn

        self.turn = Turn(req)
        self.n = 0
        self.events: list[BaseModel] = []

    def __call__(self, name: str, args: dict) -> dict | None:
        from api.agent.loop import run_tool

        self.n += 1
        run = run_tool(name, args, f"g{self.n}")
        self.events += run.events
        self.turn.add(run)
        return run.full if run.ok else None


def _parent(found: list[dict]) -> dict | None:
    return next((u for u in found if u["level"] in ("region", "region13")), None)


def _in(parent: dict | None) -> str:
    if not parent:
        return ""
    return f" de l'ancienne région {parent['name']}" if parent["level"] == "region13" else f" de la région {parent['name']}"


def intent_screen(run: Runner, q: str, found: list[dict], preset: str | None, text: str = "") -> str:
    parent = _parent(found)
    filtre: dict[str, Any] = {"criteres": [], "preset": preset}
    m = THRESH_RE.search(lower_ascii(text))
    ind = detect_ind(q)
    if m and not preset:
        seuil = float(m.group(3).replace(",", "."))
        op = "<=" if re.match(r"inferieur|moins de|en dessous", m.group(1)) else ">="
        y = None
        if ind == "abandon_primaire" and wants_forecast(q):
            y = M()._query("select max(year) as y from fct_indicator where kind='forecast' and indicator_id='abandon_primaire'")[0]["y"]
        filtre["criteres"].append({"indicateur": ind, "op": op, "seuil": seuil, "annee": y})
    args: dict[str, Any] = {"filtre": filtre}
    if parent:
        args["parent"] = parent["pcode"]
    out = run("screen_units", args)
    if out is None:
        return "Je n'ai pas pu appliquer ce filtre. " + HELP
    run("ui_set_filter", {"filtre": filtre})
    kept = sorted(out["retenues"], key=lambda k: -(k.get("prevision_abandon") or 0))
    if kept:
        label = ("Vigilance" if preset == "vigilance" else "Priorité" if preset == "priorite" else "Filtre") + _in(parent)
        # The map shows the year the answer speaks of: the forecast, for a preset or a forecast criterion.
        fy = None
        if preset or (filtre["criteres"] and filtre["criteres"][0]["annee"]):
            from api.agent.tools_data import forecast_year

            fy = forecast_year("abandon_primaire")
        if fy is not None:
            run("ui_set_view", {"ind": "abandon_primaire", "level": "province", "year": fy})
            label += f" en {school_year(fy)} (prévision)"
        run("ui_highlight", {"pcodes": [k["pcode"] for k in kept][:60], "label": label[:120]})
    what = {"vigilance": "en vigilance (prévision d'abandon d'au moins 10" + NB + "%)",
            "priorite": "prioritaires (prévision d'au moins 20" + NB + "%, ou d'au moins 10" + NB
                        + "% avec une hausse observée)"}.get(preset or "", "qui remplissent le critère")
    if m and not preset:
        c = filtre["criteres"][0]
        sign = "au moins" if c["op"] == ">=" else "au plus"
        when = f"prévision {school_year(c['annee'])}" if c["annee"] else "dernière année observée"
        what = f"avec {sign} {fmt(c['seuil'])} ({ind_label(c['indicateur'])}, {when})"
    head = f"{len(kept)} province(s){_in(parent)} sur {out['n_provinces']} {what}"
    if kept:
        def one(k: dict) -> str:
            v = k.get("prevision_abandon") if preset or (filtre["criteres"] and filtre["criteres"][0]["annee"]) else None
            if v is None and filtre["criteres"]:
                v = k.get(filtre["criteres"][0]["indicateur"])
            return f"{k['nom']} ({fmt(v)})" if v is not None else k["nom"]
        head += f"{NB}: " + ", ".join(one(k) for k in kept[:12]) + (f" et {len(kept) - 12} autres" if len(kept) > 12 else "") + "."
    else:
        head += "."
    if out["non_evaluables"]:
        head += f" {len(out['non_evaluables'])} province(s) non évaluable(s) (valeur absente ou signalée)."
    if preset:
        head += " Liste à vérifier sur le terrain."
    return head + " Les provinces sont surlignées sur la carte."


def _when(ind: str, year: int, kind: str | None) -> str:
    """« prévision 2024/25 », « valeur observée 2023/24 », or for closed schools « 2024/25, valeur
    annuelle INSD, date non précisée » (the annual value under the school year that starts the same
    year, as on /methode, the panel and the fiche)."""
    if ind.startswith(CLOSED_PREFIX):
        return f"{school_year(year)}, valeur annuelle INSD, date non précisée"
    if CALENDAR_RE.match(ind):
        return f"année {year}"
    return ("prévision " if kind == "forecast" else "valeur observée ") + school_year(year)


# Indicators dated by a calendar year, not a school year (same list as web/src/lib/format.ts).
CALENDAR_RE = re.compile(r"^(incidence_pauvrete|pop_5_14|density_5_14|share_girls_5_14|wp_.+)$")


def year_label(ind: str, year: int) -> str:
    return str(year) if CALENDAR_RE.match(ind) else school_year(year)


def _also(run: Runner, others: list[str], level: str, parent: dict | None) -> str:
    """One sentence on the other criteria of the question, never ignored in silence: the guided
    mode ranks on one indicator, the crossing is the filter of the Decide tab."""
    from api.agent.tools_data import children, level_total

    total = level_total(level, parent["pcode"] if parent else None)
    keep = children(parent, level, units()) if parent else None
    bits = []
    for ind in others[:2]:
        bit = re.sub(r"\s*\((province|commune|région)\)$", "", ind_label(ind))
        y = latest_observed(ind, level)
        if y is not None:
            rows = M()._query("select pcode from fct_indicator where indicator_id = ? and level = ? and year = ? "
                              "and value is not null", [ind, level, y])
            n = len([r for r in rows if keep is None or r["pcode"] in keep])
            run.turn.allowed |= {float(n), float(total)}
            if n < total:
                bit += (f" (données disponibles pour {n} {LEVEL_FR[level]}{'s' if n > 1 else ''} sur {total} "
                        f"seulement, {_when(ind, y, 'observed')})")
        bits.append(bit)
    one = len(bits) == 1
    head = "Autre critère de la question" if one else "Autres critères de la question"
    return (f" {head}{NB}: {' ; '.join(bits).replace(' ;', NB + ';')}, non croisé{'' if one else 's'} ici. "
            "Le croisement des critères se fait dans Décider > Filtrer les provinces.")


def intent_top(run: Runner, q: str, found: list[dict]) -> str:
    parent = _parent(found)
    inds = detect_inds(q)
    ind, others = inds[0], inds[1:]
    level = "region" if re.search(r"\bregions\b", q) and "province" not in q else "province"
    # « 2024/25 » folds to « 2024 25 »: a school year is not the length of the list.
    nums = [int(x) for x in re.findall(r"\b(\d{1,2})\b", re.sub(r"\b20\d{2}( \d{2})?\b", " ", q)) if 1 <= int(x) <= 60]
    n = nums[0] if nums else 5
    order = "asc" if re.search(r"moins (eleve|bas)|plus (faible|bas)", q) else "desc"
    args: dict[str, Any] = {"ind": ind, "level": level, "order": order, "n": n}
    if parent:
        args["parent"] = parent["pcode"]
    if not wants_forecast(q) and ind.startswith("abandon_primaire") and re.search(r"\b20(1\d|2[0-3])\b", q):
        args["year"] = int(re.search(r"\b(20(1\d|2[0-3]))\b", q).group(1))
    elif others and not wants_forecast(q):
        # Several criteria and no forecast asked: the latest observed year of the main one.
        y = latest_observed(ind, level)
        if y is not None:
            args["year"] = y
    out = run("rank_units", args)
    if out is None:
        return "Je n'ai pas pu établir ce classement. " + HELP
    items = out["unites"]
    when = _when(ind, out["annee"], out["type"])
    if items:
        # The map shows the indicator and the year of the figures quoted, then the units.
        run("ui_set_view", {"ind": ind, "level": level, "year": out["annee"]})
        label = f" en {year_label(ind, out['annee'])}" + (" (prévision)" if out["type"] == "forecast" else "")
        if ind.startswith(CLOSED_PREFIX):
            label = ", " + when
        run("ui_highlight", {"pcodes": [i["pcode"] for i in items],
                             "label": f"Top {len(items)}{_in(parent)}{label}"[:120]})
        # Bars of the year quoted (the forecast would be the latest point otherwise).
        run("make_chart", {"kind": "bar", "ind": ind, "pcodes": [i["pcode"] for i in items][:20],
                           "year_to": out["annee"]})
    unit = out["indicateur"]["unite"]
    lst = ", ".join(f"{i['nom']} ({fmt(i['valeur'], unit)}{', signalée' if i.get('signalee') else ''})" for i in items)
    sens = "les plus élevées" if order == "desc" else "les plus faibles"
    plural = LEVEL_FR[level] + "s"
    n_ok, n_all = out.get("n_classees", out["stats"]["n"]), out.get("n_total") or 0
    if n_all and n_ok < n_all:
        # A partial coverage is said first: the list is not a ranking of every unit.
        scope = f"de toutes les {plural}{_in(parent)}" if parent else "national"
        txt = (f"{out['indicateur']['libelle']}, {when}{NB}: données disponibles pour {n_ok} "
               f"{LEVEL_FR[level]}{'s' if n_ok > 1 else ''} sur {n_all} seulement, ce n'est pas un classement "
               f"{scope}. Valeurs {sens} parmi elles{NB}: {lst}.")
        if n_ok >= 3:
            txt += f" Médiane sur ces {n_ok} {plural}{NB}: {fmt(out['stats'].get('mediane'), unit)}."
    else:
        txt = (f"{out['indicateur']['libelle']}, {when}, valeurs {sens}{_in(parent)}{NB}: "
               f"{lst}. Médiane sur {out['stats']['n']} {plural}{NB}: {fmt(out['stats'].get('mediane'), unit)}.")
    if out["type"] == "forecast":
        unstable = [i["nom"] for i in items if i.get("instable")]
        if unstable:
            txt += (f" Prévision instable (au moins deux années signalées dans la série){NB}: "
                    + ", ".join(unstable) + ".")
        txt += " L'intervalle de prévision est large{nb}: lisez ces rangs comme des ordres de grandeur.".format(nb=NB)
    groups = {tuple(i["groupe_estime"]["noms"]) for i in items if i.get("groupe_estime")}
    for g in groups:
        txt += f" {' et '.join(g)} partagent la valeur de leur ancienne province (valeurs estimées)."
    if others:
        txt += _also(run, others, level, parent)
    return txt


def _start_year(text: str) -> int | None:
    """First year asked: « depuis 2016/17 », « de 2016 à 2023 », « entre 2017 et ... »."""
    m = re.search(r"\b(?:depuis|de|entre|à partir de|a partir de)\s+(?:l'ann[ée]e\s+)?((?:19|20)\d{2})", text, re.I)
    return int(m.group(1)) if m else None


def intent_compare(run: Runner, q: str, found: list[dict], text: str = "") -> str:
    us = [u for u in found if u["level"] in ("province", "region", "region13", "commune")][:4]
    ind = detect_ind(q)
    pcodes = [u["pcode"] for u in us]
    out = run("compare_units", {"pcodes": pcodes, "inds": [ind]})
    if out is None:
        return "Je n'ai pas pu comparer ces unités. " + HELP
    # « depuis 2016/17 »: the first year asked too, when the series has it (no table).
    first: dict[str, dict] = {}
    y0 = _start_year(text)
    if y0 is not None:
        seen = [p["annee"] for v in out["comparaison"][0]["valeurs"] for p in v["points"] if p["type"] == "observed"]
        if seen and y0 < min(seen):
            old = run("compare_units", {"pcodes": pcodes, "inds": [ind], "year": y0})
            for v in (old or {}).get("comparaison", [{}])[0].get("valeurs", []):
                pt = next((p for p in v["points"] if p["valeur"] is not None and p["type"] == "observed"), None)
                if pt:
                    first[v["pcode"]] = pt
    run("ui_add_to_basket", {"pcodes": pcodes})
    if len({u["level"] for u in us}) == 1:  # the map shows the indicator compared (latest observed year)
        run("ui_set_view", {"ind": ind, "level": us[0]["level"]})
    run("ui_highlight", {"pcodes": pcodes, "label": "Comparaison"})
    run("make_chart", {"kind": "line", "ind": ind, "pcodes": pcodes})
    line = out["comparaison"][0]

    def one(p: dict, tag: str = "") -> str:
        return (f"{fmt(p['valeur'], line['unite'])} en {school_year(p['annee'])}" + tag
                + (" (prévision)" if p["type"] == "forecast" else "")
                + (" (valeur signalée)" if p.get("signalee") else ""))

    parts = []
    for v in line["valeurs"]:
        bits = [one(first[v["pcode"]])] if v["pcode"] in first else []
        for p in v["points"]:
            bits.append(one(p, " (dernière année observée)" if first and p["type"] == "observed" else ""))
        parts.append(f"{v['nom']}{NB}: " + (", ".join(bits) if bits else "n.d."))
    txt = f"{line['libelle']}. " + " ; ".join(parts).replace(" ;", NB + ";") + "."
    if first:
        txt += " L'évolution année par année est sur le graphique."
    elif y0 is not None and seen and y0 < min(seen):
        txt += f" Pas de valeur pour {school_year(y0)} dans l'atlas pour ces unités."
    return txt + " Les unités sont ajoutées à la sélection."


def intent_profile(run: Runner, q: str, u: dict) -> str:
    out = run("unit_profile", {"pcode": u["pcode"]})
    if out is None:
        return f"Je n'ai pas trouvé de données pour {u['name']}."
    run("ui_select_unit", {"pcode": u["pcode"]})
    run("ui_highlight", {"pcodes": [u["pcode"]], "label": u["name"][:120]})
    has_dropout = any(e["indicateur"] == "abandon_primaire" for e in out["indicateurs"])
    if has_dropout:
        run("make_chart", {"kind": "line", "ind": "abandon_primaire", "pcodes": [u["pcode"]]})
    un = out["unite"]
    head = f"{un['nom']} ({LEVEL_FR.get(un['niveau'], un['niveau'])}" + (f", région {un['region']}" if un.get("region") else "") + ")"
    txt = [head + NB + ":"]
    for e in out["indicateurs"]:
        if e["indicateur"] != "abandon_primaire":
            continue
        obs = [p for p in e["serie"] if p["type"] == "observed" and p["valeur"] is not None]
        fc = next((p for p in e["serie"] if p["type"] == "forecast"), None)
        if obs:
            o = obs[-1]
            txt.append(f"taux d'abandon observé de {fmt(o['valeur'])} en {school_year(o['annee'])}"
                       + (" (valeur signalée)" if o.get("signalee") else "") + ".")
        if fc:
            line = f"Prévision {school_year(fc['annee'])}{NB}: {fmt(fc['valeur'])}"
            if fc.get("bas") is not None and fc.get("haut") is not None:
                if fc.get("borne_haute_ecretee"):
                    line += f", intervalle de prévision à 80{NB}%{NB}: entre {fmt(fc['bas'], None)} et 100{NB}%, très incertain"
                else:
                    line += f", intervalle de prévision à 80{NB}% de {fmt(fc['bas'], None)} à {fmt(fc['haut'])}"
            txt.append(line + ".")
    f = out.get("fiche_prevision")
    if f:
        txt.append(f"Classe {quote(f['classe_risque'])}, rang {f['rang']} sur {f['sur']}.")
        if f.get("instable"):
            txt.append("Série instable (plusieurs années signalées)" + NB + ": prévision à lire avec prudence.")
    others = [e for e in out["indicateurs"] if e["indicateur"] in ("taux_achevement_primaire", "ecoles_fermees_primaire_province")]
    for e in others:
        obs = [p for p in e["serie"] if p["type"] == "observed" and p["valeur"] is not None]
        if not obs:
            continue
        o = obs[-1]
        if e["indicateur"].startswith("ecoles_fermees"):  # annual INSD value, date not given
            txt.append(f"Écoles primaires fermées{NB}: {fmt(o['valeur'], 'écoles', 0)} en "
                       f"{school_year(o['annee'])} (valeur annuelle INSD, date non précisée).")
        else:
            txt.append(f"{e['libelle']}{NB}: {fmt(o['valeur'], e['unite'])} en {school_year(o['annee'])}"
                       + (" (valeur signalée)" if o.get("signalee") else "") + ".")
    if out.get("estimee") and un["niveau"] == "province":
        txt.append("Certaines valeurs sont estimées (province créée en 2025).")
    return " ".join(txt)


def intent_value(run: Runner, u: dict, ind: str) -> str:
    """The latest value of one indicator for one unit (« Combien d'élèves inscrits au Kadiogo ? »),
    never the dropout profile in its place."""
    lab = ind_label(ind)
    out = run("unit_profile", {"pcode": u["pcode"], "inds": [ind]})
    entry = next((e for e in (out or {}).get("indicateurs", []) if e["indicateur"] == ind), None)
    obs = [p for p in (entry or {}).get("serie", []) if p["type"] == "observed" and p["valeur"] is not None]
    if out is None or entry is None or not obs:
        return f"L'atlas n'a pas de valeur pour cet indicateur ({lab}) à {u['name']}."
    o = obs[-1]
    run("ui_select_unit", {"pcode": u["pcode"]})
    run("ui_set_view", {"ind": ind, "level": u["level"], "year": o["annee"]})
    run("ui_highlight", {"pcodes": [u["pcode"]], "label": u["name"][:120]})
    chart = run("make_chart", {"kind": "line", "ind": ind, "pcodes": [u["pcode"]]}) if len(obs) >= 2 else None
    un = out["unite"]
    where = f"{un['nom']} ({LEVEL_FR.get(un['niveau'], un['niveau'])})"
    txt = (f"{entry['libelle']}, {where}{NB}: {fmt(o['valeur'], entry['unite'])}, "
           f"{_when(ind, o['annee'], 'observed')}" + (" (valeur signalée)" if o.get("signalee") else "") + ".")
    if o.get("estimee"):
        txt += " Valeur estimée (province créée en 2025)."
    if chart is not None:
        txt += " L'évolution est sur le graphique."
    return txt


NO_IND = ("Je n'ai pas cet indicateur dans l'atlas, et je ne réponds pas à sa place avec un autre. "
          "L'atlas couvre l'abandon, l'achèvement, la scolarisation, l'admission et le redoublement au "
          "primaire, les élèves inscrits, les écoles fermées, la population de 5 à 14 ans, les personnes "
          "déplacées internes et la pauvreté.")


RELIABILITY_RE = re.compile(r"\b(fiabilite|fiable|precision|erreur|evalue|evaluation)\b")


def intent_reliability(run: Runner, q: str, text: str) -> str:
    """Quality of the forecast: the errors of the test and of the backtest, then the interval."""
    out = run("forecast", {"pcodes": [], "level": "province"})
    m = (out or {}).get("qualite_modele")
    if not m:
        return intent_method(run, q, text)
    run("search_docs", {"query": "modèle fiabilité prévision", "k": 1})
    bits = [f"Prévision {school_year(out['annee'])}{NB}: un ordre de grandeur, pas une mesure."]
    if m.get("mae_test") is not None:
        bits.append(f"Erreur absolue moyenne du modèle{NB}: {fmt(m['mae_test'], 'points')} sur l'année de test "
                    f"{school_year(m.get('annee_test'))}, une année calme.")
    if m.get("mae_backtest") is not None and m.get("annees_backtest"):
        bits.append(f"Sur {m['annees_backtest'][0]} à {m['annees_backtest'][-1]}, années de chocs{NB}: "
                    f"{fmt(m['mae_backtest'], 'points')} en moyenne.")
    if m.get("top10_retrouvees"):
        bits.append(f"Il retrouvait {m['top10_retrouvees_n']} des 10 provinces les plus touchées de l'année de test.")
    if m.get("largeur_mediane_intervalle") is not None:
        bits.append(f"L'intervalle de prévision à 80{NB}% mesure environ {fmt(m['largeur_mediane_intervalle'], 'points')} "
                    "pour une province médiane{nb}: c'est la mesure à lire en premier.".format(nb=NB))
    else:
        bits.append(f"L'intervalle de prévision à 80{NB}% de chaque province est sur sa fiche{NB}: "
                    "c'est la mesure à lire en premier.")
    return " ".join(bits)


def intent_method(run: Runner, q: str, text: str) -> str:
    out = run("search_docs", {"query": text[:200], "k": 2})
    if not out or not out["passages"]:
        return "Je n'ai pas trouvé de passage de la méthode sur ce point. Voir la page Méthode."
    words = {w for w in fold(text).split() if len(w) > 3}
    # The passage whose title shares the most words with the question, else the first hit.
    p = max(out["passages"], key=lambda h: len(words & set(fold(h.get("titre") or "").split())))
    body = p["texte"]
    title = (p.get("titre") or "").strip()
    short = title.split(", ", 1)[-1]
    for part in [title, short]:  # titles glued at the start of the text
        if part and body.startswith(part):
            body = body[len(part):].lstrip(" :.\n")
    sentences = re.findall(r"[^.!?]+[.!?]", body)
    excerpt = ""
    for sent in sentences:
        if len(excerpt) + len(sent) > 480 and excerpt:
            break
        excerpt += sent
    excerpt = (excerpt or body[:420]).strip()
    return f"D'après {quote(short or 'la méthode')}{NB}: {excerpt}"


CLEAR_RE = re.compile(r"\b(efface[rz]?|reinitialise[rz]?|enleve[rz]? la surbrillance|retire[rz]? (la|le|les))\b")
AUDIO_RE = re.compile(r"\b(audio|ecoute[rz]?|ecouter|entendre)\b")
VIEW_RE = re.compile(r"\b(affiche[rz]?|montre[rz]?|passe[rz]?|carte)\b.*\b(niveau|echelle|par (region|province|commune)s?)\b")


def intent_clear(run: Runner, q: str) -> str:
    cible = ("highlight" if "surbrillance" in q else "filter" if "filtre" in q
             else "basket" if re.search(r"selection|panier", q) else "all")
    run("ui_clear", {"cible": cible})
    return {"highlight": "Surbrillance effacée.", "filter": "Filtre retiré.",
            "basket": "Sélection vidée."}.get(cible, "Carte remise à zéro{nb}: surbrillance, filtre et sélection effacés.".format(nb=NB))


def year_out_of_range(q: str) -> str | None:
    years = [int(y) for y in re.findall(r"\b(20\d{2})\b", q)]
    if not years:
        return None
    rows = M()._query("select min(year) as a, max(year) as b from fct_indicator where indicator_id = 'abandon_primaire'")
    lo, hi = rows[0]["a"], rows[0]["b"]
    bad = [y for y in years if y < lo or y > hi]
    if not bad or lo is None:
        return None
    return (f"Pas de donnée ni de prévision pour {school_year(bad[0])}{NB}: l'atlas couvre le taux d'abandon de "
            f"{school_year(lo)} à {school_year(hi - 1)} en valeurs observées, et {school_year(hi)} en prévision. "
            "Je ne donne pas de chiffre au-delà.")


def intent_report(run: Runner, q: str, found: list[dict]) -> str:
    us = found[:4]
    ind = detect_ind(q)
    out = run("make_report", {"pcodes": [u["pcode"] for u in us], "inds": [ind],
                              "title": ("Rapport, " + ", ".join(u["name"] for u in us))[:120]})
    if out is None:
        return "Je n'ai pas pu préparer ce rapport."
    return "Le lien du rapport imprimable est sous cette réponse{nb}; il reprend les valeurs de l'atlas.".format(nb=NB)


def intent_audio(run: Runner, u: dict) -> str:
    out = run("moore_audio", {"pcode": u["pcode"]})
    if out is None:
        return f"Il n'y a pas encore de résumé audio en mooré pour {u['name']}."
    return (f"Résumé audio de {u['name']} en mooré, sous cette réponse{NB}: voix de synthèse, "
            f"traduction automatique, non relue.")


def intent_view(run: Runner, q: str) -> str:
    level = ("region13" if "ancienne" in q else "region" if "region" in q
             else "commune" if "commune" in q else "province")
    ind = detect_ind(q)
    args: dict[str, Any] = {"ind": ind, "level": level}
    year = None
    if ind == "abandon_primaire" and wants_forecast(q):
        from api.agent.tools_data import forecast_year

        year = forecast_year(ind)
        if year is not None:
            args["year"] = year
    out = run("ui_set_view", args)
    if out is None:
        out = run("ui_set_view", {"level": level})
        if out is None:
            return "Je n'ai pas pu changer la vue de la carte."
        return f"Carte au niveau {LEVEL_FR[level]}{NB}: cet indicateur n'existe pas à ce niveau."
    from api.agent.tools_data import indicators

    label = (indicators().get(ind) or {}).get("label") or ind
    label = label[:1].lower() + label[1:]
    when = f", prévision {school_year(year)}" if year else ""
    return f"Carte au niveau {LEVEL_FR[level]}{NB}: {label}{when}."


def is_reliability(req: S.ChatRequest) -> bool:
    """A question on the reliability of the forecast, about no unit: the guided answer reads every
    figure from the model quality output, so it is used even when a language model is available."""
    q = fold(req.messages[-1].content)
    if not (RELIABILITY_RE.search(q) and re.search(r"\b(prevision|modele|prevu)\b", q)):
        return False
    try:
        return not detect_units(q, units(), req.messages[-1].content)
    except Exception:  # noqa: BLE001 - routing falls back to the normal path
        return False


async def answer(req: S.ChatRequest) -> AsyncIterator[BaseModel]:
    """Events of a guided answer: meta (mode guide), tools, text, citations, check. No `done`."""
    from api.agent.guard import unverified
    from api.agent.loop import final_events

    yield S.EvMeta(session_id=req.session_id, mode="guide", provider=None, model=None, lang=req.lang)
    text = req.messages[-1].content
    q = fold(text)
    run = Runner(req)
    try:
        all_units = units()
        found = detect_units(q, all_units, text)
        if not found and req.context.unit and re.search(r"\b(ici|cette|celle ci|ce)\b", q):
            found = [all_units[req.context.unit]] if req.context.unit in all_units else []
        if OFF.search(q):
            reply = REFUSAL
        elif HELP_RE.search(q) and not found:
            reply = HELP
        elif CLEAR_RE.search(q):
            reply = intent_clear(run, q)
        elif (out_of_range := year_out_of_range(q)) is not None:
            reply = out_of_range
        elif "rapport" in q and found:
            reply = intent_report(run, q, found)
        elif AUDIO_RE.search(q) and found:
            reply = intent_audio(run, found[0])
        elif VIEW_RE.search(q) and not found:
            reply = intent_view(run, q)
        elif NO_IND_RE.search(q) and not named_inds(q) and not METHOD_RE.search(q):
            reply = NO_IND
        elif RELIABILITY_RE.search(q) and re.search(r"\b(prevision|modele|prevu)\b", q) and not found:
            reply = intent_reliability(run, q, text)
        elif "vigilance" in q:
            reply = intent_screen(run, q, found, "vigilance", text)
        elif "priorit" in q:
            reply = intent_screen(run, q, found, "priorite", text)
        elif THRESH_RE.search(lower_ascii(text)) and ("%" in text or re.search(r"pour ?cent|taux", q)):
            reply = intent_screen(run, q, found, None, text)
        elif TOP_RE.search(q) or (re.search(r"\bquelles?\b", q) and not METHOD_RE.search(q)
                                  and len([u for u in found if u["level"] == "province"]) == 0):
            reply = intent_top(run, q, found)
        elif len(found) >= 2:
            reply = intent_compare(run, q, found, text)
        elif (found and named_inds(q) and not DROPOUT_RE.search(q) and not METHOD_RE.search(q)
              and not re.search(r"\bprofil\b", q)):
            reply = intent_value(run, found[0], named_inds(q)[0])
        elif found and not METHOD_RE.search(q):
            reply = intent_profile(run, q, found[0])
        elif METHOD_RE.search(q) or re.search(r"\b(taux|indicateur)\b", q):
            reply = intent_method(run, q, text)
        elif found:
            reply = intent_profile(run, q, found[0])
        else:
            reply = HELP
    except Exception:  # noqa: BLE001 - the guided mode must always answer
        import logging

        logging.getLogger("api.agent.guided").exception("mode guidé en échec")
        reply = "Le mode guidé n'a pas pu traiter cette question. " + HELP
    for ev in run.events:
        yield ev
    bad = unverified(reply, run.turn.allowed | {float(x) for x in (*range(0, 21), 80)})  # fixed texts
    async for ev in final_events(reply, run.turn, bad):
        yield ev
