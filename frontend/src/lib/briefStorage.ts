import {
  BRIEF_SECTION_IDS,
  type BriefConfidence,
  type BriefItemSource,
  type ProjectBrief,
} from "./projectBrief.ts";
import type { DeliverablesChecklistState } from "./deliverablesChecklist.ts";
import type { AnalysisResult, ProjectType } from "./truthEngineTypes.ts";

const STORAGE_VERSION = 2;
const SESSION_KEY = "briefready.session.v2";
const LEGACY_PREFIX = "briefready.draft.v1.";

export type StoredSession = {
  version: number;
  analysisId: string;
  result: AnalysisResult;
  rawText: string;
  projectType: ProjectType;
  brief: ProjectBrief;
  checklist: DeliverablesChecklistState;
  savedAt: number;
};

export type LoadSessionResult =
  | { status: "ok"; session: StoredSession }
  | { status: "empty" }
  | { status: "invalid" }
  | { status: "error"; message: string };

export type StorageResult = { ok: true } | { ok: false; message: string };

const CONFIDENCES = new Set<BriefConfidence>(["confirmed", "unclear", "unconfirmed"]);
const SOURCES = new Set<BriefItemSource>([
  "client_evidence",
  "checklist_gap",
  "ai_question",
  "freelancer",
  "system_notice",
]);
const PROJECT_TYPES = new Set<ProjectType>(["website", "web_app"]);
const ANALYSIS_STATUSES = new Set(["complete", "partial"]);
const CHECK_STATES = new Set(["ran", "not_run"]);
const AUTHOR_ROLES = new Set(["client", "provider", "unknown"]);
const SEGMENT_SOURCES = new Set(["request", "clarification_answer"]);
const EVIDENCE_TYPES = new Set(["statement", "selected_option"]);
const CATEGORIES = new Set([
  "feature",
  "deliverable",
  "design",
  "content",
  "technical",
  "timeline",
  "budget",
  "responsibility",
  "other",
]);
const POLARITIES = new Set(["include", "exclude"]);
const REQUIREMENT_STATUSES = new Set(["confirmed", "unclear"]);
const AMBIGUITY_KINDS = new Set([
  "vague_term",
  "unquantified",
  "undefined_reference",
  "multiple_readings",
  "conditional",
  "accepted_proposal",
  "unknown_author",
]);
const AMBIGUITY_STATES = new Set(["open", "resolved"]);
const MISSING_BLOCKS = new Set(["quote", "build"]);
const CONTRADICTION_KINDS = new Set(["direct", "possible_revision"]);
const CONTRADICTION_STATES = new Set(["open", "resolved"]);
const SUGGESTION_KINDS = new Set(["idea", "risk"]);
const QUESTION_TARGETS = new Set(["missing", "ambiguity", "contradiction"]);
const ANSWER_TYPES = new Set(["single_choice", "multi_choice", "free_text"]);
const WORDING_SOURCES = new Set(["checklist", "ai", "template"]);
const CHECKLIST_STATUSES = new Set(["pending", "in_progress", "done"]);
const CHECKLIST_SOURCES = new Set(["brief", "template", "custom"]);
const SECTION_IDS = new Set<string>(BRIEF_SECTION_IDS);

function isObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === "string");
}

function isNonNegativeNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function isEvidenceArray(value: unknown): boolean {
  if (!Array.isArray(value)) return false;
  return value.every(
    (ev) =>
      isObject(ev) &&
      typeof ev.segment_id === "string" &&
      typeof ev.quote === "string" &&
      typeof ev.start === "number" &&
      typeof ev.end === "number" &&
      EVIDENCE_TYPES.has(ev.type as string) &&
      (ev.question_text === null || typeof ev.question_text === "string")
  );
}

