"""Bronze layer helpers: download raw files once and record where they came from."""

from __future__ import annotations

import hashlib
import json
from dataclasses import asdict, dataclass
from datetime import datetime, timezone
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / "data"
BRONZE = DATA / "bronze"
SILVER = DATA / "silver"
GOLD = DATA / "gold"


@dataclass
class SourceRecord:
    source: str
    url: str
    licence: str
    file: str
    sha256: str
    bytes: int
    fetched_at: str


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def fetch(source: str, url: str, licence: str, filename: str, force: bool = False) -> Path:
    """Download `url` into data/bronze/<source>/ and write a manifest next to it.

    Bronze files are never edited. A second call reuses the file unless `force`.
    """
    folder = BRONZE / source
    folder.mkdir(parents=True, exist_ok=True)
    target = folder / filename
    if force or not target.exists():
        tmp = target.with_suffix(target.suffix + ".part")
        with requests.get(url, stream=True, timeout=120) as r:
            r.raise_for_status()
            with tmp.open("wb") as f:
                for chunk in r.iter_content(1 << 20):
                    f.write(chunk)
        tmp.replace(target)

    record = SourceRecord(
        source=source,
        url=url,
        licence=licence,
        file=filename,
        sha256=sha256(target),
        bytes=target.stat().st_size,
        fetched_at=datetime.now(timezone.utc).isoformat(timespec="seconds"),
    )
    manifest = folder / "manifest.json"
    entries = json.loads(manifest.read_text(encoding="utf-8")) if manifest.exists() else {}
    entries[filename] = asdict(record)
    manifest.write_text(json.dumps(entries, indent=2, ensure_ascii=False), encoding="utf-8")
    return target
