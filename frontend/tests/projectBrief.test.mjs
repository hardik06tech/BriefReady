import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  BRIEF_SECTION_IDS,
  addBriefItem,
  deleteBriefItem,
  briefToPlainText,
  deriveProjectBrief,
  effectiveConfidence,
  moveBriefItem,
  renameBrief,
  reorderBriefItem,
  updateBriefItem,
} from "../src/lib/projectBrief.ts";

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

function requirement(id, statement, category, slot_ids, extra = {}) {
  return {
    id,
    statement,
    category,
    polarity: "include",
    status: "confirmed",
    evidence: evidence(statement),
    slot_ids,
    ambiguity_ids: [],
    contradiction_ids: [],
    superseded_by: null,
    ...extra,
  };
}

const analysis = {
  schema_version: "1.0",
  analysis_id: "an_test",
  revision: 1,
  project_type: "website",
  status: "complete",
  checks: { ambiguities: "not_run", contradictions: "not_run" },
  segments: [
    {
      segment_id: "s1",
      author_role: "client",
      author_label: "Client",
      text: "I want a modern e-commerce website with payment integration. No blog needed. Target launch date is 2026-12-31.",
      source: "request",
    },
  ],
  requirements: [
    requirement("r1", "Build an e-commerce website", "deliverable", ["project.goal"]),
    requirement("r2", "Payment integration", "feature", ["payments.required"]),
    requirement("r3", "Target launch date is 2026-12-31", "timeline", ["timeline.deadline"]),
    requirement("r4", "No blog needed", "feature", [], { polarity: "exclude" }),
    requirement("r5", "Modern design", "design", ["design.style"], {
      status: "unclear",
      ambiguity_ids: ["a1"],
    }),
  ],
  provider_statements: [],
  ambiguities: [
    {
      id: "a1",
      requirement_id: "r5",
      kind: "vague_term",
      term: "modern",
      explanation: "Modern has multiple interpretations",
      detected_by: "rule",
      state: "open",
    },
  ],
  missing_items: [
    {
      id: "m1",
      slot_id: "budget.range",
      label: "Budget range",
      blocks: "build",
      deferred: false,
    },
  ],
  contradictions: [],
  ai_suggestions: [],
  questions: [
    {
      id: "q1",
      target_type: "missing",
      target_id: "m1",
      text: "What is the budget range?",
      why: "No budget stated",
      answer_type: "free_text",
      options: [],
      wording_source: "checklist",
    },
  ],
  deferred_target_ids: [],
  uncovered_text: [],
  summary: { confirmed: 4, unclear: 1, missing: 1, open_contradictions: 0 },
  diagnostics: {
    model_id: "nvidia/nemotron-3-ultra-550b-a55b",
    prompt_version: "extract.v1",
    checklist_version: "web.v1",
    call_count: 1,
    rejected_item_counts: {},
    warning_codes: [],
  },
};

test("derives all 12 sections with deterministic evidence-backed mapping", () => {
  const brief = deriveProjectBrief(analysis);
  assert.deepEqual(
    brief.sections.map((section) => section.id),
    [...BRIEF_SECTION_IDS]
  );
  const section = (id) => brief.sections.find((s) => s.id === id);

  assert.equal(section("overview").items[0].text, "Build an e-commerce website");
  assert.equal(effectiveConfidence(section("overview").items[0]), "confirmed");
  assert.equal(section("functional").items[0].text, "Payment integration");
  assert.equal(section("timeline").items[0].text, "Target launch date is 2026-12-31");
  assert.equal(section("exclusions").items[0].text, "No blog needed");
  assert.equal(effectiveConfidence(section("design").items[0]), "unclear");
  assert.equal(effectiveConfidence(section("budget").items[0]), "unconfirmed");
  assert.match(section("budget").items[0].text, /To confirm: Budget range/);
  assert.ok(section("open_questions").items.some((item) => item.text === "What is the budget range?"));
  assert.ok(section("open_questions").items.some((item) => item.text.includes("Automated ambiguity")));
});

test("edits and custom additions never become confirmed client commitments", () => {
  let brief = deriveProjectBrief(analysis);
  const confirmed = brief.sections.find((s) => s.id === "overview").items[0];
  brief = updateBriefItem(brief, "overview", confirmed.id, "Build a large e-commerce website");
  const edited = brief.sections.find((s) => s.id === "overview").items[0];
  assert.equal(edited.edited, true);
  assert.equal(effectiveConfidence(edited), "unconfirmed");
  assert.match(briefToPlainText(brief), /\[Edited from source; reconfirm with client\]/);

  brief = addBriefItem(brief, "deliverables", "Admin dashboard");
  const added = brief.sections.find((s) => s.id === "deliverables").items.at(-1);
  assert.equal(added.confidence, "unconfirmed");
  assert.equal(added.source, "freelancer");
  assert.equal(effectiveConfidence(added), "unconfirmed");
});

