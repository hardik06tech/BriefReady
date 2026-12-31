from __future__ import annotations

from fastapi.testclient import TestClient

from main import app
from app.api import truth_engine_router
from app.truth_engine.model_client import FakeModelClient
from app.truth_engine.engine import TruthEngine


class _FakeResultEngine(TruthEngine):
    def __init__(self):
        super().__init__(FakeModelClient([{
            "items": [
                {"segment_id":"S1","quote":"payment integration","statement":"Payment integration","category":"feature","polarity":"include","speech_act":"request","slot_ids":["payments.required"],"accepts_segment_id":None}
            ]
        }]))


def test_health_still_works():
    client = TestClient(app)
    r = client.get('/health')
    assert r.status_code == 200
    assert r.json()["status"] == "healthy"


def test_analyze_endpoint_with_fake_engine(monkeypatch):
    def fake_get_engine():
        return _FakeResultEngine()
    monkeypatch.setattr(truth_engine_router, "_get_engine", fake_get_engine)
    client = TestClient(app)
    r = client.post('/v1/analyze', json={"project_type":"website","raw_text":"I need a website with payment integration."})
    assert r.status_code == 200
    data = r.json()
    assert data["schema_version"] == "1.0"
    assert data["requirements"][0]["evidence"][0]["quote"] == "payment integration"
    assert data["requirements"][0]["status"] == "confirmed"


def test_analyze_invalid_json():
    client = TestClient(app)
    r = client.post('/v1/analyze', data='not-json', headers={"content-type":"application/json"})
    assert r.status_code == 422
    body = r.json()
    assert body["error"]["code"] == "INVALID_INPUT"


def test_analyze_missing_fields():
    client = TestClient(app)
    r = client.post('/v1/analyze', json={"project_type":"website"})
    assert r.status_code == 422
    assert r.json()["error"]["code"] == "INVALID_INPUT"
