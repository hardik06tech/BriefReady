from __future__ import annotations

import logging
import sys
import types as pytypes

import pytest
from fastapi.testclient import TestClient

from app.truth_engine.engine import EngineConfig, TruthEngine
from app.truth_engine.gemini_client import GeminiModelClient, to_gemini_response_schema
from app.truth_engine.model_client import (
    Blocked,
    ConfigError,
    FakeModelClient,
    InvalidOutput,
    ModelTimeout,
    RateLimited,
    Truncated,
    Unavailable,
)
from app.truth_engine.preprocess import prepare_segments
from app.truth_engine.schemas_model import ExtractResponse
from app.truth_engine.schemas_public import AnalyzeRequest, ProjectType
from app.truth_engine.verify import statement_grounded
from main import app


# --- 1. max_questions ---


@pytest.mark.parametrize("requested", [1, 5, 8, 10])
def test_max_questions_honored_up_to_10(requested: int):
    req = AnalyzeRequest(
        project_type=ProjectType.WEBSITE,
        raw_text="I need a website.",
        max_questions=requested,
    )
    res = TruthEngine(FakeModelClient([{"items": []}])).analyze(req)
    assert len(res.questions) == requested


@pytest.mark.parametrize("bad_value", [0, 11])
def test_max_questions_out_of_range_returns_422(bad_value: int):
    client = TestClient(app)
    r = client.post(
        "/v1/analyze",
        json={"project_type": "website", "raw_text": "I need a website.", "max_questions": bad_value},
    )
    assert r.status_code == 422
    assert r.json()["error"]["code"] == "INVALID_INPUT"


# --- 2. INPUT_TOO_LARGE & trimming ---


def test_raw_text_trimmed_before_size_limit():
    padded = (" " * 10) + ("a" * 20000) + (" " * 10)
    req = AnalyzeRequest(project_type=ProjectType.WEBSITE, raw_text=padded)
    assert req.raw_text is not None
    assert len(req.raw_text) == 20000


def test_messages_total_too_large_returns_413():
    client = TestClient(app)
    msgs = [{"author_role": "client", "text": "a" * 5000} for _ in range(4)]
    msgs.append({"author_role": "client", "text": "b"})
    r = client.post("/v1/analyze", json={"project_type": "website", "messages": msgs})
    assert r.status_code == 413
    assert r.json()["error"]["code"] == "INPUT_TOO_LARGE"


def test_unrelated_error_containing_20000_returns_422_not_413():
    client = TestClient(app)
    r = client.post(
        "/v1/analyze",
        json={"project_type": "website", "raw_text": "hi", "extra_field": "20000"},
    )
    assert r.status_code == 422
    assert r.json()["error"]["code"] == "INVALID_INPUT"


# --- 4. Retry policy (using FakeModelClient) ---


def _fast_config() -> EngineConfig:
    return EngineConfig(backoff_base_seconds=0.0, timeout_seconds=5.0, total_timeout_seconds=10.0)


def test_ut31_rate_limited_twice_then_success():
    fake = FakeModelClient([
        RateLimited("429", retry_after_seconds=0.0),
        RateLimited("429", retry_after_seconds=0.0),
        {"items": []},
    ])
    res = TruthEngine(fake, _fast_config()).analyze(
        AnalyzeRequest(project_type=ProjectType.WEBSITE, raw_text="I need a website.")
    )
    assert len(fake.calls) == 3
    assert res.diagnostics.call_count == 3


def test_rate_limited_three_times_raises():
    fake = FakeModelClient([
        RateLimited("429", retry_after_seconds=0.0),
        RateLimited("429", retry_after_seconds=0.0),
        RateLimited("429", retry_after_seconds=0.0),
    ])
    with pytest.raises(RateLimited):
        TruthEngine(fake, _fast_config()).analyze(
            AnalyzeRequest(project_type=ProjectType.WEBSITE, raw_text="I need a website.")
        )
    assert len(fake.calls) == 3


def test_unavailable_once_then_success():
    fake = FakeModelClient([Unavailable("503"), {"items": []}])
    res = TruthEngine(fake, _fast_config()).analyze(
        AnalyzeRequest(project_type=ProjectType.WEBSITE, raw_text="I need a website.")
    )
    assert len(fake.calls) == 2
    assert res.diagnostics.call_count == 2


