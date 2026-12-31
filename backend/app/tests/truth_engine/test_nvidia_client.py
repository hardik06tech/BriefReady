from __future__ import annotations

import json
import logging

import httpx
import pytest

from app.truth_engine.model_client import (
    Blocked,
    ConfigError,
    InvalidOutput,
    ModelTimeout,
    RateLimited,
    Truncated,
    Unavailable,
)
from app.truth_engine.nvidia_client import DEFAULT_NVIDIA_MODEL, NvidiaModelClient


class _FakeHttpClient:
    def __init__(self, handler, captured: dict):
        self._handler = handler
        self._captured = captured

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc, tb):
        return False

    def post(self, url, *, headers=None, json=None):
        self._captured["url"] = url
        self._captured["headers"] = headers
        self._captured["json"] = json
        return self._handler()


def _response(status_code: int, body: dict | str, headers: dict | None = None) -> httpx.Response:
    if isinstance(body, dict):
        return httpx.Response(status_code, json=body, headers=headers or {})
    return httpx.Response(status_code, text=body, headers=headers or {})


def test_nvidia_client_requires_api_key(monkeypatch):
    monkeypatch.setenv("NVIDIA_API_KEY", "")
    with pytest.raises(ConfigError):
        NvidiaModelClient(api_key="")


def test_nvidia_client_sends_expected_request_and_parses_json(monkeypatch):
    captured: dict = {}

    def handler():
        return _response(
            200,
            {
                "model": "moonshotai/kimi-k3.1-pro",
                "choices": [
                    {
                        "finish_reason": "stop",
                        "message": {"content": '{"items": []}'},
                    }
                ],
                "usage": {"prompt_tokens": 25, "completion_tokens": 7},
            },
        )

    monkeypatch.setattr(
        "app.truth_engine.nvidia_client.httpx.Client",
        lambda timeout: _FakeHttpClient(handler, captured),
    )

    client = NvidiaModelClient(api_key="nvapi-test-secret")
    res = client.generate(
        system_instruction="Extract requirements",
        payload={"segments": []},
        response_schema={"type": "object"},
        thinking_level="low",
        max_output_tokens=16384,
        timeout_seconds=30.0,
    )

    assert captured["url"] == "https://integrate.api.nvidia.com/v1/chat/completions"
    assert captured["headers"]["Authorization"] == "Bearer nvapi-test-secret"
    assert captured["json"]["model"] == DEFAULT_NVIDIA_MODEL
    assert captured["json"]["stream"] is False
    assert captured["json"]["max_tokens"] == 16384
    assert captured["json"]["seed"] == 0
    assert captured["json"]["reasoning_effort"] == "low"
    assert res.payload == {"items": []}
    assert res.input_tokens == 25
    assert res.output_tokens == 7


def test_nvidia_client_strips_markdown_json_fence(monkeypatch):
    captured: dict = {}

    def handler():
        return _response(
            200,
            {
                "choices": [
                    {
                        "finish_reason": "stop",
                        "message": {"content": '```json\n{"items": []}\n```'},
                    }
                ]
            },
        )

    monkeypatch.setattr(
        "app.truth_engine.nvidia_client.httpx.Client",
        lambda timeout: _FakeHttpClient(handler, captured),
    )
    res = NvidiaModelClient(api_key="nvapi-test").generate(
        system_instruction="sys",
        payload={},
        response_schema={"type": "object"},
        thinking_level="medium",
        max_output_tokens=1024,
        timeout_seconds=10.0,
    )
    assert res.payload == {"items": []}
    assert captured["json"]["reasoning_effort"] == "medium"


