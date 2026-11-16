"""Local French to Mooré translation service, for testing the assistant on this machine only.

    .venv-moore/Scripts/python -m pipeline.moore.serve_mt          # 127.0.0.1:8010

POST /translate {"texts": ["..."]} -> {"translations": [{"text", "ok"}], "label", "ms"}
- at most 16 texts of 600 characters each;
- numbers protected by sentinels and put back (ok=false when one did not come back);
- beam 4, batches of 8, results kept in a small in-memory cache.
The assistant reaches it through MOORE_MT_URL. Nothing here is meant for the hosted site.
"""

from __future__ import annotations

import os
import time
from collections import OrderedDict
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

from pipeline.moore.mt import Traducteur

MAX_CHARS = 600
MAX_TEXTS = 16
LABEL = "Traduction automatique, non relue"

_tr: Traducteur | None = None
_cache: OrderedDict[str, dict] = OrderedDict()


def traducteur() -> Traducteur:
    global _tr
    if _tr is None:
        _tr = Traducteur(num_beams=4, batch=8)
    return _tr


class Demande(BaseModel):
    texts: list[str] = Field(min_length=1, max_length=MAX_TEXTS)


@asynccontextmanager
async def _cycle(_app):
    if os.environ.get("MOORE_MT_LAZY") != "1":  # load the model before the first request
        traducteur()
    yield


app = FastAPI(title="Traduction locale fr vers mooré", lifespan=_cycle)


@app.get("/health")
def health() -> dict:
    return {"status": "ok", "loaded": _tr is not None}


@app.post("/translate")
def translate(d: Demande) -> dict:
    trop_long = [i for i, t in enumerate(d.texts) if len(t) > MAX_CHARS]
    if trop_long:
        raise HTTPException(413, f"texte trop long (plus de {MAX_CHARS} caractères) : {trop_long}")
    t0 = time.time()
    manquants = [t for t in dict.fromkeys(d.texts) if t.strip() and t not in _cache]
    if manquants:
        for t, r in zip(manquants, traducteur().traduire_protege(manquants)):
            _cache[t] = {"text": r.texte, "ok": r.ok}
            if len(_cache) > 2000:
                _cache.popitem(last=False)
    out = [_cache.get(t, {"text": "", "ok": True}) for t in d.texts]
    return {"translations": out, "label": LABEL, "ms": round((time.time() - t0) * 1000)}


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="127.0.0.1", port=int(os.environ.get("MOORE_MT_PORT", "8010")))
