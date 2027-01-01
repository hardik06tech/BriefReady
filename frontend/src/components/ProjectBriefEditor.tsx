"use client";

import { useState } from "react";
import {
  CHECKLIST_STATUS_LABELS,
  type DeliverablesChecklistState,
} from "@/lib/deliverablesChecklist";
import {
  CONFIDENCE_LABELS,
  SECTION_TITLES,
  addBriefItem,
  deleteBriefItem,
  effectiveConfidence,
  moveBriefItem,
  renameBrief,
  reorderBriefItem,
  updateBriefItem,
  type BriefConfidence,
  type BriefItem,
  type BriefSectionId,
  type ProjectBrief,
} from "@/lib/projectBrief";

type Props = {
  brief: ProjectBrief;
  onChange: (brief: ProjectBrief) => void;
  checklist?: DeliverablesChecklistState;
  actions?: React.ReactNode;
};

const CONFIDENCE_STYLES: Record<BriefConfidence, string> = {
  confirmed: "border-emerald-200 bg-emerald-50 text-emerald-800",
  unclear: "border-amber-200 bg-amber-50 text-amber-900",
  unconfirmed: "border-slate-300 bg-slate-100 text-slate-700",
};

const SOURCE_LABELS: Record<BriefItem["source"], string> = {
  client_evidence: "Client statement",
  checklist_gap: "Missing decision",
  ai_question: "Clarification needed",
  freelancer: "Freelancer draft",
  system_notice: "Review notice",
};

const PRINT_CONFIDENCE_LABELS: Record<BriefConfidence, string> = {
  confirmed: "CONFIRMED",
  unclear: "UNCLEAR",
  unconfirmed: "UNCONFIRMED",
};

const PROJECT_TYPE_PRINT_LABELS: Record<ProjectBrief["projectType"], string> = {
  website: "Website",
  web_app: "Web application",
};

