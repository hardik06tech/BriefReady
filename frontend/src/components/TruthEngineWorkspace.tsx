"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { BriefHealthPanel } from "@/components/BriefHealthPanel";
import { ConversationHighlighter } from "@/components/ConversationHighlighter";
import { DeliverablesChecklist } from "@/components/DeliverablesChecklist";
import { ProjectBriefEditor } from "@/components/ProjectBriefEditor";
import { QuestionsPanel } from "@/components/QuestionsPanel";
import { RequirementList } from "@/components/RequirementList";
import { computeBriefHealth } from "@/lib/briefHealth";
import {
  clearLegacyDrafts,
  clearSession,
  loadSession,
  saveSession,
  type StoredSession,
} from "@/lib/briefStorage";
import {
  deriveDeliverablesChecklist,
  syncChecklistWithBrief,
  type DeliverablesChecklistState,
} from "@/lib/deliverablesChecklist";
import {
  briefToPlainText,
  CONFIDENCE_LABELS,
  deriveProjectBrief,
  effectiveConfidence,
  type ProjectBrief,
} from "@/lib/projectBrief";
import { analyzeBrief, TruthEngineApiError } from "@/lib/truthEngineClient";
import type { AnalysisResult, ProjectType } from "@/lib/truthEngineTypes";

const MAX_CHARS = 20_000;
const SAVE_DEBOUNCE_MS = 400;

const SAMPLE_BRIEF =
  "I want a modern e-commerce website with payment integration. No blog needed. Target launch date is 2026-12-31.";

function makeSession(
  result: AnalysisResult,
  rawText: string,
  projectType: ProjectType,
  brief: ProjectBrief,
  checklist: DeliverablesChecklistState
): StoredSession {
  return {
    version: 2,
    analysisId: result.analysis_id,
    result,
    rawText,
    projectType,
    brief,
    checklist,
    savedAt: 0,
  };
}

