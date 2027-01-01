import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { register } from "node:module";
import React from "react";
import { renderToString } from "react-dom/server";
import { computeBriefHealth } from "../src/lib/briefHealth.ts";
import { loadSession, saveSession } from "../src/lib/briefStorage.ts";
import {
  addChecklistItem,
  deriveDeliverablesChecklist,
  syncChecklistWithBrief,
  toggleChecklistItem,
} from "../src/lib/deliverablesChecklist.ts";
import {
  deriveProjectBrief,
  effectiveConfidence,
  updateBriefItem,
} from "../src/lib/projectBrief.ts";

register(new URL("./hydrationLoader.mjs", import.meta.url));

const { TruthEngineWorkspace } = await import("../src/components/TruthEngineWorkspace.tsx");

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
  analysis_id: "an_hydration",
  revision: 1,
  project_type: "website",
  status: "complete",
  checks: { ambiguities: "not_run", contradictions: "not_run" },
  segments: [
    {
      segment_id: "s1",
      author_role: "client",
      author_label: "Client",
      text: "Build an e-commerce website with payments. No blog needed. Make it modern.",
      source: "request",
    },
  ],
  requirements: [
    requirement("r1", "Build an e-commerce website", ["project.goal"], {
      category: "deliverable",
    }),
    requirement("r2", "Payment integration", ["payments.required"]),
    requirement("r3", "Make it modern", ["design.style"], {
      category: "design",
      status: "unclear",
      ambiguity_ids: ["a1"],
    }),
    requirement("r4", "No blog needed", [], { polarity: "exclude" }),
  ],
  provider_statements: [],
  ambiguities: [
    {
      id: "a1",
      requirement_id: "r3",
      kind: "vague_term",
      term: "modern",
      explanation: "Modern has multiple interpretations",
      detected_by: "rule",
      state: "open",
    },
  ],
  missing_items: [
    { id: "m1", slot_id: "budget.range", label: "Budget range", blocks: "build", deferred: false },
  ],
  contradictions: [],
  ai_suggestions: [],
  questions: [
    {
      id: "q1",
      target_type: "missing",
      target_id: "m1",
      text: "What is the budget range?",
      why: "Not stated",
      answer_type: "free_text",
      options: [],
      wording_source: "checklist",
    },
  ],
  deferred_target_ids: [],
  uncovered_text: [],
  summary: { confirmed: 3, unclear: 1, missing: 1, open_contradictions: 0 },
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

test.afterEach(() => {
  delete globalThis.window;
});

const EDITED_TEXT = "Build a 12-page e-commerce website";

function savedSession() {
  const brief = deriveProjectBrief(analysis);
  const edited = updateBriefItem(brief, "overview", "BI-r1", EDITED_TEXT);
  const checklist = syncChecklistWithBrief(deriveDeliverablesChecklist(brief), edited);
  return {
    version: 2,
    analysisId: analysis.analysis_id,
    result: analysis,
    rawText: "Saved client conversation",
    projectType: "website",
    brief: edited,
    checklist,
    savedAt: 0,
  };
}

test("server and first client render produce identical hydration markup without overwriting storage", () => {
  const storage = createLocalStorage();
  globalThis.window = { localStorage: storage };
  const session = savedSession();
  assert.equal(saveSession(session).ok, true);
  const rawBefore = storage.getItem("briefready.session.v2");
  assert.ok(rawBefore);

  delete globalThis.window;
  const serverMarkup = renderToString(React.createElement(TruthEngineWorkspace));

  globalThis.window = { localStorage: storage };
  const firstClientMarkup = renderToString(React.createElement(TruthEngineWorkspace));

  assert.equal(firstClientMarkup, serverMarkup);
  assert.equal(firstClientMarkup.includes(EDITED_TEXT), false);
  assert.equal(firstClientMarkup.includes("Restored your saved analysis"), false);
  assert.equal(storage.getItem("briefready.session.v2"), rawBefore);
  assert.equal(loadSession().status, "ok");
});

