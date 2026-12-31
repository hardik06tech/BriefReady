from __future__ import annotations

from enum import Enum
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator


class ProjectType(str, Enum):
    WEBSITE = "website"
    WEB_APP = "web_app"


class AuthorRole(str, Enum):
    CLIENT = "client"
    PROVIDER = "provider"
    UNKNOWN = "unknown"


class InputMessage(BaseModel):
    model_config = ConfigDict(extra="forbid")

    author_role: AuthorRole
    author_label: str = Field(default="", max_length=80)
    text: str = Field(min_length=1, max_length=5000)
    sent_at: str | None = None


class AnalyzeRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    project_type: ProjectType
    raw_text: str | None = Field(default=None, min_length=1, max_length=20000)
    messages: list[InputMessage] | None = Field(default=None, min_length=1, max_length=200)
    participants: dict[str, Literal["client", "provider"]] = Field(default_factory=dict)
    default_author_role: AuthorRole = AuthorRole.CLIENT
    max_questions: int = Field(default=5, ge=1, le=10)

    @model_validator(mode="after")
    def _validate_source(self) -> "AnalyzeRequest":
        has_text = self.raw_text is not None and self.raw_text.strip() != ""
        has_messages = self.messages is not None and len(self.messages) > 0
        if has_text == has_messages:
            raise ValueError("Provide exactly one of raw_text or messages")
        if has_text:
            self.raw_text = self.raw_text.strip()  # type: ignore[union-attr]
            if len(self.raw_text) > 20000:
                raise ValueError("raw_text exceeds 20000 characters after trimming")
        if has_messages:
            total = sum(len(m.text) for m in self.messages or [])
            if total > 20000:
                raise ValueError("messages total text exceeds 20000 characters")
        return self


class SourceKind(str, Enum):
    REQUEST = "request"
    CLARIFICATION_ANSWER = "clarification_answer"


class Segment(BaseModel):
    model_config = ConfigDict(extra="forbid")

    segment_id: str
    author_role: AuthorRole
    author_label: str = ""
    text: str
    source: SourceKind = SourceKind.REQUEST


class EvidenceType(str, Enum):
    STATEMENT = "statement"
    SELECTED_OPTION = "selected_option"


class Evidence(BaseModel):
    model_config = ConfigDict(extra="forbid")

    segment_id: str
    quote: str = Field(min_length=1, max_length=300)
    start: int = Field(ge=0)
    end: int = Field(ge=0)
    type: EvidenceType = EvidenceType.STATEMENT
    question_text: str | None = None

    @model_validator(mode="after")
    def _check_range(self) -> "Evidence":
        if self.end <= self.start:
            raise ValueError("evidence end must be greater than start")
        return self


class Category(str, Enum):
    FEATURE = "feature"
    DELIVERABLE = "deliverable"
    DESIGN = "design"
    CONTENT = "content"
    TECHNICAL = "technical"
    TIMELINE = "timeline"
    BUDGET = "budget"
    RESPONSIBILITY = "responsibility"
    OTHER = "other"


class Polarity(str, Enum):
    INCLUDE = "include"
    EXCLUDE = "exclude"


class RequirementStatus(str, Enum):
    CONFIRMED = "confirmed"
    UNCLEAR = "unclear"


