"use client";

import type { MissingItem, Question } from "@/lib/truthEngineTypes";

type Props = {
  questions: Question[];
  missingItems: MissingItem[];
};

const ANSWER_TYPE_LABELS: Record<Question["answer_type"], string> = {
  single_choice: "Single choice",
  multi_choice: "Multiple choice",
  free_text: "Free text",
};

export function QuestionsPanel({ questions, missingItems }: Props) {
  const quoteBlockers = missingItems.filter((m) => m.blocks === "quote" && !m.deferred);
  const buildBlockers = missingItems.filter((m) => m.blocks === "build" && !m.deferred);

  return (
    <section
      aria-labelledby="questions-heading"
      className="rounded-xl border border-slate-200 bg-white shadow-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3.5">
        <div>
          <h2 id="questions-heading" className="text-sm font-semibold text-slate-900">
            Clarification Questions
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Read-only preview generated from missing checklist items (interactive replies arrive in P2).
          </p>
        </div>
        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
          {questions.length} shown
        </span>
      </div>

      <div className="divide-y divide-slate-100">
        {questions.length === 0 ? (
          <p className="px-5 py-6 text-sm text-slate-500">
            No clarification questions returned.
          </p>
        ) : (
          questions.map((q, index) => (
            <div key={q.id} className="px-5 py-4">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-mono text-[11px] font-medium text-slate-500">
                  {index + 1}. {q.id}
                </span>
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                  {ANSWER_TYPE_LABELS[q.answer_type]}
                </span>
                <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-medium capitalize text-indigo-700">
                  {q.target_type}
                </span>
              </div>

              <p className="mt-1.5 text-sm font-medium text-slate-900">{q.text}</p>
              <p className="mt-1 text-xs text-slate-500">{q.why}</p>

              {q.options.length > 0 && (
                <ul className="mt-2.5 flex flex-wrap gap-1.5" aria-label="Suggested options">
                  {q.options.map((opt) => (
                    <li
                      key={opt.id}
                      className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-slate-700"
                    >
                      {opt.label}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))
        )}
      </div>

      {missingItems.length > 0 && (
        <div className="border-t border-slate-200 bg-slate-50/70 px-5 py-4">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-600">
            Missing Information Checklist ({missingItems.length})
          </h3>
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {quoteBlockers.map((item) => (
              <span
                key={item.id}
                className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2 py-1 text-xs text-rose-800"
              >
                <span className="font-medium">{item.label}</span>
                <span className="text-[10px] text-rose-600">blocks quote</span>
              </span>
            ))}
            {buildBlockers.map((item) => (
              <span
                key={item.id}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700"
              >
                <span className="font-medium">{item.label}</span>
                <span className="text-[10px] text-slate-500">blocks build</span>
              </span>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