test("workspace gates saves until hydration and restores inside an effect callback", () => {
  const source = readFileSync(
    new URL("../src/components/TruthEngineWorkspace.tsx", import.meta.url),
    "utf8"
  );
  assert.ok(source.includes("const [hydrated, setHydrated] = useState(false)"));
  assert.ok(source.includes("if (!hydrated || !result || !brief)"));
  assert.ok(source.includes("window.setTimeout(restore, 0)"));
  assert.equal(/useState<[^>]*>\(\(\)\s*=>\s*\{[\s\S]{0,200}loadSession/.test(source), false);
  const restoreStart = source.indexOf("const restore = () =>");
  const effectEnd = source.indexOf("window.addEventListener(\"pagehide\"", restoreStart);
  const restoreBody = source.slice(restoreStart, effectEnd);
  assert.ok(restoreBody.includes("skipNextSaveRef.current = true"));
  assert.ok(
    restoreBody.indexOf("skipNextSaveRef.current = true") < restoreBody.indexOf("setHydrated(true)")
  );
});

test("unclear requirements are excluded from the deliverables checklist", () => {
  const brief = deriveProjectBrief(analysis);
  const designItem = brief.sections.find((s) => s.id === "design").items[0];
  assert.equal(designItem.text, "Make it modern");
  assert.equal(effectiveConfidence(designItem), "unclear");
  assert.equal(computeBriefHealth(brief, analysis).unclearCount, 1);

  let checklist = deriveDeliverablesChecklist(brief);
  assert.equal(checklist.items.some((i) => i.briefItemId === "BI-r3"), false);
  assert.equal(checklist.items.some((i) => i.briefItemId === "BI-r1"), true);

  checklist = toggleChecklistItem(checklist, "DC-BI-r1");
  checklist = toggleChecklistItem(checklist, "DC-BI-r1");
  checklist = addChecklistItem(checklist, "Custom item");
  const stale = {
    items: [
      ...checklist.items,
      {
        id: "DC-BI-r3",
        label: "Make it modern",
        status: "done",
        source: "brief",
        briefItemId: "BI-r3",
        briefSectionId: "design",
      },
    ],
  };
  const synced = syncChecklistWithBrief(stale, brief);
  assert.equal(synced.items.some((i) => i.briefItemId === "BI-r3"), false);
  assert.equal(synced.items.find((i) => i.briefItemId === "BI-r1").status, "done");
  assert.equal(synced.items.some((i) => i.source === "custom"), true);
});

test("rejects malformed nested AnalysisResult, brief and checklist structures", () => {
  const storage = createLocalStorage();
  globalThis.window = { localStorage: storage };

  const valid = savedSession();
  assert.equal(saveSession(valid).ok, true);
  assert.equal(loadSession().status, "ok");

  const mutations = [
    (s) => {
      delete s.result.segments[0].segment_id;
    },
    (s) => {
      delete s.result.requirements[0].evidence[0].quote;
    },
    (s) => {
      s.result.requirements[0].slot_ids = [123];
    },
    (s) => {
      s.result.missing_items[0].blocks = "unknown";
    },
    (s) => {
      delete s.result.ambiguities[0].detected_by;
    },
    (s) => {
      delete s.result.questions[0].wording_source;
    },
    (s) => {
      s.result.summary.confirmed = "3";
    },
    (s) => {
      s.result.diagnostics.warning_codes = [null];
    },
    (s) => {
      s.result.checks.ambiguities = "maybe";
    },
    (s) => {
      delete s.brief.sections[0].items[0].slotIds;
    },
    (s) => {
      s.checklist.items[0].briefSectionId = "not_a_section";
    },
    (s) => {
      s.checklist.items[0].status = "archived";
    },
  ];

  for (const mutate of mutations) {
    const broken = structuredClone(valid);
    mutate(broken);
    storage.setItem("briefready.session.v2", JSON.stringify(broken));
    assert.equal(loadSession().status, "invalid");
    assert.equal(storage.getItem("briefready.session.v2"), null);
  }
});
