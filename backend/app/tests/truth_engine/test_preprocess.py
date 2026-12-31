from __future__ import annotations

from app.truth_engine.preprocess import prepare_segments
from app.truth_engine.schemas_public import AnalyzeRequest


def test_masking_email_phone_and_secret():
    req = AnalyzeRequest(
        project_type="website",
        raw_text="Contact me at client@example.com or +91 98765 43210. password: abc123. Budget 50,000.",
    )
    prepared = prepare_segments(req)
    masked = prepared[0].masked_text
    canonical = prepared[0].segment.text
    assert "client@example.com" not in masked
    assert "[EMAIL_1]" in masked
    assert "[PHONE_1]" in masked
    assert "abc123" not in canonical
    assert "abc123" not in masked
    assert "50,000" in canonical
    assert "50,000" in masked
    assert len(masked) == len(prepared[0].masked_to_canonical)


def test_logs_or_payload_never_include_raw_secret():
    from app.truth_engine.engine import TruthEngine
    from app.truth_engine.model_client import FakeModelClient

    fake = FakeModelClient([{"items": []}])
    engine = TruthEngine(fake)
    req = AnalyzeRequest(project_type="website", raw_text="password: supersecret. I need a website.")
    engine.analyze(req)
    sent = str(fake.calls[0]["payload"])
    assert "supersecret" not in sent


def test_unknown_slot_ids_dropped_with_warning():
    from app.truth_engine.engine import TruthEngine
    from app.truth_engine.model_client import FakeModelClient

    engine = TruthEngine(FakeModelClient([{
        "items": [
            {"segment_id": "S1", "quote": "payment integration", "statement": "Payment integration",
             "category": "feature", "polarity": "include", "speech_act": "request",
             "slot_ids": ["payments.required", "not.a.slot"], "accepts_segment_id": None}
        ]
    }]))
    res = engine.analyze(AnalyzeRequest(project_type="website", raw_text="I need payment integration."))
    assert "UNKNOWN_SLOT_ID_DROPPED" in res.diagnostics.warning_codes
    assert res.requirements[0].slot_ids == ["payments.required"]


def test_deterministic_question_order_and_cap():
    from app.truth_engine.engine import TruthEngine
    from app.truth_engine.model_client import FakeModelClient

    payload = {"items": []}
    req = AnalyzeRequest(project_type="website", raw_text="I need a website.", max_questions=3)
    res1 = TruthEngine(FakeModelClient([payload])).analyze(req)
    res2 = TruthEngine(FakeModelClient([payload])).analyze(req)
    assert [q.id for q in res1.questions] == [q.id for q in res2.questions]
    assert len(res1.questions) == 3
    # quote-blocking missing slots come before build-blocking ones
    blocks = [m.blocks for m in res1.missing_items]
    assert "quote" in blocks
