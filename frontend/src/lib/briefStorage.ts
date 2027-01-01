import {
  BRIEF_SECTION_IDS,
  type ProjectBrief,
} from "./projectBrief.ts";
import type { DeliverablesChecklistState } from "./deliverablesChecklist.ts";

const STORAGE_VERSION = 1;

type StoredDraft = {
  version: number;
  analysisId: string;
  brief: ProjectBrief;
  checklist: DeliverablesChecklistState;
};

function keyFor(analysisId: string): string {
  return `briefready.draft.v${STORAGE_VERSION}.${analysisId}`;
}

function isValidDraft(value: unknown, analysisId: string): value is StoredDraft {
  if (!value || typeof value !== "object") return false;
  const draft = value as Partial<StoredDraft>;
  if (draft.version !== STORAGE_VERSION || draft.analysisId !== analysisId) return false;
  if (!draft.brief || !Array.isArray(draft.brief.sections)) return false;
  if (draft.brief.sections.length !== BRIEF_SECTION_IDS.length) return false;
  if (!draft.checklist || !Array.isArray(draft.checklist.items)) return false;
  return true;
}

export function loadDraft(
  analysisId: string
): { brief: ProjectBrief; checklist: DeliverablesChecklistState } | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(keyFor(analysisId));
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isValidDraft(parsed, analysisId)) return null;
    return { brief: parsed.brief, checklist: parsed.checklist };
  } catch {
    return null;
  }
}

export function saveDraft(
  analysisId: string,
  brief: ProjectBrief,
  checklist: DeliverablesChecklistState
): void {
  if (typeof window === "undefined") return;
  try {
    const payload: StoredDraft = {
      version: STORAGE_VERSION,
      analysisId,
      brief,
      checklist,
    };
    window.localStorage.setItem(keyFor(analysisId), JSON.stringify(payload));
  } catch {
    return;
  }
}

export function clearDraft(analysisId: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(keyFor(analysisId));
  } catch {
    return;
  }
}