def test_invalid_output_retries_once_with_validation_errors():
    fake = FakeModelClient([{"not_items": []}, {"items": []}])
    res = TruthEngine(fake, _fast_config()).analyze(
        AnalyzeRequest(project_type=ProjectType.WEBSITE, raw_text="I need a website.")
    )
    assert len(fake.calls) == 2
    assert "validation_errors" in fake.calls[1]["payload"]
    assert res.diagnostics.call_count == 2


def test_blocked_and_truncated_never_retry():
    fake_blocked = FakeModelClient([Blocked("safety")])
    with pytest.raises(Blocked):
        TruthEngine(fake_blocked, _fast_config()).analyze(
            AnalyzeRequest(project_type=ProjectType.WEBSITE, raw_text="I need a website.")
        )
    assert len(fake_blocked.calls) == 1

    fake_trunc = FakeModelClient([Truncated("max tokens")])
    with pytest.raises(Truncated):
        TruthEngine(fake_trunc, _fast_config()).analyze(
            AnalyzeRequest(project_type=ProjectType.WEBSITE, raw_text="I need a website.")
        )
    assert len(fake_trunc.calls) == 1


# --- 4 & 5. GeminiModelClient timeout, thinking_level, truncation & block ---


def _install_fake_google_genai(monkeypatch, captured: dict, fake_response: object):
    class FakeHttpOptions:
        def __init__(self, **kwargs):
            self.kwargs = kwargs

    class FakeThinkingLevel:
        MINIMAL = "MINIMAL"
        LOW = "LOW"
        MEDIUM = "MEDIUM"
        HIGH = "HIGH"

    class FakeThinkingConfig:
        def __init__(self, **kwargs):
            self.kwargs = kwargs

    class FakeGenerateContentConfig:
        def __init__(self, **kwargs):
            self.kwargs = kwargs

    class FakeModels:
        def generate_content(self, **kwargs):
            captured["generate_kwargs"] = kwargs
            return fake_response

    class FakeClient:
        def __init__(self, **kwargs):
            captured["client_kwargs"] = kwargs
            self.models = FakeModels()

    fake_types = pytypes.ModuleType("google.genai.types")
    fake_types.HttpOptions = FakeHttpOptions
    fake_types.ThinkingLevel = FakeThinkingLevel
    fake_types.ThinkingConfig = FakeThinkingConfig
    fake_types.GenerateContentConfig = FakeGenerateContentConfig

    fake_genai = pytypes.ModuleType("google.genai")
    fake_genai.Client = FakeClient
    fake_genai.types = fake_types

    fake_google = pytypes.ModuleType("google")
    fake_google.genai = fake_genai

    monkeypatch.setitem(sys.modules, "google", fake_google)
    monkeypatch.setitem(sys.modules, "google.genai", fake_genai)
    monkeypatch.setitem(sys.modules, "google.genai.types", fake_types)


def test_gemini_client_passes_timeout_ms_and_thinking_level(monkeypatch):
    captured: dict = {}
    resp = pytypes.SimpleNamespace(
        text='{"items": []}',
        candidates=[pytypes.SimpleNamespace(finish_reason=pytypes.SimpleNamespace(name="STOP"))],
        prompt_feedback=None,
        usage_metadata=pytypes.SimpleNamespace(prompt_token_count=10, candidates_token_count=5),
    )
    _install_fake_google_genai(monkeypatch, captured, resp)

    client = GeminiModelClient(model="fake-gemini", api_key="fake-key")
    res = client.generate(
        system_instruction="sys",
        payload={"a": 1},
        response_schema={"type": "object"},
        thinking_level="low",
        max_output_tokens=32768,
        timeout_seconds=12.5,
    )
    assert res.payload == {"items": []}
    assert res.input_tokens == 10
    assert res.output_tokens == 5
    http_opts = captured["client_kwargs"]["http_options"]
    assert http_opts.kwargs["timeout"] == 12500
    gen_cfg = captured["generate_kwargs"]["config"]
    assert gen_cfg.kwargs["thinking_config"].kwargs["thinking_level"] == "LOW"
    assert gen_cfg.kwargs["max_output_tokens"] == 32768
    assert "temperature" not in gen_cfg.kwargs


