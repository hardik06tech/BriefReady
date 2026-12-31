from __future__ import annotations

import json
import logging
import os
import time
import uuid

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from pydantic import ValidationError
from starlette.concurrency import run_in_threadpool

from ..truth_engine.engine import EngineConfig, TruthEngine
from ..truth_engine.nvidia_client import DEFAULT_NVIDIA_MODEL, NvidiaModelClient
from ..truth_engine.model_client import (
    Blocked,
    ConfigError,
    InvalidInput,
    InvalidOutput,
    InvariantError,
    ModelTimeout,
    RateLimited,
    Truncated,
    TruthEngineError,
    Unavailable,
)
from ..truth_engine.schemas_public import AnalyzeRequest

router = APIRouter(prefix="/v1", tags=["truth-engine"])
logger = logging.getLogger("briefready.truth_engine")


def _error_payload(code: str, message: str, retryable: bool, request_id: str) -> dict:
    return {"error": {"code": code, "message": message, "retryable": retryable, "request_id": request_id}}


def _log_request(event: str, **fields: object) -> None:
    logger.info(json.dumps({"event": event, **fields}, ensure_ascii=False))


def _is_input_too_large(exc: ValidationError) -> bool:
    for err in exc.errors():
        if err.get("type") == "value_error" and str(err.get("msg", "")).endswith("INPUT_TOO_LARGE: raw_text exceeds 20000 characters after trimming"):
            return True
        if err.get("type") == "value_error" and str(err.get("msg", "")).endswith("INPUT_TOO_LARGE: messages total text exceeds 20000 characters"):
            return True
    return False


def _get_engine() -> TruthEngine:
    # Real client is constructed only when endpoint is called.
    client = NvidiaModelClient(
        model=os.environ.get("NVIDIA_MODEL", "").strip() or DEFAULT_NVIDIA_MODEL,
        api_key=os.environ.get("NVIDIA_API_KEY", "").strip() or None,
    )
    return TruthEngine(client, EngineConfig(
        max_output_tokens=16384,
        timeout_seconds=120,
        total_timeout_seconds=150,
        max_transient_retries=1,
        ))


@router.post("/analyze")
async def analyze(request: Request):
    request_id = str(uuid.uuid4())
    started = time.monotonic()
    try:
        body = await request.json()
    except Exception:
        _log_request(
            "analyze_rejected",
            request_id=request_id,
            status_code=422,
            error_code="INVALID_INPUT",
            duration_ms=int((time.monotonic() - started) * 1000),
        )
        return JSONResponse(status_code=422, content=_error_payload("INVALID_INPUT", "Request body must be valid JSON", False, request_id))

    try:
        req = AnalyzeRequest.model_validate(body)
    except ValidationError as e:
        if _is_input_too_large(e):
            _log_request(
                "analyze_rejected",
                request_id=request_id,
                status_code=413,
                error_code="INPUT_TOO_LARGE",
                duration_ms=int((time.monotonic() - started) * 1000),
            )
            return JSONResponse(status_code=413, content=_error_payload("INPUT_TOO_LARGE", "Input exceeds size limit", False, request_id))
        _log_request(
            "analyze_rejected",
            request_id=request_id,
            status_code=422,
            error_code="INVALID_INPUT",
            error_count=len(e.errors()),
            duration_ms=int((time.monotonic() - started) * 1000),
        )
        return JSONResponse(status_code=422, content=_error_payload("INVALID_INPUT", "Invalid analyze request", False, request_id))

    raw_length = len(req.raw_text) if req.raw_text is not None else sum(len(m.text) for m in req.messages or [])
    try:
        engine = _get_engine()
        result = await run_in_threadpool(engine.analyze, req, request_id=request_id)
        _log_request(
            "analyze_http_ok",
            request_id=request_id,
            status_code=200,
            raw_length=raw_length,
            duration_ms=int((time.monotonic() - started) * 1000),
        )
        return JSONResponse(status_code=200, content=result.model_dump(mode="json"))
    except InvariantError as e:
        _log_request(
            "analyze_invariant_error",
            request_id=request_id,
            status_code=500,
            error_code=e.code,
            invariant_name=e.message,
            raw_length=raw_length,
            duration_ms=int((time.monotonic() - started) * 1000),
        )
        return JSONResponse(status_code=500, content=_error_payload("INTERNAL_INVARIANT", "Internal error", False, request_id))
    except (RateLimited, Unavailable, ModelTimeout, Blocked, Truncated, InvalidOutput, ConfigError, InvalidInput) as e:
        _log_request(
            "analyze_error",
            request_id=request_id,
            status_code=e.status_code,
            error_code=e.code,
            retryable=e.retryable,
            raw_length=raw_length,
            duration_ms=int((time.monotonic() - started) * 1000),
        )
        return JSONResponse(status_code=e.status_code, content=_error_payload(e.code, e.message, e.retryable, request_id))
    except TruthEngineError as e:
        _log_request(
            "analyze_error",
            request_id=request_id,
            status_code=e.status_code,
            error_code=e.code,
            retryable=e.retryable,
            raw_length=raw_length,
            duration_ms=int((time.monotonic() - started) * 1000),
        )
        return JSONResponse(status_code=e.status_code, content=_error_payload(e.code, "Request failed", e.retryable, request_id))
    except Exception:
        _log_request(
            "analyze_unexpected_error",
            request_id=request_id,
            status_code=500,
            error_code="INTERNAL_INVARIANT",
            raw_length=raw_length,
            duration_ms=int((time.monotonic() - started) * 1000),
        )
        return JSONResponse(status_code=500, content=_error_payload("INTERNAL_INVARIANT", "Internal error", False, request_id))
