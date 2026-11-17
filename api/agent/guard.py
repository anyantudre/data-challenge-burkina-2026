"""Guards of the answer: every number must come from a tool output, every answer cites its sources.

- `numbers_in` reads the numbers of a French text (decimal comma, spaces between thousands),
  school years (2023/24) left aside, and a plain year (1900 to 2099) only when the tools gave it
  or a year word announces it (en 2023, année 2023, depuis 2019, de 2018 à 2022);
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
# A plain year is announced by a year word just before it (\u00ab en 2023 \u00bb, \u00ab l'ann\u00e9e 2023 \u00bb,
# \u00ab depuis 2019 \u00bb), or it is one end of \u00ab de 2018 \u00e0 2022 \u00bb.
_YEAR_WORD = re.compile(r"\b(?:en|ann[\u00e9e]es?|depuis)[ \u00a0\u202f]+$", re.I)
_YEAR_RANGE = re.compile(
    r"\bde[ \u00a0\u202f]+((?:19|20)\d{2})[ \u00a0\u202f]+(?:\u00e0|au)[ \u00a0\u202f]+((?:19|20)\d{2})\b", re.I)
_NUM = re.compile(
    r"(?<![\w,./])(-?\d{1,3}(?:[ \u00a0\u202f]\d{3})+|-?\d+)(?:[,.](\d+))?(?![\w/])"
)


def _blank(text: str, spans: list[tuple[int, int]]) -> str:
    """`text` with each span replaced by spaces (the offsets of the other numbers do not move)."""
    chars = list(text)
    for a, b in spans:
        chars[a:b] = " " * (b - a)
    return "".join(chars)


def _year_spans(text: str, allowed: set[float] | None) -> list[tuple[int, int]]:
    """Plain years to leave aside: given by the tools (`allowed`), announced by a year word, or
    ends of \u00ab de AAAA \u00e0 AAAA \u00bb. Any other four-digit number (\u00ab 2024 enfants \u00bb) stays a number."""
    spans = []
    for m in _YEAR_RANGE.finditer(text):
        spans += [m.span(1), m.span(2)]
    for m in _YEAR.finditer(text):
        if (allowed is not None and float(m.group(0)) in allowed) or _YEAR_WORD.search(text[:m.start()]):
            spans.append(m.span())
    return spans


def numbers_in(text: str, keep_years: bool = False,
               allowed: set[float] | None = None) -> list[tuple[str, float, int]]:
    """(raw text, value, number of decimals) of each number of a French text.

    Unless `keep_years`, school years (2023/24) are left aside, and so is a plain year in
    `allowed` or announced by a year word (`_year_spans`)."""
    t = text
    if not keep_years:
        t = _blank(t, [m.span() for m in _SCHOOL_YEAR.finditer(t)])
        t = _blank(t, _year_spans(t, allowed))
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
    for raw, v, d in numbers_in(text, allowed=allowed):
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


# --------------------------------------------------------------------------- counts

_COUNT = re.compile(r"(?<![\d,.])(\d{1,3})\s+(provinces?|unit\u00e9s?|r\u00e9gions?|communes?)\b", re.I)
_SCREEN_WORDS = re.compile(r"vigilance|priorit|retenu|filtr|crit\u00e8re|d\u00e9pass|rempliss|seuil", re.I)
_SENTENCE = re.compile(r"[^.!?\n]+[.!?\n]*")


def wrong_counts(text: str, n_kept: int | None, n_unevaluable: int | None = None) -> list[str]:
    """Counts \u00ab N provinces \u00bb said of a filter result that are not the number of kept (or not
    evaluable) units. Only sentences that speak of the filter are read; \u00ab sur N \u00bb is the total."""
    if n_kept is None:
        return []
    ok = {n_kept} | ({n_unevaluable} if n_unevaluable is not None else set())
    out: list[str] = []
    for sent in _SENTENCE.findall(text):
        if not _SCREEN_WORDS.search(sent):
            continue
        for m in _COUNT.finditer(sent):
            if int(m.group(1)) in ok or m.group(0) in out:
                continue
            if sent[: m.start()].rstrip().endswith("sur"):
                continue
            out.append(m.group(0))
    return out


# --------------------------------------------------------------------------- content filters

# <co(1 :[0])>, </co : 1 :[0]>, <br>, <b>... : markup of a model never reaches the reader.
_TAG = re.compile(r"</?[A-Za-z][\w-]*[^<>\n]{0,60}>")
_QUOTED = re.compile(r"\u00ab\s*([^\u00ab\u00bb]{12,}?)\s*\u00bb|\u201c([^\u201c\u201d]{12,}?)\u201d|\"([^\"]{12,}?)\"")
_QUOTE_WORDS = re.compile(
    r"\b(citation|proverbe|comme (le )?disait|disait|a (dit|\u00e9crit)|selon l'auteur|\u00e9crivain|philosophe|"
    r"po\u00e8te|maxime|adage)\b", re.I)
_CONFIDENCE = re.compile(r"(intervalles?) de confiance", re.I)


def strip_tags(text: str) -> str:
    return re.sub(r"[ \t]{2,}", " ", _TAG.sub(" ", text))


def _fold(s: str) -> str:
    import unicodedata

    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", " ", s).strip()


def strip_quotes(text: str, tool_texts: Iterable[str] = ()) -> tuple[str, bool]:
    """Remove the sentences that quote a text no tool gave (a famous author, a proverb), and the
    sentence that follows a removed quotation when it is only a name. Returns (text, removed)."""
    pool = " ".join(_fold(t) for t in tool_texts)
    removed = False

    def cut(m: re.Match) -> str:
        nonlocal removed
        q = _fold(next(g for g in m.groups() if g))
        if q and q not in pool:
            removed = True
            return "\u0000"
        return m.group(0)

    t = _QUOTED.sub(cut, text)
    # The attribution left after a removed quotation: \u00ab ... \u00bb Victor Hugo. / (Victor Hugo)
    t = re.sub(r"\u0000[ ,\u00a0]*(?:[-\u2013\u2014][ \u00a0]*)?\(?(?:[A-Z\u00c0-\u00dd][\w'\u2019-]*[ \u00a0]?){1,4}\)?[ \u00a0]*[.,;]?",
               "\u0000", t)
    kept = []
    for sent in _SENTENCE.findall(t):
        if "\u0000" in sent or _QUOTE_WORDS.search(sent):
            removed = True
            rest = sent.replace("\u0000", "").strip()
            # Keep what follows a removed quotation in the same sentence when it holds data.
            if "\u0000" in sent and re.search(r"\d", rest) and not _QUOTE_WORDS.search(rest):
                kept.append(" " + rest + " ")
            continue
        kept.append(sent)
    return re.sub(r"[ \t]{2,}", " ", "".join(kept)).strip(), removed


def tool_strings(o: Any) -> list[str]:
    """Every string of a tool output (recursively)."""
    out: list[str] = []

    def walk(x: Any) -> None:
        if isinstance(x, str):
            out.append(x)
        elif isinstance(x, dict):
            for v in x.values():
                walk(v)
        elif isinstance(x, (list, tuple)):
            for v in x:
                walk(v)

    walk(o)
    return out


def plain_names(text: str, unit_names: dict[str, str], ind_labels: dict[str, str]) -> str:
    """Technical ids out of the text: pcodes become names, indicator ids become labels."""
    t = re.sub(r"\s*\((?:BF\d{2,8}|R13_BF\d{2})\)", "", text)
    t = re.sub(r"\b(BF\d{2,8}|R13_BF\d{2})\b", lambda m: unit_names.get(m.group(1), m.group(1)), t)
    for ind in sorted(ind_labels, key=len, reverse=True):
        if "_" in ind and ind in t:
            lab = ind_labels[ind]
            t = re.sub(rf"\b{re.escape(ind)}\b", lab[:1].lower() + lab[1:], t)
    return t


# --------------------------------------------------------------------------- unusable answers

# Pieces of JSON or of markup left in a text: ["…, …"], "…">, {"…, "clé": valeur, \n, ```.
_RESIDUE = re.compile(
    r"\[\s*\"|\"\s*\]|\{\s*\"|\"\s*\}|\"/?>|</?\"|\"[a-z_]{2,30}\"\s*:\s*[\"\[{\d-]|\\[nt\"]|```")
# Keys of the tool outputs and raw ids: never words of a French answer.
_TECH = re.compile(
    r"\b[a-z]+(?:_[a-z0-9]+)+\b|(?<![^\W\d_])libelle(?![^\W\d_])|\bpcodes?\b|\bnull\b|\b(?:true|false)\b"
    r"|(?:R13_)?BF\d{2,8}", re.I)
_WORD = re.compile(r"[^\W\d_]{2,}")
_ODD = set(r"[]{}<>|\^~`@$")
# Bold, italics and titles of Markdown: the panel shows plain text.
_MD = re.compile(r"\*\*(?=\S)(.+?)(?<=\S)\*\*|__(?=\S)(.+?)(?<=\S)__")


NBSP = chr(0xA0)
_TABLE_ROW = re.compile(r"^[ \t]*\|(.*)\|?[ \t]*$")
_TABLE_RULE = re.compile(r"^[\s|:\-]+$")


def _cells(line: str) -> list[str]:
    inner = line.strip().strip("|")
    return [c.strip() for c in inner.split("|")]


def _table_lines(rows: list[str]) -> list[str]:
    """A Markdown table as plain lines: « Loroum : 34,3 % », the header as an introduction."""
    cells = [_cells(r) for r in rows if not _TABLE_RULE.match(r)]
    has_head = len(rows) > 1 and bool(_TABLE_RULE.match(rows[1]))
    head = cells[0] if has_head and cells else []
    body = cells[1:] if head else cells
    out: list[str] = []
    if head and len(head) >= 2 and any(head[1:]):
        by = f", par {head[0][:1].lower() + head[0][1:]}" if head[0] else ""
        out.append(", ".join(h for h in head[1:] if h) + by + NBSP + ":")
    lines = []
    for row in body:
        if not any(row):
            continue
        first, rest = row[0], row[1:]
        if len(rest) <= 1:
            vals = [c for c in rest if c]
        else:  # several columns: each value with the name of its column
            vals = [(f"{head[i + 1]} {c}" if head and i + 1 < len(head) and head[i + 1] else c)
                    for i, c in enumerate(rest) if c]
        lines.append(f"{first}{NBSP}: {', '.join(vals)}" if first and vals else (first or ", ".join(vals)))
    # A list in French: a semicolon between the rows, a full stop after the last one.
    return out + [s + (";" if i < len(lines) - 1 else ".") for i, s in enumerate(lines)]


def plain_text(text: str) -> str:
    """Markdown out of a model's text, the panel shows plain text: emphasis and titles
    (« **Yagha** » reads « Yagha »), bullets, and tables (one line per row, « Loroum : 34,3 % »)."""
    t = _MD.sub(lambda m: m.group(1) or m.group(2), text)
    t = re.sub(r"(?m)^[ \t]*#{1,6}[ \t]+", "", t)
    t = re.sub(r"(?m)^[ \t]*(?:[*+\u2022]|-(?!\d))[ \t]+", "", t)
    lines, out, block = t.split("\n"), [], []
    for line in lines + [""]:
        if _TABLE_ROW.match(line) and line.count("|") >= 2:
            block.append(line)
            continue
        if block:
            out += _table_lines(block) if len(block) >= 2 else block
            block = []
        out.append(line)
    return "\n".join(out[:-1])


def _odd(ch: str) -> bool:
    """A character no French answer needs: brackets, braces, pipes, controls, private use, letters
    of another script (a model that switches language mid-answer)."""
    import unicodedata

    if ch in _ODD or unicodedata.category(ch) in ("Cc", "Co", "Cn", "Cs"):
        return True
    return ch.isalpha() and ord(ch) > 0x24F


def residue(text: str) -> bool:
    """JSON or markup left in a raw model text, even when polishing would hide part of it."""
    return bool(_RESIDUE.search(strip_tags(text or "")))


_TAIL_START = re.compile(r"[!@<{\[|`]|\b[a-z]+_[a-z_]+\(|(?:R13_)?BF\d{2,8}")


def trim_tail(raw: str) -> str | None:
    """The answer without a residue at its very end only (« … 801 497 habitants de 5 à 14 ans.
    !include @ui_select_unit(pcode=BF1300) »): the readable text before it, when it ends a sentence
    and the residue is short, else None (the whole answer is then rejected)."""
    t = (raw or "").rstrip()
    cands = []
    if "\n" in t:
        cands.append(t.rsplit("\n", 1)[0])
    tail_from = max(0, len(t) - 160)
    if m := _TAIL_START.search(t, tail_from):
        cands.append(t[: m.start()])
    for c in cands:
        c = c.rstrip()
        if len(t) - len(c) > 120 or len(c) < 40 or not re.search(r"[.!?)»]$", c):
            continue
        if not unusable(plain_text(c)) and not residue(c):
            return c
    return None


def unusable(text: str) -> list[str]:
    """Why a model's text cannot be shown (empty list when it can): JSON or markup residue, technical
    keys or raw ids, too short to be a sentence, unusual characters, too few letters. Calibrated
    on real French answers with figures, percentages, school years, « » quotations and Markdown
    emphasis, which pass."""
    t = strip_tags(text or "").strip()
    reasons: list[str] = []
    words = _WORD.findall(t)
    ends = bool(re.search(r"[.!?)\u00bb\u2026]\s*$", t))
    if not any(len(w) >= 4 for w in words) or len(words) < 2 or (len(words) < 3 and not ends):
        reasons.append("trop court")
    elif len(words) < 6 and not ends:
        reasons.append("pas une phrase")
    if residue(t):
        reasons.append("résidu de JSON ou de balise")
    tech = _TECH.findall(t)
    if re.search(r"BF\d{2,8}[^\W\d_]|[^\W\d_]BF\d{2,8}", t) or len(tech) >= 2:
        reasons.append("clés techniques")
    visible = re.sub(r"\s", "", t)
    if visible:
        if sum(map(_odd, visible)) / len(visible) > 0.03:
            reasons.append("caractères inhabituels")
        # « Loroum : 34,3 % en 2023/24 ; Yagha : 22,8 % en 2023/24. » has a third of letters.
        if sum(ch.isalpha() for ch in visible) / len(visible) < 0.25:
            reasons.append("trop peu de lettres")
    return reasons


# --------------------------------------------------------------------------- typography

def _half_up(raw: str) -> str:
    from decimal import ROUND_HALF_UP, Decimal

    v = Decimal(raw.replace(",", "."))
    return f"{v.quantize(Decimal('0.1'), rounding=ROUND_HALF_UP)}".replace(".", ",")


def _school_year(m: re.Match) -> str:
    a, b = m.group(1), m.group(2) or m.group(3)
    return f"{a}/{b}" if int(b) == (int(a) + 1) % 100 else m.group(0)


def typo_fr(text: str) -> str:
    t = strip_tags(text)
    # One decimal for a rate, half up like the interface: 27,25 % -> 27,3 %.
    t = re.sub(r"(?<![\d,.])(\d+,\d{2,})(?=[ \u00a0\u202f]?%)", lambda m: _half_up(m.group(1)), t)
    # School years: 2018-2019, 2018/2019 or 2018-19 -> 2018/19.
    t = re.sub(r"\b((?:19|20)\d{2})\s*[-/\u2013]\s*(?:(?:19|20)(\d{2})|(\d{2}))\b", _school_year, t)
    t = _CONFIDENCE.sub(lambda m: f"{m.group(1)} de pr\u00e9vision \u00e0 80\u00a0%", t)
    t = t.replace("\u2014", ",").replace("\u2015", ",").replace("\u2013", "-")
    t = re.sub(r"[\u2010-\u2012\u2212]", "-", t)  # hyphen variants (Karo-Peli), minus sign
    t = re.sub(r"[\u200b-\u200f\u2060\ufeff]", "", t)
    t = re.sub(r"[ \t]+,", ",", t)
    t = re.sub(r"(?<=\S)[ \u202f]?([;:!?%])", "\u00a0\\1", t)
    t = re.sub(r"\u00a0([:])(?=//)", r"\1", t)  # keep URLs intact
    t = re.sub(r"«[ \u00a0\u202f]?", "«\u00a0", t)
    t = re.sub(r"[ \u00a0\u202f]?»", "\u00a0»", t)
    return t
