import type { RequirementStatus } from "./truthEngineTypes";

export type EvidenceRange = {
  start: number;
  end: number;
  requirementId: string;
  status: RequirementStatus;
};

export type HighlightSlice = {
  text: string;
  start: number;
  end: number;
  requirementIds: string[];
  hasUnclear: boolean;
  isUncovered: boolean;
};

export type SimpleRange = {
  start: number;
  end: number;
};

/**
 * Splits text using Unicode code points (Array.from) so backend offsets
 * stay exact even when emojis or Devanagari characters precede a quote.
 * Safely clamps out-of-bounds offsets and splits overlapping ranges into
 * non-overlapping slices preserving every associated requirement ID.
 */
export function buildHighlightSlices(
  text: string,
  evidenceRanges: EvidenceRange[],
  uncoveredRanges: SimpleRange[] = []
): HighlightSlice[] {
  const codePoints = Array.from(text);
  const length = codePoints.length;
  if (length === 0) return [];

  const validEvidence = evidenceRanges
    .map((r) => ({
      ...r,
      start: Math.max(0, Math.min(length, Math.trunc(r.start))),
      end: Math.max(0, Math.min(length, Math.trunc(r.end))),
    }))
    .filter((r) => Number.isFinite(r.start) && Number.isFinite(r.end) && r.end > r.start);

  const validUncovered = uncoveredRanges
    .map((r) => ({
      start: Math.max(0, Math.min(length, Math.trunc(r.start))),
      end: Math.max(0, Math.min(length, Math.trunc(r.end))),
    }))
    .filter((r) => Number.isFinite(r.start) && Number.isFinite(r.end) && r.end > r.start);

  const boundaries = new Set<number>([0, length]);
  for (const r of validEvidence) {
    boundaries.add(r.start);
    boundaries.add(r.end);
  }
  for (const r of validUncovered) {
    boundaries.add(r.start);
    boundaries.add(r.end);
  }

  const sortedPoints = Array.from(boundaries).sort((a, b) => a - b);
  const slices: HighlightSlice[] = [];

  for (let i = 0; i < sortedPoints.length - 1; i += 1) {
    const start = sortedPoints[i];
    const end = sortedPoints[i + 1];
    if (end <= start) continue;

    const matchingEvidence = validEvidence.filter((r) => r.start <= start && r.end >= end);
    const requirementIds: string[] = [];
    let hasUnclear = false;

    for (const ev of matchingEvidence) {
      if (!requirementIds.includes(ev.requirementId)) {
        requirementIds.push(ev.requirementId);
      }
      if (ev.status === "unclear") {
        hasUnclear = true;
      }
    }

    const isUncovered =
      requirementIds.length === 0 &&
      validUncovered.some((r) => r.start <= start && r.end >= end);

    slices.push({
      text: codePoints.slice(start, end).join(""),
      start,
      end,
      requirementIds,
      hasUnclear,
      isUncovered,
    });
  }

  return slices;
}
