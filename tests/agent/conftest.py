"""Fixtures of the assistant tests: a synthetic DuckDB (3 regions, 6 fictitious provinces, 4
indicators), a scripted language model, no network.

Names and values are invented; nothing comes from the competition files.
"""

from __future__ import annotations

import json
from typing import Any

import duckdb
import httpx
import httpx2
import pytest

REGIONS = [("BF91", "Nordia"), ("BF92", "Sudia"), ("BF93", "Centria")]
OLD = ("R13_BF95", "Vieille Nordia")
PROVINCES = [  # pcode, name, region, former region
    ("BF9101", "Nabri", "BF91", OLD[1]), ("BF9102", "Tolga", "BF91", OLD[1]),
    ("BF9201", "Wassa", "BF92", "Vieille Sudia"), ("BF9202", "Kiemdo", "BF92", "Vieille Sudia"),
    ("BF9301", "Pelga", "BF93", "Vieille Centria"), ("BF9302", "Soubri", "BF93", "Vieille Centria"),
]
# abandon_primaire observed 2019 to 2023, forecast 2024 (value, lo, hi)
DROPOUT = {
    "BF9101": ([12.0, 14.5, 0.0, 16.0, 18.25], (24.6, 12.1, 40.2)),  # 2021 clipped to 0 (note)
    "BF9102": ([8.0, 9.0, 55.0, 10.0, 11.0], (12.4, 6.0, 25.0)),  # 2021 exceptional (note)
    "BF9201": ([4.0, 4.5, 5.0, 5.5, 6.0], (6.3, 3.0, 12.0)),
    "BF9202": ([7.0, 7.5, 8.0, 8.5, 9.0], (9.8, 5.0, 18.0)),
    "BF9301": ([2.0, 2.5, 3.0, 3.0, 3.5], (3.9, 1.5, 8.0)),
    "BF9302": ([15.0, 16.0, 17.0, 18.0, 19.0], (21.7, 10.0, 38.0)),
}
COMPLETION = {"BF9101": [55.0, 60.0, 1.8, 58.0, 59.5], "BF9102": [70.0, 71.0, 72.0, 73.0, 74.0]}
CLOSED = {"BF9101": [10, 40, 35], "BF9102": [0, 5, 3]}  # 2022 to 2024, 2 provinces of 6 only
GIRLS = {"BF9101": 19.5, "BF9102": 12.25, "BF9201": 6.5, "BF9202": 9.75, "BF9301": 3.0, "BF9302": 20.5}  # 2023
POP = {"BF9101": 50000, "BF9102": 40000, "BF9201": 30000, "BF9202": 20000, "BF9301": 10000, "BF9302": 5000}
FAKE_KEY = "sk-test-NEPASFUIR-1234567890"


