"""Blind review: the code archive carries no hidden-note marker and no team or member name.

The files checked are the ones `git archive` ships: tracked files without the `export-ignore`
attribute (.gitattributes). Markers are recognised by fingerprint (pipeline/common/clean.py);
names come from DEPOT_MOTS_INTERDITS (environment, a CI secret, or the git-ignored .env), so the
check never writes them. Without the variable the name check is skipped, and says so.
"""

import subprocess
from pathlib import Path

import pytest

from pipeline.common.clean import contains_marker
from pipeline.export_depots import forbidden_words

ROOT = Path(__file__).resolve().parents[1]
BINARY = {".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico", ".pdf", ".zip", ".xlsx", ".parquet",
          ".duckdb", ".mp3", ".wav", ".woff", ".woff2", ".ttf"}


def _git(*args: str, stdin: str | None = None) -> str:
    r = subprocess.run(["git", *args], cwd=ROOT, input=stdin, capture_output=True, text=True,
                       encoding="utf-8")
    if r.returncode != 0:
        pytest.skip(f"git indisponible : {r.stderr.strip()[:200]}")
    return r.stdout


def shipped_files() -> list[Path]:
    """Tracked files that `git archive` would ship: export-ignore set on the file or on one of
    its folders (`.github export-ignore` drops the whole folder) excludes it."""
    files = [f for f in _git("ls-files", "-z").split("\0") if f]
    dirs = {"/".join(f.split("/")[:i]) for f in files for i in range(1, f.count("/") + 1)}
    paths = files + sorted(dirs)
    attrs = _git("check-attr", "-z", "export-ignore", "--stdin", stdin="\0".join(paths) + "\0").split("\0")
    ignored = {attrs[i] for i in range(0, len(attrs) - 2, 3) if attrs[i + 2] == "set"}

    def kept(f: str) -> bool:
        parts = f.split("/")
        return not any("/".join(parts[:i]) in ignored for i in range(1, len(parts) + 1))

    return [ROOT / f for f in files if kept(f)]


def _text(path: Path) -> str | None:
    if path.suffix.lower() in BINARY or not path.is_file():
        return None
    data = path.read_bytes()
    if b"\0" in data[:4096]:
        return None
    return data.decode("utf-8", "ignore")


def test_challenge_analysis_is_not_shipped():
    names = {p.relative_to(ROOT).as_posix() for p in shipped_files()}
    assert "docs/analyse_challenge.md" not in names
    assert "pipeline/common/clean.py" in names


def test_no_marker_in_the_code_archive():
    hits = []
    for path in shipped_files():
        text = _text(path)
        if text is not None and contains_marker(text):
            hits.append(f"{path.relative_to(ROOT).as_posix()} : marqueur de note cachée")
    assert not hits, hits


def test_no_marker_and_no_name_in_the_code_archive():
    words = [w.lower() for w in forbidden_words()]
    if not words:
        pytest.skip("DEPOT_MOTS_INTERDITS absente : contrôle des noms NON fait (ajoutez-la à .env)")
    hits = []
    for path in shipped_files():
        text = _text(path)
        if text is None:
            continue
        rel = path.relative_to(ROOT).as_posix()
        if contains_marker(text):
            hits.append(f"{rel} : marqueur de note cachée")
        low = text.lower()
        hits += [f"{rel} : nom interdit n°{i + 1}" for i, w in enumerate(words) if w in low or w in rel.lower()]
    assert not hits, hits
