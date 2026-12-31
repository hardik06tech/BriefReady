from __future__ import annotations

import pytest

from app.truth_engine.engine import TruthEngine
from app.truth_engine.model_client import FakeModelClient, InvalidOutput, Truncated, Blocked
from app.truth_engine.schemas_public import AnalyzeRequest, ProjectType, RequirementStatus, AuthorRole


def make_engine(payload):
    return TruthEngine(FakeModelClient([payload]))


def test_ut01_raw_text_and_messages_rejected():
    with pytest.raises(Exception):
        AnalyzeRequest(project_type=ProjectType.WEBSITE, raw_text="hi", messages=[{"author_role":"client","text":"hi"}])


def test_ut01_neither_source_rejected():
    with pytest.raises(Exception):
        AnalyzeRequest(project_type=ProjectType.WEBSITE)


def test_ut02_whitespace_only_rejected():
    with pytest.raises(Exception):
        AnalyzeRequest(project_type=ProjectType.WEBSITE, raw_text="   \n  ")


def test_ut03_size_limit():
    ok = AnalyzeRequest(project_type=ProjectType.WEBSITE, raw_text="a" * 20000)
    assert len(ok.raw_text) == 20000
    with pytest.raises(Exception):
        AnalyzeRequest(project_type=ProjectType.WEBSITE, raw_text="a" * 20001)


def test_ut08_exact_quote_and_status():
    req = AnalyzeRequest(project_type=ProjectType.WEBSITE, raw_text="I need a website with payment integration.")
    engine = make_engine({
        "items": [
            {"segment_id":"S1","quote":"payment integration","statement":"Payment integration","category":"feature","polarity":"include","speech_act":"request","slot_ids":["payments.required"],"accepts_segment_id":None}
        ]
    })
    res = engine.analyze(req)
    assert res.status.value == "complete"
    assert len(res.requirements) == 1
    r = res.requirements[0]
    assert r.status == RequirementStatus.CONFIRMED
    assert r.evidence[0].quote == "payment integration"
    seg = res.segments[0].text
    ev = r.evidence[0]
    assert list(seg)[ev.start:ev.end] == list(ev.quote)


def test_ut09_normalized_quote_restored():
    req = AnalyzeRequest(project_type=ProjectType.WEBSITE, raw_text="I need a   modern   e-commerce website.")
    engine = make_engine({
        "items": [
            {"segment_id":"S1","quote":"a modern e-commerce website","statement":"A modern e-commerce website","category":"deliverable","polarity":"include","speech_act":"request","slot_ids":["project.goal"],"accepts_segment_id":None}
        ]
    })
    res = engine.analyze(req)
    assert len(res.requirements) == 1
    # restored to real source substring
    assert "  " in res.requirements[0].evidence[0].quote or res.requirements[0].evidence[0].quote == "a   modern   e-commerce website."


def test_ut10_paraphrased_quote_rejected():
    req = AnalyzeRequest(project_type=ProjectType.WEBSITE, raw_text="I need a website with payment integration.")
    engine = make_engine({
        "items": [
            {"segment_id":"S1","quote":"online payments","statement":"Online payments","category":"feature","polarity":"include","speech_act":"request","slot_ids":["payments.required"],"accepts_segment_id":None}
        ]
    })
    res = engine.analyze(req)
    assert len(res.requirements) == 0
    assert res.diagnostics.rejected_item_counts.get("quote_not_found") == 1
    assert "ITEMS_REJECTED" in res.diagnostics.warning_codes


def test_ut11_wrong_segment_rejected():
    req = AnalyzeRequest(project_type=ProjectType.WEBSITE, messages=[
        {"author_role":"client","text":"I need a website."},
        {"author_role":"client","text":"It should be fast."},
    ])
    engine = make_engine({
        "items": [
            {"segment_id":"S2","quote":"I need a website","statement":"Website needed","category":"deliverable","polarity":"include","speech_act":"request","slot_ids":["project.goal"],"accepts_segment_id":None}
        ]
    })
    res = engine.analyze(req)
    assert len(res.requirements) == 0
    assert res.diagnostics.rejected_item_counts.get("quote_not_found") == 1


def test_ut12_codepoint_offsets_with_emoji():
    text = "I want a 😀 modern website."
    req = AnalyzeRequest(project_type=ProjectType.WEBSITE, raw_text=text)
    engine = make_engine({
        "items": [
            {"segment_id":"S1","quote":"modern website","statement":"A modern website","category":"deliverable","polarity":"include","speech_act":"request","slot_ids":["project.goal"],"accepts_segment_id":None}
        ]
    })
    res = engine.analyze(req)
    r = res.requirements[0]
    ev = r.evidence[0]
    assert "".join(list(res.segments[0].text)[ev.start:ev.end]) == ev.quote


def test_ut14_grounding_replaces_invented_statement():
    req = AnalyzeRequest(project_type=ProjectType.WEBSITE, raw_text="I need payment integration.")
    engine = make_engine({
        "items": [
            {"segment_id":"S1","quote":"payment integration","statement":"Stripe payment integration","category":"feature","polarity":"include","speech_act":"request","slot_ids":["payments.required"],"accepts_segment_id":None}
        ]
    })
    res = engine.analyze(req)
    r = res.requirements[0]
    assert r.statement == "payment integration"
    assert "STATEMENT_REPLACED" in res.diagnostics.warning_codes


