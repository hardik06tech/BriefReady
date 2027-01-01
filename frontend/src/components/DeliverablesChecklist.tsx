"use client";

import { useState } from "react";
import {
  CHECKLIST_STATUS_LABELS,
  addChecklistItem,
  checklistProgress,
  deleteChecklistItem,
  renameChecklistItem,
  toggleChecklistItem,
  type ChecklistStatus,
  type DeliverablesChecklistState,
} from "@/lib/deliverablesChecklist";

type Props = {
  checklist: DeliverablesChecklistState;
  onChange: (checklist: DeliverablesChecklistState) => void;
};

const STATUS_STYLES: Record<ChecklistStatus, string> = {
  pending: "border-slate-300 bg-slate-50 text-slate-700",
  in_progress: "border-indigo-200 bg-indigo-50 text-indigo-800",
  done: "border-emerald-200 bg-emerald-50 text-emerald-800",
};

export function DeliverablesChecklist({ checklist, onChange }: Props) {
  const [draft, setDraft] = useState("");
  const progress = checklistProgress(checklist);

  const addItem = () => {
    const trimmed = draft.trim();
    if (!trimmed) return;
    onChange(addChecklistItem(checklist, trimmed));
    setDraft("");
  };

  return (
    <section
      aria-labelledby="deliverables-checklist-heading"
      className="rounded-xl border border-slate-200 bg-white shadow-xs"
    >
      <div className="border-b border-slate-200 px-5 py-4 sm:px-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2
              id="deliverables-checklist-heading"
              className="text-base font-semibold text-slate-900"
            >
              Deliverables Checklist
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Working checklist seeded from brief deliverables. Toggle status or add custom items.
            </p>
          </div>
          <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium tabular-nums text-slate-700">
            {progress.done} / {progress.total} done
          </span>
        </div>

        <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
          <div
            className="h-full rounded-full bg-emerald-600 transition-all"
            style={{ width: `${progress.pct}%` }}
            role="progressbar"
            aria-valuenow={progress.pct}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Deliverables completed"
          />
        </div>
      </div>

      {checklist.items.length === 0 ? (
        <p className="px-5 py-6 text-xs text-slate-500">
          No deliverable entries yet. Add one below to start tracking.
        </p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {checklist.items.map((item) => (
            <li
              key={item.id}
              className="flex flex-wrap items-center gap-2 px-5 py-2.5 sm:px-6"
            >
              <button
                type="button"
                onClick={() => onChange(toggleChecklistItem(checklist, item.id))}
                aria-label={`Toggle status for ${item.label}`}
                className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${STATUS_STYLES[item.status]}`}
              >
                {CHECKLIST_STATUS_LABELS[item.status]}
              </button>
              <input
                type="text"
                aria-label={`Deliverable ${item.label}`}
                value={item.label}
                onChange={(e) =>
                  onChange(renameChecklistItem(checklist, item.id, e.target.value))
                }
                className={[
                  "min-w-0 flex-1 rounded border border-transparent bg-transparent px-1.5 py-1 text-sm focus:border-slate-300 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500",
                  item.status === "done" ? "text-slate-400 line-through" : "text-slate-900",
                ].join(" ")}
              />
              {item.source === "custom" && (
                <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-medium text-indigo-700">
                  Custom
                </span>
              )}
              {item.source === "template" && (
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600">
                  Template suggestion
                </span>
              )}
              <button
                type="button"
                onClick={() => onChange(deleteChecklistItem(checklist, item.id))}
                aria-label={`Remove ${item.label}`}
                className="rounded border border-rose-200 bg-white px-2 py-1 text-[11px] font-medium text-rose-700 hover:bg-rose-50"
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="flex flex-wrap items-center gap-2 border-t border-slate-200 bg-slate-50/70 px-5 py-3 sm:px-6">
        <label className="sr-only" htmlFor="new-checklist-item">
          New deliverable
        </label>
        <input
          id="new-checklist-item"
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              addItem();
            }
          }}
          placeholder="Add a custom deliverable..."
          className="min-w-0 flex-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
        />
        <button
          type="button"
          onClick={addItem}
          disabled={!draft.trim()}
          className="rounded-md border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-medium text-indigo-800 hover:bg-indigo-100 disabled:cursor-not-allowed disabled:opacity-40"
        >
          Add item
        </button>
      </div>
    </section>
  );
}
