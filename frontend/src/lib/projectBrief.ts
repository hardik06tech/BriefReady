import type { AnalysisResult, ProjectType, Requirement } from "./truthEngineTypes";

export const BRIEF_SECTION_IDS = [
  "overview",
  "scope",
  "functional",
  "design",
  "technical",
  "timeline",
  "budget",
  "client_responsibilities",
  "deliverables",
  "exclusions",
  "acceptance",
  "open_questions",
] as const;

export type BriefSectionId = (typeof BRIEF_SECTION_IDS)[number];

export type BriefConfidence = "confirmed" | "unclear" | "unconfirmed";

export type BriefItemSource =
  | "client_evidence"
  | "checklist_gap"
  | "ai_question"
  | "freelancer"
  | "system_notice";

export type BriefEvidence = {
  segmentId: string;
  quote: string;
};

export type BriefItem = {
  id: string;
  text: string;
  confidence: BriefConfidence;
  source: BriefItemSource;
  evidence: BriefEvidence[];
  requirementId: string | null;
  slotId: string | null;
  slotIds: string[];
  edited: boolean;
  originalText: string;
};

export type BriefSection = {
  id: BriefSectionId;
  title: string;
  items: BriefItem[];
};

export type ProjectBrief = {
  title: string;
  projectType: ProjectType;
  analysisId: string;
  sections: BriefSection[];
};

export const SECTION_TITLES: Record<BriefSectionId, string> = {
  overview: "Project overview",
  scope: "Scope of work",
  functional: "Functional requirements",
  design: "Design requirements",
  technical: "Technical requirements",
  timeline: "Timeline",
  budget: "Budget",
  client_responsibilities: "Client responsibilities",
  deliverables: "Deliverables",
  exclusions: "Exclusions",
  acceptance: "Acceptance criteria",
  open_questions: "Open questions",
};

const PROJECT_TYPE_LABELS: Record<ProjectType, string> = {
  website: "Website",
  web_app: "Web application",
};

const RESPONSIBILITY_SLOTS = new Set([
  "content.responsibility",
  "hosting.domain",
  "revisions.limit",
  "support.maintenance",
]);

function sectionForRequirement(req: Requirement): BriefSectionId {
  if (req.polarity === "exclude") return "exclusions";
  if (req.slot_ids.includes("project.goal")) return "overview";
  if (req.slot_ids.includes("acceptance.definition")) return "acceptance";
  if (req.slot_ids.some((slot) => RESPONSIBILITY_SLOTS.has(slot))) {
    return "client_responsibilities";
  }
  if (req.slot_ids.includes("pages.scope")) return "deliverables";
  if (req.slot_ids.some((slot) => slot.startsWith("design."))) return "design";
  if (
    req.slot_ids.some(
      (slot) =>
        slot.startsWith("platform.") ||
        slot.startsWith("hosting.") ||
        slot.startsWith("integrations.")
    )
  ) {
    return "technical";
  }
  if (req.slot_ids.some((slot) => slot.startsWith("timeline."))) return "timeline";
  if (req.slot_ids.some((slot) => slot.startsWith("budget."))) return "budget";

  switch (req.category) {
    case "deliverable":
      return "scope";
    case "feature":
      return "functional";
    case "design":
      return "design";
    case "technical":
      return "technical";
    case "timeline":
      return "timeline";
    case "budget":
      return "budget";
    case "content":
    case "responsibility":
      return "client_responsibilities";
    default:
      return "scope";
  }
}

function sectionForSlot(slotId: string): BriefSectionId {
  if (slotId === "project.goal") return "overview";
  if (slotId === "pages.scope") return "deliverables";
  if (slotId === "acceptance.definition") return "acceptance";
  if (slotId === "timeline.deadline") return "timeline";
  if (slotId === "budget.range") return "budget";
  if (RESPONSIBILITY_SLOTS.has(slotId)) return "client_responsibilities";
  if (slotId.startsWith("design.")) return "design";
  if (slotId.startsWith("platform.") || slotId.startsWith("hosting.") || slotId.startsWith("integrations.")) {
    return "technical";
  }
  return "functional";
}

export function effectiveConfidence(item: BriefItem): BriefConfidence {
  if (item.edited) return "unconfirmed";
  if (item.confidence === "confirmed" && item.evidence.length === 0) {
    return "unconfirmed";
  }
  return item.confidence;
}