def test_gemini_client_detects_truncation_on_non_empty_text(monkeypatch):
    captured: dict = {}
    resp = pytypes.SimpleNamespace(
        text='{"items": [{"segment_id": "S1"',
        candidates=[pytypes.SimpleNamespace(finish_reason=pytypes.SimpleNamespace(name="MAX_TOKENS"))],
        prompt_feedback=None,
    )
    _install_fake_google_genai(monkeypatch, captured, resp)

    client = GeminiModelClient(model="fake-gemini", api_key="fake-key")
    with pytest.raises(Truncated):
        client.generate(
            system_instruction="sys",
            payload={},
            response_schema={},
            thinking_level="low",
            max_output_tokens=100,
            timeout_seconds=5.0,
        )


def test_gemini_client_detects_safety_block_and_prompt_feedback(monkeypatch):
    captured: dict = {}
    resp_safety = pytypes.SimpleNamespace(
        text="partial",
        candidates=[pytypes.SimpleNamespace(finish_reason=pytypes.SimpleNamespace(name="SAFETY"))],
        prompt_feedback=None,
    )
    _install_fake_google_genai(monkeypatch, captured, resp_safety)
    client = GeminiModelClient(model="fake-gemini", api_key="fake-key")
    with pytest.raises(Blocked):
        client.generate(
            system_instruction="sys",
            payload={},
            response_schema={},
            thinking_level="low",
            max_output_tokens=100,
            timeout_seconds=5.0,
        )

    resp_prompt = pytypes.SimpleNamespace(
        text="",
        candidates=[],
        prompt_feedback=pytypes.SimpleNamespace(block_reason="SAFETY"),
    )
    _install_fake_google_genai(monkeypatch, captured, resp_prompt)
    with pytest.raises(Blocked):
        client.generate(
            system_instruction="sys",
            payload={},
            response_schema={},
            thinking_level="low",
            max_output_tokens=100,
            timeout_seconds=5.0,
        )


# --- 6. statement_grounded ---


def test_statement_grounded_allows_sentence_initial_plain_word():
    assert statement_grounded("Require payment", "need payment") is True
    assert statement_grounded("Client wants a landing page.", "want a landing page") is True


def test_statement_grounded_blocks_invented_brands_even_sentence_initial():
    assert statement_grounded("Stripe payment integration", "payment integration") is False
    assert statement_grounded("Stripe is needed for payments", "payment integration") is False
    assert statement_grounded("Build a Shopify store", "build an online store") is False
    assert statement_grounded("Add CRM sync", "sync contacts") is False


# --- 7. CORS ---


def test_cors_allows_configured_origin_and_blocks_unknown():
    client = TestClient(app)
    ok = client.options(
        "/v1/analyze",
        headers={
            "Origin": "http://localhost:3000",
            "Access-Control-Request-Method": "POST",
        },
    )
    assert ok.headers.get("access-control-allow-origin") == "http://localhost:3000"

    blocked = client.options(
        "/v1/analyze",
        headers={
            "Origin": "https://evil.example",
            "Access-Control-Request-Method": "POST",
        },
    )
    assert blocked.headers.get("access-control-allow-origin") is None


# --- 8. Structured logging privacy ---


def test_ut34_logs_never_include_client_text_or_secrets(caplog):
    sentinel = "SECRET_CLIENT_PHRASE_XYZ"
    secret = "MYPASS12345"
    raw = f"{sentinel}. password: {secret}. I need payment integration."
    fake = FakeModelClient([
        {
            "items": [
                {
                    "segment_id": "S1",
                    "quote": "payment integration",
                    "statement": "Payment integration",
                    "category": "feature",
                    "polarity": "include",
                    "speech_act": "request",
                    "slot_ids": ["payments.required"],
                    "accepts_segment_id": None,
                }
            ]
        }
    ])
    with caplog.at_level(logging.INFO, logger="briefready.truth_engine"):
        TruthEngine(fake).analyze(
            AnalyzeRequest(project_type=ProjectType.WEBSITE, raw_text=raw),
            request_id="req-test-123",
        )
    combined = "\n".join(rec.getMessage() for rec in caplog.records)
    assert "req-test-123" in combined
    assert sentinel not in combined
    assert secret not in combined
    assert "payment integration" not in combined


