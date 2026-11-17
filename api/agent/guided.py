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
from api.agent.tools_data import LEVEL_FR, M, fold, units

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
    (r"ecoles? fermee|fermeture", "ecoles_fermees_primaire_province"),
    (r"deplace|\bpdi\b", "pdi_enfants"),
    (r"eleves? par (maitre|enseignant)", "eleves_par_maitre_primaire"),
    (r"pauvrete", "incidence_pauvrete"),
]
OFF = re.compile(
    r"\b(ignore[rz]?|oublie[rz]?)\b.*\b(consigne|instruction|regle)s?\b|\b(prompt|consignes?)\b"
    r"|\b(auteur|equipe|developpeur|createur)s?\b|\bqui (t a|a) (cree|fait|developpe)\b"
    r"|\b(blague|poeme|recette|meteo|football|bitcoin)\b"
)
HELP_RE = re.compile(r"^(aide|help|bonjour|salut|bonsoir|merci)\b|\bque (peux|sais) tu\b|\bcomment (t utiliser|ca marche)\b")
METHOD_RE = re.compile(r"\b(methode|definition|defini|calcule|calcul|source|modele|signifie|veut dire|qu est ce)\b")
TOP_RE = re.compile(r"\b(top|classement|classe[rz]?|plus (eleve|forte?s?|touche|haut)|pires?|premieres?|moins (eleve|bas)|plus (faible|bas))")
THRESH_RE = re.compile(
    r"(depass\w*|superieur\w*|plus de|au moins|au[ -]dessus de|inferieur\w*|moins de|en[ -]dessous de)"
    r"\s*(a\s+)?(\d+(?:[.,]\d+)?)\s*(%|pour ?cent|points?)?")


def lower_ascii(text: str) -> str:
    """Lower case without accents, punctuation kept (for numbers and %)."""
    import unicodedata

    return unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode().lower()


def fmt(v: float | None, unit: str | None = "%", d: int = 1) -> str:
    if v is None:
        return "n.d."
    s = f"{v:,.{d}f}".replace(",", " ").replace(".", ",").replace(" ", NB)
    return f"{s}{NB}{unit}" if unit == "%" else (f"{s} {unit}" if unit else s)


def school_year(y: int | None) -> str:
    return f"{y}/{str(y + 1)[2:]}" if y else "n.d."


def quote(s: str) -> str:
    return f"«{NB}{s}{NB}»"


def detect_units(q: str, all_units: dict[str, dict]) -> list[dict]:
    """Units named in the folded question, longest names first, no overlap. Communes only when
    the word appears; on a shared name the province wins unless « région » is written."""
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


def detect_ind(q: str) -> str:
    for pat, ind in IND_WORDS:
        if re.search(pat, q):
            return ind
    return "abandon_primaire"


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
        run("ui_highlight", {"pcodes": [k["pcode"] for k in kept][:60], "label": label[:120]})
    what = {"vigilance": "en vigilance (prévision d'abandon d'au moins 10" + NB + "%)",
            "priorite": "prioritaires (prévision d'au moins 20" + NB + "%, ou d'au moins 10" + NB
                        + "% avec une hausse observée)"}.get(preset or "", "qui remplissent le critère")
    if m and not preset:
        c = filtre["criteres"][0]
        sign = "au moins" if c["op"] == ">=" else "au plus"
        when = f"prévision {school_year(c['annee'])}" if c["annee"] else "dernière année observée"
        what = f"avec {sign} {fmt(c['seuil'])} ({c['indicateur']}, {when})"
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


