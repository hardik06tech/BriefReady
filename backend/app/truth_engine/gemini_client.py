from __future__ import annotations

import json
import logging
import os
import re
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

_BLOCK_FINISH_REASONS = {"safety", "blocklist", "prohibited_content", "recitation", "spii"}
_TRUNC_FINISH_REASONS = {"max_tokens", "length"}
_API_KEY_RE = re.compile(r"AIza[0-9A-Za-z_\-]{10,}")
logger = logging.getLogger("briefready.truth_engine")


def _sanitize_upstream_message(raw: object, api_key: str) -> str:
    text = str(raw or "")
    if api_key:
        text = text.replace(api_key, "[REDACTED_KEY]")
    text = _API_KEY_RE.sub("[REDACTED_KEY]", text)
    text = " ".join(text.split())
    return text[:300]
_STRIPPED_SCHEMA_KEYS = {
    "additionalProperties",
    "$defs",
    "default",
    "title",
    "minLength",
    "maxLength",
    "maxItems",
}


def _transform_schema_node(
    node: Any,
    defs: dict[str, Any],
    seen_refs: frozenset[str],
) -> Any:
    if isinstance(node, list):
        return [_transform_schema_node(item, defs, seen_refs) for item in node]
    if not isinstance(node, dict):
        return node

    # Resolve $ref before stripping keywords, with cycle guard.
    ref = node.get("$ref")
    if ref is not None:
        if not isinstance(ref, str) or not ref.startswith("#/$defs/"):
            raise ConfigError("Unsupported schema $ref format")
        ref_name = ref[len("#/$defs/") :]
        if ref_name in seen_refs:
            raise ConfigError("Circular schema $ref detected")
        if ref_name not in defs:
            raise ConfigError("Unresolved schema $ref target")
        resolved = _transform_schema_node(defs[ref_name], defs, seen_refs | {ref_name})
        sibling_overrides = {
            k: _transform_schema_node(v, defs, seen_refs)
            for k, v in node.items()
            if k != "$ref" and k not in _STRIPPED_SCHEMA_KEYS
        }
        if isinstance(resolved, dict) and sibling_overrides:
            return {**resolved, **sibling_overrides}
        return resolved

    # Convert 2-branch anyOf with null into Gemini nullable form.
    any_of = node.get("anyOf")
    if isinstance(any_of, list) and len(any_of) == 2:
        null_branches = [b for b in any_of if isinstance(b, dict) and b.get("type") == "null"]
        non_null_branches = [b for b in any_of if not (isinstance(b, dict) and b.get("type") == "null")]
        if len(null_branches) == 1 and len(non_null_branches) == 1:
            base = _transform_schema_node(non_null_branches[0], defs, seen_refs)
            if isinstance(base, dict):
                merged = dict(base)
                merged["nullable"] = True
                for k, v in node.items():
                    if k in _STRIPPED_SCHEMA_KEYS or k == "anyOf":
                        continue
                    merged[k] = _transform_schema_node(v, defs, seen_refs)
                return merged

    out: dict[str, Any] = {}
    for k, v in node.items():
        if k in _STRIPPED_SCHEMA_KEYS:
            continue
        if k == "properties" and isinstance(v, dict):
            out[k] = {pk: _transform_schema_node(pv, defs, seen_refs) for pk, pv in v.items()}
        elif k in ("items", "anyOf"):
            out[k] = _transform_schema_node(v, defs, seen_refs)
        else:
            out[k] = _transform_schema_node(v, defs, seen_refs)
    return out


def to_gemini_response_schema(schema: dict[str, Any]) -> dict[str, Any]:
    """Transform a Pydantic JSON Schema into a Gemini generate_content-compatible schema."""
    defs = schema.get("$defs")
    defs_map = defs if isinstance(defs, dict) else {}
    transformed = _transform_schema_node(schema, defs_map, frozenset())
    if not isinstance(transformed, dict):
        raise ConfigError("Transformed schema must be a JSON object")
    return transformed


def _extract_retry_after(exc: Exception) -> float | None:
    response = getattr(exc, "response", None)
    headers = getattr(response, "headers", None) if response is not None else None
    if not headers:
        return None
    raw = headers.get("retry-after") or headers.get("Retry-After")
    if not raw:
        return None
    try:
        value = float(str(raw).strip())
        return value if value >= 0 else None
    except ValueError:
        return None


def _normalize_finish_reason(fr: Any) -> str:
    if fr is None:
        return ""
    name = getattr(fr, "name", None)
    if isinstance(name, str):
        return name.lower()
    return str(fr).lower()


