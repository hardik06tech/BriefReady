from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Protocol


@dataclass
class ModelCallResult:
    payload: dict[str, Any]
    model_id: str
    prompt_version: str
    input_tokens: int | None = None
    output_tokens: int | None = None


class TruthEngineError(Exception):
    code = "INTERNAL_ERROR"
    status_code = 500
    retryable = False

    def __init__(self, message: str):
        super().__init__(message)
        self.message = message


class ConfigError(TruthEngineError):
    code = "CONFIG_ERROR"
    status_code = 500


class RateLimited(TruthEngineError):
    code = "RATE_LIMITED"
    status_code = 429
    retryable = True

    def __init__(self, message: str, retry_after_seconds: float | None = None):
        super().__init__(message)
        self.retry_after_seconds = retry_after_seconds


class Unavailable(TruthEngineError):
    code = "MODEL_UNAVAILABLE"
    status_code = 503
    retryable = True


class ModelTimeout(TruthEngineError):
    code = "MODEL_TIMEOUT"
    status_code = 504
    retryable = True


class Blocked(TruthEngineError):
    code = "MODEL_REFUSED"
    status_code = 422


class Truncated(TruthEngineError):
    code = "MODEL_OUTPUT_TRUNCATED"
    status_code = 502
    retryable = False


class InvalidOutput(TruthEngineError):
    code = "MODEL_OUTPUT_INVALID"
    status_code = 502
    retryable = True


class InvalidInput(TruthEngineError):
    code = "INVALID_INPUT"
    status_code = 422


class InvariantError(TruthEngineError):
    code = "INTERNAL_INVARIANT"
    status_code = 500


class ModelClient(Protocol):
    def generate(
        self,
        *,
        system_instruction: str,
        payload: dict[str, Any],
        response_schema: dict[str, Any],
        thinking_level: str,
        max_output_tokens: int,
        timeout_seconds: float,
    ) -> ModelCallResult: ...


class FakeModelClient:
    def __init__(self, responses: list[dict[str, Any] | Exception] | None = None):
        self.responses = list(responses or [])
        self.calls: list[dict[str, Any]] = []
        self.model_id = "fake-model"

    def generate(
        self,
        *,
        system_instruction: str,
        payload: dict[str, Any],
        response_schema: dict[str, Any],
        thinking_level: str,
        max_output_tokens: int,
        timeout_seconds: float,
    ) -> ModelCallResult:
        self.calls.append(
            {
                "system_instruction": system_instruction,
                "payload": payload,
                "response_schema": response_schema,
                "thinking_level": thinking_level,
                "max_output_tokens": max_output_tokens,
                "timeout_seconds": timeout_seconds,
            }
        )
        if not self.responses:
            return ModelCallResult(payload={"items": []}, model_id=self.model_id, prompt_version="fake")
        next_item = self.responses.pop(0)
        if isinstance(next_item, Exception):
            raise next_item
        return ModelCallResult(payload=next_item, model_id=self.model_id, prompt_version="fake")
