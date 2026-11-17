"""Serving package of the hosted API (never committed, never pushed to a public registry).

Builds data/serving/ from the warehouse and the gold layer:

    serving.duckdb          fct_indicator, dim_unit, dim_indicator only (what api/main.py reads)
    geo/*.geojson           simplified boundaries served by /geo/{level}
    audio/*.json, *.mp3     Mooré audio summaries (synthetic voice, machine translation)
    model/                  modele_evaluation.json, residus_backtest.json (GET /model)
    assistant/corpus.jsonl  documentation corpus of the assistant, when built (make corpus)
    SHA256SUMS              one line per file, `sha256sum -c` compatible
    manifest.json           sizes, row counts, source fingerprints

Every text file of the package is checked for hidden-note markers (fingerprints of
pipeline.common.clean) and for the forbidden names (DEPOT_MOTS_INTERDITS); the build stops on a
hit. `--scan DIR` runs the same check on any folder (the static export web/out, for example).

    python scripts/export_serving.py
    python scripts/export_serving.py --scan web/out
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import shutil
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

TABLES = ("fct_indicator", "dim_unit", "dim_indicator")
TEXT_SUFFIXES = {".json", ".jsonl", ".geojson", ".txt", ".csv", ".html", ".js", ".css", ".md", ".xml", ".svg", ".map"}
MODEL_FILES = ("modele_evaluation.json", "residus_backtest.json")


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for block in iter(lambda: f.read(1 << 20), b""):
            h.update(block)
    return h.hexdigest()


def _checks():
    """Marker test and forbidden names; the names never leave the environment."""
    from pipeline.common.empreintes import contains_marker
    from pipeline.export_depots import forbidden_words

    words = tuple(w.casefold() for w in forbidden_words())
    if not words and os.environ.get("ANONYMAT_SANS_NOMS") != "1":
        # No silent pass: without the names the check would find nothing and say nothing.
        raise SystemExit("DEPOT_MOTS_INTERDITS absente (.env ou environnement) : contrôle des noms "
                         "impossible. Ajoutez-la, ou ANONYMAT_SANS_NOMS=1 pour ne contrôler que les marqueurs.")
    return contains_marker, words


def scan(folder: Path) -> list[str]:
    """Relative paths of text files holding a marker or a forbidden name (the word is not printed)."""
    contains_marker, words = _checks()
    hits: list[str] = []
    for path in sorted(p for p in folder.rglob("*") if p.is_file()):
        if path.suffix.lower() not in TEXT_SUFFIXES:
            continue
        text = path.read_text(encoding="utf-8", errors="ignore")
        rel = path.relative_to(folder).as_posix()
        if any(contains_marker(line) for line in text.splitlines()):
            hits.append(f"{rel} : marqueur de note cachée")
        low = text.casefold()
        if any(w in low for w in words):
            hits.append(f"{rel} : nom interdit")
    return hits


def export_tables(warehouse: Path, out: Path) -> dict[str, int]:
    import duckdb

    target = out / "serving.duckdb"
    target.unlink(missing_ok=True)
    counts: dict[str, int] = {}
    with duckdb.connect(str(target)) as con:
        con.execute(f"attach '{warehouse.as_posix()}' as src (read_only)")
        for t in TABLES:
            con.execute(f"create table {t} as select * from src.{t}")
            counts[t] = con.execute(f"select count(*) from {t}").fetchone()[0]
        con.execute("detach src")
        con.execute("checkpoint")
    return counts


def copy_glob(src: Path, dest: Path, patterns: tuple[str, ...]) -> int:
    dest.mkdir(parents=True, exist_ok=True)
    n = 0
    for pattern in patterns:
        for f in sorted(src.glob(pattern)):
            if f.is_file():
                shutil.copy2(f, dest / f.name)
                n += 1
    return n


def build(warehouse: Path, gold: Path, out: Path, corpus: Path | None) -> dict:
    if not warehouse.exists():
        raise SystemExit(f"entrepôt introuvable : {warehouse}")
    if out.exists():
        shutil.rmtree(out)
    out.mkdir(parents=True)

    counts = export_tables(warehouse, out)
    n_geo = copy_glob(gold / "geo", out / "geo", ("*.geojson",))
    # Only complete audio summaries: the json and its audio file.
    audio_out = out / "audio"
    audio_out.mkdir()
    n_audio = 0
    for meta in sorted((gold / "audio").glob("*.json")):
        a = json.loads(meta.read_text(encoding="utf-8"))
        f = a.get("file")
        if f and (gold / "audio" / f).is_file():
            shutil.copy2(meta, audio_out / meta.name)
            shutil.copy2(gold / "audio" / f, audio_out / f)
            n_audio += 1
    (out / "model").mkdir()
    for name in MODEL_FILES:
        if (gold / name).is_file():
            shutil.copy2(gold / name, out / "model" / name)
        else:
            print(f"attention : {name} absent (make model, make residus)", file=sys.stderr)
    if not (corpus and corpus.is_file()):
        shutil.rmtree(out)
        raise SystemExit("corpus de l'assistant absent : lancez make corpus avant l'export")
    (out / "assistant").mkdir()
    shutil.copy2(corpus, out / "assistant" / "corpus.jsonl")

    hits = scan(out)
    if hits:
        shutil.rmtree(out)
        raise SystemExit("paquet refusé, contrôle d'anonymat :\n  " + "\n  ".join(hits))

    files = sorted(p for p in out.rglob("*") if p.is_file())
    sums = {p.relative_to(out).as_posix(): sha256(p) for p in files}
    (out / "SHA256SUMS").write_text("".join(f"{h}  {rel}\n" for rel, h in sums.items()), encoding="utf-8")
    manifest = {
        "built_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "tables": counts,
        "geo_files": n_geo,
        "audio_summaries": n_audio,
        "corpus": (out / "assistant" / "corpus.jsonl").is_file(),
        "source_warehouse_sha256": sha256(warehouse),
        "bytes": sum(p.stat().st_size for p in files),
        "files": len(files),
    }
    (out / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return manifest


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--warehouse", type=Path, default=Path(os.environ.get("WAREHOUSE_PATH", ROOT / "data" / "warehouse.duckdb")))
    ap.add_argument("--gold", type=Path, default=ROOT / "data" / "gold")
    ap.add_argument("--corpus", type=Path, default=ROOT / "data" / "gold" / "assistant" / "corpus.jsonl")
    ap.add_argument("--out", type=Path, default=ROOT / "data" / "serving")
    ap.add_argument("--scan", type=Path, help="contrôle d'anonymat d'un dossier, sans rien construire")
    args = ap.parse_args(argv)

    if args.scan:
        if not args.scan.is_dir():
            raise SystemExit(f"dossier introuvable : {args.scan}")
        hits = scan(args.scan)
        for h in hits:
            print(h)
        print(f"{len(hits)} résultat(s) dans {args.scan}")
        return 1 if hits else 0

    m = build(args.warehouse, args.gold, args.out, args.corpus)
    print(json.dumps(m, ensure_ascii=False, indent=2))
    print(f"paquet de service : {args.out} ({m['bytes'] / 1e6:.1f} Mo)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
