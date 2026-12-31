export type ProjectType = "website" | "web_app";

export type AuthorRole = "client" | "provider" | "unknown";

export type InputMessage = {
  author_role: AuthorRole;
  author_label?: string;
  text: string;
  sent_at?: string | null;
};

export type AnalyzeRequest = {
  project_type: ProjectType;
  raw_text?: string;
  messages?: InputMessage[];
  participants?: Record<string, "client" | "provider">;
  default_author_role?: AuthorRole;
  max_questions?: number;
};

export type SourceKind = "request" | "clarification_answer";

export type Segment = {
  segment_id: string;
  author_role: AuthorRole;
  author_label: string;
  text: string;
  source: SourceKind;
};

export type EvidenceType = "statement" | "selected_option";

export type Evidence = {
  segment_id: string;
  quote: string;
  start: number;
  end: number;
  type: EvidenceType;
  question_text: string | null;
};

export type Category =
  | "feature"
  | "deliverable"
  | "design"
  | "content"
  | "technical"
  | "timeline"
  | "budget"
  | "responsibility"
  | "other";

export type Polarity = "include" | "exclude";

export type RequirementStatus = "confirmed" | "unclear";

export type Requirement = {
  id: string;
  statement: string;
  category: Category;
  polarity: Polarity;
  status: RequirementStatus;
  evidence: Evidence[];
  slot_ids: string[];
  ambiguity_ids: string[];
  contradiction_ids: string[];
  superseded_by: string | null;
};

export type ProviderStatement = {
  id: string;
  statement: string;
  evidence: Evidence[];
};

export type AmbiguityKind =
  | "vague_term"
  | "unquantified"
  | "undefined_reference"
  | "multiple_readings"
  | "conditional"
  | "accepted_proposal"
  | "unknown_author";

export type AmbiguityState = "open" | "resolved";

export type Ambiguity = {
  id: string;
  requirement_id: string;
  kind: AmbiguityKind;
  term: string | null;
  explanation: string;
  detected_by: "model" | "rule";
  state: AmbiguityState;
};

export type MissingItem = {
  id: string;
  slot_id: string;
  label: string;
  blocks: "quote" | "build";
  deferred: boolean;
};

export type ContradictionKind = "direct" | "possible_revision";

export type ContradictionState = "open" | "resolved";

export type Contradiction = {
  id: string;
  kind: ContradictionKind;
  requirement_ids: string[];
  explanation: string;
  state: ContradictionState;
};

export type SuggestionKind = "idea" | "risk";

export type AISuggestion = {
  id: string;
  kind: SuggestionKind;
  text: string;
  rationale: string;
  related_requirement_ids: string[];
};

export type QuestionTarget = "missing" | "ambiguity" | "contradiction";

export type AnswerType = "single_choice" | "multi_choice" | "free_text";

export type QuestionOption = {
  id: string;
  label: string;
  statement: string | null;
  polarity: Polarity | null;
};

export type Question = {
  id: string;
  target_type: QuestionTarget;
  target_id: string;
  text: string;
  why: string;
  answer_type: AnswerType;
  options: QuestionOption[];
  wording_source: "checklist" | "ai" | "template";
};

export type AnalysisStatus = "complete" | "partial";

export type CheckState = "ran" | "not_run";

export type Checks = {
  ambiguities: CheckState;
  contradictions: CheckState;
};

export type UncoveredText = {
  segment_id: string;
  start: number;
  end: number;
};

export type Summary = {
  confirmed: number;
  unclear: number;
  missing: number;
  open_contradictions: number;
};

export type Diagnostics = {
  model_id: string | null;
  prompt_version: string | null;
  checklist_version: string | null;
  call_count: number;
  rejected_item_counts: Record<string, number>;
  warning_codes: string[];
};

export type AnalysisResult = {
  schema_version: "1.0";
  analysis_id: string;
  revision: number;
  project_type: ProjectType;
  status: AnalysisStatus;
  checks: Checks;
  segments: Segment[];
  requirements: Requirement[];
  provider_statements: ProviderStatement[];
  ambiguities: Ambiguity[];
  missing_items: MissingItem[];
  contradictions: Contradiction[];
  ai_suggestions: AISuggestion[];
  questions: Question[];
  deferred_target_ids: string[];
  uncovered_text: UncoveredText[];
  summary: Summary;
  diagnostics: Diagnostics;
};

export type ApiErrorBody = {
  code: string;
  message: string;
  retryable: boolean;
  request_id: string;
};

export type ApiErrorEnvelope = {
  error: ApiErrorBody;
};
