from __future__ import annotations

from fastapi.testclient import TestClient

from main import app
from app.api import truth_engine_router


def test_config_error_when_no_model_env(monkeypatch):
    monkeypatch.setenv("NVIDIA_API_KEY", "")
    monkeypatch.setenv("NVIDIA_MODEL", "")
    client = TestClient(app)
    r = client.post("/v1/analyze", json={"project_type": "website", "raw_text": "I need a website."})
    assert r.status_code == 500
    assert r.json()["error"]["code"] == "CONFIG_ERROR"
    assert "I need a website" not in r.text


def test_unknown_fields_rejected():
    client = TestClient(app)
    r = client.post(
        "/v1/analyze",
        json={"project_type": "website", "raw_text": "I need a website.", "unexpected": 1},
    )
    assert r.status_code == 422
    assert r.json()["error"]["code"] == "INVALID_INPUT"


def test_input_too_large():
    client = TestClient(app)
    r = client.post("/v1/analyze", json={"project_type": "website", "raw_text": "a" * 20001})
    assert r.status_code == 413
    assert r.json()["error"]["code"] == "INPUT_TOO_LARGE"
