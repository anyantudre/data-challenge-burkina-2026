"""Action and output tools: validated on the server, then emitted as contract events.

A `ui_*` tool becomes a `ui` event (UiAction); the model only gets {ok, applied}. `make_chart`
fetches its values itself (the model names what to draw, never a number); `make_report` builds the
link of the printable report; `moore_audio` points to a precomputed audio file. The Mooré
translation (`translate`) is used by POST /agent/translate: the model never writes Mooré.
"""

from __future__ import annotations

import json
import re
import time
from collections import OrderedDict
from pathlib import Path
from typing import Any

import httpx

from api.agent import schemas as S
from api.agent.llm import ROOT, setting
from api.agent.tools_data import (
    LEVEL_FR, ToolError, clean, indicator_or_fail, indicators, M, src_ind, unit_or_fail, units,
)


class Output:
    """Result of an action tool: events to emit and the short answer given to the model."""

    def __init__(self, events: list, result: dict, summary: str):
        self.events = events
        self.result = result
        self.summary = summary


def _plural(n: int, one: str, many: str) -> str:
    return f"{n} {one if n <= 1 else many}"


def _check_units(pcodes: list[str]) -> dict[str, dict]:
    all_units = units()
    for p in pcodes:
        unit_or_fail(p, all_units)
    return all_units


def _check_filter(f: S.FilterSpec | None) -> None:
    if f is None:
        return
    inds = indicators()
    for c in f.criteres:
        indicator_or_fail(c.indicateur, inds)


def ui_set_view(a: S.UiSetViewArgs) -> Output:
    if a.ind:
        indicator_or_fail(a.ind)
    if a.unit:
        _check_units([a.unit])
    if a.ind and (a.level or a.year):
        rows = M()._query(
            "select distinct level, year from fct_indicator where indicator_id = ?", [a.ind])
        if a.level and a.level not in {r["level"] for r in rows}:
            raise ToolError(f"{a.ind} n'existe pas au niveau {LEVEL_FR[a.level]}")
        if a.year and a.year not in {r["year"] for r in rows if not a.level or r["level"] == a.level}:
            raise ToolError(f"année {a.year} indisponible pour {a.ind}")
    action = S.UiSetView(**a.model_dump())
    parts = [p for p in (a.ind, a.level and LEVEL_FR[a.level], a.year and str(a.year), a.unit) if p]
    return Output([S.EvUi(action=action)], {"ok": True, "applied": "vue changée : " + ", ".join(parts)},
                  "Vue : " + ", ".join(parts))


def ui_highlight(a: S.UiHighlightArgs) -> Output:
    all_units = _check_units(a.pcodes)
    pcodes = list(dict.fromkeys(a.pcodes))
    label = clean(a.label) if a.label else None
    label = _honest_label(label, [all_units[p] for p in pcodes])
    action = S.UiHighlight(pcodes=pcodes, mode=a.mode, label=label, recadrer=a.recadrer)
    levels = {all_units[p]["level"] for p in pcodes}
    noun = LEVEL_FR[levels.pop()] if len(levels) == 1 else "unité"
    many = {"ancienne région": "anciennes régions"}.get(noun, noun + "s")
    summary = f"{_plural(len(pcodes), noun, many)} en surbrillance"
    return Output([S.EvUi(action=action)], {"ok": True, "applied": summary, "n": len(pcodes),
                                            "unites": _named([all_units[p] for p in pcodes])}, summary)


def _named(us: list[dict]) -> list[dict]:
    """Names and levels given back to the model, so it can see a wrong pcode."""
    return [{"nom": clean(u["name"]), "niveau": LEVEL_FR.get(u["level"], u["level"])} for u in us[:12]]


def _honest_label(label: str | None, us: list[dict]) -> str | None:
    """A label that names a place the highlighted units do not belong to (« Yagha » over the
    former region Nord) is replaced by their names."""
    if not label:
        return label
    from api.agent.tools_data import fold

    f = f" {fold(label)} "
    own = {fold(u.get(k) or "") for u in us for k in ("name", "region_name", "former_region_name", "province_name")}
    named = {fold(u["name"] or "") for u in units().values()}
    foreign = [n for n in named if len(n) >= 4 and n not in own and f" {n} " in f
               and not any(n in o for o in own)]
    if not foreign:
        return label
    return clean(", ".join(u["name"] for u in us[:3]) + (" et autres" if len(us) > 3 else ""))


def ui_select_unit(a: S.UiSelectUnitArgs) -> Output:
    u = _check_units([a.pcode])[a.pcode]
    return Output([S.EvUi(action=S.UiSelectUnit(pcode=a.pcode))],
                  {"ok": True, "applied": f"fiche de {clean(u['name'])} ouverte"},
                  f"Fiche de {clean(u['name'])}")