class Requirement(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str
    statement: str = Field(min_length=1, max_length=300)
    category: Category
    polarity: Polarity
    status: RequirementStatus
    evidence: list[Evidence] = Field(min_length=1, max_length=5)
    slot_ids: list[str] = Field(default_factory=list)
    ambiguity_ids: list[str] = Field(default_factory=list)
    contradiction_ids: list[str] = Field(default_factory=list)
    superseded_by: str | None = None


class ProviderStatement(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str
    statement: str = Field(min_length=1, max_length=300)
    evidence: list[Evidence] = Field(min_length=1, max_length=5)


class AmbiguityKind(str, Enum):
    VAGUE_TERM = "vague_term"
    UNQUANTIFIED = "unquantified"
    UNDEFINED_REFERENCE = "undefined_reference"
    MULTIPLE_READINGS = "multiple_readings"
    CONDITIONAL = "conditional"
    ACCEPTED_PROPOSAL = "accepted_proposal"
    UNKNOWN_AUTHOR = "unknown_author"


class AmbiguityState(str, Enum):
    OPEN = "open"
    RESOLVED = "resolved"


class Ambiguity(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str
    requirement_id: str
    kind: AmbiguityKind
    term: str | None = None
    explanation: str
    detected_by: Literal["model", "rule"]
    state: AmbiguityState = AmbiguityState.OPEN


class MissingItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str
    slot_id: str
    label: str
    blocks: Literal["quote", "build"]
    deferred: bool = False


class ContradictionKind(str, Enum):
    DIRECT = "direct"
    POSSIBLE_REVISION = "possible_revision"


class ContradictionState(str, Enum):
    OPEN = "open"
    RESOLVED = "resolved"


class Contradiction(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str
    kind: ContradictionKind
    requirement_ids: list[str] = Field(min_length=2)
    explanation: str
    state: ContradictionState = ContradictionState.OPEN


class SuggestionKind(str, Enum):
    IDEA = "idea"
    RISK = "risk"


class AISuggestion(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str
    kind: SuggestionKind
    text: str
    rationale: str
    related_requirement_ids: list[str] = Field(default_factory=list)


class QuestionTarget(str, Enum):
    MISSING = "missing"
    AMBIGUITY = "ambiguity"
    CONTRADICTION = "contradiction"


class AnswerType(str, Enum):
    SINGLE_CHOICE = "single_choice"
    MULTI_CHOICE = "multi_choice"
    FREE_TEXT = "free_text"


class QuestionOption(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str
    label: str
    statement: str | None = None
    polarity: Polarity | None = None


class Question(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str
    target_type: QuestionTarget
    target_id: str
    text: str = Field(max_length=200)
    why: str
    answer_type: AnswerType
    options: list[QuestionOption] = Field(default_factory=list)
    wording_source: Literal["checklist", "ai", "template"] = "checklist"


class AnalysisStatus(str, Enum):
    COMPLETE = "complete"
    PARTIAL = "partial"


class CheckState(str, Enum):
    RAN = "ran"
    NOT_RUN = "not_run"


class Checks(BaseModel):
    model_config = ConfigDict(extra="forbid")

    ambiguities: CheckState = CheckState.NOT_RUN
    contradictions: CheckState = CheckState.NOT_RUN


class UncoveredText(BaseModel):
    model_config = ConfigDict(extra="forbid")

    segment_id: str
    start: int
    end: int


class Summary(BaseModel):
    model_config = ConfigDict(extra="forbid")

    confirmed: int = 0
    unclear: int = 0
    missing: int = 0
    open_contradictions: int = 0


class Diagnostics(BaseModel):
    model_config = ConfigDict(extra="forbid")

    model_id: str | None = None
    prompt_version: str | None = None
    checklist_version: str | None = None
    call_count: int = 0
    rejected_item_counts: dict[str, int] = Field(default_factory=dict)
    warning_codes: list[str] = Field(default_factory=list)


class AnalysisResult(BaseModel):
    model_config = ConfigDict(extra="forbid")

    schema_version: Literal["1.0"] = "1.0"
    analysis_id: str
    revision: int = 1
    project_type: ProjectType
    status: AnalysisStatus
    checks: Checks
    segments: list[Segment] = Field(default_factory=list)
    requirements: list[Requirement] = Field(default_factory=list)
    provider_statements: list[ProviderStatement] = Field(default_factory=list)
    ambiguities: list[Ambiguity] = Field(default_factory=list)
    missing_items: list[MissingItem] = Field(default_factory=list)
    contradictions: list[Contradiction] = Field(default_factory=list)
    ai_suggestions: list[AISuggestion] = Field(default_factory=list)
    questions: list[Question] = Field(default_factory=list)
    deferred_target_ids: list[str] = Field(default_factory=list)
    uncovered_text: list[UncoveredText] = Field(default_factory=list)
    summary: Summary = Field(default_factory=Summary)
    diagnostics: Diagnostics = Field(default_factory=Diagnostics)
