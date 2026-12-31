from __future__ import annotations

import json
import logging
import os
import re
from typing import Any

import httpx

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

NVIDIA_INVOKE_URL = "https://integrate.api.nvidia.com/v1/chat/completions"
DEFAULT_NVIDIA_MODEL = "nvidia/nemotron-3-ultra-550b-a55b"
_API_KEY_RE = re.compile(r"nvapi-[0-9A-Za-z_\-]{10,}")
_CODE_FENCE_RE = re.compile(r"^\s*```(?:json)?\s*(.*?)\s*```\s*$", re.DOTALL | re.IGNORECASE)
logger = logging.getLogger("briefready.truth_engine")


def _sanitize_upstream_message(raw: object, api_key: str) -> str:
    text = str(raw or "")
    if api_key:
        text = text.replace(api_key, "[REDACTED_KEY]")
    text = _API_KEY_RE.sub("[REDACTED_KEY]", text)
    text = " ".join(text.split())
    return text[:300]


def _extract_retry_after(headers: httpx.Headers | None) -> float | None:
    if not headers:
        return None
    raw = headers.get("retry-after")
    if not raw:
        return None
    try:
        value = float(str(raw).strip())
        return value if value >= 0 else None
    except ValueError:
        return None


def _map_reasoning_effort(thinking_level: str) -> str:
    normalized = (thinking_level or "").strip().lower()
    if normalized in ("minimal", "low"):
        return "low"
    if normalized == "medium":
        return "medium"
    if normalized == "high":
        return "high"
    return "low"


def _strip_json_fence(text: str) -> str:
    match = _CODE_FENCE_RE.match(text)
    if match:
        return match.group(1)
    return text.strip()


def _extract_error_message(response: httpx.Response) -> str:
    try:
        body = response.json()
        if isinstance(body, dict):
            err = body.get("error")
            if isinstance(err, dict):
                return str(err.get("message") or err.get("detail") or "")
            if err is not None:
                return str(err)
            if "detail" in body:
                return str(body["detail"])
    except Exception:
        pass
    return response.text or ""


class NvidiaModelClient:
    def __init__(
        self,
        model: str | None = None,
        api_key: str | None = None,
        invoke_url: str = NVIDIA_INVOKE_URL,
    ):
        self.model = (model if model is not None else os.environ.get("NVIDIA_MODEL", "")).strip() or DEFAULT_NVIDIA_MODEL
        self.api_key = (api_key if api_key is not None else os.environ.get("NVIDIA_API_KEY", "")).strip()
        self.invoke_url = invoke_url
        if not self.api_key:
            raise ConfigError("NVIDIA_API_KEY is not configured")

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
        headers = {
            "Authorization": f"Bearer {self.api_key}",
            "Accept": "application/json",
            "Content-Type": "application/json",
        }
        schema_prompt = (
            f"{system_instruction}\n\n"
            "Return ONLY a single valid JSON object matching this JSON Schema (no markdown, no prose):\n"
            f"{json.dumps(response_schema, ensure_ascii=False)}"
        )
        body: dict[str, Any] = {
            "model": self.model,
            "messages": [
                {"role": "system", "content": schema_prompt},
                {"role": "user", "content": json.dumps(payload, ensure_ascii=False)},
            ],
            "max_tokens": max_output_tokens,
            "seed": 0,
            "stream": False,
            "reasoning_effort": _map_reasoning_effort(thinking_level),
        }

        try:
            with httpx.Client(timeout=timeout_seconds) as client:
                response = client.post(self.invoke_url, headers=headers, json=body)
        except httpx.TimeoutException as e:
            raise ModelTimeout("NVIDIA API request timed out") from e
        except httpx.RequestError as e:
            raise Unavailable(f"NVIDIA API request failed: {e.__class__.__name__}") from e

        status_code = response.status_code
        if status_code == 429:
            raise RateLimited(
                "NVIDIA API rate limit exceeded",
                retry_after_seconds=_extract_retry_after(response.headers),
            )
        if status_code in (400, 401, 403, 404):
            upstream_message = _sanitize_upstream_message(_extract_error_message(response), self.api_key)
            logger.warning(
                json.dumps(
                    {
                        "event": "nvidia_config_error",
                        "model_id": self.model,
                        "upstream_http_status": status_code,
                        "upstream_message": upstream_message or None,
                    },
                    ensure_ascii=False,
                )
            )
            raise ConfigError("NVIDIA API rejected request configuration")
        if status_code == 504:
            raise ModelTimeout("NVIDIA API request timed out")
        if status_code >= 500:
            raise Unavailable("NVIDIA API service unavailable")
        if status_code >= 400:
            raise ConfigError("NVIDIA API rejected request")

        try:
            data = response.json()
        except Exception as e:
            raise InvalidOutput("Model returned invalid JSON") from e

        if not isinstance(data, dict):
            raise InvalidOutput("Model output must be a JSON object")

        choices = data.get("choices") or []
        if not choices or not isinstance(choices[0], dict):
            raise InvalidOutput("Model returned no choices")

        choice = choices[0]
        finish_reason = str(choice.get("finish_reason") or "").lower()
        if finish_reason == "length":
            raise Truncated("Model output was truncated")
        if finish_reason == "content_filter":
            raise Blocked("Model refused the request")

        message = choice.get("message") or {}
        content = message.get("content")
        if not isinstance(content, str) or not content.strip():
            raise InvalidOutput("Model returned empty output")

        cleaned = _strip_json_fence(content)
        try:
            parsed = json.loads(cleaned)
        except Exception as e:
            raise InvalidOutput("Model returned invalid JSON") from e
        if not isinstance(parsed, dict):
            raise InvalidOutput("Model output must be a JSON object")

        usage = data.get("usage") or {}
        input_tokens = usage.get("prompt_tokens") if isinstance(usage, dict) else None
        output_tokens = usage.get("completion_tokens") if isinstance(usage, dict) else None

        return ModelCallResult(
            payload=parsed,
            model_id=str(data.get("model") or self.model),
            prompt_version="",
            input_tokens=input_tokens if isinstance(input_tokens, int) else None,
            output_tokens=output_tokens if isinstance(output_tokens, int) else None,
        )