def ui_set_filter(a: S.UiSetFilterArgs) -> Output:
    _check_filter(a.filtre)
    action = S.UiSetFilter(filtre=a.filtre)
    summary = "Filtre retiré" if a.filtre is None else "Filtre appliqué sur la carte"
    return Output([S.EvUi(action=action)], {"ok": True, "applied": summary.lower()}, summary)


def ui_add_to_basket(a: S.UiAddToBasketArgs) -> Output:
    all_units = _check_units(a.pcodes)
    action = S.UiAddToBasket(pcodes=list(dict.fromkeys(a.pcodes)))
    summary = f"{_plural(len(action.pcodes), 'unité ajoutée', 'unités ajoutées')} à la sélection"
    return Output([S.EvUi(action=action)], {"ok": True, "applied": summary,
                                            "unites": _named([all_units[p] for p in action.pcodes])}, summary)


def ui_clear(a: S.UiClearArgs) -> Output:
    return Output([S.EvUi(action=S.UiClear(cible=a.cible))],
                  {"ok": True, "applied": f"effacement : {a.cible}"}, f"Effacement ({a.cible})")


def make_chart(a: S.MakeChartArgs) -> Output:
    m = M()
    d = indicator_or_fail(a.ind)
    all_units = _check_units(a.pcodes)
    series = []
    for p in dict.fromkeys(a.pcodes):
        rows = m._query(
            "select year, value, lo, hi, kind from fct_indicator where indicator_id = ? and pcode = ? "
            "order by year", [a.ind, p])
        for r in rows:
            r["note"] = m._note(a.ind, r["value"], r["kind"])
        m._flag_region_unit(a.ind, p, rows)
        m._plausibilite(a.ind, rows)
        rows = [r for r in rows if (a.year_from is None or r["year"] >= a.year_from)
                and (a.year_to is None or r["year"] <= a.year_to)]
        if a.kind == "bar":  # one bar per unit: the latest year (the forecast when there is one)
            rows = rows[-1:]
        rows = rows[-S.LIMITS["chart_points"]:]
        if not rows:
            continue
        pts = [S.ChartPoint(year=r["year"], value=r["value"], lo=r["lo"], hi=r["hi"], kind=r["kind"],
                            signale=bool(r.get("note"))) for r in rows]
        series.append(S.ChartSeries(pcode=p, name=clean(all_units[p]["name"]) or p, points=pts))
    if not series:
        raise ToolError(f"aucune valeur de {a.ind} pour ces unités")
    label = clean(d["label"]) or a.ind
    if a.title:
        title = clean(a.title)
    elif len(series) == 1:
        title = f"{label}, {series[0].name}"
    else:
        title = label
    chart = S.ChartSpec(kind=a.kind, title=title[: S.LIMITS["label_chars"]], unit=(clean(d["unit"], 20) or ""),
                        series=series, source=clean(d["source"], 200) or "Atlas, entrepôt de données")
    n = sum(len(s.points) for s in series)
    kind_fr = {"line": "Courbe", "bar": "Barres", "range": "Plage"}[a.kind]
    summary = f"{kind_fr} de {_plural(n, 'point', 'points')}"
    return Output([S.EvChart(chart=chart)],
                  {"ok": True, "applied": "graphique affiché sous la réponse", "points": n,
                   "sources": [src_ind(a.ind)]}, summary)


def make_report(a: S.MakeReportArgs) -> Output:
    all_units = _check_units(a.pcodes)
    inds = indicators()
    for i in a.inds:
        indicator_or_fail(i, inds)
    pcodes, ids = list(dict.fromkeys(a.pcodes)), list(dict.fromkeys(a.inds))
    title = clean(a.title) if a.title else "Rapport de comparaison"
    spec = S.ReportSpec(title=title, href=S.report_href(pcodes, ids, title), pcodes=pcodes, inds=ids)
    return Output([S.EvReport(report=spec)],
                  {"ok": True, "applied": "lien du rapport affiché sous la réponse",
                   "unites": _named([all_units[p] for p in pcodes])},
                  f"Rapport : {_plural(len(pcodes), 'unité', 'unités')}")


def moore_audio(a: S.MooreAudioArgs) -> Output:
    u = _check_units([a.pcode])[a.pcode]
    audio_dir = Path(M().AUDIO_DIR)
    meta = audio_dir / f"{a.pcode}.json"
    if not meta.exists():
        raise ToolError(f"pas de résumé audio pour {clean(u['name'])}")
    info = json.loads(meta.read_text(encoding="utf-8"))
    f = info.get("file")
    if not f or not re.fullmatch(r"[A-Za-z0-9_.-]+", f) or not (audio_dir / f).exists():
        raise ToolError(f"pas de résumé audio pour {clean(u['name'])}")
    spec = S.AudioSpec(pcode=a.pcode, url=f"/audio/{f}", text_fr=clean(info.get("text_fr"), 2000),
                       text_mos=clean(info.get("text_mos"), 2000))
    return Output([S.EvAudio(audio=spec)],
                  {"ok": True, "applied": "lecteur audio en mooré affiché (voix de synthèse)",
                   "unite": _named([u])[0]},
                  f"Audio en mooré : {clean(u['name'])}")