export function deriveProjectBrief(analysis: AnalysisResult): ProjectBrief {
  const sections: BriefSection[] = BRIEF_SECTION_IDS.map((id) => ({
    id,
    title: SECTION_TITLES[id],
    items: [],
  }));
  const byId = new Map<BriefSectionId, BriefSection>(
    sections.map((section) => [section.id, section])
  );

  for (const req of analysis.requirements) {
    if (req.superseded_by) continue;
    const section = byId.get(sectionForRequirement(req));
    if (!section) continue;
    section.items.push({
      id: `BI-${req.id}`,
      text: req.statement,
      confidence: req.status === "confirmed" ? "confirmed" : "unclear",
      source: "client_evidence",
      evidence: req.evidence.map((ev) => ({
        segmentId: ev.segment_id,
        quote: ev.quote,
      })),
      requirementId: req.id,
      slotId: req.slot_ids[0] ?? null,
      slotIds: [...req.slot_ids],
      edited: false,
      originalText: req.statement,
    });
  }

  for (const missing of analysis.missing_items) {
    const section = byId.get(sectionForSlot(missing.slot_id)) ?? byId.get("open_questions");
    if (!section) continue;
    section.items.push({
      id: `BM-${missing.id}`,
      text: `${missing.deferred ? "[Deferred] " : ""}To confirm: ${missing.label}`,
      confidence: "unconfirmed",
      source: "checklist_gap",
      evidence: [],
      requirementId: null,
      slotId: missing.slot_id,
      slotIds: [missing.slot_id],
      edited: false,
      originalText: "",
    });
  }

  const questionTargets = new Set(analysis.questions.map((q) => q.target_id));
  for (const question of analysis.questions) {
    const section = byId.get("open_questions");
    if (!section) continue;
    section.items.push({
      id: `BQ-${question.id}`,
      text: question.text,
      confidence: "unconfirmed",
      source: question.target_type === "missing" ? "checklist_gap" : "ai_question",
      evidence: [],
      requirementId: null,
      slotId: null,
      slotIds: [],
      edited: false,
      originalText: question.text,
    });
  }

  for (const ambiguity of analysis.ambiguities) {
    if (ambiguity.state !== "open" || questionTargets.has(ambiguity.id)) continue;
    const section = byId.get("open_questions");
    if (!section) continue;
    section.items.push({
      id: `BA-${ambiguity.id}`,
      text: `Clarify (${ambiguity.kind}): ${ambiguity.explanation}`,
      confidence: "unconfirmed",
      source: "ai_question",
      evidence: [],
      requirementId: ambiguity.requirement_id,
      slotId: null,
      slotIds: [],
      edited: false,
      originalText: "",
    });
  }

  const notices: string[] = [];
  if (analysis.checks.ambiguities === "not_run" || analysis.checks.contradictions === "not_run") {
    notices.push(
      "Automated ambiguity and contradiction checks were not run. Review the source conversation before approving scope."
    );
  }
  if (analysis.uncovered_text.length > 0) {
    notices.push(
      `${analysis.uncovered_text.length} source passage(s) were not captured as requirements and need manual review.`
    );
  }
  if (analysis.provider_statements.length > 0) {
    notices.push(
      `${analysis.provider_statements.length} provider statement(s) are kept separate and are not client commitments.`
    );
  }
  const openQuestions = byId.get("open_questions");
  if (openQuestions) {
    notices.forEach((text, index) => {
      openQuestions.items.push({
        id: `BN-${String(index + 1).padStart(3, "0")}`,
        text,
        confidence: "unconfirmed",
        source: "system_notice",
        evidence: [],
        requirementId: null,
        slotId: null,
        slotIds: [],
        edited: false,
        originalText: text,
      });
    });
  }

  return {
    title: `${PROJECT_TYPE_LABELS[analysis.project_type]} project brief`,
    projectType: analysis.project_type,
    analysisId: analysis.analysis_id,
    sections,
  };
}

export function nextCustomItemId(brief: ProjectBrief): string {
  let max = 0;
  for (const section of brief.sections) {
    for (const item of section.items) {
      const match = /^BC-(\d+)$/.exec(item.id);
      if (match) max = Math.max(max, Number(match[1]));
    }
  }
  return `BC-${String(max + 1).padStart(3, "0")}`;
}

export function updateBriefItem(
  brief: ProjectBrief,
  sectionId: BriefSectionId,
  itemId: string,
  text: string
): ProjectBrief {
  return {
    ...brief,
    sections: brief.sections.map((section) =>
      section.id !== sectionId
        ? section
        : {
            ...section,
            items: section.items.map((item) =>
              item.id !== itemId
                ? item
                : {
                    ...item,
                    text,
                    edited: item.source === "client_evidence" && text !== item.originalText,
                  }
            ),
          }
    ),
  };
}

