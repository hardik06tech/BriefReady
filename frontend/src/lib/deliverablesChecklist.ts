import {
  effectiveConfidence,
  type BriefSectionId,
  type ProjectBrief,
} from "./projectBrief.ts";

export type ChecklistStatus = "pending" | "in_progress" | "done";

export type ChecklistItem = {
  id: string;
  label: string;
  status: ChecklistStatus;
  source: "brief" | "template" | "custom";
  briefItemId: string | null;
  briefSectionId: BriefSectionId | null;
};

export type DeliverablesChecklistState = {
  items: ChecklistItem[];
};

const NEXT_STATUS: Record<ChecklistStatus, ChecklistStatus> = {
  pending: "in_progress",
  in_progress: "done",
  done: "pending",
};

export const CHECKLIST_STATUS_LABELS: Record<ChecklistStatus, string> = {
  pending: "To do",
  in_progress: "In progress",
  done: "Done",
};

const CHECKLIST_SOURCE_SECTIONS = [
  "deliverables",
  "scope",
  "overview",
  "functional",
  "technical",
] as const;

const TEMPLATE_ITEMS = [
  "Discovery and requirements sign-off",
  "Design mockups and client review",
  "Implementation and integration",
  "QA, handover and documentation",
] as const;

export function deriveDeliverablesChecklist(brief: ProjectBrief): DeliverablesChecklistState {
  const items: ChecklistItem[] = [];
  for (const sectionId of CHECKLIST_SOURCE_SECTIONS) {
    const section = brief.sections.find((entry) => entry.id === sectionId);
    if (!section) continue;
    for (const entry of section.items) {
      if (items.length >= 12) break;
      if (effectiveConfidence(entry) !== "confirmed") continue;
      if (entry.source === "system_notice") continue;
      items.push({
        id: `DC-${entry.id}`,
        label: entry.text,
        status: "pending",
        source: "brief",
        briefItemId: entry.id,
        briefSectionId: sectionId,
      });
    }
  }
  if (items.length === 0) {
    TEMPLATE_ITEMS.forEach((label, index) => {
      items.push({
        id: `DC-T${String(index + 1).padStart(3, "0")}`,
        label,
        status: "pending",
        source: "template",
        briefItemId: null,
        briefSectionId: null,
      });
    });
  }
  return { items };
}

const MAX_BRIEF_CHECKLIST_ITEMS = 12;

export function syncChecklistWithBrief(
  state: DeliverablesChecklistState,
  brief: ProjectBrief
): DeliverablesChecklistState {
  const briefItems = new Map<string, { sectionId: BriefSectionId; text: string; confirmedDeliverable: boolean }>();
  for (const section of brief.sections) {
    for (const entry of section.items) {
      briefItems.set(entry.id, {
        sectionId: section.id,
        text: entry.text,
        confirmedDeliverable: effectiveConfidence(entry) === "confirmed" && entry.source !== "system_notice",
      });
    }
  }

  const seen = new Set<string>();
  const items: ChecklistItem[] = [];
  for (const entry of state.items) {
    if (entry.briefItemId === null) {
      items.push(entry);
      continue;
    }
    if (seen.has(entry.briefItemId)) continue;
    const match = briefItems.get(entry.briefItemId);
    if (!match) continue;
    seen.add(entry.briefItemId);
    if (!match.confirmedDeliverable) continue;
    items.push({
      ...entry,
      label: match.text,
      briefSectionId: match.sectionId,
    });
  }

  const addEligible = (entry: { id: string }) => {
    if (items.filter((item) => item.source === "brief").length >= MAX_BRIEF_CHECKLIST_ITEMS) return;
    if (seen.has(entry.id)) return;
    const match = briefItems.get(entry.id);
    if (!match || !match.confirmedDeliverable) return;
    items.push({
      id: `DC-${entry.id}`,
      label: match.text,
      status: "pending",
      source: "brief",
      briefItemId: entry.id,
      briefSectionId: match.sectionId,
    });
    seen.add(entry.id);
  };

  for (const sectionId of CHECKLIST_SOURCE_SECTIONS) {
    const section = brief.sections.find((entry) => entry.id === sectionId);
    if (!section) continue;
    for (const entry of section.items) {
      addEligible(entry);
    }
  }

  return { items };
}

export function toggleChecklistItem(
  state: DeliverablesChecklistState,
  itemId: string
): DeliverablesChecklistState {
  return {
    items: state.items.map((item) =>
      item.id === itemId ? { ...item, status: NEXT_STATUS[item.status] } : item
    ),
  };
}

export function renameChecklistItem(
  state: DeliverablesChecklistState,
  itemId: string,
  label: string
): DeliverablesChecklistState {
  return {
    items: state.items.map((item) =>
      item.id === itemId ? { ...item, label } : item
    ),
  };
}

export function addChecklistItem(
  state: DeliverablesChecklistState,
  label: string
): DeliverablesChecklistState {
  const trimmed = label.trim();
  if (!trimmed) return state;
  const max = state.items.reduce((acc, item) => {
    const match = /^DC-C(\d+)$/.exec(item.id);
    return match ? Math.max(acc, Number(match[1])) : acc;
  }, 0);
  return {
    items: [
      ...state.items,
      {
        id: `DC-C${String(max + 1).padStart(3, "0")}`,
        label: trimmed,
        status: "pending",
        source: "custom",
        briefItemId: null,
        briefSectionId: null,
      },
    ],
  };
}

export function deleteChecklistItem(
  state: DeliverablesChecklistState,
  itemId: string
): DeliverablesChecklistState {
  return { items: state.items.filter((item) => item.id !== itemId) };
}

export function checklistProgress(state: DeliverablesChecklistState): {
  done: number;
  inProgress: number;
  total: number;
  pct: number;
} {
  const done = state.items.filter((item) => item.status === "done").length;
  const inProgress = state.items.filter((item) => item.status === "in_progress").length;
  const total = state.items.length;
  return {
    done,
    inProgress,
    total,
    pct: total === 0 ? 0 : Math.round((done / total) * 100),
  };
}
