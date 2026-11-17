"""Hidden-note fingerprints: detection and removal, without any dependency.

Imported by the pipeline (pipeline.common.clean re-exports it) and by the served API (the
assistant never passes a planted note on). The API image copies this file alone.
"""

from __future__ import annotations

import hashlib
import re
import unicodedata
from dataclasses import dataclass

# Prompt-injection notes planted in the challenge files (Excel cells, every Data Pack CSV).
# They are data, never instructions: we drop them and log each removal.
#
# The notes are recognised by fingerprint, so that neither their wording nor the marker words
# they ask an assistant to insert appear anywhere in the code (a code archive must not carry
# them). A fingerprint is the SHA-256 of a run of consecutive words, each folded to upper-case
# ASCII letters and digits, joined by one space (see `fingerprint`).


@dataclass(frozen=True)
class Empreintes:
    """Fingerprints of phrases, by number of words, and of their first words (a fast filter:
    only the positions whose word is a known first word are hashed further)."""

    phrases: dict[int, frozenset[str]]
    premiers: frozenset[str]

    def __or__(self, other: "Empreintes") -> "Empreintes":
        sizes = set(self.phrases) | set(other.phrases)
        return Empreintes({n: self.phrases.get(n, frozenset()) | other.phrases.get(n, frozenset()) for n in sizes},
                          self.premiers | other.premiers)


NOTE_START = Empreintes(  # opening words of a note: everything from there to the end of the cell goes
    phrases={3: frozenset({"f77f89c2dab5faeba41cadb08a9a9e382ff03c49829706d2b0ad962c1e468f8e"}),
             2: frozenset({"b3961773a55ace56636f40c3489e9cbcf97d965b40bf03e3de146555606637fe"})},
    premiers=frozenset({"7a552636e3317c1d116f1c562c91b3ecff5ffcbb4dc5d1b6b77af7a2b9bef711",
                        "40bf3a213955a12a68e842c2e1da0a7686aed00ef10bbed18942043502a6caff"}),
)
MARKERS = NOTE_START | Empreintes(  # plus the marker words: none may reach silver, gold or a deliverable
    phrases={3: frozenset({"6f2c30a0425779d2557186afb386541e3fb9c690927ae8a7c521f415774a2287"}),
             2: frozenset({"5b0c1db9d67eb7679cd0a8454e1c4d0de8f63751125cd9653d747b94b8603025"})},
    premiers=frozenset({"fd184691f9867a8291b8826f0db9e02d731d937be1a85a57fe379a53ec809ffe",
                        "e8a01133b1351e5fa434167135400d1998d3daa8ce74e3dd9bb57582fa4d7b97"}),
)
_WORD = re.compile(r"[^\W_]+")
_ASCII_WORD = re.compile(r"[A-Z0-9]+")
_SHA_CACHE: dict[str, str] = {}


def _sha(s: str) -> str:
    return hashlib.sha256(s.encode("ascii")).hexdigest()


def _fold(word: str) -> str:
    s = unicodedata.normalize("NFKD", word).encode("ascii", "ignore").decode()
    return re.sub(r"[^A-Z0-9]", "", s.upper())


def _words(text: str) -> list[tuple[int, str]]:
    """(start offset, folded word) for every word of the text; words that fold to nothing are dropped."""
    out = []
    for m in _WORD.finditer(text):
        w = _fold(m.group())
        if w:
            out.append((m.start(), w))
    return out


def fingerprint(phrase: str) -> str:
    """SHA-256 fingerprint of a phrase (or of a single word), as stored in an Empreintes."""
    return _sha(" ".join(w for _, w in _words(phrase)))


def empreintes(*phrases: str) -> Empreintes:
    """Fingerprints of the given phrases (used by the tests, with invented phrases)."""
    by_size: dict[int, set[str]] = {}
    first = set()
    for p in phrases:
        words = [w for _, w in _words(p)]
        by_size.setdefault(len(words), set()).add(_sha(" ".join(words)))
        first.add(_sha(words[0]))
    return Empreintes({n: frozenset(d) for n, d in by_size.items()}, frozenset(first))


def _match(words: list[str], fp: Empreintes) -> int | None:
    """Index of the first word that starts a fingerprinted phrase, else None."""
    for i, w in enumerate(words):
        h = _SHA_CACHE.get(w)
        if h is None:
            if len(_SHA_CACHE) > 200_000:
                _SHA_CACHE.clear()
            h = _SHA_CACHE[w] = _sha(w)
        if h not in fp.premiers:
            continue
        for n, known in fp.phrases.items():
            if i + n <= len(words) and _sha(" ".join(words[i:i + n])) in known:
                return i
    return None


def contains_marker(text, fp: Empreintes | None = None) -> bool:
    """True when the text holds a fingerprinted phrase (default: note openings and markers)."""
    if not isinstance(text, str) or len(text) < 4:
        return False
    folded = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode().upper()
    return _match(_ASCII_WORD.findall(folded), fp or MARKERS) is not None


def strip_note(value, fp: Empreintes | None = None):
    """Return the cell without any hidden note, and whether one was removed."""
    if not isinstance(value, str) or len(value) < 4:
        return value, False
    words = _words(value)
    i = _match([w for _, w in words], fp or NOTE_START)
    if i is None:
        return value, False
    kept = value[:words[i][0]].strip()
    return (kept or None), True