export function addBriefItem(
  brief: ProjectBrief,
  sectionId: BriefSectionId,
  text: string
): ProjectBrief {
  const trimmed = text.trim();
  if (!trimmed) return brief;
  const item: BriefItem = {
    id: nextCustomItemId(brief),
    text: trimmed,
    confidence: "unconfirmed",
    source: "freelancer",
    evidence: [],
    requirementId: null,
    slotId: null,
    slotIds: [],
    edited: false,
    originalText: trimmed,
  };
  return {
    ...brief,
    sections: brief.sections.map((section) =>
      section.id === sectionId
        ? { ...section, items: [...section.items, item] }
        : section
    ),
  };
}

export function deleteBriefItem(
  brief: ProjectBrief,
  sectionId: BriefSectionId,
  itemId: string
): ProjectBrief {
  return {
    ...brief,
    sections: brief.sections.map((section) =>
      section.id !== sectionId
        ? section
        : { ...section, items: section.items.filter((item) => item.id !== itemId) }
    ),
  };
}

export function reorderBriefItem(
  brief: ProjectBrief,
  sectionId: BriefSectionId,
  itemId: string,
  direction: -1 | 1
): ProjectBrief {
  return {
    ...brief,
    sections: brief.sections.map((section) => {
      if (section.id !== sectionId) return section;
      const index = section.items.findIndex((item) => item.id === itemId);
      const target = index + direction;
      if (index === -1 || target < 0 || target >= section.items.length) return section;
      const items = [...section.items];
      const [moved] = items.splice(index, 1);
      items.splice(target, 0, moved);
      return { ...section, items };
    }),
  };
}

export function moveBriefItem(
  brief: ProjectBrief,
  fromSectionId: BriefSectionId,
  itemId: string,
  toSectionId: BriefSectionId
): ProjectBrief {
  if (fromSectionId === toSectionId) return brief;
  const sourceSection = brief.sections.find((section) => section.id === fromSectionId);
  const item = sourceSection?.items.find((entry) => entry.id === itemId) ?? null;
  if (!item) return brief;
  return {
    ...brief,
    sections: brief.sections.map((section) => {
      if (section.id === fromSectionId) {
        return {
          ...section,
          items: section.items.filter((entry) => entry.id !== itemId),
        };
      }
      if (section.id === toSectionId) {
        return { ...section, items: [...section.items, item] };
      }
      return section;
    }),
  };
}

export function renameBrief(brief: ProjectBrief, title: string): ProjectBrief {
  return { ...brief, title };
}

export const CONFIDENCE_LABELS: Record<BriefConfidence, string> = {
  confirmed: "Confirmed",
  unclear: "Unclear",
  unconfirmed: "Unconfirmed",
};

const SOURCE_LABELS: Record<BriefItemSource, string> = {
  client_evidence: "Client statement",
  checklist_gap: "Missing decision",
  ai_question: "Clarification needed",
  freelancer: "Freelancer draft",
  system_notice: "Review notice",
};

export function briefToPlainText(brief: ProjectBrief): string {
  const lines: string[] = [
    "BRIEFREADY PROJECT BRIEF",
    `Title: ${brief.title.trim() || "Untitled project"}`,
    `Project type: ${PROJECT_TYPE_LABELS[brief.projectType]}`,
    "",
    "Evidence key:",
    "- Confirmed: explicitly stated by the client with a verified source quote.",
    "- Unclear: stated by the client but vague or contradictory; needs clarification.",
    "- Unconfirmed: not yet confirmed by the client (missing decision, question, or freelancer draft).",
    "",
  ];

  brief.sections.forEach((section, index) => {
    lines.push(`${index + 1}. ${section.title.toUpperCase()}`);
    if (section.items.length === 0) {
      lines.push("   (No entries)");
    } else {
      for (const item of section.items) {
        const confidence = CONFIDENCE_LABELS[effectiveConfidence(item)];
        const source = SOURCE_LABELS[item.source];
        const edited = item.edited ? " [Edited from source; reconfirm with client]" : "";
        lines.push(`   - [${confidence}] ${item.text}${edited}`);
        if (item.evidence.length > 0) {
          for (const ev of item.evidence) {
            lines.push(`       Evidence (${ev.segmentId}): "${ev.quote}"`);
          }
        } else if (item.source === "freelancer") {
          lines.push(`       Source: ${source}; not a client commitment.`);
        }
      }
    }
    lines.push("");
  });

  lines.push("AI proposes; people decide. Do not treat unconfirmed items as agreed scope.");
  return lines.join("\n");
}