test("supports rename, reorder, cross-section move and delete", () => {
  let brief = deriveProjectBrief(analysis);
  brief = renameBrief(brief, "Client Commerce Portal");
  assert.equal(brief.title, "Client Commerce Portal");

  const functional = brief.sections.find((s) => s.id === "functional");
  assert.equal(functional.items.length, 1);
  brief = moveBriefItem(brief, "functional", "BI-r2", "deliverables");
  assert.equal(brief.sections.find((s) => s.id === "functional").items.length, 0);
  assert.equal(brief.sections.find((s) => s.id === "deliverables").items[0].id, "BI-r2");

  const deliverables = brief.sections.find((s) => s.id === "deliverables");
  brief = addBriefItem(brief, "deliverables", "Product catalogue");
  const afterAdd = brief.sections.find((s) => s.id === "deliverables");
  const custom = afterAdd.items.at(-1);
  brief = reorderBriefItem(brief, "deliverables", custom.id, -1);
  assert.equal(
    brief.sections.find((s) => s.id === "deliverables").items.findIndex((i) => i.id === custom.id),
    deliverables.items.length - 1
  );
  assert.equal(brief.sections.find((s) => s.id === "deliverables").items.length, 2);
});

test("editor operations update brief state immutably: edit, add, delete, reorder up/down, move", () => {
  const initial = deriveProjectBrief(analysis);
  let brief = updateBriefItem(initial, "functional", "BI-r2", "Stripe payment integration");
  assert.notEqual(brief, initial);
  assert.equal(
    initial.sections.find((s) => s.id === "functional").items[0].text,
    "Payment integration"
  );
  assert.equal(
    brief.sections.find((s) => s.id === "functional").items[0].text,
    "Stripe payment integration"
  );

  brief = addBriefItem(brief, "scope", "Item A");
  brief = addBriefItem(brief, "scope", "Item B");
  const items = brief.sections.find((s) => s.id === "scope").items;
  const firstId = items.at(-2).id;
  const secondId = items.at(-1).id;

  brief = reorderBriefItem(brief, "scope", secondId, -1);
  assert.deepEqual(
    brief.sections.find((s) => s.id === "scope").items.slice(-2).map((i) => i.id),
    [secondId, firstId]
  );

  brief = reorderBriefItem(brief, "scope", secondId, 1);
  assert.deepEqual(
    brief.sections.find((s) => s.id === "scope").items.slice(-2).map((i) => i.id),
    [firstId, secondId]
  );

  brief = deleteBriefItem(brief, "scope", firstId);
  assert.equal(
    brief.sections.find((s) => s.id === "scope").items.some((i) => i.id === firstId),
    false
  );

  brief = moveBriefItem(brief, "functional", "BI-r2", "technical");
  assert.equal(brief.sections.find((s) => s.id === "functional").items.length, 0);
  assert.equal(brief.sections.find((s) => s.id === "technical").items[0].id, "BI-r2");
  assert.equal(
    brief.sections.find((s) => s.id === "technical").items[0].text,
    "Stripe payment integration"
  );
});

test("editing a client-backed requirement becomes Unconfirmed while keeping original quote", () => {
  const brief = deriveProjectBrief(analysis);
  const edited = updateBriefItem(brief, "overview", "BI-r1", "Build a 20-page e-commerce site");
  const item = edited.sections.find((s) => s.id === "overview").items[0];
  assert.ok(item.evidence.length > 0);
  assert.equal(effectiveConfidence(item), "unconfirmed");
  const plain = briefToPlainText(edited);
  assert.match(plain, /\[Unconfirmed\] Build a 20-page e-commerce site/);
  assert.match(plain, /Evidence \(s1\): "Build an e-commerce website"/);
});

test("editing the derived brief leaves the original AnalysisResult unchanged", () => {
  const snapshot = structuredClone(analysis);
  let brief = deriveProjectBrief(analysis);
  brief = updateBriefItem(brief, "overview", "BI-r1", "Changed project goal");
  brief = addBriefItem(brief, "scope", "Custom page");
  brief = deleteBriefItem(brief, "functional", "BI-r2");
  brief = moveBriefItem(brief, "exclusions", "BI-r4", "scope");
  brief = reorderBriefItem(brief, "scope", "BI-r4", -1);
  assert.equal(brief.sections.length, BRIEF_SECTION_IDS.length);
  assert.deepEqual(analysis, snapshot);
});

test("ProjectBriefEditor calls onChange for every mutation and preserves clean UTF-8 dashes", () => {
  const source = readFileSync(
    new URL("../src/components/ProjectBriefEditor.tsx", import.meta.url),
    "utf8"
  );
  assert.equal(source.includes("\uFFFD"), false);
  assert.equal(source.includes("â€"), false);
  assert.equal(source.includes("\u2014"), false);
  assert.ok(source.includes("&mdash;"));

  const withoutImports = source.replace(/import\s*\{[\s\S]*?\}\s*from\s*"[^"]+";/g, "");
  const ops = [
    "addBriefItem",
    "deleteBriefItem",
    "reorderBriefItem",
    "moveBriefItem",
    "updateBriefItem",
    "renameBrief",
  ];
  const opPattern = new RegExp(`\\b(?:${ops.join("|")})\\(`, "g");
  const onChangePattern = new RegExp(`onChange\\(\\s*(?:${ops.join("|")})\\(`, "g");
  const allCalls = withoutImports.match(opPattern) ?? [];
  const onChangeCalls = withoutImports.match(onChangePattern) ?? [];
  assert.ok(allCalls.length >= 7);
  assert.equal(onChangeCalls.length, allCalls.length);
});