function isValidAnalysisResult(value: unknown): value is AnalysisResult {
  if (!isObject(value)) return false;
  if (!isNonEmptyString(value.analysis_id)) return false;
  if (value.schema_version !== "1.0") return false;
  if (typeof value.revision !== "number" || !Number.isInteger(value.revision)) return false;
  if (!PROJECT_TYPES.has(value.project_type as ProjectType)) return false;
  if (!ANALYSIS_STATUSES.has(value.status as string)) return false;
  if (
    !isObject(value.checks) ||
    !CHECK_STATES.has(value.checks.ambiguities as string) ||
    !CHECK_STATES.has(value.checks.contradictions as string)
  ) {
    return false;
  }

  if (
    !Array.isArray(value.segments) ||
    !value.segments.every(
      (seg) =>
        isObject(seg) &&
        typeof seg.segment_id === "string" &&
        AUTHOR_ROLES.has(seg.author_role as string) &&
        typeof seg.author_label === "string" &&
        typeof seg.text === "string" &&
        SEGMENT_SOURCES.has(seg.source as string)
    )
  ) {
    return false;
  }

  if (
    !Array.isArray(value.requirements) ||
    !value.requirements.every(
      (req) =>
        isObject(req) &&
        typeof req.id === "string" &&
        typeof req.statement === "string" &&
        CATEGORIES.has(req.category as string) &&
        POLARITIES.has(req.polarity as string) &&
        REQUIREMENT_STATUSES.has(req.status as string) &&
        isEvidenceArray(req.evidence) &&
        isStringArray(req.slot_ids) &&
        isStringArray(req.ambiguity_ids) &&
        isStringArray(req.contradiction_ids) &&
        (req.superseded_by === null || typeof req.superseded_by === "string")
    )
  ) {
    return false;
  }

  if (
    !Array.isArray(value.provider_statements) ||
    !value.provider_statements.every(
      (entry) =>
        isObject(entry) &&
        typeof entry.id === "string" &&
        typeof entry.statement === "string" &&
        isEvidenceArray(entry.evidence)
    )
  ) {
    return false;
  }

  if (
    !Array.isArray(value.ambiguities) ||
    !value.ambiguities.every(
      (entry) =>
        isObject(entry) &&
        typeof entry.id === "string" &&
        typeof entry.requirement_id === "string" &&
        AMBIGUITY_KINDS.has(entry.kind as string) &&
        (entry.term === null || typeof entry.term === "string") &&
        typeof entry.explanation === "string" &&
        (entry.detected_by === "model" || entry.detected_by === "rule") &&
        AMBIGUITY_STATES.has(entry.state as string)
    )
  ) {
    return false;
  }

  if (
    !Array.isArray(value.missing_items) ||
    !value.missing_items.every(
      (entry) =>
        isObject(entry) &&
        typeof entry.id === "string" &&
        typeof entry.slot_id === "string" &&
        typeof entry.label === "string" &&
        MISSING_BLOCKS.has(entry.blocks as string) &&
        typeof entry.deferred === "boolean"
    )
  ) {
    return false;
  }

  if (
    !Array.isArray(value.contradictions) ||
    !value.contradictions.every(
      (entry) =>
        isObject(entry) &&
        typeof entry.id === "string" &&
        CONTRADICTION_KINDS.has(entry.kind as string) &&
        isStringArray(entry.requirement_ids) &&
        typeof entry.explanation === "string" &&
        CONTRADICTION_STATES.has(entry.state as string)
    )
  ) {
    return false;
  }

  if (
    !Array.isArray(value.ai_suggestions) ||
    !value.ai_suggestions.every(
      (entry) =>
        isObject(entry) &&
        typeof entry.id === "string" &&
        SUGGESTION_KINDS.has(entry.kind as string) &&
        typeof entry.text === "string" &&
        typeof entry.rationale === "string" &&
        isStringArray(entry.related_requirement_ids)
    )
  ) {
    return false;
  }

  if (
    !Array.isArray(value.questions) ||
    !value.questions.every(
      (q) =>
        isObject(q) &&
        typeof q.id === "string" &&
        QUESTION_TARGETS.has(q.target_type as string) &&
        typeof q.target_id === "string" &&
        typeof q.text === "string" &&
        typeof q.why === "string" &&
        ANSWER_TYPES.has(q.answer_type as string) &&
        WORDING_SOURCES.has(q.wording_source as string) &&
        Array.isArray(q.options) &&
        q.options.every(
          (option) =>
            isObject(option) &&
            typeof option.id === "string" &&
            typeof option.label === "string" &&
            (option.statement === null || typeof option.statement === "string") &&
            (option.polarity === null || POLARITIES.has(option.polarity as string))
        )
    )
  ) {
    return false;
  }

  if (!isStringArray(value.deferred_target_ids)) return false;

  if (
    !Array.isArray(value.uncovered_text) ||
    !value.uncovered_text.every(
      (entry) =>
        isObject(entry) &&
        typeof entry.segment_id === "string" &&
        typeof entry.start === "number" &&
        typeof entry.end === "number"
    )
  ) {
    return false;
  }

  if (
    !isObject(value.summary) ||
    !isNonNegativeNumber(value.summary.confirmed) ||
    !isNonNegativeNumber(value.summary.unclear) ||
    !isNonNegativeNumber(value.summary.missing) ||
    !isNonNegativeNumber(value.summary.open_contradictions)
  ) {
    return false;
  }

  if (
    !isObject(value.diagnostics) ||
    (value.diagnostics.model_id !== null && typeof value.diagnostics.model_id !== "string") ||
    (value.diagnostics.prompt_version !== null && typeof value.diagnostics.prompt_version !== "string") ||
    (value.diagnostics.checklist_version !== null &&
      typeof value.diagnostics.checklist_version !== "string") ||
    typeof value.diagnostics.call_count !== "number" ||
    !isObject(value.diagnostics.rejected_item_counts) ||
    !Object.values(value.diagnostics.rejected_item_counts).every(isNonNegativeNumber) ||
    !isStringArray(value.diagnostics.warning_codes)
  ) {
    return false;
  }

  return true;
}