# --- 9. Phone masking false positives ---


@pytest.mark.parametrize(
    "text",
    [
        "Deadline is 2026-12-31.",
        "Launch on 31/12/2026.",
        "Budget 100000000.",
        "Budget $100000000.",
    ],
)
def test_phone_masking_does_not_mask_dates_or_budgets(text: str):
    prepared = prepare_segments(AnalyzeRequest(project_type=ProjectType.WEBSITE, raw_text=text))
    assert "[PHONE_" not in prepared[0].masked_text


@pytest.mark.parametrize(
    "phone",
    [
        "+91 98765 43210",
        "9876543210",
        "(415) 555-0199",
        "+1-800-555-0199",
    ],
)
def test_phone_masking_masks_real_phone_formats(phone: str):
    prepared = prepare_segments(
        AnalyzeRequest(project_type=ProjectType.WEBSITE, raw_text=f"Call {phone} today.")
    )
    assert "[PHONE_1]" in prepared[0].masked_text
    assert phone not in prepared[0].masked_text


# --- 10. Gemini schema transform & 4xx ConfigError classification ---


def _collect_keys(obj: object) -> set[str]:
    keys: set[str] = set()
    if isinstance(obj, dict):
        for k, v in obj.items():
            keys.add(k)
            keys.update(_collect_keys(v))
    elif isinstance(obj, list):
        for item in obj:
            keys.update(_collect_keys(item))
    return keys


def test_to_gemini_response_schema_strips_unsupported_and_preserves_constraints():
    raw_schema = ExtractResponse.model_json_schema()
    transformed = to_gemini_response_schema(raw_schema)
    all_keys = _collect_keys(transformed)

    for forbidden in (
        "additionalProperties",
        "$defs",
        "$ref",
        "default",
        "title",
        "anyOf",
        "minLength",
        "maxLength",
        "maxItems",
    ):
        assert forbidden not in all_keys

    assert transformed["type"] == "object"
    items_schema = transformed["properties"]["items"]
    assert items_schema["type"] == "array"

    item_obj = items_schema["items"]
    assert item_obj["type"] == "object"
    assert item_obj["properties"]["quote"] == {"type": "string"}
    assert item_obj["properties"]["statement"] == {"type": "string"}
    assert item_obj["properties"]["polarity"]["enum"] == ["include", "exclude"]
    assert "request" in item_obj["properties"]["speech_act"]["enum"]
    assert item_obj["properties"]["accepts_segment_id"] == {"type": "string", "nullable": True}
    assert set(item_obj["required"]) == {
        "segment_id",
        "quote",
        "statement",
        "category",
        "polarity",
        "speech_act",
    }


def test_local_extract_response_enforces_length_and_item_limits():
    valid_item = {
        "segment_id": "S1",
        "quote": "payment integration",
        "statement": "Payment integration",
        "category": "feature",
        "polarity": "include",
        "speech_act": "request",
    }

    # Empty quote rejected
    with pytest.raises(Exception):
        ExtractResponse.model_validate({"items": [{**valid_item, "quote": ""}]})

    # Empty statement rejected
    with pytest.raises(Exception):
        ExtractResponse.model_validate({"items": [{**valid_item, "statement": ""}]})

    # Statement exceeding 300 chars rejected
    with pytest.raises(Exception):
        ExtractResponse.model_validate({"items": [{**valid_item, "statement": "x" * 301}]})

    # More than 80 extracted items rejected
    with pytest.raises(Exception):
        ExtractResponse.model_validate({"items": [valid_item for _ in range(81)]})


def test_to_gemini_response_schema_detects_cycles_and_unresolved_refs():
    cyclic = {
        "$defs": {"Node": {"type": "object", "properties": {"next": {"$ref": "#/$defs/Node"}}}},
        "$ref": "#/$defs/Node",
    }
    with pytest.raises(ConfigError):
        to_gemini_response_schema(cyclic)

    unresolved = {"$defs": {}, "properties": {"x": {"$ref": "#/$defs/Missing"}}}
    with pytest.raises(ConfigError):
        to_gemini_response_schema(unresolved)


