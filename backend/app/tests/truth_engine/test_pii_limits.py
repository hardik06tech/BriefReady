from __future__ import annotations

from app.truth_engine.preprocess import prepare_segments
from app.truth_engine.schemas_public import AnalyzeRequest


def test_pii_limits_names_addresses_ids_cards_and_urls_are_not_masked():
    req = AnalyzeRequest(
        project_type="website",
        raw_text=(
            "Client Jane Doe at 12 Baker Street, ID 123456789012, "
            "card 4111 1111 1111 1111, site https://jane.example.com, "
            "contact jane@example.com, phone +91 98765 43210, OTP is 482913, "
            "launch 2026-12-31."
        ),
    )
    masked = prepare_segments(req)[0].masked_text
    assert "[EMAIL_1]" in masked
    assert "[PHONE_1]" in masked
    assert "[REDACTED_SECRET]" in masked
    assert "Jane Doe" in masked
    assert "12 Baker Street" in masked
    assert "123456789012" in masked
    assert "4111 1111 1111 1111" in masked
    assert "https://jane.example.com" in masked
    assert "2026-12-31" in masked
    assert "482913" not in masked


def test_canonical_evidence_restores_masked_email_and_phone():
    req = AnalyzeRequest(
        project_type="website",
        raw_text="Reach client@example.com or +91 98765 43210 about the redesign.",
    )
    prepared = prepare_segments(req)[0]
    assert "client@example.com" not in prepared.masked_text
    assert "+91 98765 43210" not in prepared.masked_text
    assert "client@example.com" in prepared.segment.text
    assert "+91 98765 43210" in prepared.segment.text
