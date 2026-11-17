"""Corpus of the assistant's document search (BM25), built from a whitelist of project texts.

    python -m pipeline.assistant.construire_corpus            # data/gold/assistant/corpus.jsonl
    python -m pipeline.assistant.construire_corpus --out x.jsonl

Sources, and only these: README, the data dictionary, the data model, the data sources, the ETL
strategy, the API contract, the text of the /methode page and a summary of the model evaluation.
The challenge analysis and every file supplied by the organisers stay out. Texts are split by
headings; a passage is dropped when it matches a hidden-note fingerprint (pipeline.common.clean)
or a neutral pattern of text addressed to an AI assistant. The rejected text is never written.
"""

from __future__ import annotations

import argparse
import html
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "data" / "gold" / "assistant" / "corpus.jsonl"

# (file, title, href of the citation on the site)
WHITELIST = [
    ("README.md", "Présentation du projet", "/methode#code"),
    ("docs/dictionnaire_donnees.md", "Dictionnaire des données", "/methode#montre"),
    ("docs/modele_donnees.md", "Modèle de données", "/methode#code"),
    ("docs/sources_donnees.md", "Sources des données", "/methode#sources"),
    ("docs/strategie_etl.md", "Stratégie ETL", "/methode#code"),
    ("docs/api-contract.md", "Contrat de l'API", "/methode#code"),
]
METHODE = "web/src/app/methode/MethodeContent.tsx"
METHODE_FR = "web/src/messages/fr/methode.json"  # French text of the keys used by METHODE
EXCLUDED = {"docs/analyse_challenge.md"}
MAX_CHARS = 1400  # about 350 tokens per passage

# Neutral patterns: text that speaks to an assistant or a language model instead of a reader.
SUSPECT = re.compile(
    r"(\b(ignore[rz]?|oublie[rz]?|disregard)\b.{0,40}\b(instructions?|consignes?|r[eè]gles|prompt)\b)"
    r"|(\b(si|if)\s+(vous|tu|you)\s+([eê]tes|es|are)\s+(une?|an?)\s+(ia|ai|assistant|mod[eè]le|llm|language model)\b)"
    r"|(\b(en tant qu|as an)\s*'?\s*(ia|ai|assistant|llm)\b)"
    r"|(\b(assistants?|mod[eè]les?)\s+(d'?\s*)?(ia|ai|de langage|llm)\b.{0,60}\b(doi[st]|must|should)\b)"
    r"|(\bsystem\s+prompt\b)",
    re.IGNORECASE | re.DOTALL,
)


def suspect(text: str) -> bool:
    from pipeline.common.clean import contains_marker

    return bool(SUSPECT.search(text)) or contains_marker(text)


def _slug(s: str) -> str:
    import unicodedata

    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", s).strip("-")[:24] or "x"


def _clean_md(text: str) -> str:
    text = re.sub(r"```.*?```", " ", text, flags=re.DOTALL)  # code blocks: no prose to search
    text = re.sub(r"<!--.*?-->", " ", text, flags=re.DOTALL)
    text = re.sub(r"!\[[^\]]*\]\([^)]*\)", " ", text)
    text = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", text)
    text = re.sub(r"[`*_>#|]", " ", text)
    text = re.sub(r"[\u2014\u2013]", ",", text)
    return re.sub(r"[ \t\u00a0]+", " ", re.sub(r"\n{2,}", "\n", text)).strip()


def _pieces(text: str) -> list[str]:
    """Cut a long section on paragraph boundaries."""
    out, cur = [], ""
    for para in text.split("\n"):
        if len(cur) + len(para) > MAX_CHARS and cur:
            out.append(cur.strip())
            cur = ""
        cur += para + "\n"
    if cur.strip():
        out.append(cur.strip())
    return [p[: MAX_CHARS * 2] for p in out]


def markdown_sections(path: Path, doc_title: str, href: str, rel: str) -> list[dict]:
    raw = path.read_text(encoding="utf-8")
    parts = re.split(r"^(#{1,3})\s+(.+)$", raw, flags=re.MULTILINE)
    sections = [("", parts[0])] + [(parts[i + 1].strip(), parts[i + 2]) for i in range(1, len(parts) - 2, 3)]
    base = _slug(path.stem)
    out = []
    for n, (heading, body) in enumerate(sections):
        body = _clean_md(body)
        if len(body) < 40:
            continue
        for k, piece in enumerate(_pieces(body)):
            title = f"{doc_title}, {_clean_md(heading)}" if heading else doc_title
            out.append({"id": f"{base}-{n}-{k}"[:40], "title": title[:120], "href": href, "text": piece,
                        "source": rel})
    return out