def _check_response_safety_and_truncation(response: Any) -> None:
    prompt_feedback = getattr(response, "prompt_feedback", None)
    block_reason = getattr(prompt_feedback, "block_reason", None) if prompt_feedback else None
    if block_reason and str(block_reason).lower() not in {"", "none", "block_reason_unspecified"}:
        raise Blocked("Gemini refused the request")

    candidates = getattr(response, "candidates", None) or []
    if candidates:
        frs = _normalize_finish_reason(getattr(candidates[0], "finish_reason", None))
        if frs in _TRUNC_FINISH_REASONS or "max_token" in frs or "trunc" in frs:
            raise Truncated("Model output was truncated")
        if frs in _BLOCK_FINISH_REASONS or "safety" in frs or "block" in frs:
            raise Blocked("Gemini refused the request")


class GeminiModelClient:
    def __init__(self, model: str | None = None, api_key: str | None = None):
        self.model = model or os.environ.get("GEMINI_MODEL", "").strip()
        self.api_key = api_key or os.environ.get("GEMINI_API_KEY", "").strip()
        if not self.model:
            raise ConfigError("GEMINI_MODEL is not configured")
        if not self.api_key:
            raise ConfigError("GEMINI_API_KEY is not configured")

    def _build_client(self, genai_module: Any, types_module: Any, timeout_seconds: float) -> Any:
        timeout_ms = max(1000, int(timeout_seconds * 1000))
        http_options = types_module.HttpOptions(timeout=timeout_ms)
        return genai_module.Client(api_key=self.api_key, http_options=http_options)

    def _map_thinking_level(self, types_module: Any, thinking_level: str) -> Any:
        level_enum = getattr(types_module, "ThinkingLevel", None)
        if level_enum is None:
            return None
        mapping = {
            "minimal": getattr(level_enum, "MINIMAL", None),
            "low": getattr(level_enum, "LOW", None),
            "medium": getattr(level_enum, "MEDIUM", None),
            "high": getattr(level_enum, "HIGH", None),
        }
        return mapping.get((thinking_level or "").strip().lower())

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
            from google.genai import types  # type: ignore
        except Exception as e:  # pragma: no cover
            raise ConfigError("google-genai package is not installed") from e

        try:
            client = self._build_client(genai, types, timeout_seconds)
            gemini_schema = to_gemini_response_schema(response_schema)
            config_kwargs: dict[str, Any] = {
                "system_instruction": system_instruction,
                "response_mime_type": "application/json",
                "response_schema": gemini_schema,
                "max_output_tokens": max_output_tokens,
            }
            mapped_level = self._map_thinking_level(types, thinking_level)
            if mapped_level is not None and hasattr(types, "ThinkingConfig"):
                config_kwargs["thinking_config"] = types.ThinkingConfig(thinking_level=mapped_level)
            # Do not set temperature/top_p/top_k per spec.
            config = types.GenerateContentConfig(**config_kwargs) if hasattr(types, "GenerateContentConfig") else config_kwargs
            response = client.models.generate_content(
                model=self.model,
                contents=json.dumps(payload, ensure_ascii=False),
                config=config,
            )
        except ConfigError:
            raise
        except Exception as e:  # pragma: no cover
            name = e.__class__.__name__.lower()
            msg = str(e).lower()
            status_code = getattr(e, "code", None)
            if "timeout" in name or "timeout" in msg or status_code == 504:
                raise ModelTimeout("Gemini request timed out") from e
            if status_code == 429 or "429" in msg or "rate" in msg or "resource_exhausted" in msg:
                raise RateLimited("Gemini rate limit exceeded", retry_after_seconds=_extract_retry_after(e)) from e
            if status_code in (400, 401, 403, 404) or "invalid_argument" in msg:
                upstream_status = getattr(e, "status", None)
                upstream_message = getattr(e, "message", None)
                logger.warning(
                    json.dumps(
                        {
                            "event": "gemini_config_error",
                            "model_id": self.model,
                            "upstream_http_status": status_code,
                            "upstream_status": _sanitize_upstream_message(upstream_status, self.api_key)
                            if upstream_status is not None
                            else None,
                            "upstream_message": _sanitize_upstream_message(upstream_message, self.api_key)
                            if upstream_message is not None
                            else None,
                        },
                        ensure_ascii=False,
                    )
                )
                raise ConfigError("Gemini rejected request configuration or schema") from e
            if "blocked" in msg or "safety" in msg:
                raise Blocked("Gemini refused the request") from e
            if status_code in (500, 502, 503) or "503" in msg or "unavailable" in msg or "500" in msg:
                raise Unavailable("Gemini service unavailable") from e
            raise Unavailable(f"Gemini request failed: {e.__class__.__name__}") from e

        # Check truncation / safety block BEFORE attempting JSON parsing (even on non-empty text).
        _check_response_safety_and_truncation(response)

        text = getattr(response, "text", None)
        if not text:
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
            prompt_version="",
            input_tokens=input_tokens,
            output_tokens=output_tokens,
        )
