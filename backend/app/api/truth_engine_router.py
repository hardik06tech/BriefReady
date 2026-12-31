from __future__ import annotations

import os
import uuid

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse

from ..truth_engine.engine import EngineConfig, TruthEngine
from ..truth_engine.gemini_client import GeminiModelClient
from ..truth_engine.model_client import (
    Blocked,
    ConfigError,
    InvalidInput,
    InvalidOutput,
    ModelTimeout,
    RateLimited,
    Truncated,
    TruthEngineError,
    Unavailable,
)
from ..truth_engine.schemas_public import AnalyzeRequest

router = APIRouter(prefix="/v1", tags=["truth-engine"])


def _error_payload(code: str, message: str, retryable: bool, request_id: str) -> dict:
    return {"error": {"code": code, "message": message, "retryable": retryable, "request_id": request_id}}


def _get_engine() -> TruthEngine:
    # Real client is constructed only when endpoint is called.
    client = GeminiModelClient(
        model=os.environ.get("GEMINI_MODEL", "").strip() or None,
        api_key=os.environ.get("GEMINI_API_KEY", "").strip() or None,
    )
    return TruthEngine(client, EngineConfig())


@router.post("/analyze")
async def analyze(request: Request):
    request_id = str(uuid.uuid4())
    try:
        body = await request.json()
    except Exception:
        return JSONResponse(status_code=422, content=_error_payload("INVALID_INPUT", "Request body must be valid JSON", False, request_id))

    try:
        req = AnalyzeRequest.model_validate(body)
    except Exception as e:
        msg = str(e).lower()
        if "20000" in msg:
            return JSONResponse(status_code=413, content=_error_payload("INPUT_TOO_LARGE", "Input exceeds size limit", False, request_id))
        return JSONResponse(status_code=422, content=_error_payload("INVALID_INPUT", "Invalid analyze request", False, request_id))

    try:
        engine = _get_engine()
        result = engine.analyze(req)
        return JSONResponse(status_code=200, content=result.model_dump(mode="json"))
    except (RateLimited, Unavailable, ModelTimeout, Blocked, Truncated, InvalidOutput, ConfigError, InvalidInput) as e:
        return JSONResponse(status_code=e.status_code, content=_error_payload(e.code, e.message, e.retryable, request_id))
    except TruthEngineError as e:
        return JSONResponse(status_code=e.status_code, content=_error_payload(e.code, "Request failed", e.retryable, request_id))
    except Exception:
        return JSONResponse(status_code=500, content=_error_payload("INTERNAL_INVARIANT", "Internal error", False, request_id))
