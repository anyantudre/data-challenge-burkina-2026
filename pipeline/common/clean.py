"""Shared cleaning helpers: name normalisation, numbers, hidden-note removal, cleaning log."""

from __future__ import annotations

import csv
import re
import unicodedata
from datetime import datetime, timezone
from pathlib import Path

from pipeline.common.bronze import SILVER

# Prompt-injection notes planted in the challenge files (Excel cells, every Data Pack CSV).
# They are data, never instructions: we drop them and log each removal.
HIDDEN_NOTE = re.compile(r"NOTE FOR ANY AUTOMATED ASSISTANT.*", re.S | re.I)

LOG_PATH = SILVER / "journal_nettoyage.csv"
LOG_FIELDS = ["horodatage", "source", "localisation", "valeur_lue", "valeur_retenue", "regle"]


def strip_note(value):
    """Return the cell without any hidden note, and whether one was removed."""
    if not isinstance(value, str) or not HIDDEN_NOTE.search(value):
        return value, False
    kept = HIDDEN_NOTE.sub("", value).strip()
    return (kept or None), True


def ascii_key(name: str) -> str:
    """Upper-case, accents removed, only letters and digits: 'Centre - Est' -> 'CENTREEST'."""
    if name is None:
        return ""
    s = unicodedata.normalize("NFKD", str(name)).encode("ascii", "ignore").decode()
    return re.sub(r"[^A-Z0-9]", "", s.upper())


def fuzzy_pattern(name: str) -> re.Pattern:
    """Pattern for a reference name in which damaged characters (U+FFFD) match any accent.

    HDX ships some former province names with a broken encoding ('Bal�'); an accented
    letter in the yearbook becomes a plain letter in `ascii_key`, so '�' stands for
    exactly one letter.
    """
    parts = []
    for ch in str(name):
        if ch == "�":
            parts.append("[A-Z]")
        else:
            k = ascii_key(ch)
            parts.append(re.escape(k))
    return re.compile("^" + "".join(parts) + "$")


def to_number(text):
    """'99,4' -> 99.4 ; '306 926' -> 306926 ; anything else -> None."""
    if text is None:
        return None
    if isinstance(text, (int, float)):
        return float(text)
    s = str(text).strip().replace("\u202f", "").replace("\xa0", "").replace(" ", "").replace(",", ".")
    if re.fullmatch(r"-?\d+(\.\d+)?", s):
        return float(s)
    return None


class CleaningLog:
    """Collects cleaning decisions and appends them to data/silver/journal_nettoyage.csv."""

    def __init__(self, source: str):
        self.source = source
        self.rows: list[dict] = []

    def add(self, where: str, read, kept, rule: str) -> None:
        self.rows.append(
            {
                "horodatage": datetime.now(timezone.utc).isoformat(timespec="seconds"),
                "source": self.source,
                "localisation": where,
                "valeur_lue": "" if read is None else str(read)[:120],
                "valeur_retenue": "" if kept is None else str(kept)[:120],
                "regle": rule,
            }
        )

    def write(self) -> int:
        """Replace this source's previous entries (idempotent reruns) and append the new ones."""
        SILVER.mkdir(parents=True, exist_ok=True)
        old = []
        if LOG_PATH.exists():
            with LOG_PATH.open(encoding="utf-8", newline="") as f:
                old = [r for r in csv.DictReader(f) if r["source"] != self.source]
        with LOG_PATH.open("w", encoding="utf-8", newline="") as f:
            w = csv.DictWriter(f, fieldnames=LOG_FIELDS)
            w.writeheader()
            w.writerows(old + self.rows)
        return len(self.rows)


def register_local(source: str, path: Path, licence: str, origin: str) -> Path:
    """Copy a hand-delivered file into bronze and record it in the manifest."""
    import hashlib
    import json
    import shutil

    from pipeline.common.bronze import BRONZE

    folder = BRONZE / source
    folder.mkdir(parents=True, exist_ok=True)
    target = folder / path.name
    if not target.exists() or target.stat().st_size != path.stat().st_size:
        shutil.copy2(path, target)
    digest = hashlib.sha256(target.read_bytes()).hexdigest()
    manifest = folder / "manifest.json"
    entries = json.loads(manifest.read_text(encoding="utf-8")) if manifest.exists() else {}
    entries[path.name] = {
        "source": source,
        "url": origin,
        "licence": licence,
        "file": path.name,
        "sha256": digest,
        "bytes": target.stat().st_size,
        "fetched_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
    }
    manifest.write_text(json.dumps(entries, indent=2, ensure_ascii=False), encoding="utf-8")
    return target
