from __future__ import annotations

import json
import logging
import random
import time
import uuid
from dataclasses import dataclass

from pydantic import ValidationError

from .assemble import build_result
from .model_client import (
    Blocked,
    ConfigError,
    InvalidOutput,
    ModelClient,
    ModelTimeout,
    RateLimited,
    Truncated,
    Unavailable,
)
from .preprocess import prepare_segments
from .resources import load_checklist, load_prompt
from .schemas_model import ExtractResponse
from .schemas_public import AnalysisResult, AnalyzeRequest

EXTRACT_PROMPT_VERSION = "extract.v1"
logger = logging.getLogger("briefready.truth_engine")


def _log_event(event: str, **fields: object) -> None:
    payload = {"event": event, **fields}
    logger.info(json.dumps(payload, ensure_ascii=False))


def _validation_error_summary(exc: ValidationError) -> list[str]:
    summary: list[str] = []
    for err in exc.errors()[:10]:
        loc = ".".join(str(part) for part in err.get("loc", ()))
        err_type = str(err.get("type", "validation_error"))
        summary.append(f"{loc}: {err_type}")
    return summary


@dataclass
class EngineConfig:
    max_output_tokens: int = 32768
    timeout_seconds: float = 30.0
    total_timeout_seconds: float = 75.0
    max_transient_retries: int = 2
    max_invalid_output_retries: int = 1
    backoff_base_seconds: float = 0.25


class TruthEngine:
    def __init__(self, model_client: ModelClient, config: EngineConfig | None = None):
        self.model_client = model_client
        self.config = config or EngineConfig()

    def _sleep_with_budget(self, delay: float, deadline: float) -> bool:
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            return False
        actual = min(max(0.0, delay), max(0.0, remaining - 0.1))
        if actual > 0:
            time.sleep(actual)
        return (deadline - time.monotonic()) > 0

    def _call_extract(
        self,
        *,
        prompt: str,
        payload: dict,
        schema: dict,
        request_id: str | None,
    ) -> tuple[ExtractResponse, str | None, int, int | None, int | None]:
        started = time.monotonic()
        deadline = started + self.config.total_timeout_seconds
        transient_retries = 0
        invalid_retries = 0
        call_count = 0
        model_id = getattr(self.model_client, "model", None) or getattr(self.model_client, "model_id", None)
        attempt_payload = dict(payload)

        while True:
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                raise ModelTimeout("Model call budget exceeded")
            call_timeout = min(self.config.timeout_seconds, remaining)
            call_count += 1
            try:
                result = self.model_client.generate(
                    system_instruction=prompt,
                    payload=attempt_payload,
                    response_schema=schema,
                    thinking_level="low",
                    max_output_tokens=self.config.max_output_tokens,
                    timeout_seconds=call_timeout,
                )
                model_id = result.model_id or model_id
                try:
                    extraction = ExtractResponse.model_validate(result.payload)
                except ValidationError as ve:
                    err_summary = _validation_error_summary(ve)
                    if invalid_retries < self.config.max_invalid_output_retries and call_count < (1 + self.config.max_transient_retries):
                        invalid_retries += 1
                        attempt_payload = {
                            **payload,
                            "validation_errors": err_summary,
                        }
                        _log_event(
                            "extract_retry",
                            request_id=request_id,
                            reason="MODEL_OUTPUT_INVALID",
                            attempt=call_count,
                            error_count=len(err_summary),
                        )
                        continue
                    raise InvalidOutput("Model output failed schema validation") from ve
                return extraction, model_id, call_count, result.input_tokens, result.output_tokens
            except (Blocked, Truncated, ConfigError):
                raise
            except InvalidOutput:
                if invalid_retries < self.config.max_invalid_output_retries and call_count < (1 + self.config.max_transient_retries):
                    invalid_retries += 1
                    _log_event(
                        "extract_retry",
                        request_id=request_id,
                        reason="MODEL_OUTPUT_INVALID",
                        attempt=call_count,
                    )
                    continue
                raise
            except (RateLimited, Unavailable, ModelTimeout) as exc:
                if transient_retries >= self.config.max_transient_retries or call_count >= (1 + self.config.max_transient_retries):
                    raise
                if (deadline - time.monotonic()) <= 0.1:
                    raise
                transient_retries += 1
                retry_after = getattr(exc, "retry_after_seconds", None)
                if retry_after is not None:
                    delay = float(retry_after)
                else:
                    jitter = random.uniform(0, self.config.backoff_base_seconds * 0.5)
                    delay = (self.config.backoff_base_seconds * (2 ** (transient_retries - 1))) + jitter
                _log_event(
                    "extract_retry",
                    request_id=request_id,
                    reason=exc.code,
                    attempt=call_count,
                )
                if not self._sleep_with_budget(delay, deadline):
                    raise ModelTimeout("Model call budget exceeded during retry") from exc

    def analyze(self, request: AnalyzeRequest, *, request_id: str | None = None) -> AnalysisResult:
        started = time.monotonic()
        prepared = prepare_segments(request)
        checklist = load_checklist(request.project_type.value)
        prompt = load_prompt("extract.v1.md")

        payload = {
            "slots": [{"slot_id": s["slot_id"], "label": s["label"]} for s in checklist.get("slots", [])],
            "segments": [
                {
                    "segment_id": p.segment.segment_id,
                    "author_role": p.segment.author_role.value,
                    "text": p.masked_text,
                }
                for p in prepared
            ],
        }
        schema = ExtractResponse.model_json_schema()

        extraction, model_id, call_count, input_tokens, output_tokens = self._call_extract(
            prompt=prompt,
            payload=payload,
            schema=schema,
            request_id=request_id,
        )

        analysis = build_result(
            analysis_id=str(uuid.uuid4()),
            project_type=request.project_type,
            prepared_segments=prepared,
            extraction=extraction,
            checklist=checklist,
            model_id=model_id,
            prompt_version=EXTRACT_PROMPT_VERSION,
            call_count=call_count,
            max_questions=request.max_questions,
        )
        duration_ms = int((time.monotonic() - started) * 1000)
        _log_event(
            "analyze_completed",
            request_id=request_id,
            analysis_id=analysis.analysis_id,
            model_id=model_id,
            prompt_version=EXTRACT_PROMPT_VERSION,
            call_count=call_count,
            duration_ms=duration_ms,
            segment_count=len(prepared),
            requirement_count=len(analysis.requirements),
            missing_count=len(analysis.missing_items),
            rejected_counts=analysis.diagnostics.rejected_item_counts,
            warning_codes=analysis.diagnostics.warning_codes,
            input_tokens=input_tokens,
            output_tokens=output_tokens,
        )
        return analysis