function isValidBrief(value: unknown, analysisId: string): value is ProjectBrief {
  if (!isObject(value)) return false;
  if (value.analysisId !== analysisId) return false;
  if (typeof value.title !== "string") return false;
  if (!PROJECT_TYPES.has(value.projectType as ProjectType)) return false;
  if (!Array.isArray(value.sections) || value.sections.length !== BRIEF_SECTION_IDS.length) {
    return false;
  }
  for (let index = 0; index < BRIEF_SECTION_IDS.length; index++) {
    const section = value.sections[index];
    if (!isObject(section)) return false;
    if (section.id !== BRIEF_SECTION_IDS[index]) return false;
    if (typeof section.title !== "string" || !Array.isArray(section.items)) return false;
    for (const item of section.items) {
      if (!isObject(item)) return false;
      if (typeof item.id !== "string" || typeof item.text !== "string") return false;
      if (!CONFIDENCES.has(item.confidence as BriefConfidence)) return false;
      if (!SOURCES.has(item.source as BriefItemSource)) return false;
      if (item.requirementId !== null && typeof item.requirementId !== "string") return false;
      if (item.slotId !== null && typeof item.slotId !== "string") return false;
      if (!Array.isArray(item.evidence)) return false;
      for (const ev of item.evidence) {
        if (!isObject(ev) || typeof ev.segmentId !== "string" || typeof ev.quote !== "string") {
          return false;
        }
      }
      if (typeof item.edited !== "boolean" || typeof item.originalText !== "string") return false;
      if (!isStringArray(item.slotIds)) return false;
    }
  }
  return true;
}

function isValidChecklist(value: unknown): value is DeliverablesChecklistState {
  if (!isObject(value) || !Array.isArray(value.items)) return false;
  for (const item of value.items) {
    if (!isObject(item)) return false;
    if (typeof item.id !== "string" || typeof item.label !== "string") return false;
    if (!CHECKLIST_STATUSES.has(item.status as string)) return false;
    if (!CHECKLIST_SOURCES.has(item.source as string)) return false;
    if (item.briefItemId !== null && typeof item.briefItemId !== "string") return false;
    if (item.briefSectionId !== null && !SECTION_IDS.has(item.briefSectionId as string)) {
      return false;
    }
  }
  return true;
}

function isValidSession(value: unknown): value is StoredSession {
  if (!isObject(value)) return false;
  if (value.version !== STORAGE_VERSION) return false;
  if (!isValidAnalysisResult(value.result)) return false;
  if (!isNonEmptyString(value.analysisId) || value.analysisId !== value.result.analysis_id) {
    return false;
  }
  if (typeof value.rawText !== "string") return false;
  if (!PROJECT_TYPES.has(value.projectType as ProjectType)) return false;
  if (!isValidBrief(value.brief, value.analysisId)) return false;
  if (!isValidChecklist(value.checklist)) return false;
  return true;
}

function errorMessage(prefix: string, err: unknown): string {
  const name = err instanceof Error ? err.name : "";
  if (name === "QuotaExceededError" || name === "NS_ERROR_DOM_QUOTA_REACHED") {
    return `${prefix} browser storage is full. Free up space or export a PDF to keep your work.`;
  }
  if (name === "SecurityError") {
    return `${prefix} browser storage is blocked in this context (for example, private browsing).`;
  }
  return `${prefix} ${err instanceof Error ? err.message : "an unexpected storage error occurred."}`;
}

export function clearLegacyDrafts(): void {
  if (typeof window === "undefined") return;
  try {
    const keys: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (key && key.startsWith(LEGACY_PREFIX)) keys.push(key);
    }
    for (const key of keys) {
      window.localStorage.removeItem(key);
    }
  } catch {
    return;
  }
}

export function loadSession(): LoadSessionResult {
  if (typeof window === "undefined") return { status: "empty" };
  try {
    const raw = window.localStorage.getItem(SESSION_KEY);
    if (!raw) return { status: "empty" };
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      window.localStorage.removeItem(SESSION_KEY);
      return { status: "invalid" };
    }
    if (!isValidSession(parsed)) {
      window.localStorage.removeItem(SESSION_KEY);
      return { status: "invalid" };
    }
    return { status: "ok", session: parsed };
  } catch (err) {
    return { status: "error", message: errorMessage("Could not read saved session:", err) };
  }
}

export function saveSession(session: StoredSession): StorageResult {
  if (typeof window === "undefined") return { ok: true };
  try {
    const payload: StoredSession = { ...session, version: STORAGE_VERSION, savedAt: Date.now() };
    const serialised = JSON.stringify(payload);
    window.localStorage.setItem(SESSION_KEY, serialised);
    return { ok: true };
  } catch (err) {
    return { ok: false, message: errorMessage("Could not save draft:", err) };
  }
}

export function clearSession(): StorageResult {
  if (typeof window === "undefined") return { ok: true };
  try {
    window.localStorage.removeItem(SESSION_KEY);
    return { ok: true };
  } catch (err) {
    return { ok: false, message: errorMessage("Could not clear saved draft:", err) };
  }
}
