import type { AnalysisResult } from "./truthEngineTypes";
import {
  effectiveConfidence,
  type ProjectBrief,
} from "./projectBrief.ts";

export type RiskLevel = "high" | "medium" | "low" | "info";

export type RiskIndicator = {
  id: string;
  level: RiskLevel;
  label: string;
  detail: string;
};

export type BriefHealth = {
  completenessPct: number;
  filledCoreSections: number;
  unclearOnlySections: number;
  coreSectionCount: number;
  confirmedCount: number;
  unclearCount: number;
  unconfirmedCount: number;
  remainingBuildBlockers: number;
  risks: RiskIndicator[];
};

const CORE_SECTION_IDS = [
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
] as const;

export function computeBriefHealth(
  brief: ProjectBrief,
  analysis: AnalysisResult
): BriefHealth {
  let confirmedCount = 0;
  let unclearCount = 0;
  let unconfirmedCount = 0;
  let editedCount = 0;

  for (const section of brief.sections) {
    for (const item of section.items) {
      const level = effectiveConfidence(item);
      if (level === "confirmed") confirmedCount++;
      else if (level === "unclear") unclearCount++;
      else unconfirmedCount++;
      if (item.edited) editedCount++;
    }
  }

  const coreSections = brief.sections.filter((section) =>
    CORE_SECTION_IDS.includes(section.id as (typeof CORE_SECTION_IDS)[number])
  );
  const filledCoreSections = coreSections.filter((section) =>
    section.items.some((item) => effectiveConfidence(item) === "confirmed")
  ).length;
  const unclearOnlySections = coreSections.filter(
    (section) =>
      !section.items.some((item) => effectiveConfidence(item) === "confirmed") &&
      section.items.some((item) => effectiveConfidence(item) === "unclear")
  ).length;

  const coreSectionCount = CORE_SECTION_IDS.length;
  const completenessPct = Math.round((filledCoreSections / coreSectionCount) * 100);

  const confirmedSlots = new Set(
    brief.sections.flatMap((section) =>
      section.items
        .filter((item) => effectiveConfidence(item) === "confirmed")
        .flatMap((item) => [...item.slotIds, ...(item.slotId ? [item.slotId] : [])])
    )
  );
  const buildMissing = analysis.missing_items.filter(
    (item) => !item.deferred && item.blocks === "build"
  );
  const remainingBuildBlockers = buildMissing.filter(
    (item) => !confirmedSlots.has(item.slot_id)
  ).length;

  const risks: RiskIndicator[] = [];

  if (remainingBuildBlockers > 0) {
    risks.push({
      id: "build-blockers",
      level: "high",
      label: `${remainingBuildBlockers} build-blocking decision(s) unconfirmed`,
      detail:
        "Essential scope choices are still missing. Do not treat the brief as ready for quoting or build until they are answered.",
    });
  }

  if (
    analysis.checks.ambiguities === "not_run" ||
    analysis.checks.contradictions === "not_run"
  ) {
    risks.push({
      id: "checks-not-run",
      level: "high",
      label: "Automated ambiguity / contradiction checks not run",
      detail:
        "Only the deterministic ambiguity floor ran. Review the source conversation manually before approving scope.",
    });
  }

  if (unclearCount > 0) {
    risks.push({
      id: "unclear-statements",
      level: "medium",
      label: `${unclearCount} unclear client statement(s)`,
      detail: "These statements have vague or conflicting wording and need client confirmation.",
    });
  }

  if (unclearOnlySections > 0) {
    risks.push({
      id: "unclear-only-sections",
      level: "medium",
      label: `${unclearOnlySections} core section(s) have only unclear statements`,
      detail:
        "Vague client statements are not counted as completed scope. Confirm exact wording with the client.",
    });
  }

  if (editedCount > 0) {
    risks.push({
      id: "edited-statements",
      level: "medium",
      label: `${editedCount} edited statement(s) need reconfirmation`,
      detail: "Edited text is no longer treated as a verbatim client quote until the client confirms it.",
    });
  }

  if (analysis.uncovered_text.length > 0) {
    risks.push({
      id: "uncovered-text",
      level: "medium",
      label: `${analysis.uncovered_text.length} uncaptured source passage(s)`,
      detail: "Some source text did not map to requirements; review the highlighted conversation.",
    });
  }

  if (analysis.summary.open_contradictions > 0) {
    risks.push({
      id: "open-contradictions",
      level: "high",
      label: `${analysis.summary.open_contradictions} open contradiction(s)`,
      detail: "Conflicting client statements require resolution before scope approval.",
    });
  }

  const exclusions = brief.sections.find((section) => section.id === "exclusions");
  if (!exclusions || exclusions.items.length === 0) {
    risks.push({
      id: "no-exclusions",
      level: "low",
      label: "No explicit exclusions recorded",
      detail: "Confirm what is out of scope to prevent scope creep.",
    });
  }

  if (confirmedCount < 3) {
    risks.push({
      id: "low-confirmed-coverage",
      level: "medium",
      label: "Low client-confirmed coverage",
      detail: "Few statements are backed by verified source quotes.",
    });
  }

  if (analysis.provider_statements.length > 0) {
    risks.push({
      id: "provider-statements",
      level: "info",
      label: `${analysis.provider_statements.length} provider statement(s) kept separate`,
      detail: "Non-client statements are excluded from confirmed commitments.",
    });
  }

  return {
    completenessPct,
    filledCoreSections,
    unclearOnlySections,
    coreSectionCount,
    confirmedCount,
    unclearCount,
    unconfirmedCount,
    remainingBuildBlockers,
    risks,
  };
}