@pytest.mark.parametrize("status_code", [400, 401, 403, 404])
def test_nvidia_client_maps_4xx_to_config_error_and_redacts_key(monkeypatch, caplog, status_code: int):
    secret = "custom-secret-key-123"
    captured: dict = {}

    def handler():
        return _response(
            status_code,
            {
                "error": {
                    "message": f"Invalid key {secret} and nvapi-AbCdEf1234567890 " + ("x" * 400)
                }
            },
        )

    monkeypatch.setattr(
        "app.truth_engine.nvidia_client.httpx.Client",
        lambda timeout: _FakeHttpClient(handler, captured),
    )

    with caplog.at_level(logging.WARNING, logger="briefready.truth_engine"):
        with pytest.raises(ConfigError):
            NvidiaModelClient(api_key=secret).generate(
                system_instruction="sys",
                payload={"segments": [{"text": "CLIENT_TEXT_SECRET"}]},
                response_schema={},
                thinking_level="low",
                max_output_tokens=100,
                timeout_seconds=5.0,
            )

    records = [r for r in caplog.records if "nvidia_config_error" in r.getMessage()]
    assert len(records) == 1
    logged = json.loads(records[0].getMessage())
    assert logged["upstream_http_status"] == status_code
    assert len(logged["upstream_message"]) <= 300
    assert "[REDACTED_KEY]" in logged["upstream_message"]
    assert secret not in records[0].getMessage()
    assert "nvapi-" not in records[0].getMessage()
    assert "CLIENT_TEXT_SECRET" not in records[0].getMessage()


def test_nvidia_client_rate_limit_and_retry_after(monkeypatch):
    captured: dict = {}

    def handler():
        return _response(429, {"error": "rate limit"}, headers={"Retry-After": "2.5"})

    monkeypatch.setattr(
        "app.truth_engine.nvidia_client.httpx.Client",
        lambda timeout: _FakeHttpClient(handler, captured),
    )
    with pytest.raises(RateLimited) as exc_info:
        NvidiaModelClient(api_key="nvapi-test").generate(
            system_instruction="sys",
            payload={},
            response_schema={},
            thinking_level="low",
            max_output_tokens=100,
            timeout_seconds=5.0,
        )
    assert exc_info.value.retry_after_seconds == 2.5


def test_nvidia_client_truncation_block_timeout_unavailable(monkeypatch):
    captured: dict = {}

    monkeypatch.setattr(
        "app.truth_engine.nvidia_client.httpx.Client",
        lambda timeout: _FakeHttpClient(
            lambda: _response(200, {"choices": [{"finish_reason": "length", "message": {"content": '{"items": ['}}]}),
            captured,
        ),
    )
    with pytest.raises(Truncated):
        NvidiaModelClient(api_key="nvapi-test").generate(
            system_instruction="sys", payload={}, response_schema={}, thinking_level="low", max_output_tokens=10, timeout_seconds=5.0
        )

    monkeypatch.setattr(
        "app.truth_engine.nvidia_client.httpx.Client",
        lambda timeout: _FakeHttpClient(
            lambda: _response(200, {"choices": [{"finish_reason": "content_filter", "message": {"content": ""}}]}),
            captured,
        ),
    )
    with pytest.raises(Blocked):
        NvidiaModelClient(api_key="nvapi-test").generate(
            system_instruction="sys", payload={}, response_schema={}, thinking_level="low", max_output_tokens=10, timeout_seconds=5.0
        )

    monkeypatch.setattr(
        "app.truth_engine.nvidia_client.httpx.Client",
        lambda timeout: _FakeHttpClient(lambda: _response(503, {"error": "overloaded"}), captured),
    )
    with pytest.raises(Unavailable):
        NvidiaModelClient(api_key="nvapi-test").generate(
            system_instruction="sys", payload={}, response_schema={}, thinking_level="low", max_output_tokens=10, timeout_seconds=5.0
        )

    monkeypatch.setattr(
        "app.truth_engine.nvidia_client.httpx.Client",
        lambda timeout: _FakeHttpClient(lambda: _response(504, {"error": "timeout"}), captured),
    )
    with pytest.raises(ModelTimeout):
        NvidiaModelClient(api_key="nvapi-test").generate(
            system_instruction="sys", payload={}, response_schema={}, thinking_level="low", max_output_tokens=10, timeout_seconds=5.0
        )

    monkeypatch.setattr(
        "app.truth_engine.nvidia_client.httpx.Client",
        lambda timeout: _FakeHttpClient(
            lambda: _response(200, {"choices": [{"finish_reason": "stop", "message": {"content": "not-json"}}]}),
            captured,
        ),
    )
    with pytest.raises(InvalidOutput):
        NvidiaModelClient(api_key="nvapi-test").generate(
            system_instruction="sys", payload={}, response_schema={}, thinking_level="low", max_output_tokens=10, timeout_seconds=5.0
        )
