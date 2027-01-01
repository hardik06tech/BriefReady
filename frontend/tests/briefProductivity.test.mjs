import test from "node:test";
import assert from "node:assert/strict";
import { computeBriefHealth } from "../src/lib/briefHealth.ts";
import {
  addChecklistItem,
  checklistProgress,
  deleteChecklistItem,
  deriveDeliverablesChecklist,
  renameChecklistItem,
  toggleChecklistItem,
} from "../src/lib/deliverablesChecklist.ts";
import { deriveProjectBrief } from "../src/lib/projectBrief.ts";

const evidence = (quote) => [
  {
    segment_id: "s1",
    quote,
    start: 0,
    end: quote.length,
    type: "statement",
    question_text: null,
  },
];

const analysis = {
  schema_version: "1.0",
  analysis_id: "an_health",
  revision: 1,
  project_type: "website",
  status: "complete",
  checks: { ambiguities: "not_run", contradictions: "not_run" },
  segments: [
    {
      segment_id: "s1",
      author_role: "client",
      author_label: "Client",
      text: "I want an e-commerce website with payment integration. No blog needed. Launch 2026-12-31.",
      source: "request",
    },
  ],
  requirements: [
    {
      id: "r1",
      statement: "Build an e-commerce website",
      category: "deliverable",
      polarity: "include",
      status: "confirmed",
      evidence: evidence("Build an e-commerce website"),
      slot_ids: ["project.goal"],
      ambiguity_ids: [],
      contradiction_ids: [],
      superseded_by: null,
    },
    {
      id: "r2",
      statement: "Payment integration",
      category: "feature",
      polarity: "include",
      status: "confirmed",
      evidence: evidence("Payment integration"),
      slot_ids: ["payments.required"],
      ambiguity_ids: [],
      contradiction_ids: [],
      superseded_by: null,
    },
    {
      id: "r3",
      statement: "No blog needed",
      category: "feature",
      polarity: "exclude",
      status: "confirmed",
      evidence: evidence("No blog needed"),
      slot_ids: [],
      ambiguity_ids: [],
      contradiction_ids: [],
      superseded_by: null,
    },
  ],
  provider_statements: [],
  ambiguities: [],
  missing_items: [
    { id: "m1", slot_id: "budget.range", label: "Budget range", blocks: "build", deferred: false },
    { id: "m2", slot_id: "timeline.deadline", label: "Launch date", blocks: "build", deferred: false },
  ],
  contradictions: [],
  ai_suggestions: [],
  questions: [],
  deferred_target_ids: [],
  uncovered_text: [],
  summary: { confirmed: 3, unclear: 0, missing: 2, open_contradictions: 0 },
  diagnostics: {
    model_id: "nvidia/nemotron-3-ultra-550b-a55b",
    prompt_version: "extract.v1",
    checklist_version: "web.v1",
    call_count: 1,
    rejected_item_counts: {},
    warning_codes: [],
  },
};

test("computes completeness and transparent build-blocking risks", () => {
  const brief = deriveProjectBrief(analysis);
  const health = computeBriefHealth(brief, analysis);
  assert.equal(health.confirmedCount, 3);
  assert.equal(health.remainingBuildBlockers, 2);
  assert.ok(health.completenessPct > 0 && health.completenessPct < 100);
  assert.ok(health.risks.some((r) => r.id === "build-blockers" && r.level === "high"));
  assert.ok(health.risks.some((r) => r.id === "checks-not-run" && r.level === "high"));
});

test("deliverables checklist derives from brief and supports edits, toggles and custom items", () => {
  const brief = deriveProjectBrief(analysis);
  let checklist = deriveDeliverablesChecklist(brief);
  assert.ok(checklist.items.some((item) => item.label === "Build an e-commerce website"));
  assert.equal(checklist.items.every((item) => item.source === "brief"), true);

  const first = checklist.items[0];
  checklist = toggleChecklistItem(checklist, first.id);
  assert.equal(checklist.items[0].status, "in_progress");
  checklist = toggleChecklistItem(checklist, first.id);
  assert.equal(checklist.items[0].status, "done");
  assert.equal(checklistProgress(checklist).done, 1);

  checklist = renameChecklistItem(checklist, first.id, "E-commerce website homepage");
  assert.equal(checklist.items[0].label, "E-commerce website homepage");

  checklist = addChecklistItem(checklist, "Admin dashboard");
  const added = checklist.items.at(-1);
  assert.equal(added.source, "custom");
  assert.equal(added.status, "pending");
  checklist = deleteChecklistItem(checklist, added.id);
  assert.equal(checklist.items.some((item) => item.label === "Admin dashboard"), false);
});