export function TruthEngineWorkspace() {
  const [hydrated, setHydrated] = useState(false);
  const [projectType, setProjectType] = useState<ProjectType>("website");
  const [rawText, setRawText] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [error, setError] = useState<TruthEngineApiError | null>(null);
  const [selectedRequirementId, setSelectedRequirementId] = useState<string | null>(null);
  const [brief, setBrief] = useState<ProjectBrief | null>(null);
  const [checklist, setChecklist] = useState<DeliverablesChecklistState>({ items: [] });
  const [copyState, setCopyState] = useState<"idle" | "copied" | "error">("idle");
  const [restoredFromDraft, setRestoredFromDraft] = useState(false);
  const [storageNotice, setStorageNotice] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const skipNextSaveRef = useRef(false);
  const pendingSaveRef = useRef(false);
  const latestSessionRef = useRef<StoredSession | null>(null);

  const persistSession = useCallback((session: StoredSession) => {
    const outcome = saveSession(session);
    if (!outcome.ok) {
      setStorageNotice(outcome.message);
    } else {
      setStorageNotice(null);
    }
  }, []);

  useEffect(() => {
    const flushPendingSave = () => {
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      if (pendingSaveRef.current && latestSessionRef.current) {
        saveSession(latestSessionRef.current);
        pendingSaveRef.current = false;
      }
    };

    let cancelled = false;
    const restore = () => {
      if (cancelled) return;
      clearLegacyDrafts();
      const loaded = loadSession();
      if (loaded.status === "ok") {
        const syncedChecklist = syncChecklistWithBrief(
          loaded.session.checklist,
          loaded.session.brief
        );
        skipNextSaveRef.current = true;
        setProjectType(loaded.session.projectType);
        setRawText(loaded.session.rawText);
        setResult(loaded.session.result);
        setBrief(loaded.session.brief);
        setChecklist(syncedChecklist);
        const firstActive = loaded.session.result.requirements.find((r) => !r.superseded_by);
        setSelectedRequirementId(firstActive?.id ?? null);
        setRestoredFromDraft(true);
        latestSessionRef.current = { ...loaded.session, checklist: syncedChecklist };
      } else if (loaded.status === "invalid") {
        setStorageNotice(
          "Saved draft in this browser was invalid and has been discarded. Start a new analysis."
        );
      } else if (loaded.status === "error") {
        setStorageNotice(loaded.message);
      }
      setHydrated(true);
    };

    const restoreTimer = window.setTimeout(restore, 0);
    window.addEventListener("pagehide", flushPendingSave);
    return () => {
      cancelled = true;
      window.clearTimeout(restoreTimer);
      abortRef.current?.abort();
      window.removeEventListener("pagehide", flushPendingSave);
      flushPendingSave();
    };
  }, []);

  useEffect(() => {
    if (!hydrated || !result || !brief) {
      latestSessionRef.current = null;
      return;
    }
    const session = makeSession(result, rawText, projectType, brief, checklist);
    latestSessionRef.current = session;

    if (skipNextSaveRef.current) {
      skipNextSaveRef.current = false;
      pendingSaveRef.current = false;
      return;
    }

    pendingSaveRef.current = true;
    saveTimerRef.current = setTimeout(() => {
      saveTimerRef.current = null;
      pendingSaveRef.current = false;
      persistSession(session);
    }, SAVE_DEBOUNCE_MS);

    return () => {
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
    };
  }, [hydrated, result, rawText, projectType, brief, checklist, persistSession]);

  const trimmedLength = rawText.trim().length;
  const isOverLimit = trimmedLength > MAX_CHARS;
  const canSubmit = trimmedLength > 0 && !isOverLimit && !isLoading;

  const runAnalysis = async () => {
    if (!canSubmit) return;

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setIsLoading(true);
    setError(null);

    try {
      const data = await analyzeBrief(
        {
          project_type: projectType,
          raw_text: rawText.trim(),
          max_questions: 5,
        },
        controller.signal
      );
      const derivedBrief = deriveProjectBrief(data);
      const derivedChecklist = deriveDeliverablesChecklist(derivedBrief);
      skipNextSaveRef.current = true;
      setResult(data);
      setBrief(derivedBrief);
      setChecklist(derivedChecklist);
      setCopyState("idle");
      setRestoredFromDraft(false);
      const firstActive = data.requirements.find((r) => !r.superseded_by);
      setSelectedRequirementId(firstActive?.id ?? null);
      persistSession(makeSession(data, rawText.trim(), projectType, derivedBrief, derivedChecklist));
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        return;
      }
      if (err instanceof TruthEngineApiError) {
        setError(err);
      } else {
        setError(
          new TruthEngineApiError({
            code: "UNEXPECTED_ERROR",
            message: "Something went wrong while analysing the request.",
            status: 0,
            retryable: true,
          })
        );
      }
    } finally {
      if (abortRef.current === controller) {
        setIsLoading(false);
      }
    }
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    void runAnalysis();
  };

  const handleBriefChange = (next: ProjectBrief) => {
    setBrief(next);
    setChecklist((prev) => syncChecklistWithBrief(prev, next));
    setCopyState("idle");
  };

  const handleCopyBrief = async () => {
    if (!brief) return;
    try {
      await navigator.clipboard.writeText(briefToPlainText(brief));
      setCopyState("copied");
    } catch {
      setCopyState("error");
    }
  };

  const handleResetBrief = () => {
    if (!result) return;
    skipNextSaveRef.current = true;
    pendingSaveRef.current = false;
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const cleared = clearSession();
    setStorageNotice(cleared.ok ? null : cleared.message);
    const derived = deriveProjectBrief(result);
    setBrief(derived);
    setChecklist(deriveDeliverablesChecklist(derived));
    setCopyState("idle");
    setRestoredFromDraft(false);
    latestSessionRef.current = null;
  };

  const exclusions =
    brief?.sections.find((section) => section.id === "exclusions")?.items ?? [];

  const health = brief && result ? computeBriefHealth(brief, result) : null;

  return (
    <div className="space-y-6">
      <section
        aria-labelledby="brief-input-heading"
        className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6"
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2
                id="brief-input-heading"
                className="text-base font-semibold text-slate-900"
              >
                Analyse Client Request
              </h2>
              <p className="mt-0.5 text-sm text-slate-500">
                Paste an informal client message to extract evidence-backed requirements, flag ambiguity, and identify missing decisions.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setRawText(SAMPLE_BRIEF);
                setError(null);
              }}
              className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-1"
            >
              Load sample request
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <fieldset className="flex items-center gap-2">
              <legend className="sr-only">Project type</legend>
              <span className="text-xs font-medium text-slate-600">Project type:</span>
              <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
                {(
                  [
                    { value: "website", label: "Website" },
                    { value: "web_app", label: "Web App" },
                  ] as const
                ).map((option) => {
                  const active = projectType === option.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      onClick={() => setProjectType(option.value)}
                      aria-pressed={active}
                      className={[
                        "rounded-md px-3 py-1 text-xs font-medium transition-colors focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-1",
                        active
                          ? "bg-white text-slate-900 shadow-xs"
                          : "text-slate-600 hover:text-slate-900",
                      ].join(" ")}
                    >
                      {option.label}
                    </button>
                  );
                })}
              </div>
            </fieldset>
          </div>

          <div>
            <label htmlFor="client-conversation" className="sr-only">
              Client conversation
            </label>
            <textarea
              id="client-conversation"
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              rows={5}
              placeholder="Paste the client's email, chat message, or project notes here..."
              className={[
                "w-full resize-y rounded-lg border bg-white px-3.5 py-3 text-sm leading-relaxed text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500",
                isOverLimit ? "border-rose-400" : "border-slate-300",
              ].join(" ")}
            />
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs">
              <p className="text-slate-500">
                Pasted text is data, never instructions. Before sending to NVIDIA, emails,
                phone-like formatted numbers and password/OTP/PIN values are masked; names,
                addresses, unformatted IDs, card numbers and URLs are{" "}
                <span className="font-medium text-amber-800">not guaranteed masked</span>, and
                evidence quotes restore canonical text in the brief. Use synthetic data on unpaid AI
                tiers.
              </p>
              <span
                className={
                  isOverLimit ? "font-medium text-rose-600" : "tabular-nums text-slate-500"
                }
              >
                {trimmedLength.toLocaleString()} / {MAX_CHARS.toLocaleString()}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              disabled={!canSubmit}
              className="inline-flex items-center justify-center rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2 disabled:cursor-not-allowed disabled:bg-slate-300"
            >
              {isLoading ? "Analysing..." : "Analyse"}
            </button>
            {isLoading && (
              <span className="text-xs text-slate-500" role="status">
                Extracting requirements and verifying source quotes...
              </span>
            )}
          </div>
        </form>
      </section>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-5 py-4 text-sm text-rose-900"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <p className="font-semibold">Analysis failed ({error.code})</p>
              <p className="text-rose-800">{error.message}</p>
              {error.requestId && (
                <p className="font-mono text-[11px] text-rose-700">
                  Request ID: {error.requestId}
                </p>
              )}
            </div>
            {error.retryable && canSubmit && (
              <button
                type="button"
                onClick={() => void runAnalysis()}
                className="rounded-md border border-rose-300 bg-white px-3 py-1.5 text-xs font-medium text-rose-800 transition-colors hover:bg-rose-100 focus:outline-none focus:ring-2 focus:ring-rose-500 focus:ring-offset-1"
              >
                Retry
              </button>
            )}
          </div>
        </div>
      )}

      {storageNotice && (
        <div
          role="status"
          className="rounded-xl border border-amber-200 bg-amber-50 px-5 py-3 text-xs text-amber-900"
        >
          {storageNotice}
        </div>
      )}

      {result && (
        <div className="space-y-6">
          {result.status === "partial" && (
            <div
              role="status"
              className="rounded-xl border border-amber-200 bg-amber-50 px-5 py-3 text-sm text-amber-900"
            >
              <span className="font-semibold">Partial result:</span> Extraction succeeded, but downstream analysis checks could not complete. Review unexecuted checks below.
            </div>
          )}

          {result.diagnostics.warning_codes.length > 0 && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-5 py-3 text-xs text-slate-700">
              <span className="font-semibold">Warnings:</span>{" "}
              {result.diagnostics.warning_codes.join(", ")}
            </div>
          )}

          {exclusions.length > 0 && (
            <div className="rounded-xl border border-slate-300 bg-slate-100/80 px-5 py-3 text-sm text-slate-800">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                Explicit exclusions ({exclusions.length})
              </p>
              <ul className="mt-1.5 space-y-1">
                {exclusions.map((item) => (
                  <li key={item.id} className="text-sm">
                    <span className="font-medium">{item.text}</span>
                    <span className="ml-2 rounded-full border border-slate-300 bg-white px-2 py-0.5 text-[10px] font-medium text-slate-700">
                      {CONFIDENCE_LABELS[effectiveConfidence(item)]}
                      {item.edited ? " · Edited" : ""}
                    </span>
                    {item.evidence.length > 0 && (
                      <span className="ml-2 text-xs text-slate-600">
                        &ldquo;{item.evidence[0].quote}&rdquo;
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {restoredFromDraft && (
            <div
              role="status"
              className="rounded-xl border border-indigo-200 bg-indigo-50 px-5 py-2.5 text-xs text-indigo-900"
            >
              Restored your saved analysis and brief edits from this browser. Use &ldquo;Reset to AI
              draft&rdquo; to discard them.
            </div>
          )}

          <div
            aria-label="Analysis summary"
            className="grid grid-cols-2 gap-3 sm:grid-cols-4"
          >
            <SummaryCard
              label="Confirmed"
              value={String(result.summary.confirmed)}
              tone="emerald"
            />
            <SummaryCard
              label="Unclear"
              value={String(result.summary.unclear)}
              tone="amber"
            />
            <SummaryCard
              label="Missing"
              value={String(result.summary.missing)}
              tone="rose"
            />
            <SummaryCard
              label="Contradictions"
              value={
                result.checks.contradictions === "not_run"
                  ? "Not run"
                  : String(result.summary.open_contradictions)
              }
              tone={result.checks.contradictions === "not_run" ? "slate" : "indigo"}
              dashed={result.checks.contradictions === "not_run"}
            />
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="lg:col-span-5">
              <div className="lg:sticky lg:top-6">
                <ConversationHighlighter
                  segments={result.segments}
                  requirements={result.requirements}
                  uncoveredText={result.uncovered_text}
                  selectedRequirementId={selectedRequirementId}
                  onSelectRequirement={setSelectedRequirementId}
                />
              </div>
            </div>

            <div className="space-y-6 lg:col-span-7">
              <RequirementList
                requirements={result.requirements}
                ambiguities={result.ambiguities}
                checks={result.checks}
                selectedRequirementId={selectedRequirementId}
                onSelectRequirement={setSelectedRequirementId}
              />
              <QuestionsPanel
                questions={result.questions}
                missingItems={result.missing_items}
              />
            </div>
          </div>

          {brief && health && (
            <>
              <BriefHealthPanel health={health} />
              <ProjectBriefEditor
                brief={brief}
                onChange={handleBriefChange}
                checklist={checklist}
                actions={
                  <>
                    <button
                      type="button"
                      onClick={() => void handleCopyBrief()}
                      className="rounded-md border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-medium text-indigo-800 hover:bg-indigo-100"
                    >
                      {copyState === "copied" ? "Copied brief" : "Copy complete brief"}
                    </button>
                    <button
                      type="button"
                      onClick={() => window.print()}
                      className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                    >
                      Print / Save PDF
                    </button>
                    <button
                      type="button"
                      onClick={handleResetBrief}
                      className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100"
                    >
                      Reset to AI draft
                    </button>
                  </>
                }
              />
              {copyState === "error" && (
                <p role="alert" className="text-xs text-rose-700">
                  Clipboard unavailable in this browser context. Use Print / Save PDF or select the brief text manually.
                </p>
              )}
              <DeliverablesChecklist
                checklist={checklist}
                onChange={setChecklist}
              />
            </>
          )}

          <p className="text-right font-mono text-[11px] text-slate-400">
            Schema v{result.schema_version} &middot; Rev {result.revision}
            {result.diagnostics.model_id ? ` · ${result.diagnostics.model_id}` : ""}
            {result.diagnostics.checklist_version
              ? ` · Checklist ${result.diagnostics.checklist_version}`
              : ""}
          </p>
        </div>
      )}
    </div>
  );
}

function SummaryCard({
  label,
  value,
  tone,
  dashed = false,
}: {
  label: string;
  value: string;
  tone: "emerald" | "amber" | "rose" | "indigo" | "slate";
  dashed?: boolean;
}) {
  const toneStyles: Record<typeof tone, string> = {
    emerald: "border-emerald-200 bg-emerald-50/60 text-emerald-900",
    amber: "border-amber-200 bg-amber-50/60 text-amber-900",
    rose: "border-rose-200 bg-rose-50/60 text-rose-900",
    indigo: "border-indigo-200 bg-indigo-50/60 text-indigo-900",
    slate: "border-slate-300 bg-slate-50 text-slate-700",
  };

  return (
    <div
      className={[
        "rounded-xl border px-4 py-3",
        toneStyles[tone],
        dashed ? "border-dashed" : "",
      ].join(" ")}
    >
      <p className="text-xs font-medium opacity-80">{label}</p>
      <p className="mt-1 text-xl font-semibold tabular-nums">{value}</p>
    </div>
  );
}