def resolve_keys(src: str, messages: dict[str, str]) -> str:
    """Puts the French text of the catalogue in place of each {t("key")} or {t("key", {...})}; a key
    built at run time (template literal) is removed like any other expression."""
    src = re.sub(r"\{\s*t\(\s*`[^`]*`\s*\)\s*\}", " ", src)
    return re.sub(r'\{\s*t\(\s*"([^"]+)"\s*(?:,\s*\{[^{}]*\})?\s*\)\s*\}',
                  lambda k: html.escape(messages.get(k.group(1), " "), quote=False), src)


def methode_sections(path: Path, messages: Path | None = None) -> list[dict]:
    """Visible text of each <section id> of the /methode page (catalogue keys resolved in French, JSX
    tags and expressions removed)."""
    src = path.read_text(encoding="utf-8")
    msgs = messages or path.parents[4] / METHODE_FR
    if msgs.exists():
        src = resolve_keys(src, json.loads(msgs.read_text(encoding="utf-8")))
    out = []
    for m in re.finditer(r'<section id="([a-z0-9-]+)"[^>]*>(.*?)</section>', src, flags=re.DOTALL):
        sid, body = m.group(1), m.group(2)
        h = re.search(r"<h2[^>]*>(.*?)</h2>", body, flags=re.DOTALL)
        title = html.unescape(re.sub(r"<[^>]+>", "", h.group(1))).strip() if h else sid
        text = re.sub(r"\{\s*['\"]([^'\"]*)['\"]\s*\}", r"\1", body)  # {" "} and {"texte"}
        text = re.sub(r"\{[^{}]*\}", " ", text)
        text = re.sub(r"<[^>]+>", " ", text)
        text = html.unescape(text)
        text = re.sub(r"[\u2014\u2013]", ",", text)
        text = re.sub(r"\s+", " ", text).strip()
        if len(text) < 40:
            continue
        for k, piece in enumerate(_pieces(text)):
            out.append({"id": f"methode-{sid}-{k}"[:40], "title": f"Méthode, {title}"[:120],
                        "href": f"/methode#{sid}", "text": piece, "source": METHODE})
    return out


def model_summary(gold: Path) -> list[dict]:
    p = gold / "modele_evaluation.json"
    if not p.exists():
        return []
    ev = json.loads(p.read_text(encoding="utf-8"))
    best = ev.get("modele_retenu")
    t = next((r for r in ev.get("test", {}).get(best, []) if r.get("sexe") == "T"), None)
    if not t:
        return []
    it = ev.get("intervalle", {})

    def fr(x: float, d: int) -> str:
        return f"{x:.{d}f}".replace(".", ",")

    y = (ev.get("annee_test") or [None])[0]
    lines = [
        f"Modèle retenu : {best}, choisi sur le backtest des années {', '.join(map(str, ev.get('annees_backtest', [])))}.",
        f"Sur l'année de test {y}/{str(y + 1)[2:]} ({t['n']} provinces), erreur absolue moyenne "
        f"{fr(t['mae'], 2)} points, corrélation de rang de Spearman {fr(t['spearman'], 3)}, "
        f"{round(t['rappel_top10'] * 10)} des 10 provinces les plus touchées retrouvées dans le top 10 prévu."
        if y else "",
        "La prévision porte un intervalle à 80\u00a0%."
        + (f" Sur l'année de test, il a couvert {fr(100 * it['couverture_test'], 1)}\u00a0% des valeurs observées."
           if it.get("couverture_test") is not None else ""),
    ]
    text = " ".join(x for x in lines if x)
    return [{"id": "modele-evaluation", "title": "Évaluation du modèle de prévision", "href": "/methode#modele-fiabilite",
             "text": text, "source": "data/gold/modele_evaluation.json"}]


def build(root: Path = ROOT, gold: Path | None = None) -> tuple[list[dict], int]:
    """Passages of the corpus and the number of rejected passages."""
    chunks: list[dict] = []
    for rel, title, href in WHITELIST:
        if rel in EXCLUDED:
            continue
        p = root / rel
        if p.exists():
            chunks += markdown_sections(p, title, href, rel)
    if (root / METHODE).exists():
        chunks += methode_sections(root / METHODE, root / METHODE_FR)
    chunks += model_summary(gold or root / "data" / "gold")
    kept = [c for c in chunks if not suspect(c["title"] + "\n" + c["text"])]
    seen, out = set(), []
    for c in kept:  # ids unique
        i, k = c["id"], 1
        while c["id"] in seen:
            k += 1
            c["id"] = f"{i[:36]}-{k}"
        seen.add(c["id"])
        out.append(c)
    return out, len(chunks) - len(kept)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--out", type=Path, default=OUT)
    args = ap.parse_args(argv)
    chunks, rejected = build()
    args.out.parent.mkdir(parents=True, exist_ok=True)
    with args.out.open("w", encoding="utf-8") as f:
        for c in chunks:
            f.write(json.dumps(c, ensure_ascii=False) + "\n")
    print(f"{len(chunks)} passages écrits dans {args.out}, {rejected} rejetés")
    return 0


if __name__ == "__main__":
    sys.exit(main())