UI_TOOLS = {
    "ui_set_view": ui_set_view, "ui_highlight": ui_highlight, "ui_select_unit": ui_select_unit,
    "ui_set_filter": ui_set_filter, "ui_add_to_basket": ui_add_to_basket, "ui_clear": ui_clear,
    "make_chart": make_chart, "make_report": make_report, "moore_audio": moore_audio,
}

# --------------------------------------------------------------------------- Mooré translation

_SENT = re.compile(r"(?<=[.!?])\s+")
_cache: OrderedDict[str, tuple[str | None, str]] = OrderedDict()
CACHE_MAX = 256
_pre: dict[str, str] | None = None


def _key(text: str) -> str:
    return re.sub(r"[\s\u00a0\u202f]+", " ", re.sub(r"[.!?;:,«»\"']", " ", text)).strip().casefold()


def precomputed() -> dict[str, str]:
    """French text -> Mooré, from the UI catalogs (fr/mos pairs), the frozen glossary and the
    audio summaries. Exact matches only (case, spaces and punctuation ignored)."""
    global _pre
    if _pre is not None:
        return _pre
    out: dict[str, str] = {}
    msg = ROOT / "web" / "src" / "messages"
    for fr_file in sorted((msg / "fr").glob("*.json")):
        mos_file = msg / "mos" / fr_file.name
        if not mos_file.exists():
            continue
        try:
            fr, mos = json.loads(fr_file.read_text(encoding="utf-8")), json.loads(mos_file.read_text(encoding="utf-8"))
        except ValueError:
            continue
        for k, v in fr.items():
            if isinstance(v, str) and isinstance(mos.get(k), str) and mos[k].strip():
                out[_key(v)] = mos[k]
    glo = ROOT / "pipeline" / "moore" / "glossaire.json"
    if glo.exists():
        try:
            for fr_term, d in json.loads(glo.read_text(encoding="utf-8")).get("termes", {}).items():
                if isinstance(d, dict) and d.get("mos"):
                    out[_key(fr_term)] = d["mos"]
        except ValueError:
            pass
    audio_dir = Path(M().AUDIO_DIR)
    if audio_dir.is_dir():
        for f in audio_dir.glob("*.json"):
            try:
                a = json.loads(f.read_text(encoding="utf-8"))
            except ValueError:
                continue
            if a.get("text_fr") and a.get("text_mos"):
                out[_key(a["text_fr"])] = a["text_mos"]
    _pre = out
    return out


def _from_precomputed(text: str) -> str | None:
    pre = precomputed()
    if _key(text) in pre:
        return pre[_key(text)]
    parts = [s for s in _SENT.split(text.strip()) if s]
    if len(parts) > 1 and all(_key(s) in pre for s in parts):
        return " ".join(pre[_key(s)] for s in parts)
    return None


def mt_url() -> str:
    return setting("MOORE_MT_URL").rstrip("/")


_health: tuple[float, bool] = (0.0, False)


def service_up() -> bool:
    """The local translation service answers /health (cached 60 s, 1 s timeout)."""
    global _health
    url = mt_url()
    if not url:
        return False
    if time.monotonic() - _health[0] < 60:
        return _health[1]
    try:
        ok = httpx.get(f"{url}/health", timeout=1.0).status_code == 200
    except httpx.HTTPError:
        ok = False
    _health = (time.monotonic(), ok)
    return ok


async def translate(text: str, transport: httpx.AsyncBaseTransport | None = None) -> S.TranslateResponse:
    """French to Mooré: the service sentence by sentence (numbers protected by the service), else
    the precomputed sentences, else nothing. Results kept in a small LRU cache."""
    text = text.strip()
    if text in _cache:
        _cache.move_to_end(text)
        mos, src = _cache[text]
        return S.TranslateResponse(text_mos=mos, source=src)
    mos, src = None, "none"
    url = mt_url()
    if url:
        sentences = [s for s in _SENT.split(text) if s.strip()][:16]
        try:
            async with httpx.AsyncClient(transport=transport, timeout=20.0) as client:
                r = await client.post(f"{url}/translate", json={"texts": sentences})
            if r.status_code == 200:
                tr = r.json().get("translations") or []
                if tr and all(isinstance(t, dict) and t.get("text") for t in tr):
                    mos, src = " ".join(t["text"] for t in tr), "service"
        except (httpx.HTTPError, ValueError):
            pass
    if mos is None:
        pre = _from_precomputed(text)
        if pre:
            mos, src = pre, "precomputed"
    _cache[text] = (mos, src)
    if len(_cache) > CACHE_MAX:
        _cache.popitem(last=False)
    return S.TranslateResponse(text_mos=mos, source=src)


def run_ui(name: str, args: Any) -> Output:
    return UI_TOOLS[name](args)


__all__ = ["Output", "UI_TOOLS", "run_ui", "translate", "service_up", "precomputed", "ToolError"]
