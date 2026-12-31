from __future__ import annotations

from app.truth_engine.engine import TruthEngine
from app.truth_engine.model_client import FakeModelClient
from app.truth_engine.schemas_public import AnalyzeRequest, ProjectType


def _analyze(raw_text: str, quote: str, statement: str | None = None):
    req = AnalyzeRequest(project_type=ProjectType.WEBSITE, raw_text=raw_text)
    payload = {
        "items": [
            {
                "segment_id": "S1",
                "quote": quote,
                "statement": statement or quote,
                "category": "feature",
                "polarity": "include",
                "speech_act": "request",
                "slot_ids": ["payments.required"],
                "accepts_segment_id": None,
            }
        ]
    }
    return TruthEngine(FakeModelClient([payload])).analyze(req)


def test_model_receives_masked_text_and_evidence_is_canonical():
    raw = "Reach me at client@example.com or call +91 98765 43210. I need payment integration."
    fake = FakeModelClient([{
        "items": [
            {
                "segment_id": "S1",
                "quote": "I need payment integration.",
                "statement": "I need payment integration.",
                "category": "feature",
                "polarity": "include",
                "speech_act": "request",
                "slot_ids": ["payments.required"],
                "accepts_segment_id": None,
            }
        ]
    }])
    res = TruthEngine(fake).analyze(AnalyzeRequest(project_type=ProjectType.WEBSITE, raw_text=raw))
    model_text = fake.calls[0]["payload"]["segments"][0]["text"]
    assert "[EMAIL_1]" in model_text
    assert "[PHONE_1]" in model_text
    assert "client@example.com" not in model_text
    assert "+91 98765 43210" not in model_text
    assert res.segments[0].text == raw
    ev = res.requirements[0].evidence[0]
    assert ev.quote == "I need payment integration."
    assert ev.start == raw.index("I need payment integration.")


def test_quote_after_masked_email_restored_with_canonical_offsets():
    raw = "Reach me at client@example.com. I need payment integration."
    res = _analyze(raw, "I need payment integration.", "Payment integration is needed.")
    assert res.segments[0].text == raw
    assert "[EMAIL_1]" not in res.segments[0].text
    assert len(res.requirements) == 1
    ev = res.requirements[0].evidence[0]
    assert ev.quote == "I need payment integration."
    canonical_cps = list(res.segments[0].text)
    assert "".join(canonical_cps[ev.start : ev.end]) == ev.quote
    assert ev.start == raw.index("I need payment integration.")
    assert ev.end == ev.start + len(ev.quote)


def test_quote_after_masked_phone_restored_with_canonical_offsets():
    raw = "Call +91 98765 43210. I need payment integration."
    res = _analyze(raw, "I need payment integration.")
    assert len(res.requirements) == 1
    ev = res.requirements[0].evidence[0]
    assert ev.quote == "I need payment integration."
    assert "".join(list(res.segments[0].text)[ev.start : ev.end]) == ev.quote
    assert ev.start == raw.index("I need payment integration.")


def test_quote_spanning_masked_email_restored_to_exact_canonical_text():
    raw = "Contact client@example.com about payment integration."
    res = _analyze(raw, "[EMAIL_1] about payment integration")
    assert len(res.requirements) == 1
    ev = res.requirements[0].evidence[0]
    assert ev.quote == "client@example.com about payment integration"
    assert "".join(list(res.segments[0].text)[ev.start : ev.end]) == ev.quote
    assert ev.start == raw.index("client@example.com")


def test_quote_spanning_masked_phone_restored_to_exact_canonical_text():
    raw = "Call +91 98765 43210 about payment integration."
    res = _analyze(raw, "[PHONE_1] about payment integration")
    assert len(res.requirements) == 1
    ev = res.requirements[0].evidence[0]
    assert ev.quote == "+91 98765 43210 about payment integration"
    assert "".join(list(res.segments[0].text)[ev.start : ev.end]) == ev.quote
    assert ev.start == raw.index("+91 98765 43210")


def test_masked_email_and_phone_both_present_before_quote():
    raw = "Email client@example.com or call +91 98765 43210. Need payment integration."
    res = _analyze(raw, "Need payment integration.")
    assert len(res.requirements) == 1
    ev = res.requirements[0].evidence[0]
    assert ev.quote == "Need payment integration."
    assert ev.start == raw.index("Need payment integration.")
    assert "".join(list(res.segments[0].text)[ev.start : ev.end]) == ev.quote


def test_emoji_codepoints_before_masked_value():
    raw = "😀 client@example.com payment integration"
    res = _analyze(raw, "payment integration")
    assert len(res.requirements) == 1
    ev = res.requirements[0].evidence[0]
    assert ev.quote == "payment integration"
    assert ev.start == len(list(raw[: raw.index("payment integration")]))
    assert "".join(list(res.segments[0].text)[ev.start : ev.end]) == ev.quote


def test_paraphrased_quote_after_masked_value_still_rejected():
    raw = "Reach me at client@example.com. I need payment integration."
    res = _analyze(raw, "online payments", "Online payments")
    assert len(res.requirements) == 0
    assert res.diagnostics.rejected_item_counts.get("quote_not_found") == 1
    assert "ITEMS_REJECTED" in res.diagnostics.warning_codes
