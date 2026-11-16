"""API checks that need no data: start-up without the assistant, CORS, /model on a small file."""

import json
import os
import subprocess
import sys
from pathlib import Path

from fastapi.testclient import TestClient

import api.main as main

ROOT = Path(__file__).resolve().parents[1]
client = TestClient(main.app)
ORIGIN = os.environ.get("CORS_ORIGINS", "http://localhost:3000,http://localhost:3017").split(",")[0]


def test_api_starts_without_the_assistant():
    # api.agent.router made unimportable: the atlas API must start and answer anyway
    code = (
        "import sys; sys.modules['api.agent.router'] = None\n"
        "from fastapi.testclient import TestClient\n"
        "import api.main as m\n"
        "c = TestClient(m.app)\n"
        "assert c.get('/health').json()['status'] == 'ok'\n"
        "assert c.post('/agent/chat', json={}).status_code in (404, 405)\n"
    )
    r = subprocess.run([sys.executable, "-c", code], cwd=ROOT, capture_output=True, text=True, timeout=120)
    assert r.returncode == 0, r.stderr[-2000:]


def test_cors_allows_post_with_json():
    r = client.options("/health", headers={
        "Origin": ORIGIN,
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "content-type",
    })
    assert r.status_code == 200
    assert "POST" in r.headers["access-control-allow-methods"]
    assert "content-type" in r.headers["access-control-allow-headers"].lower()
    r = client.options("/health", headers={"Origin": ORIGIN, "Access-Control-Request-Method": "DELETE"})
    assert r.status_code == 400


def _evaluation() -> dict:
    row = {"n": 45, "mae": 4.12, "rmse": 6.8, "biais": 1.8, "spearman": float("nan"), "rappel_top10": 0.7}
    return {
        "modele_retenu": "mediane_province",
        "selection_mae_backtest": {"persistance": 16.5, "mediane_province": 12.7},
        "annees_backtest": [2020, 2021, 2022], "annee_test": [2023], "annee_prevision": [2024],
        "test": {"persistance": [{"sexe": "T", **row, "mae": 6.6}],
                 "mediane_province": [{"sexe": "T", **row}, {"sexe": "F", **row, "mae": 3.96}]},
        "intervalle": {"niveau": 0.8, "echelle": "log1p", "q_lo": -1.0, "q_hi": 1.3,
                       "annees_calibration": [2020, 2021, 2022], "couverture_test": 0.91,
                       "largeur_mediane_test": 33.0},
        "intervalle_prevision": {"niveau": 0.8, "echelle": "log1p", "q_lo": -1.37, "q_hi": 1.02,
                                 "annees_calibration": [2021, 2022, 2023], "largeur_mediane": 25.6},
    }


def test_model_summary(tmp_path, monkeypatch):
    monkeypatch.setattr(main, "MODEL_DIR", tmp_path)
    assert client.get("/model").status_code == 404
    # NaN is written by json.dumps as NaN, which json.loads reads back
    (tmp_path / "modele_evaluation.json").write_text(json.dumps(_evaluation()), encoding="utf-8")
    body = client.get("/model").json()
    assert body["modele_retenu"] == "mediane_province" and body["annee_test"] == 2023
    assert [c["model"] for c in body["candidats"]] == ["persistance", "mediane_province"]
    best = body["candidats"][1]
    assert best["retenu"] and best["test"]["mae"] == 4.12 and best["test"]["spearman"] is None
    assert body["intervalle"]["q_lo"] == -1.37 and body["residus"] is None and body["points_test"] == []
    assert client.get("/model", params={"sexe": "F"}).json()["candidats"][1]["test"]["mae"] == 3.96

    probs = [round(i / 20, 2) for i in range(21)]
    (tmp_path / "residus_backtest.json").write_text(json.dumps({
        "modele": "mediane_province", "echelle": "log1p", "probs": probs,
        "quantiles": [p - 0.5 for p in probs], "n": 405, "annees_calibration": [2021, 2022, 2023],
        "points_test": [{"province_pcode_old": "BF4601", "sexe": "T", "observe": 5.0, "prevu": 4.0},
                        {"province_pcode_old": "BF4601", "sexe": "F", "observe": 6.0, "prevu": 4.5}],
    }), encoding="utf-8")
    body = client.get("/model").json()
    assert len(body["residus"]["quantiles"]) == 21
    assert [p["sexe"] for p in body["points_test"]] == ["T"]
