from __future__ import annotations

import json
import os
from typing import Any

from .model_client import (
    Blocked,
    ConfigError,
    InvalidOutput,
    ModelCallResult,
    ModelTimeout,
    RateLimited,
    Truncated,
    Unavailable,
)


class GeminiModelClient:
    def __init__(self, model: str | None = None, api_key: str | None = None):
        self.model = model or os.environ.get("GEMINI_MODEL", "").strip()
        self.api_key = api_key or os.environ.get("GEMINI_API_KEY", "").strip()
        if not self.model:
            raise ConfigError("GEMINI_MODEL is not configured")
        if not self.api_key:
            raise ConfigError("GEMINI_API_KEY is not configured")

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
        try:
            from google import genai  # type: ignore
        except Exception as e:  # pragma: no cover
            raise ConfigError("google-genai package is not installed") from e

        try:
            client = genai.Client(api_key=self.api_key)
            # Use generate_content (broadly supported). Response is requested as JSON.
            config: dict[str, Any] = {
                "system_instruction": system_instruction,
                "response_mime_type": "application/json",
                "response_schema": response_schema,
                "max_output_tokens": max_output_tokens,
            }
            # Do not set temperature/top_p/top_k per spec.
            response = client.models.generate_content(
                model=self.model,
                contents=json.dumps(payload, ensure_ascii=False),
                config=config,
            )
        except Exception as e:  # pragma: no cover
            name = e.__class__.__name__.lower()
            msg = str(e).lower()
            if "timeout" in name or "timeout" in msg:
                raise ModelTimeout("Gemini request timed out") from e
            if "429" in msg or "rate" in msg:
                raise RateLimited("Gemini rate limit exceeded") from e
            if "blocked" in msg or "safety" in msg:
                raise Blocked("Gemini refused the request") from e
            if "503" in msg or "unavailable" in msg or "500" in msg:
                raise Unavailable("Gemini service unavailable") from e
            raise Unavailable(f"Gemini request failed: {e.__class__.__name__}") from e

        text = getattr(response, "text", None)
        if not text:
            # Try to detect truncation/block from candidates if present.
            candidates = getattr(response, "candidates", None) or []
            if candidates:
                fr = getattr(candidates[0], "finish_reason", None)
                frs = str(fr).lower() if fr is not None else ""
                if "max" in frs or "length" in frs or "trunc" in frs:
                    raise Truncated("Model output was truncated")
                if "safety" in frs or "block" in frs:
                    raise Blocked("Gemini refused the request")
            raise InvalidOutput("Model returned empty output")

        try:
            parsed = json.loads(text)
        except Exception as e:
            raise InvalidOutput("Model returned invalid JSON") from e
        if not isinstance(parsed, dict):
            raise InvalidOutput("Model output must be a JSON object")

        usage = getattr(response, "usage_metadata", None)
        input_tokens = getattr(usage, "prompt_token_count", None) if usage else None
        output_tokens = getattr(usage, "candidates_token_count", None) if usage else None
        return ModelCallResult(
            payload=parsed,
            model_id=self.model,
            prompt_version="extract.v1",
            input_tokens=input_tokens,
            output_tokens=output_tokens,
        )
