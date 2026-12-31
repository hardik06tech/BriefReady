from __future__ import annotations

import uuid
from dataclasses import dataclass

from .assemble import build_result
from .model_client import FakeModelClient, InvalidOutput, ModelClient, ModelTimeout, RateLimited, Truncated, Unavailable, Blocked, ConfigError
from .preprocess import prepare_segments
from .resources import load_checklist, load_prompt
from .schemas_model import ExtractResponse
from .schemas_public import AnalysisResult, AnalyzeRequest


EXTRACT_PROMPT_VERSION = "extract.v1"


@dataclass
class EngineConfig:
    max_output_tokens: int = 4096
    timeout_seconds: float = 30.0
    total_timeout_seconds: float = 75.0


class TruthEngine:
    def __init__(self, model_client: ModelClient, config: EngineConfig | None = None):
        self.model_client = model_client
        self.config = config or EngineConfig()

    def analyze(self, request: AnalyzeRequest) -> AnalysisResult:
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

        call_count = 0
        model_id = getattr(self.model_client, "model", None) or getattr(self.model_client, "model_id", None)
        try:
            call_count += 1
            result = self.model_client.generate(
                system_instruction=prompt,
                payload=payload,
                response_schema=schema,
                thinking_level="low",
                max_output_tokens=self.config.max_output_tokens,
                timeout_seconds=min(self.config.timeout_seconds, self.config.total_timeout_seconds),
            )
            model_id = result.model_id or model_id
            try:
                extraction = ExtractResponse.model_validate(result.payload)
            except Exception as e:
                raise InvalidOutput(f"Model output failed schema validation: {e}") from e
        except (InvalidOutput, Truncated, Blocked, ModelTimeout, RateLimited, Unavailable, ConfigError):
            # P0: call 1 failure returns error (per spec 11). No partial for call 1.
            raise

        analysis = build_result(
            analysis_id=str(uuid.uuid4()),
            project_type=request.project_type,
            prepared_segments=prepared,
            extraction=extraction,
            checklist=checklist,
            model_id=model_id,
            prompt_version=EXTRACT_PROMPT_VERSION,
            call_count=call_count,
        )
        # apply requested cap
        if request.max_questions != 5:
            analysis.questions = analysis.questions[: request.max_questions]
        return analysis
