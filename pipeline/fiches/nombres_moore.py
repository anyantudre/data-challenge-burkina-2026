"""Numbers in words, in Mooré (for the translated fiches) and in French (for the spoken form).

Mooré: base forms from the national orthography (a yembre ... a wae, piiga, koabga, tʋsri). The
compound forms (tens, hundreds and their sums) follow the usual pattern "pis-naase la a nii" (48)
but have not been checked by a native speaker yet: `moore()` returns them with `a_valider=True`.
"""

from __future__ import annotations

UNITES = {1: "yembre", 2: "yiibu", 3: "tãabo", 4: "naase", 5: "nu", 6: "yoobe", 7: "yopoe", 8: "nii", 9: "wae"}
# short forms used after pis- (tens), kobs- (hundreds) and tʋs- (thousands)
COURTS = {2: "yiibu", 3: "tã", 4: "naase", 5: "nu", 6: "yoobe", 7: "yopoe", 8: "nii", 9: "wae"}
BASES = {**{n: f"a {w}" for n, w in UNITES.items()}, 10: "piiga", 20: "pisi", 100: "koabga", 1000: "tʋsri"}


def _dizaines(n: int) -> str:
    d, u = divmod(n, 10)
    tete = "" if d == 0 else "piiga" if d == 1 else "pisi" if d == 2 else f"pis-{COURTS[d]}"
    if u == 0:
        return tete
    unite = f"a {UNITES[u]}"
    return unite if not tete else f"{tete.removesuffix('a') if d == 1 else tete} la {unite}"


def _centaines(n: int) -> str:
    c, r = divmod(n, 100)
    tete = "" if c == 0 else "koabga" if c == 1 else f"kobs-{COURTS[c]}"
    if r == 0:
        return tete
    return _dizaines(r) if not tete else f"{tete} la {_dizaines(r)}"


def moore(n: int) -> tuple[str, bool]:
    """Integer 1..9999 in Mooré words, and whether the form still needs a native check."""
    if not 1 <= n <= 9999:
        raise ValueError(f"nombre hors plage : {n}")
    if n in BASES:
        return BASES[n], False
    m, r = divmod(n, 1000)
    tete = "" if m == 0 else "tʋsri" if m == 1 else f"tʋs-{COURTS[m]}"
    if r == 0:
        return tete, True
    return (_centaines(r) if not tete else f"{tete} la {_centaines(r)}"), True


FR_UNITES = ["zéro", "un", "deux", "trois", "quatre", "cinq", "six", "sept", "huit", "neuf", "dix", "onze",
             "douze", "treize", "quatorze", "quinze", "seize"]
FR_DIZAINES = {2: "vingt", 3: "trente", 4: "quarante", 5: "cinquante", 6: "soixante", 8: "quatre-vingt"}


def _fr_0_99(n: int) -> str:
    if n <= 16:
        return FR_UNITES[n]
    if n < 20:
        return "dix-" + FR_UNITES[n - 10]
    d, u = divmod(n, 10)
    if d in (7, 9):  # soixante-dix, quatre-vingt-dix
        base = FR_DIZAINES[d - 1]
        reste = 10 + u
        lien = "-et-" if d == 7 and u == 1 else "-"
        return base + lien + _fr_0_99(reste)
    base = FR_DIZAINES[d]
    if u == 0:
        return base + ("s" if d == 8 else "")
    if u == 1 and d != 8:
        return base + "-et-un"
    return base + "-" + FR_UNITES[u]


def francais(n: int) -> str:
    """Integer 0..9999 in French words (1990 spelling, with hyphens)."""
    if not 0 <= n <= 9999:
        raise ValueError(f"nombre hors plage : {n}")
    if n < 100:
        return _fr_0_99(n)
    m, r = divmod(n, 1000)
    parts = []
    if m:
        parts.append("mille" if m == 1 else _fr_0_99(m) + "-mille")
    c, r2 = divmod(r, 100)
    if c:
        cent = "cent" if c == 1 else _fr_0_99(c) + "-cent" + ("s" if r2 == 0 else "")
        parts.append(cent)
    if r2:
        parts.append(_fr_0_99(r2))
    return "-".join(parts)
