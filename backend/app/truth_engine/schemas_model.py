from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class ExtractedItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    segment_id: str
    quote: str = Field(min_length=1)
    statement: str = Field(min_length=1, max_length=300)
    category: str
    polarity: Literal["include", "exclude"]
    speech_act: Literal["request", "constraint", "acceptance", "proposal", "question", "chatter"]
    slot_ids: list[str] = Field(default_factory=list)
    accepts_segment_id: str | None = None


class ExtractResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    items: list[ExtractedItem] = Field(default_factory=list, max_length=80)