export function ProjectBriefEditor({ brief, onChange, checklist, actions }: Props) {
  const [drafts, setDrafts] = useState<Partial<Record<BriefSectionId, string>>>({});

  const addItem = (sectionId: BriefSectionId) => {
    const draft = (drafts[sectionId] ?? "").trim();
    if (!draft) return;
    onChange(addBriefItem(brief, sectionId, draft));
    setDrafts((prev) => ({ ...prev, [sectionId]: "" }));
  };

  return (
    <section
      aria-labelledby="project-brief-heading"
      className="rounded-xl border border-slate-200 bg-white shadow-xs"
    >
      <div className="border-b border-slate-200 px-5 py-4 sm:px-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h2
              id="project-brief-heading"
              className="text-base font-semibold text-slate-900"
            >
              Editable Project Brief
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Derived from source quotes. Edit, add, delete or reorder any entry; only client-backed statements are shown as confirmed.
            </p>
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>

        <div className="mt-4">
          <label htmlFor="brief-title" className="block text-xs font-medium text-slate-600">
            Brief title
          </label>
          <input
            id="brief-title"
            type="text"
            value={brief.title}
            onChange={(e) => onChange(renameBrief(brief, e.target.value))}
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px]">
          {(["confirmed", "unclear", "unconfirmed"] as const).map((level) => (
            <span
              key={level}
              className={`inline-flex items-center rounded-full border px-2 py-0.5 font-medium ${CONFIDENCE_STYLES[level]}`}
            >
              {CONFIDENCE_LABELS[level]}
            </span>
          ))}
          <span className="text-slate-500">
            Unconfirmed items are not client commitments. Evidence quotes restore original text; avoid real personal or payment data.
          </span>
        </div>
      </div>

      <div className="divide-y divide-slate-200">
        {brief.sections.map((section, sectionIndex) => (
          <div
            key={section.id}
            data-brief-section={section.id}
            className="px-5 py-5 sm:px-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900">
                <span className="mr-2 font-mono text-xs font-normal text-slate-400">
                  {String(sectionIndex + 1).padStart(2, "0")}
                </span>
                {section.title}
              </h3>
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-600">
                {section.items.length} {section.items.length === 1 ? "entry" : "entries"}
              </span>
            </div>

            {section.items.length === 0 ? (
              <p className="mt-3 text-xs italic text-slate-500">No entries yet.</p>
            ) : (
              <ul className="mt-3 space-y-2.5">
                {section.items.map((item, itemIndex) => {
                  const confidence = effectiveConfidence(item);
                  return (
                    <li
                      key={item.id}
                      className="rounded-lg border border-slate-200 bg-slate-50/50 p-3"
                    >
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${CONFIDENCE_STYLES[confidence]}`}
                        >
                          {CONFIDENCE_LABELS[confidence]}
                        </span>
                        <span className="rounded-full bg-white px-2 py-0.5 text-[11px] text-slate-600 border border-slate-200">
                          {SOURCE_LABELS[item.source]}
                        </span>
                        {item.edited && (
                          <span className="rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[11px] font-medium text-indigo-800">
                            Edited &mdash; reconfirm
                          </span>
                        )}
                        {item.requirementId && (
                          <span className="font-mono text-[10px] text-slate-400">
                            {item.requirementId}
                          </span>
                        )}
                      </div>

                      <textarea
                        aria-label={`${section.title} entry ${itemIndex + 1}`}
                        value={item.text}
                        onChange={(e) =>
                          onChange(updateBriefItem(brief, section.id, item.id, e.target.value))
                        }
                        rows={Math.min(5, Math.max(2, Math.ceil(item.text.length / 90)))}
                        className="mt-2 w-full resize-y rounded-md border border-slate-200 bg-white px-2.5 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />

                      {item.evidence.length > 0 && (
                        <div className="mt-2 space-y-1">
                          {item.evidence.map((ev, evIndex) => (
                            <p
                              key={`${item.id}-ev-${evIndex}`}
                              className="border-l-2 border-slate-300 pl-2 text-[11px] text-slate-600"
                            >
                              <span className="font-mono text-slate-400">{ev.segmentId}</span>{" "}
                              &ldquo;{ev.quote}&rdquo;
                            </p>
                          ))}
                        </div>
                      )}

                      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            onChange(reorderBriefItem(brief, section.id, item.id, -1))
                          }
                          disabled={itemIndex === 0}
                          aria-label={`Move ${item.id} up`}
                          className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          Up
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onChange(reorderBriefItem(brief, section.id, item.id, 1))
                          }
                          disabled={itemIndex === section.items.length - 1}
                          aria-label={`Move ${item.id} down`}
                          className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          Down
                        </button>
                        <label className="sr-only" htmlFor={`move-${item.id}`}>
                          Move {item.id} to section
                        </label>
                        <select
                          id={`move-${item.id}`}
                          value={section.id}
                          onChange={(e) =>
                            onChange(
                              moveBriefItem(
                                brief,
                                section.id,
                                item.id,
                                e.target.value as BriefSectionId
                              )
                            )
                          }
                          className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        >
                          {brief.sections.map((target) => (
                            <option key={target.id} value={target.id}>
                              Move to: {SECTION_TITLES[target.id]}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => onChange(deleteBriefItem(brief, section.id, item.id))}
                          aria-label={`Delete ${item.id}`}
                          className="ml-auto rounded border border-rose-200 bg-white px-2 py-1 text-[11px] font-medium text-rose-700 hover:bg-rose-50"
                        >
                          Delete
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}

            <div className="mt-3 flex flex-wrap items-center gap-2">
              <label className="sr-only" htmlFor={`add-${section.id}`}>
                New entry for {section.title}
              </label>
              <input
                id={`add-${section.id}`}
                type="text"
                value={drafts[section.id] ?? ""}
                onChange={(e) =>
                  setDrafts((prev) => ({ ...prev, [section.id]: e.target.value }))
                }
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addItem(section.id);
                  }
                }}
                placeholder={`Add a ${section.title.toLowerCase()} entry...`}
                className="min-w-0 flex-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
              <button
                type="button"
                onClick={() => addItem(section.id)}
                disabled={!(drafts[section.id] ?? "").trim()}
                className="rounded-md border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-medium text-indigo-800 hover:bg-indigo-100 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Add entry
              </button>
            </div>
          </div>
        ))}
      </div>

      <div data-print-only className="print-only-document hidden">
        <header className="print-header">
          <p className="print-kicker">BRIEFREADY &middot; PROJECT BRIEF</p>
          <h1>{brief.title.trim() || "Untitled project"}</h1>
          <p className="print-meta">
            Project type: {PROJECT_TYPE_PRINT_LABELS[brief.projectType]} &middot; Source analysis:{" "}
            {brief.analysisId}
          </p>
          <p className="print-key">
            Evidence key: CONFIRMED = explicit client statement with verified source quote;
            UNCLEAR = stated but vague or conflicting; UNCONFIRMED = missing decision, question or
            freelancer draft, not a client commitment.
          </p>
        </header>

        {brief.sections.map((section, sectionIndex) => (
          <section key={section.id} className="print-section">
            <h2>
              {String(sectionIndex + 1).padStart(2, "0")}. {section.title}
            </h2>
            {section.items.length === 0 ? (
              <p className="print-empty">No entries.</p>
            ) : (
              <ul>
                {section.items.map((item) => {
                  const confidence = effectiveConfidence(item);
                  return (
                    <li key={item.id}>
                      <span className={`print-badge print-badge--${confidence}`}>
                        {PRINT_CONFIDENCE_LABELS[confidence]}
                      </span>
                      <span className="print-item-text">{item.text}</span>
                      {item.edited && (
                        <span className="print-edited"> [Edited &mdash; reconfirm with client]</span>
                      )}
                      {item.evidence.length > 0 && (
                        <span className="print-evidence">
                          {item.evidence.map((ev, idx) => (
                            <span key={`${item.id}-pev-${idx}`} className="block">
                              Evidence ({ev.segmentId}): &ldquo;{ev.quote}&rdquo;
                            </span>
                          ))}
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        ))}

        {checklist && checklist.items.length > 0 && (
          <section className="print-section">
            <h2>Deliverables checklist</h2>
            <ul>
              {checklist.items.map((item) => (
                <li key={item.id}>
                  <span className="print-badge print-badge--status">
                    {CHECKLIST_STATUS_LABELS[item.status].toUpperCase()}
                  </span>
                  <span className="print-item-text">{item.label}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        <footer className="print-footer">
          AI proposes; people decide. Unconfirmed items are not client commitments until explicitly
          agreed.
        </footer>
      </div>
    </section>
  );
}