def build_warehouse(path) -> None:
    con = duckdb.connect(str(path))
    con.execute("""create table dim_unit (level varchar, pcode varchar, name varchar, region_pcode varchar,
        region_name varchar, province_pcode varchar, province_name varchar, former_region_name varchar,
        former_province_name varchar)""")
    for p, n in REGIONS:
        con.execute("insert into dim_unit values ('region', ?, ?, null, null, null, null, ?, null)",
                    [p, n, "Vieille " + n])
    con.execute("insert into dim_unit values ('region13', ?, ?, null, null, null, null, null, null)", list(OLD))
    names = dict(REGIONS)
    for p, n, r, old in PROVINCES:
        con.execute("insert into dim_unit values ('province', ?, ?, ?, ?, null, null, ?, ?)",
                    [p, n, r, names[r], old, n])
    con.execute("""create table dim_indicator (indicator_id varchar, label varchar, unit varchar,
        source varchar, higher_is_worse boolean, description varchar)""")
    con.executemany("insert into dim_indicator values (?, ?, ?, ?, ?, ?)", [
        ("abandon_primaire", "Taux d'abandon au primaire", "%", "Annuaires synthétiques", True, "x"),
        ("taux_achevement_primaire", "Taux d'achèvement du primaire", "%", "Annuaires synthétiques", False, "x"),
        ("abandon_primaire_filles", "Taux d'abandon au primaire (filles)", "%", "Annuaires synthétiques", True, "x"),
        ("ecoles_fermees_primaire_province", "Écoles primaires fermées (province)", "écoles",
         "Relevés synthétiques", True, "x"),
        ("pop_5_14", "Population de 5 à 14 ans", "habitants", "Recensement synthétique", False, "x"),
    ])
    con.execute("""create table fct_indicator (level varchar, pcode varchar, year bigint, indicator_id varchar,
        value double, lo double, hi double, kind varchar, is_estimated boolean)""")
    rows: list[tuple] = []
    for p, (obs, (v, lo, hi)) in DROPOUT.items():
        est = p == "BF9302"
        for y, x in zip(range(2019, 2024), obs):
            rows.append(("province", p, y, "abandon_primaire", x, None, None, "observed", est))
        rows.append(("province", p, 2024, "abandon_primaire", v, lo, hi, "forecast", est))
    for r, _ in REGIONS:
        provs = [p for p, _, rr, _ in PROVINCES if rr == r]
        for i, y in enumerate(range(2019, 2024)):
            rows.append(("region", r, y, "abandon_primaire",
                         sum(DROPOUT[p][0][i] for p in provs) / len(provs), None, None, "observed", False))
        rows.append(("region", r, 2024, "abandon_primaire",
                     sum(DROPOUT[p][1][0] for p in provs) / len(provs), 1.0, 30.0, "forecast", False))
    for p, vals in COMPLETION.items():
        for y, x in zip(range(2019, 2024), vals):
            rows.append(("province", p, y, "taux_achevement_primaire", x, None, None, "observed", False))
    for p, vals in CLOSED.items():
        for y, x in zip(range(2022, 2025), vals):
            rows.append(("province", p, y, "ecoles_fermees_primaire_province", x, None, None, "observed", False))
    for p, x in GIRLS.items():
        rows.append(("province", p, 2023, "abandon_primaire_filles", x, None, None, "observed", False))
    for p, x in POP.items():
        rows.append(("province", p, 2023, "pop_5_14", x, None, None, "observed", False))
    con.executemany("insert into fct_indicator values (?, ?, ?, ?, ?, ?, ?, ?, ?)", rows)
    con.close()


MODEL_EVAL = {
    "modele_retenu": "mediane_province", "annees_backtest": [2020, 2021, 2022], "annee_test": [2023],
    "annee_prevision": [2024], "selection_mae_backtest": {"mediane_province": 9.5},
    "test": {"mediane_province": [{"sexe": "T", "n": 6, "mae": 3.21, "rmse": 4.0, "biais": 0.5,
                                   "spearman": 0.6123, "rappel_top10": 0.7, "mae_pondere": 2.0}]},
    "intervalle": {"niveau": 0.8, "couverture_test": 0.8333},
    "intervalle_prevision": {"niveau": 0.8, "echelle": "log1p", "q_lo": -1.0, "q_hi": 1.0},
}


@pytest.fixture(scope="session")
def warehouse(tmp_path_factory):
    d = tmp_path_factory.mktemp("entrepot")
    build_warehouse(d / "warehouse.duckdb")
    (d / "modele_evaluation.json").write_text(json.dumps(MODEL_EVAL), encoding="utf-8")
    audio = d / "audio"
    audio.mkdir()
    (audio / "BF9101.json").write_text(json.dumps({
        "lang": "mos", "file": "BF9101.mp3", "text_fr": "Province Nabri. Texte de synthèse.",
        "text_mos": "Porvẽnsã Nabri."}), encoding="utf-8")
    (audio / "BF9101.mp3").write_bytes(b"ID3")
    return d


