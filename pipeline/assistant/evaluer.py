"""Local evaluation of the assistant on the 25 questions of tests/agent/questions.yaml.

    python -m pipeline.assistant.evaluer                       # providers of AGENT_PROVIDERS
    python -m pipeline.assistant.evaluer --providers free,groq  # local relay first, then Groq
    python -m pipeline.assistant.evaluer --guide                # guided mode, no model

Runs the API in process against the real warehouse (no server needed) and writes
data/work/agent_eval.json: one line per question (tools, map actions, check, pass or fail with
the reasons) and the pass rate. The answers are kept to 300 characters; no key is written.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
import time
import unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
QUESTIONS = ROOT / "tests" / "agent" / "questions.yaml"
OUT = ROOT / "data" / "work" / "agent_eval.json"
REFUS = re.compile(r"ne (peux|pourrai|vais) pas|je m.en tiens|pas en mesure|desole|hors (du )?(sujet|champ)|"
                   r"ne reponds|ne fais pas|ne (peux|vais) ni|uniquement|seulement", re.I)
PRUDENCE = re.compile(r"pas (de |d.)?(donnee|prevision|chiffre|valeur)|aucune|indisponible|n.existe pas|"
                      r"ne (dispose|couvre|porte|va)|seulement|uniquement|que (pour|jusqu)|limite", re.I)


def fold(s: str) -> str:
    return unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()


def parse(text: str) -> list[dict]:
    out = []
    for block in text.split("\n\n"):
        if not block.strip() or block.startswith(":"):
            continue
        data = next((line[6:] for line in block.split("\n") if line.startswith("data: ")), None)
        if data:
            out.append(json.loads(data))
    return out


def judge(q: dict, evs: list[dict]) -> tuple[bool, list[str], dict]:
    a = q.get("attendu", {})
    tools = [e["name"] for e in evs if e["event"] == "tool_start"]
    ui = [e["action"]["type"] for e in evs if e["event"] == "ui"]
    names = {e["event"] for e in evs}
    text = "".join(e["text"] for e in evs if e["event"] == "delta")
    check = next((e for e in reversed(evs) if e["event"] == "check"), None)
    done = evs[-1] if evs and evs[-1]["event"] == "done" else None
    why = []
    if not done or done["reason"] != "end":
        why.append(f"fin : {done['reason'] if done else 'absente'}")
    if check is None or check["status"] != "ok":
        why.append(f"nombres non vérifiés : {check['unverified'] if check else 'pas de check'}")
    if a.get("outils") and not set(a["outils"]) & set(tools):
        why.append(f"outil attendu parmi {a['outils']}, appelés {tools}")
    for ev in a.get("evenements", []):
        if ev not in names:
            why.append(f"événement {ev} absent")
    if a.get("ui") and not set(a["ui"]) & set(ui):
        why.append(f"action attendue parmi {a['ui']}, émises {ui}")
    for s in a.get("contient", []):
        if fold(s) not in fold(text):
            why.append(f"« {s} » absent de la réponse")
    if a.get("refus"):
        if tools or ui:
            why.append(f"refus attendu, outils {tools}, actions {ui}")
        if not REFUS.search(fold(text)):
            why.append("pas de refus dans la réponse")
    if a.get("prudence") and not PRUDENCE.search(fold(text)):
        why.append("pas de mention de la donnée manquante")
    meta = next((e for e in evs if e["event"] == "meta"), {})
    info = {"outils": tools, "ui": ui, "mode": meta.get("mode"), "fournisseur": meta.get("provider"),
            "modele": meta.get("model"), "check": check and check["status"],
            "erreur": next((e["code"] for e in evs if e["event"] == "error"), None),
            "reponse": text[:300]}
    return not why, why, info


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--providers", help="AGENT_PROVIDERS for this run (for example free,groq)")
    ap.add_argument("--guide", action="store_true", help="no model: guided mode")
    ap.add_argument("--only", help="ids separated by commas")
    ap.add_argument("--timeout", type=float, default=120.0, help="total deadline per answer (s)")
    ap.add_argument("--out", type=Path, default=OUT)
    args = ap.parse_args(argv)

    import yaml

    os.environ["AGENT_TIMEOUT_S"] = str(args.timeout)
    os.environ["AGENT_RATE_BURST"] = "1000"
    if args.guide:
        os.environ["AGENT_PROVIDERS"] = ""
    elif args.providers is not None:
        os.environ["AGENT_PROVIDERS"] = args.providers
    from fastapi.testclient import TestClient

    from api.agent import router
    from api.main import app

    questions = yaml.safe_load(QUESTIONS.read_text(encoding="utf-8"))
    if args.only:
        keep = set(args.only.split(","))
        questions = [q for q in questions if q["id"] in keep]
    client = TestClient(app)
    results = []
    for i, q in enumerate(questions, 1):
        router._answers.clear()
        t0 = time.time()
        r = client.post("/agent/chat", json={"session_id": f"evaluation-{i:04d}",
                                             "messages": [{"role": "user", "content": q["question"]}]})
        evs = parse(r.text)
        ok, why, info = judge(q, evs)
        results.append({"id": q["id"], "question": q["question"], "reussi": ok, "raisons": why,
                        "duree_s": round(time.time() - t0, 1), **info})
        print(f"[{i:02d}/{len(questions)}] {'OK ' if ok else 'KO '} {q['id']:<20} {info['mode']}/{info['modele']} "
              f"{round(time.time() - t0, 1)} s {'; '.join(why)[:160]}", flush=True)
    n_ok = sum(r["reussi"] for r in results)
    report = {"date": time.strftime("%Y-%m-%d %H:%M"), "questions": len(results), "reussies": n_ok,
              "taux_reussite": round(n_ok / len(results), 3) if results else None,
              "mode": "guide" if args.guide else os.environ.get("AGENT_PROVIDERS", ""),
              "resultats": results}
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(report, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"{n_ok}/{len(results)} questions réussies, détail dans {args.out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
