"use client";

import { useEffect, useMemo, useRef } from "react";
import type { Ambiguity, Checks, Requirement } from "@/lib/truthEngineTypes";

type Props = {
  requirements: Requirement[];
  ambiguities: Ambiguity[];
  checks: Checks;
  selectedRequirementId: string | null;
  onSelectRequirement: (requirementId: string) => void;
};

export function RequirementList({
  requirements,
  ambiguities,
  checks,
  selectedRequirementId,
  onSelectRequirement,
}: Props) {
  const cardRefs = useRef<Map<string, HTMLButtonElement>>(new Map());

  const ambiguitiesByReq = useMemo(() => {
    const map = new Map<string, Ambiguity[]>();
    for (const amb of ambiguities) {
      const list = map.get(amb.requirement_id) ?? [];
      list.push(amb);
      map.set(amb.requirement_id, list);
    }
    return map;
  }, [ambiguities]);

  useEffect(() => {
    if (!selectedRequirementId) return;
    const el = cardRefs.current.get(selectedRequirementId);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [selectedRequirementId]);

  const activeRequirements = requirements.filter((r) => !r.superseded_by);

  return (
    <section
      aria-labelledby="requirements-heading"
      className="rounded-xl border border-slate-200 bg-white shadow-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3.5">
        <div>
          <h2 id="requirements-heading" className="text-sm font-semibold text-slate-900">
            Extracted Requirements
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Select a requirement to highlight its exact source quote.
          </p>
        </div>
        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
          {activeRequirements.length} {activeRequirements.length === 1 ? "item" : "items"}
        </span>
      </div>

      {(checks.ambiguities === "not_run" || checks.contradictions === "not_run") && (
        <div className="border-b border-dashed border-slate-200 bg-slate-50 px-5 py-2.5 text-xs text-slate-600">
          <span className="font-medium text-slate-700">Checks status:</span>{" "}
          {checks.ambiguities === "not_run" && (
            <span className="mr-2 inline-flex items-center rounded border border-dashed border-slate-300 bg-white px-1.5 py-0.5 text-[11px] font-medium text-slate-700">
              Model ambiguities: Not run
            </span>
          )}
          {checks.contradictions === "not_run" && (
            <span className="inline-flex items-center rounded border border-dashed border-slate-300 bg-white px-1.5 py-0.5 text-[11px] font-medium text-slate-700">
              Contradictions: Not run
            </span>
          )}
          <span className="mt-1 block text-[11px] text-slate-500">
            Rule-based checks (vague terms, unknown author, proposals) still ran. Unexecuted checks do not mean zero issues exist.
          </span>
        </div>
      )}

      <div className="divide-y divide-slate-100">
        {activeRequirements.length === 0 ? (
          <div className="px-5 py-8 text-sm text-slate-500">
            No explicit client requirements were extracted from this text.
          </div>
        ) : (
          activeRequirements.map((req) => {
            const isSelected = selectedRequirementId === req.id;
            const reqAmbiguities = (ambiguitiesByReq.get(req.id) ?? []).filter(
              (a) => a.state === "open"
            );
            const isUnclear = req.status === "unclear";

            return (
              <div key={req.id} className="p-3 sm:p-4">
                <button
                  ref={(node) => {
                    if (node) {
                      cardRefs.current.set(req.id, node);
                    } else {
                      cardRefs.current.delete(req.id);
                    }
                  }}
                  type="button"
                  onClick={() => onSelectRequirement(req.id)}
                  aria-pressed={isSelected}
                  className={[
                    "w-full rounded-lg border p-3.5 text-left transition-colors focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-1",
                    isSelected
                      ? "border-indigo-400 bg-indigo-50/40"
                      : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/70",
                  ].join(" ")}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-xs font-medium text-slate-500">
                        {req.id}
                      </span>
                      <span
                        className={[
                          "inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium",
                          isUnclear
                            ? "border-amber-200 bg-amber-50 text-amber-800"
                            : "border-emerald-200 bg-emerald-50 text-emerald-700",
                        ].join(" ")}
                      >
                        {isUnclear ? "Unclear" : "Confirmed"}
                      </span>
                      <span className="inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium capitalize text-slate-600">
                        {req.category}
                      </span>
                      {req.polarity === "exclude" && (
                        <span className="inline-flex items-center rounded-full border border-slate-300 bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                          Excluded
                        </span>
                      )}
                    </div>
                  </div>

                  <p className="mt-2 text-sm font-medium text-slate-900">
                    {req.statement}
                  </p>

                  {req.evidence.length > 0 && (
                    <div className="mt-2.5 space-y-1">
                      {req.evidence.map((ev, idx) => (
                        <blockquote
                          key={`${req.id}-ev-${idx}`}
                          className="border-l-2 border-slate-300 pl-2.5 text-xs text-slate-600"
                        >
                          <span className="font-mono text-[10px] text-slate-400">
                            {ev.segment_id}
                          </span>{" "}
                          &ldquo;{ev.quote}&rdquo;
                        </blockquote>
                      ))}
                    </div>
                  )}

                  {reqAmbiguities.length > 0 && (
                    <ul className="mt-3 space-y-1.5 rounded-md border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs text-amber-900">
                      {reqAmbiguities.map((amb) => (
                        <li key={amb.id} className="leading-snug">
                          <span className="font-semibold">
                            {amb.term ? `Ambiguous term "${amb.term}": ` : "Needs clarification: "}
                          </span>
                          {amb.explanation}
                          <span className="ml-1.5 text-[10px] text-amber-700">
                            ({amb.detected_by})
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </button>
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}
