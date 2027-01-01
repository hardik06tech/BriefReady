import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { computeBriefHealth } from "../src/lib/briefHealth.ts";
import {
  clearLegacyDrafts,
  clearSession,
  loadSession,
  saveSession,
} from "../src/lib/briefStorage.ts";
import {
  addChecklistItem,
  deriveDeliverablesChecklist,
  renameChecklistItem,
  syncChecklistWithBrief,
  toggleChecklistItem,
} from "../src/lib/deliverablesChecklist.ts";
import {
  addBriefItem,
  deleteBriefItem,
  deriveProjectBrief,
  moveBriefItem,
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

function requirement(id, statement, slot_ids, extra = {}) {
  return {
    id,
    statement,
    category: "feature",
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
  analysis_id: "an_persist",
  revision: 1,
  project_type: "website",
  status: "complete",
  checks: { ambiguities: "not_run", contradictions: "not_run" },
  segments: [
    {
      segment_id: "s1",
      author_role: "client",
      author_label: "Client",
      text: "Build an e-commerce website with payments. No blog needed.",
      source: "request",
    },
  ],
  requirements: [
    requirement("r1", "Build an e-commerce website", ["project.goal"], {
      category: "deliverable",
    }),
    requirement("r2", "Payment integration", ["payments.required"]),
    requirement("r3", "No blog needed", [], { polarity: "exclude" }),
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

function createLocalStorage() {
  const map = new Map();
  return {
    get length() {
      return map.size;
    },
    key(index) {
      return Array.from(map.keys())[index] ?? null;
    },
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      map.set(key, String(value));
    },
    removeItem(key) {
      map.delete(key);
    },
  };
}

function sessionFor(brief, checklist, rawText = "Client conversation text") {
  return {
    version: 2,
    analysisId: analysis.analysis_id,
    result: analysis,
    rawText,
    projectType: "website",
    brief,
    checklist,
    savedAt: 0,
  };
}

test.beforeEach(() => {
  globalThis.window = { localStorage: createLocalStorage() };
});

test.afterEach(() => {
  delete globalThis.window;
});

test("persists analysis context and edited brief across simulated reload", () => {
  const initialBrief = deriveProjectBrief(analysis);
  const editedBrief = updateBriefItem(
    initialBrief,
    "overview",
    "BI-r1",
    "Build a 12-page e-commerce website"
  );
  const synced = syncChecklistWithBrief(deriveDeliverablesChecklist(initialBrief), editedBrief);
  const saved = saveSession(sessionFor(editedBrief, synced, "Original client message"));
  assert.equal(saved.ok, true);

  const loaded = loadSession();
  assert.equal(loaded.status, "ok");
  if (loaded.status !== "ok") return;
  assert.equal(loaded.session.result.analysis_id, analysis.analysis_id);
  assert.equal(loaded.session.result.requirements.length, analysis.requirements.length);
  assert.equal(loaded.session.rawText, "Original client message");
  assert.equal(loaded.session.projectType, "website");
  assert.equal(
    loaded.session.brief.sections.find((s) => s.id === "overview").items[0].text,
    "Build a 12-page e-commerce website"
  );
  assert.equal(loaded.session.brief.analysisId, loaded.session.result.analysis_id);

  clearSession();
  assert.equal(loadSession().status, "empty");
});

test("rejects corrupted or mismatched stored sessions and cleans legacy keys", () => {
  globalThis.window.localStorage.setItem("briefready.draft.v1.an_old", "{}");
  clearLegacyDrafts();
  assert.equal(globalThis.window.localStorage.getItem("briefready.draft.v1.an_old"), null);

  globalThis.window.localStorage.setItem("briefready.session.v2", "{not json");
  assert.equal(loadSession().status, "invalid");
  assert.equal(globalThis.window.localStorage.getItem("briefready.session.v2"), null);

  const brief = deriveProjectBrief(analysis);
  const broken = structuredClone(sessionFor(brief, deriveDeliverablesChecklist(brief)));
  broken.brief.analysisId = "an_other";
  globalThis.window.localStorage.setItem("briefready.session.v2", JSON.stringify(broken));
  assert.equal(loadSession().status, "invalid");
  assert.equal(globalThis.window.localStorage.getItem("briefready.session.v2"), null);
});

test("reports storage failures transparently instead of swallowing them", () => {
  const brief = deriveProjectBrief(analysis);
  globalThis.window.localStorage.setItem = () => {
    throw Object.assign(new Error("quota"), { name: "QuotaExceededError" });
  };
  const outcome = saveSession(sessionFor(brief, deriveDeliverablesChecklist(brief)));
  assert.equal(outcome.ok, false);
  if (!outcome.ok) assert.match(outcome.message, /storage is full/i);
});

test("syncs checklist labels, status, moves and deletions without duplicates", () => {
  let brief = deriveProjectBrief(analysis);
  let checklist = deriveDeliverablesChecklist(brief);
  checklist = toggleChecklistItem(checklist, "DC-BI-r1");
  checklist = toggleChecklistItem(checklist, "DC-BI-r1");
  checklist = addChecklistItem(checklist, "Custom deliverable");
  assert.equal(checklist.items.find((i) => i.briefItemId === "BI-r1").status, "done");

  checklist = renameChecklistItem(checklist, "DC-BI-r2", "Stale checklist label");
  checklist = syncChecklistWithBrief(checklist, brief);
  assert.equal(checklist.items.find((i) => i.briefItemId === "BI-r2").label, "Payment integration");
  assert.equal(checklist.items.find((i) => i.briefItemId === "BI-r1").status, "done");
  assert.equal(checklist.items.some((i) => i.source === "custom"), true);

  brief = moveBriefItem(brief, "functional", "BI-r2", "technical");
  checklist = syncChecklistWithBrief(checklist, brief);
  assert.equal(checklist.items.filter((i) => i.briefItemId === "BI-r2").length, 1);
  assert.equal(checklist.items.find((i) => i.briefItemId === "BI-r2").briefSectionId, "technical");

  brief = deleteBriefItem(brief, "overview", "BI-r1");
  checklist = syncChecklistWithBrief(checklist, brief);
  assert.equal(checklist.items.some((i) => i.briefItemId === "BI-r1"), false);
  assert.equal(syncChecklistWithBrief(checklist, brief).items.length, checklist.items.length);
});

test("removes checklist entries when client requirements are edited or downgraded", () => {
  let brief = deriveProjectBrief(analysis);
  const checklist = deriveDeliverablesChecklist(brief);
  assert.ok(checklist.items.some((i) => i.briefItemId === "BI-r2"));

  brief = updateBriefItem(brief, "functional", "BI-r2", "Payments via Stripe");
  const synced = syncChecklistWithBrief(checklist, brief);
  assert.equal(synced.items.some((i) => i.briefItemId === "BI-r2"), false);
  assert.equal(syncChecklistWithBrief(synced, brief).items.length, synced.items.length);
});

test("deduplicates checklist entries that share a briefItemId", () => {
  const brief = deriveProjectBrief(analysis);
  const checklist = deriveDeliverablesChecklist(brief);
  const duplicate = {
    ...checklist,
    items: [...checklist.items, { ...checklist.items[0] }],
  };
  const synced = syncChecklistWithBrief(duplicate, brief);
  const ids = synced.items.map((i) => i.briefItemId);
  assert.equal(new Set(ids).size, ids.length);
});

test("unclear-only core sections do not count as complete client-backed content", () => {
  const unclearAnalysis = structuredClone(analysis);
  unclearAnalysis.requirements = [
    requirement("r1", "Build a modern website", ["project.goal"], { status: "unclear" }),
  ];
  unclearAnalysis.summary = { confirmed: 0, unclear: 1, missing: 2, open_contradictions: 0 };
  const brief = deriveProjectBrief(unclearAnalysis);
  const health = computeBriefHealth(brief, unclearAnalysis);

  assert.equal(health.confirmedCount, 0);
  assert.equal(health.unclearCount, 1);
  assert.equal(health.filledCoreSections, 0);
  assert.equal(health.completenessPct, 0);
  assert.equal(health.unclearOnlySections, 1);
  assert.ok(health.risks.some((r) => r.id === "unclear-only-sections" && r.level === "medium"));

  const panel = readFileSync(
    new URL("../src/components/BriefHealthPanel.tsx", import.meta.url),
    "utf8"
  );
  assert.ok(panel.includes("confirmed client statements"));
  assert.equal(panel.includes("client-backed content"), false);
});

test("uses all confirmed requirement slots to clear build blockers", () => {
  const multiSlotAnalysis = structuredClone(analysis);
  multiSlotAnalysis.requirements = [
    requirement("r1", "Confirmed scope with dates and budget", [
      "project.goal",
      "budget.range",
      "timeline.deadline",
    ]),
  ];
  multiSlotAnalysis.missing_items = [];
  const brief = deriveProjectBrief(multiSlotAnalysis);
  const health = computeBriefHealth(brief, multiSlotAnalysis);
  assert.equal(health.remainingBuildBlockers, 0);
  assert.equal(health.risks.some((r) => r.id === "build-blockers"), false);
});

test("non-client items are never marked as edited client statements", () => {
  let brief = deriveProjectBrief(analysis);
  brief = addBriefItem(brief, "deliverables", "Admin dashboard");
  const added = brief.sections.find((s) => s.id === "deliverables").items.at(-1);
  brief = updateBriefItem(brief, "deliverables", added.id, "Admin dashboard v2");
  const updated = brief.sections.find((s) => s.id === "deliverables").items.at(-1);
  assert.equal(updated.edited, false);
});

test("workspace resets storage without an immediate save race and debounces saves", () => {
  const source = readFileSync(
    new URL("../src/components/TruthEngineWorkspace.tsx", import.meta.url),
    "utf8"
  );
  assert.equal(source.includes("saveDraft("), false);
  assert.equal(source.includes("loadDraft("), false);
  assert.ok(source.includes("SAVE_DEBOUNCE_MS = 400"));
  assert.ok(source.includes("setTimeout("));
  assert.ok(source.includes("skipNextSaveRef.current = true"));
  assert.ok(source.includes("clearSession()"));
  assert.ok(source.includes("syncChecklistWithBrief("));
  assert.ok(source.includes("storageNotice"));
  const resetStart = source.indexOf("const handleResetBrief");
  const resetEnd = source.indexOf("const exclusions", resetStart);
  const resetBody = source.slice(resetStart, resetEnd);
  assert.ok(resetBody.indexOf("skipNextSaveRef.current = true") < resetBody.indexOf("setBrief("));
  assert.ok(resetBody.includes("clearSession()"));
});