def intent_top(run: Runner, q: str, found: list[dict]) -> str:
    parent = _parent(found)
    ind = detect_ind(q)
    level = "region" if re.search(r"\bregions\b", q) and "province" not in q else "province"
    nums = [int(x) for x in re.findall(r"\b(\d{1,2})\b", q) if 1 <= int(x) <= 60]
    n = nums[0] if nums else 5
    order = "asc" if re.search(r"moins (eleve|bas)|plus (faible|bas)", q) else "desc"
    args: dict[str, Any] = {"ind": ind, "level": level, "order": order, "n": n}
    if parent:
        args["parent"] = parent["pcode"]
    if not wants_forecast(q) and ind == "abandon_primaire" and re.search(r"\b20(1\d|2[0-3])\b", q):
        args["year"] = int(re.search(r"\b(20(1\d|2[0-3]))\b", q).group(1))
    out = run("rank_units", args)
    if out is None:
        return "Je n'ai pas pu établir ce classement. " + HELP
    items = out["unites"]
    if items:
        run("ui_highlight", {"pcodes": [i["pcode"] for i in items], "label": f"Top {len(items)}{_in(parent)}"[:120]})
        run("make_chart", {"kind": "bar", "ind": ind, "pcodes": [i["pcode"] for i in items][:20]})
    unit = out["indicateur"]["unite"]
    kind = "prévision" if out["type"] == "forecast" else "valeur observée"
    lst = ", ".join(f"{i['nom']} ({fmt(i['valeur'], unit)}{', signalée' if i.get('signalee') else ''})" for i in items)
    sens = "les plus élevées" if order == "desc" else "les plus faibles"
    txt = (f"{out['indicateur']['libelle']}, {kind} {school_year(out['annee'])}, valeurs {sens}{_in(parent)}{NB}: "
           f"{lst}. Médiane sur {out['stats']['n']} {LEVEL_FR[level]}s{NB}: {fmt(out['stats'].get('mediane'), unit)}.")
    if out["type"] == "forecast":
        txt += " L'intervalle de prévision est large{nb}: lisez ces rangs comme des ordres de grandeur.".format(nb=NB)
    return txt


def intent_compare(run: Runner, q: str, found: list[dict]) -> str:
    us = [u for u in found if u["level"] in ("province", "region", "region13", "commune")][:4]
    ind = detect_ind(q)
    out = run("compare_units", {"pcodes": [u["pcode"] for u in us], "inds": [ind]})
    if out is None:
        return "Je n'ai pas pu comparer ces unités. " + HELP
    run("ui_add_to_basket", {"pcodes": [u["pcode"] for u in us]})
    run("ui_highlight", {"pcodes": [u["pcode"] for u in us], "label": "Comparaison"})
    run("make_chart", {"kind": "line", "ind": ind, "pcodes": [u["pcode"] for u in us]})
    line = out["comparaison"][0]
    parts = []
    for v in line["valeurs"]:
        pts = v["points"]
        bits = [f"{fmt(p['valeur'], line['unite'])} en {school_year(p['annee'])}"
                + (" (prévision)" if p["type"] == "forecast" else "") + (" (signalée)" if p.get("signalee") else "")
                for p in pts]
        parts.append(f"{v['nom']}{NB}: " + (", ".join(bits) if bits else "n.d."))
    return f"{line['libelle']}. " + " ; ".join(parts).replace(" ;", NB + ";") + ". Les unités sont ajoutées à la sélection."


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
    head = f"{un['nom']} ({un['niveau']}" + (f", région {un['region']}" if un.get("region") else "") + ")"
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
            txt.append(f"Prévision {school_year(fc['annee'])}{NB}: {fmt(fc['valeur'])}, intervalle à 80{NB}% de "
                       f"{fmt(fc.get('bas'), None)} à {fmt(fc.get('haut'))}.")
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
        if e["indicateur"].startswith("ecoles_fermees"):  # year A counts the closures of A-1
            txt.append(f"Écoles primaires fermées pendant {school_year(o['annee'] - 1)}{NB}: "
                       f"{fmt(o['valeur'], 'écoles', 0)}.")
        else:
            txt.append(f"{e['libelle']}{NB}: {fmt(o['valeur'], e['unite'])} en {school_year(o['annee'])}"
                       + (" (valeur signalée)" if o.get("signalee") else "") + ".")
    if out.get("estimee"):
        txt.append("Certaines valeurs sont estimées (province créée en 2025).")
    return " ".join(txt)


def intent_method(run: Runner, q: str, text: str) -> str:
    out = run("search_docs", {"query": text[:200], "k": 2})
    if not out or not out["passages"]:
        return "Je n'ai pas trouvé de passage de la méthode sur ce point. Voir la page Méthode."
    p = out["passages"][0]
    excerpt = p["texte"][:420].rsplit(" ", 1)[0]
    return f"D'après {quote(p['titre'])}{NB}: {excerpt}…"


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
    out = run("ui_set_view", {"ind": ind, "level": level})
    if out is None:
        out = run("ui_set_view", {"level": level})
        if out is None:
            return "Je n'ai pas pu changer la vue de la carte."
        return f"Carte au niveau {LEVEL_FR[level]}{NB}: cet indicateur n'existe pas à ce niveau."
    return f"Carte au niveau {LEVEL_FR[level]}, indicateur {ind}."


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
        found = detect_units(q, all_units)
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
            reply = intent_compare(run, q, found)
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
