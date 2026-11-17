"""BM25 search over the assistant corpus (accents ignored), top 4 passages.

The corpus is data/gold/assistant/corpus.jsonl (ASSISTANT_CORPUS to change it), written by
pipeline/assistant/construire_corpus.py; when the file is absent it is built in memory from the
same whitelist. No reranker.
"""

from __future__ import annotations

import json
import logging
import math
import os
import re
import unicodedata
from collections import Counter
from functools import lru_cache
from pathlib import Path

from api.agent import schemas as S

ROOT = Path(__file__).resolve().parents[2]
K1, B = 1.5, 0.75
EXCERPT = 300
PASSAGE_CHARS = 1200  # about 1 200 tokens for 4 passages
METHODE_BOOST = 1.3

STOP = set("""a au aux avec ce ces cet cette dans de des du elle en est et il ils la le les leur
leurs lui mais ne ni nos notre on ou par pas pour qu que qui sa se ses son sont sur ta te tes
un une vos votre y d l s n c j m t qu est etre ete sont the of and to in is for on""".split())


def fold(text: str) -> str:
    s = unicodedata.normalize("NFKD", text or "").encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", " ", s)


def tokens(text: str) -> list[str]:
    out = []
    for w in fold(text).split():
        if w in STOP or len(w) < 2:
            continue
        if len(w) > 4 and w.endswith("s"):  # light plural folding
            w = w[:-1]
        out.append(w)
    return out


class Index:
    def __init__(self, docs: list[dict]):
        self.docs = docs
        self.tf = [Counter(tokens(d["title"] + " " + d["text"])) for d in docs]
        self.len = [sum(c.values()) for c in self.tf]
        self.avg = (sum(self.len) / len(self.len)) if self.len else 1.0
        df: Counter = Counter()
        for c in self.tf:
            df.update(c.keys())
        n = len(docs)
        self.idf = {t: math.log(1 + (n - f + 0.5) / (f + 0.5)) for t, f in df.items()}

    def search(self, query: str, k: int = 4) -> list[tuple[float, dict]]:
        q = tokens(query)
        scores = []
        for i, c in enumerate(self.tf):
            s = 0.0
            for t in q:
                f = c.get(t)
                if not f:
                    continue
                s += self.idf[t] * f * (K1 + 1) / (f + K1 * (1 - B + B * self.len[i] / self.avg))
            if self.docs[i].get("id", "").startswith(("methode-", "modele-")):
                s *= METHODE_BOOST  # passages of the page the reader can open
            if s > 0:
                scores.append((s, i))
        scores.sort(key=lambda x: (-x[0], x[1]))
        return [(s, self.docs[i]) for s, i in scores[:k]]


def corpus_path() -> Path:
    v = os.environ.get("ASSISTANT_CORPUS") or os.environ.get("CORPUS_PATH")
    return Path(v) if v else ROOT / "data" / "gold" / "assistant" / "corpus.jsonl"


@lru_cache(maxsize=1)
def index() -> Index:
    p = corpus_path()
    if p.is_file():
        docs = [json.loads(line) for line in p.read_text(encoding="utf-8").splitlines() if line.strip()]
        return Index(docs)
    try:  # local runs: build it from the sources (the served image has no pipeline package)
        from pipeline.assistant.construire_corpus import build
    except ImportError:
        logging.getLogger("api.agent.docsearch").warning("corpus absent (%s) : recherche vide", p)
        return Index([])
    docs, _ = build()
    return Index(docs)


def search(query: str, k: int = 4) -> list[dict]:
    from api.agent.tools_data import clean

    out = []
    for score, d in index().search(query, k):
        out.append({"id": d["id"], "titre": clean(d["title"]), "href": d["href"],
                    "score": round(score, 2), "texte": (clean(d["text"], PASSAGE_CHARS) or "")})
    return out


def citation(hit: dict) -> S.Citation:
    from api.agent.tools_data import clean

    return S.Citation(id=f"doc:{hit['id']}"[:40].lower(), title=hit["titre"] or "Méthode", href=hit["href"],
                      excerpt=(clean(hit.get("texte"), EXCERPT) or None))