@pytest.fixture(autouse=True)
def isolated(warehouse, monkeypatch, tmp_path):
    """Synthetic warehouse, no provider, no .env, no network, fresh caches."""
    from api import main
    from api.agent import docsearch, llm, llm_anthropic, prompts, ratelimit, router, tools_ui

    monkeypatch.setattr(main, "WAREHOUSE", warehouse / "warehouse.duckdb")
    monkeypatch.setattr(main, "MODEL_DIR", warehouse)
    monkeypatch.setattr(main, "AUDIO_DIR", warehouse / "audio")
    for var in ("GROQ_API_KEY", "GEMINI_API_KEY", "FREE_LLM_API", "MOORE_MT_URL", "AGENT_GEMINI",
                "ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_BASE_URL", "ANTHROPIC_MODEL",
                "ANTHROPIC_EFFORT", "ANTHROPIC_TIMEOUT_S", "ANTHROPIC_DAILY_USD", "AGENT_DAILY_TOKENS",
                "AGENT_FALLBACK_RESERVE_S"):
        monkeypatch.delenv(var, raising=False)
    monkeypatch.setenv("AGENT_ENV_FILE", "")
    monkeypatch.setenv("AGENT_PROVIDERS", "")
    monkeypatch.setenv("ASSISTANT_CORPUS", str(tmp_path / "absent.jsonl"))

    def no_network(*_a, **_k):
        raise RuntimeError("réseau interdit pendant les tests")

    monkeypatch.setattr(httpx.HTTPTransport, "handle_request", no_network)
    monkeypatch.setattr(httpx.AsyncHTTPTransport, "handle_async_request", no_network)
    # The Anthropic SDK runs on httpx2, a separate package.
    monkeypatch.setattr(httpx2.HTTPTransport, "handle_request", no_network)
    monkeypatch.setattr(httpx2.AsyncHTTPTransport, "handle_async_request", no_network)
    prompts._catalog.cache_clear()
    docsearch.index.cache_clear()
    tools_ui._pre = None
    tools_ui._cache.clear()
    tools_ui._health = (0.0, False)
    router._answers.clear()
    ratelimit.reset()
    llm._cooldown.clear()
    llm._dotenv_cache.clear()
    llm_anthropic._clients.clear()
    yield
    main.app.dependency_overrides.clear()


class FakeChain:
    """Scripted model: each step is {"text": ...}, {"tools": [(name, args), ...]}, an exception
    or a function of the messages returning one of those."""

    available = True
    provider = "groq"
    model = "faux-modele"

    def __init__(self, script: list[Any], delay: float = 0.0):
        self.script = list(script)
        self.calls: list[tuple[list[dict], list[dict] | None]] = []
        self.delay = delay

    async def complete(self, messages, tools, max_tokens):
        import asyncio

        from api.agent.llm import Reply

        self.calls.append((list(messages), tools))
        if self.delay:
            await asyncio.sleep(self.delay)
        step = self.script.pop(0) if self.script else {"text": "Fin."}
        if callable(step):
            step = step(messages)
        if isinstance(step, Exception):
            raise step
        calls = [{"id": f"c{len(self.calls)}_{i}", "type": "function",
                  "function": {"name": n, "arguments": a if isinstance(a, str) else json.dumps(a)}}
                 for i, (n, a) in enumerate(step.get("tools", []))]
        return Reply(content=step.get("text", ""), tool_calls=calls, provider="groq", model="faux-modele",
                     tokens=10, finish_reason=step.get("finish"))


@pytest.fixture
def client():
    from fastapi.testclient import TestClient

    from api.main import app

    return TestClient(app)


def use_chain(chain) -> None:
    from api.agent.router import get_chain
    from api.main import app

    app.dependency_overrides[get_chain] = lambda: chain


def parse_sse(text: str) -> list[dict]:
    """Events of an SSE body (comments such as `: ping` are kept as {"event": "ping"})."""
    out = []
    for block in text.split("\n\n"):
        if not block.strip():
            continue
        if block.startswith(":"):
            out.append({"event": "ping"})
            continue
        lines = dict(line.split(": ", 1) for line in block.split("\n") if ": " in line)
        data = json.loads(lines["data"])
        assert data["event"] == lines["event"]
        out.append(data)
    return out


def chat(client, text: str, **kw) -> tuple[Any, list[dict]]:
    body = {"session_id": "session-test-01", "messages": [{"role": "user", "content": text}], **kw}
    r = client.post("/agent/chat", json=body)
    return r, parse_sse(r.text)
