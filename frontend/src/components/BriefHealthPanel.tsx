"use client";

import type { BriefHealth, RiskLevel } from "@/lib/briefHealth";

type Props = {
  health: BriefHealth;
};

const RISK_STYLES: Record<RiskLevel, string> = {
  high: "border-rose-200 bg-rose-50 text-rose-900",
  medium: "border-amber-200 bg-amber-50 text-amber-900",
  low: "border-slate-200 bg-slate-50 text-slate-700",
  info: "border-indigo-200 bg-indigo-50 text-indigo-900",
};

const RISK_LABELS: Record<RiskLevel, string> = {
  high: "High risk",
  medium: "Needs review",
  low: "Low risk",
  info: "Info",
};

export function BriefHealthPanel({ health }: Props) {
  return (
    <section
      aria-labelledby="brief-health-heading"
      className="rounded-xl border border-slate-200 bg-white shadow-xs"
    >
      <div className="border-b border-slate-200 px-5 py-4 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2
              id="brief-health-heading"
              className="text-base font-semibold text-slate-900"
            >
              Brief Completeness &amp; Project Risks
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Deterministic indicators based on client evidence, missing decisions and check status.
            </p>
          </div>
          <div className="text-right">
            <span className="text-2xl font-semibold tabular-nums text-slate-900">
              {health.completenessPct}%
            </span>
            <p className="text-[11px] text-slate-500">
              {health.filledCoreSections} / {health.coreSectionCount} core sections with confirmed client statements
            </p>
          </div>
        </div>

        <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
          <div
            className="h-full rounded-full bg-indigo-600 transition-all"
            style={{ width: `${health.completenessPct}%` }}
            role="progressbar"
            aria-valuenow={health.completenessPct}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Brief completeness"
          />
        </div>

        <div className="mt-3 flex flex-wrap gap-2 text-[11px] text-slate-600">
          <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-medium text-emerald-800">
            {health.confirmedCount} confirmed
          </span>
          <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 font-medium text-amber-900">
            {health.unclearCount} unclear
          </span>
          <span className="rounded-full border border-slate-300 bg-slate-100 px-2 py-0.5 font-medium text-slate-700">
            {health.unconfirmedCount} unconfirmed
          </span>
        </div>
      </div>

      <div className="px-5 py-4 sm:px-6">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-600">
          Risk indicators ({health.risks.length})
        </h3>
        {health.risks.length === 0 ? (
          <p className="mt-2 text-xs text-emerald-800">
            No deterministic risks flagged. Still confirm scope with the client before approval.
          </p>
        ) : (
          <ul className="mt-2.5 space-y-2">
            {health.risks.map((risk) => (
              <li
                key={risk.id}
                className={`rounded-lg border px-3 py-2 text-xs ${RISK_STYLES[risk.level]}`}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full border border-current/20 bg-white/70 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide">
                    {RISK_LABELS[risk.level]}
                  </span>
                  <span className="font-semibold">{risk.label}</span>
                </div>
                <p className="mt-1 opacity-90">{risk.detail}</p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