def test_gemini_client_sends_transformed_schema(monkeypatch):
    captured: dict = {}
    resp = pytypes.SimpleNamespace(
        text='{"items": []}',
        candidates=[pytypes.SimpleNamespace(finish_reason=pytypes.SimpleNamespace(name="STOP"))],
        prompt_feedback=None,
        usage_metadata=None,
    )
    _install_fake_google_genai(monkeypatch, captured, resp)

    client = GeminiModelClient(model="fake-gemini", api_key="fake-key")
    client.generate(
        system_instruction="sys",
        payload={},
        response_schema=ExtractResponse.model_json_schema(),
        thinking_level="low",
        max_output_tokens=1024,
        timeout_seconds=5.0,
    )
    sent_schema = captured["generate_kwargs"]["config"].kwargs["response_schema"]
    assert "additionalProperties" not in _collect_keys(sent_schema)
    assert "$defs" not in _collect_keys(sent_schema)
    assert "$ref" not in _collect_keys(sent_schema)


@pytest.mark.parametrize("status_code", [400, 401, 403, 404])
def test_gemini_client_maps_4xx_config_errors_to_config_error(monkeypatch, status_code: int):
    class FakeAPIError(Exception):
        def __init__(self):
            super().__init__(f"{status_code} INVALID_ARGUMENT")
            self.code = status_code

    class FakeHttpOptions:
        def __init__(self, **kwargs):
            self.kwargs = kwargs

    class FakeGenerateContentConfig:
        def __init__(self, **kwargs):
            self.kwargs = kwargs

    class FakeModels:
        def generate_content(self, **kwargs):
            raise FakeAPIError()

    class FakeClient:
        def __init__(self, **kwargs):
            self.models = FakeModels()

    fake_types = pytypes.ModuleType("google.genai.types")
    fake_types.HttpOptions = FakeHttpOptions
    fake_types.GenerateContentConfig = FakeGenerateContentConfig

    fake_genai = pytypes.ModuleType("google.genai")
    fake_genai.Client = FakeClient
    fake_genai.types = fake_types

    fake_google = pytypes.ModuleType("google")
    fake_google.genai = fake_genai

    monkeypatch.setitem(sys.modules, "google", fake_google)
    monkeypatch.setitem(sys.modules, "google.genai", fake_genai)
    monkeypatch.setitem(sys.modules, "google.genai.types", fake_types)

    client = GeminiModelClient(model="fake-gemini", api_key="fake-key")
    with pytest.raises(ConfigError):
        client.generate(
            system_instruction="sys",
            payload={},
            response_schema={"type": "object"},
            thinking_level="low",
            max_output_tokens=100,
            timeout_seconds=5.0,
        )


def test_config_error_never_retries_in_truth_engine():
    fake = FakeModelClient([ConfigError("bad schema")])
    with pytest.raises(ConfigError):
        TruthEngine(fake, _fast_config()).analyze(
            AnalyzeRequest(project_type=ProjectType.WEBSITE, raw_text="I need a website.")
        )
    assert len(fake.calls) == 1


def test_local_extract_response_still_forbids_extra_fields():
    with pytest.raises(Exception):
        ExtractResponse.model_validate({"items": [], "unexpected_field": 123})


# --- 11. ModelTimeout retry & strict 3-attempt cap ---


def test_model_timeout_retries_when_budget_remains():
    fake = FakeModelClient([ModelTimeout("504"), {"items": []}])
    res = TruthEngine(fake, _fast_config()).analyze(
        AnalyzeRequest(project_type=ProjectType.WEBSITE, raw_text="I need a website.")
    )
    assert len(fake.calls) == 2
    assert res.diagnostics.call_count == 2


def test_model_timeout_does_not_retry_when_deadline_exhausted(monkeypatch):
    clock = {"now": 100.0}

    def fake_monotonic():
        return clock["now"]

    monkeypatch.setattr("app.truth_engine.engine.time.monotonic", fake_monotonic)

    class SlowTimeoutClient(FakeModelClient):
        def generate(self, **kwargs):
            # Advance clock past the 75s total deadline during the first attempt
            clock["now"] += 76.0
            return super().generate(**kwargs)

    fake = SlowTimeoutClient([ModelTimeout("504"), {"items": []}])
    cfg = EngineConfig(timeout_seconds=30.0, total_timeout_seconds=75.0, backoff_base_seconds=0.0)
    with pytest.raises(ModelTimeout):
        TruthEngine(fake, cfg).analyze(
            AnalyzeRequest(project_type=ProjectType.WEBSITE, raw_text="I need a website.")
        )
    assert len(fake.calls) == 1


