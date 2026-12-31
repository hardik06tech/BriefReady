"use client";

import { useMemo } from "react";
import { buildHighlightSlices, type EvidenceRange, type SimpleRange } from "@/lib/highlight";
import type { Requirement, Segment, UncoveredText } from "@/lib/truthEngineTypes";

type Props = {
  segments: Segment[];
  requirements: Requirement[];
  uncoveredText: UncoveredText[];
  selectedRequirementId: string | null;
  onSelectRequirement: (requirementId: string) => void;
};

const ROLE_LABELS: Record<Segment["author_role"], string> = {
  client: "Client",
  provider: "Provider",
  unknown: "Unknown author",
};

export function ConversationHighlighter({
  segments,
  requirements,
  uncoveredText,
  selectedRequirementId,
  onSelectRequirement,
}: Props) {
  const rangesBySegment = useMemo(() => {
    const map = new Map<string, EvidenceRange[]>();
    for (const req of requirements) {
      if (req.superseded_by) continue;
      for (const ev of req.evidence) {
        const list = map.get(ev.segment_id) ?? [];
        list.push({
          start: ev.start,
          end: ev.end,
          requirementId: req.id,
          status: req.status,
        });
        map.set(ev.segment_id, list);
      }
    }
    return map;
  }, [requirements]);

  const uncoveredBySegment = useMemo(() => {
    const map = new Map<string, SimpleRange[]>();
    for (const item of uncoveredText) {
      const list = map.get(item.segment_id) ?? [];
      list.push({ start: item.start, end: item.end });
      map.set(item.segment_id, list);
    }
    return map;
  }, [uncoveredText]);

  const handleHighlightClick = (requirementIds: string[]) => {
    if (requirementIds.length === 0) return;
    if (requirementIds.length === 1 || !selectedRequirementId) {
      onSelectRequirement(requirementIds[0]);
      return;
    }
    const idx = requirementIds.indexOf(selectedRequirementId);
    const nextIdx = idx === -1 ? 0 : (idx + 1) % requirementIds.length;
    onSelectRequirement(requirementIds[nextIdx]);
  };

  return (
    <section
      aria-labelledby="source-conversation-heading"
      className="rounded-xl border border-slate-200 bg-white shadow-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3.5">
        <div>
          <h2
            id="source-conversation-heading"
            className="text-sm font-semibold text-slate-900"
          >
            Source Conversation
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Click any highlighted quote to inspect its linked requirement.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-xs border border-emerald-300 bg-emerald-100" aria-hidden="true" />
            Confirmed
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-xs border border-amber-300 bg-amber-100" aria-hidden="true" />
            Unclear
          </span>
          {uncoveredText.length > 0 && (
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-xs border-b-2 border-dashed border-slate-400 bg-slate-100" aria-hidden="true" />
              Not captured
            </span>
          )}
        </div>
      </div>

      <div className="divide-y divide-slate-100">
        {segments.length === 0 ? (
          <p className="px-5 py-8 text-sm text-slate-500">
            No conversation segments returned.
          </p>
        ) : (
          segments.map((segment) => {
            const slices = buildHighlightSlices(
              segment.text,
              rangesBySegment.get(segment.segment_id) ?? [],
              uncoveredBySegment.get(segment.segment_id) ?? []
            );

            return (
              <div key={segment.segment_id} className="px-5 py-4">
                <div className="mb-2 flex items-center gap-2">
                  <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-medium text-slate-600">
                    {segment.segment_id}
                  </span>
                  <span className="text-xs font-medium text-slate-700">
                    {segment.author_label || ROLE_LABELS[segment.author_role]}
                  </span>
                  {segment.author_label && (
                    <span className="text-[11px] text-slate-400">
                      ({ROLE_LABELS[segment.author_role]})
                    </span>
                  )}
                </div>

                <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-800">
                  {slices.map((slice) => {
                    if (slice.requirementIds.length === 0) {
                      if (slice.isUncovered) {
                        return (
                          <span
                            key={`${segment.segment_id}-${slice.start}-${slice.end}`}
                            title="Not captured as a requirement — please review manually."
                            className="rounded-xs border-b border-dashed border-slate-400 bg-slate-50/80"
                          >
                            {slice.text}
                          </span>
                        );
                      }
                      return (
                        <span key={`${segment.segment_id}-${slice.start}-${slice.end}`}>
                          {slice.text}
                        </span>
                      );
                    }

                    const isSelected =
                      selectedRequirementId !== null &&
                      slice.requirementIds.includes(selectedRequirementId);
                    const isOverlapping = slice.requirementIds.length > 1;
                    const label = slice.requirementIds.join(", ");

                    let colorClasses =
                      "bg-emerald-100/90 text-emerald-950 border-emerald-300 hover:bg-emerald-200/80";
                    if (slice.hasUnclear) {
                      colorClasses =
                        "bg-amber-100/90 text-amber-950 border-amber-300 hover:bg-amber-200/80";
                    }

                    return (
                      <button
                        key={`${segment.segment_id}-${slice.start}-${slice.end}`}
                        type="button"
                        onClick={() => handleHighlightClick(slice.requirementIds)}
                        title={
                          isOverlapping
                            ? `Linked requirements: ${label} (click to cycle)`
                            : `Linked requirement: ${label}`
                        }
                        aria-label={`Evidence for ${label}: ${slice.text}`}
                        aria-pressed={isSelected}
                        data-segment-id={segment.segment_id}
                        data-req-ids={label}
                        className={[
                          "inline rounded-xs border-b-2 px-0.5 text-left transition-colors focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-1",
                          colorClasses,
                          isSelected ? "ring-2 ring-indigo-500 ring-offset-1" : "",
                          isOverlapping ? "border-dotted" : "",
                        ].join(" ")}
                      >
                        {slice.text}
                      </button>
                    );
                  })}
                </p>
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}