def test_ut15_number_word_equivalence():
    req = AnalyzeRequest(project_type=ProjectType.WEBSITE, raw_text="I need five pages.")
    engine = make_engine({
        "items": [
            {"segment_id":"S1","quote":"five pages","statement":"5 pages","category":"deliverable","polarity":"include","speech_act":"request","slot_ids":["pages.scope"],"accepts_segment_id":None}
        ]
    })
    res = engine.analyze(req)
    r = res.requirements[0]
    assert r.statement == "5 pages"  # allowed by equivalence
    assert "STATEMENT_REPLACED" not in res.diagnostics.warning_codes


def test_ut16_provider_proposal_not_requirement():
    req = AnalyzeRequest(project_type=ProjectType.WEBSITE, messages=[
        {"author_role":"provider","text":"I can build a modern website for you."}
    ])
    engine = make_engine({
        "items": [
            {"segment_id":"S1","quote":"build a modern website for you","statement":"Provider proposes building a modern website","category":"deliverable","polarity":"include","speech_act":"proposal","slot_ids":["project.goal"],"accepts_segment_id":None}
        ]
    })
    res = engine.analyze(req)
    assert len(res.requirements) == 0
    assert len(res.provider_statements) == 1
    assert res.provider_statements[0].evidence[0].segment_id == "S1"


def test_ut18_vague_term_floor():
    req = AnalyzeRequest(project_type=ProjectType.WEBSITE, raw_text="I want a modern website.")
    engine = make_engine({
        "items": [
            {"segment_id":"S1","quote":"modern website","statement":"A modern website","category":"deliverable","polarity":"include","speech_act":"request","slot_ids":["project.goal"],"accepts_segment_id":None}
        ]
    })
    res = engine.analyze(req)
    r = res.requirements[0]
    assert r.status == RequirementStatus.UNCLEAR
    assert len(r.ambiguity_ids) == 1
    amb = res.ambiguities[0]
    assert amb.kind.value == "vague_term"
    assert amb.detected_by == "rule"


def test_ut19_negation_exclude_covers_slot():
    req = AnalyzeRequest(project_type=ProjectType.WEBSITE, raw_text="No blog needed.")
    engine = make_engine({
        "items": [
            {"segment_id":"S1","quote":"No blog needed","statement":"No blog is needed","category":"feature","polarity":"exclude","speech_act":"constraint","slot_ids":["features.core"],"accepts_segment_id":None}
        ]
    })
    res = engine.analyze(req)
    r = res.requirements[0]
    assert r.polarity.value == "exclude"
    assert "features.core" not in [m.slot_id for m in res.missing_items]


def test_ut20_dependent_slot_not_listed_when_parent_not_included():
    req = AnalyzeRequest(project_type=ProjectType.WEBSITE, raw_text="I need a website.")
    engine = make_engine({
        "items": [
            {"segment_id":"S1","quote":"I need a website","statement":"A website is needed","category":"deliverable","polarity":"include","speech_act":"request","slot_ids":["project.goal"],"accepts_segment_id":None}
        ]
    })
    res = engine.analyze(req)
    slot_ids = [m.slot_id for m in res.missing_items]
    assert "payments.methods" not in slot_ids
    assert "commerce.catalogue" not in slot_ids


def test_ut21_dependent_slot_listed_when_parent_included():
    req = AnalyzeRequest(project_type=ProjectType.WEBSITE, raw_text="I need a website with payments.")
    engine = make_engine({
        "items": [
            {"segment_id":"S1","quote":"website with payments","statement":"Website with payments","category":"feature","polarity":"include","speech_act":"request","slot_ids":["payments.required"],"accepts_segment_id":None}
        ]
    })
    res = engine.analyze(req)
    slot_ids = [m.slot_id for m in res.missing_items]
    assert "payments.methods" in slot_ids


def test_ut32_invalid_model_output_raises():
    # Per spec §11, InvalidOutput gets 1 retry (2 total attempts) before raising.
    engine = TruthEngine(FakeModelClient([InvalidOutput("bad"), InvalidOutput("still bad")]))
    req = AnalyzeRequest(project_type=ProjectType.WEBSITE, raw_text="I need a website.")
    with pytest.raises(InvalidOutput):
        engine.analyze(req)


def test_ut33_truncated_and_blocked_raise():
    req = AnalyzeRequest(project_type=ProjectType.WEBSITE, raw_text="I need a website.")
    engine = TruthEngine(FakeModelClient([Truncated("truncated")]))
    with pytest.raises(Truncated):
        engine.analyze(req)
    engine2 = TruthEngine(FakeModelClient([Blocked("blocked")]))
    with pytest.raises(Blocked):
        engine2.analyze(req)


def test_malformed_json_like_schema_error():
    # model returns wrong shape twice (initial + 1 retry) -> invalid output
    engine = TruthEngine(FakeModelClient([{"not_items": []}, {"not_items": []}]))
    req = AnalyzeRequest(project_type=ProjectType.WEBSITE, raw_text="I need a website.")
    with pytest.raises(InvalidOutput):
        engine.analyze(req)


def test_no_real_api_calls_fake_client_records_calls():
    fake = FakeModelClient([{"items": []}])
    engine = TruthEngine(fake)
    req = AnalyzeRequest(project_type=ProjectType.WEBSITE, raw_text="I need a website.")
    engine.analyze(req)
    assert len(fake.calls) == 1
    assert fake.calls[0]["thinking_level"] == "low"