def test_total_attempts_never_exceed_three_across_mixed_errors():
    fake = FakeModelClient([
        {"not_items": []},  # attempt 1 -> InvalidOutput (retries)
        Unavailable("503"),  # attempt 2 -> Unavailable (retries)
        ModelTimeout("504"),  # attempt 3 -> must NOT retry (cap reached)
        {"items": []},
    ])
    with pytest.raises(ModelTimeout):
        TruthEngine(fake, _fast_config()).analyze(
            AnalyzeRequest(project_type=ProjectType.WEBSITE, raw_text="I need a website.")
        )
    assert len(fake.calls) == 3


def test_unavailable_three_times_raises_after_three_attempts():
    fake = FakeModelClient([
        Unavailable("503"),
        Unavailable("503"),
        Unavailable("503"),
    ])
    with pytest.raises(Unavailable):
        TruthEngine(fake, _fast_config()).analyze(
            AnalyzeRequest(project_type=ProjectType.WEBSITE, raw_text="I need a website.")
        )
    assert len(fake.calls) == 3


# --- 12. Safe diagnostic logging for Gemini ConfigError ---


def test_gemini_config_error_logs_sanitized_upstream_details(monkeypatch, caplog):
    api_key = "my-configured-secret-key-999"

    class FakeAPIError(Exception):
        def __init__(self):
            super().__init__("API error")
            self.code = 400
            self.status = "INVALID_ARGUMENT"
            self.message = (
                f"Bad request with key {api_key} and AIzaSyFakeExampleKey123456 "
                + ("x" * 400)
            )

    class FakeHttpOptions:
        def __init__(self, **kwargs):
            self.kwargs = kwargs

    class FakeGenerateContentConfig:
        def __init__(self, **kwargs):
            self.kwargs = kwargs

    class FakeModels:
        def generate_content(self, **kwargs):
            raise FakeAPIError()

    class FakeClient:
        def __init__(self, **kwargs):
            self.models = FakeModels()

    fake_types = pytypes.ModuleType("google.genai.types")
    fake_types.HttpOptions = FakeHttpOptions
    fake_types.GenerateContentConfig = FakeGenerateContentConfig

    fake_genai = pytypes.ModuleType("google.genai")
    fake_genai.Client = FakeClient
    fake_genai.types = fake_types

    fake_google = pytypes.ModuleType("google")
    fake_google.genai = fake_genai

    monkeypatch.setitem(sys.modules, "google", fake_google)
    monkeypatch.setitem(sys.modules, "google.genai", fake_genai)
    monkeypatch.setitem(sys.modules, "google.genai.types", fake_types)

    client = GeminiModelClient(model="gemini-helium", api_key=api_key)
    with caplog.at_level(logging.WARNING, logger="briefready.truth_engine"):
        with pytest.raises(ConfigError) as exc_info:
            client.generate(
                system_instruction="sys",
                payload={"segments": [{"text": "CLIENT_TEXT_SHOULD_NOT_APPEAR"}]},
                response_schema={"type": "object"},
                thinking_level="low",
                max_output_tokens=100,
                timeout_seconds=5.0,
            )

    # Public error envelope message remains unchanged
    assert exc_info.value.message == "Gemini rejected request configuration or schema"
    assert exc_info.value.code == "CONFIG_ERROR"
    assert exc_info.value.retryable is False

    import json as _json

    records = [r for r in caplog.records if "gemini_config_error" in r.getMessage()]
    assert len(records) == 1
    logged = _json.loads(records[0].getMessage())
    assert logged["event"] == "gemini_config_error"
    assert logged["model_id"] == "gemini-helium"
    assert logged["upstream_http_status"] == 400
    assert logged["upstream_status"] == "INVALID_ARGUMENT"
    assert isinstance(logged["upstream_message"], str)
    assert len(logged["upstream_message"]) <= 300
    assert "[REDACTED_KEY]" in logged["upstream_message"]
    assert api_key not in records[0].getMessage()
    assert "AIza" not in records[0].getMessage()
    assert "CLIENT_TEXT_SHOULD_NOT_APPEAR" not in records[0].getMessage()
