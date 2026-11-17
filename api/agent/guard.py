"""Guards of the answer: every number must come from a tool output, every answer cites its sources.

- `numbers_in` reads the numbers of a French text (decimal comma, spaces between thousands),
  school years (2023/24) and plain years left aside;
- `allowed_numbers` collects the numbers of the tool outputs of the turn (and of the question);
- `unverified` gives the numbers of the answer that none of them explains, with a rounding
  tolerance (27,9 matches 27.89; 28 matches 27.6);
- `citations` turns the `sources` of the tool outputs into contract citations;
- `typo_fr` fixes the French typography of the model's text (non-breaking space before ; : ! ? %,
  no em or en dash).
"""

from __future__ import annotations

import re
from typing import Any, Iterable

from api.agent import schemas as S

_SCHOOL_YEAR = re.compile(r"\b(19|20)\d{2}\s*[/-]\s*\d{2,4}\b")
_YEAR = re.compile(r"(?<![\d,.])(19|20)\d{2}(?![\d,]\d)")
_NUM = re.compile(
    r"(?<![\w,./])(-?\d{1,3}(?:[ \u00a0\u202f]\d{3})+|-?\d+)(?:[,.](\d+))?(?![\w/])"
)


def numbers_in(text: str, keep_years: bool = False) -> list[tuple[str, float, int]]:
    """(raw text, value, number of decimals) of each number of a French text."""
    t = text
    if not keep_years:
        t = _SCHOOL_YEAR.sub(" ", t)
        t = _YEAR.sub(" ", t)
    out = []
    for m in _NUM.finditer(t):
        whole = re.sub(r"[ \u00a0\u202f]", "", m.group(1))
        dec = m.group(2) or ""
        try:
            v = float(f"{whole}.{dec}" if dec else whole)
        except ValueError:
            continue
        out.append((m.group(0).strip(), v, len(dec)))
    return out


def allowed_numbers(*objs: Any) -> set[float]:
    """Numbers of tool outputs (recursively), numbers written in their strings, list lengths, the
    absolute value of each number and the percentage of each share between 0 and 1."""
    out: set[float] = set()

    def add(x: float) -> None:
        out.add(x)
        out.add(abs(x))
        if 0 < abs(x) <= 1:
            out.add(abs(x) * 100)

    def walk(o: Any) -> None:
        if isinstance(o, bool) or o is None:
            return
        if isinstance(o, (int, float)):
            add(float(o))
        elif isinstance(o, str):
            for _, v, _ in numbers_in(o, keep_years=True):
                add(v)
        elif isinstance(o, dict):
            for v in o.values():
                walk(v)
        elif isinstance(o, (list, tuple, set)):
            add(float(len(o)))
            for v in o:
                walk(v)

    for o in objs:
        walk(o)
    return out


def matches(v: float, decimals: int, allowed: Iterable[float]) -> bool:
    tol = 0.5 * 10 ** (-min(decimals, 3)) + 1e-9
    return any(abs(abs(v) - a) <= tol for a in allowed)


def unverified(text: str, allowed: set[float]) -> list[str]:
    out = []
    for raw, v, d in numbers_in(text):
        if not matches(v, d, allowed) and raw not in out:
            out.append(raw)
    return out[:20]


# --------------------------------------------------------------------------- citations

FIXED = {
    "dim_unit": ("methode:decoupage", "Découpage 2025 et provinces estimées", "/methode#decoupage"),
    "modele_evaluation.json": ("methode:modele", "Le modèle de prévision", "/methode#modele-fiabilite"),
    "residus_backtest.json": ("methode:modele", "Le modèle de prévision", "/methode#modele-fiabilite"),
}
ECRETAGE = ("methode:ecretage", "Écrêtage à 0 et taux recalculé", "/methode#ecretage")


def citations(sources: Iterable[str], docs: dict[str, S.Citation], ind_labels: dict[str, str],
              flagged: bool = False) -> list[S.Citation]:
    """Contract citations from the `sources` of the tool outputs, data first, then documents."""
    out: dict[str, S.Citation] = {}
    for s in sources:
        if s.startswith("fct_indicator:"):
            ind = s.split(":", 1)[1]
            cid = f"donnees:{ind}"[:40]
            label = ind_labels.get(ind, ind)
            out.setdefault(cid, S.Citation(id=cid, title=label[:120] or ind, href="/methode#sources"))
        elif s in FIXED:
            cid, title, href = FIXED[s]
            out.setdefault(cid, S.Citation(id=cid, title=title, href=href))
        elif s.startswith("doc:") and s[4:] in docs:
            c = docs[s[4:]]
            out.setdefault(c.id, c)
    if flagged:
        cid, title, href = ECRETAGE
        out.setdefault(cid, S.Citation(id=cid, title=title, href=href))
    return list(out.values())[: S.LIMITS["citations"]]


# --------------------------------------------------------------------------- typography

def typo_fr(text: str) -> str:
    t = text.replace("\u2014", ",").replace("\u2015", ",").replace("\u2013", "-")
    t = re.sub(r"[\u2010-\u2012\u2212]", "-", t)  # hyphen variants (Karo-Peli), minus sign
    t = re.sub(r"[\u200b-\u200f\u2060\ufeff]", "", t)
    t = re.sub(r"[ \t]+,", ",", t)
    t = re.sub(r"(?<=\S)[ \u202f]?([;:!?%])", "\u00a0\\1", t)
    t = re.sub(r"\u00a0([:])(?=//)", r"\1", t)  # keep URLs intact
    t = re.sub(r"«[ \u00a0\u202f]?", "«\u00a0", t)
    t = re.sub(r"[ \u00a0\u202f]?»", "\u00a0»", t)
    return t
