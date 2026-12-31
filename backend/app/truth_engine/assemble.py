from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Any

from .preprocess import PreparedSegment
from .resources import load_vague_terms
from .schemas_model import ExtractResponse
from .schemas_public import (
    Ambiguity,
    AmbiguityKind,
    AmbiguityState,
    AnalysisResult,
    AnalysisStatus,
    AuthorRole,
    Category,
    Checks,
    CheckState,
    Diagnostics,
    MissingItem,
    Polarity,
    ProjectType,
    ProviderStatement,
    Question,
    QuestionOption,
    QuestionTarget,
    AnswerType,
    Requirement,
    RequirementStatus,
    Summary,
    UncoveredText,
)
from .verify import locate_quote, statement_grounded


@dataclass
class BuildState:
    requirements: list[Requirement] = field(default_factory=list)
    provider_statements: list[ProviderStatement] = field(default_factory=list)
    ambiguities: list[Ambiguity] = field(default_factory=list)
    missing_items: list[MissingItem] = field(default_factory=list)
    questions: list[Question] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)
    rejected_item_counts: dict[str, int] = field(default_factory=dict)
    uncovered_text: list[UncoveredText] = field(default_factory=list)

    def reject(self, reason: str) -> None:
        self.rejected_item_counts[reason] = self.rejected_item_counts.get(reason, 0) + 1
        if "ITEMS_REJECTED" not in self.warnings:
            self.warnings.append("ITEMS_REJECTED")


def _load_vague_patterns() -> list[re.Pattern[str]]:
    terms = load_vague_terms().get("terms", [])
    pats = []
    for term in terms:
        t = term.strip()
        if not t:
            continue
        pats.append(re.compile(rf"(?<!\w){re.escape(t)}(?!\w)", re.IGNORECASE))
    return pats


VAGUE_PATTERNS = _load_vague_patterns()


def _has_vague_term(text: str) -> str | None:
    for pat in VAGUE_PATTERNS:
        m = pat.search(text)
        if m:
            return m.group(0)
    return None


def _slot_map(checklist: dict[str, Any]) -> dict[str, dict[str, Any]]:
    return {s["slot_id"]: s for s in checklist.get("slots", [])}


def _safe_category(raw: str) -> Category:
    try:
        return Category(raw)
    except Exception:
        return Category.OTHER


def build_result(
    *,
    analysis_id: str,
    project_type: ProjectType,
    prepared_segments: list[PreparedSegment],
    extraction: ExtractResponse,
    checklist: dict[str, Any],
    model_id: str | None,
    prompt_version: str,
    call_count: int,
) -> AnalysisResult:
    state = BuildState()
    segments = [p.segment for p in prepared_segments]
    seg_by_id = {p.segment.segment_id: p for p in prepared_segments}
    checklist_slots = _slot_map(checklist)
    used_ranges: dict[tuple[str, str], list[tuple[int, int]]] = {}

    req_index = 1
    prv_index = 1
    amb_index = 1

    for item in extraction.items:
        prepared = seg_by_id.get(item.segment_id)
        if prepared is None:
            state.reject("unknown_segment")
            continue
        if item.speech_act == "chatter":
            continue

        # author/speech handling
        role = prepared.segment.author_role
        if role == AuthorRole.PROVIDER or item.speech_act == "proposal":
            # Provider statements are kept separately; no Requirement.
            qr = locate_quote(
                prepared.segment,
                item.quote,
                used_ranges=used_ranges.setdefault((item.segment_id, "prov"), []),
                masked_text=prepared.masked_text,
                masked_to_canonical=prepared.masked_to_canonical,
                masked_to_canonical_end=prepared.masked_to_canonical_end,
            )
            if not qr.ok or qr.evidence is None:
                state.reject(qr.reason or "quote_not_found")
                continue
            evidence = qr.evidence
            statement = item.statement.strip() or evidence.quote
            if not statement_grounded(statement, evidence.quote):
                statement = evidence.quote
                if "STATEMENT_REPLACED" not in state.warnings:
                    state.warnings.append("STATEMENT_REPLACED")
            state.provider_statements.append(
                ProviderStatement(id=f"PRV-{prv_index:03d}", statement=statement[:300], evidence=[evidence])
            )
            prv_index += 1
            continue

        # Client/unknown request/constraint/acceptance/question
        key = (item.segment_id, "req")
        qr = locate_quote(
            prepared.segment,
            item.quote,
            used_ranges=used_ranges.setdefault(key, []),
            masked_text=prepared.masked_text,
            masked_to_canonical=prepared.masked_to_canonical,
            masked_to_canonical_end=prepared.masked_to_canonical_end,
        )
        if not qr.ok or qr.evidence is None:
            state.reject(qr.reason or "quote_not_found")
            continue
        evidence = qr.evidence
        statement = item.statement.strip() or evidence.quote
        if not statement_grounded(statement, evidence.quote):
            statement = evidence.quote
            if "STATEMENT_REPLACED" not in state.warnings:
                state.warnings.append("STATEMENT_REPLACED")

        # filter slot ids to known checklist
        slot_ids = [s for s in item.slot_ids if s in checklist_slots]
        if len(slot_ids) != len(item.slot_ids):
            if "UNKNOWN_SLOT_ID_DROPPED" not in state.warnings:
                state.warnings.append("UNKNOWN_SLOT_ID_DROPPED")

        req_id = f"REQ-{req_index:03d}"
        req_index += 1
        req_ambiguities: list[str] = []

        if role == AuthorRole.UNKNOWN:
            amb_id = f"AMB-{amb_index:03d}"
            amb_index += 1
            state.ambiguities.append(
                Ambiguity(
                    id=amb_id,
                    requirement_id=req_id,
                    kind=AmbiguityKind.UNKNOWN_AUTHOR,
                    term=None,
                    explanation="The author of this statement is unknown.",
                    detected_by="rule",
                    state=AmbiguityState.OPEN,
                )
            )
            req_ambiguities.append(amb_id)

        if item.speech_act == "acceptance":
            amb_id = f"AMB-{amb_index:03d}"
            amb_index += 1
            state.ambiguities.append(
                Ambiguity(
                    id=amb_id,
                    requirement_id=req_id,
                    kind=AmbiguityKind.ACCEPTED_PROPOSAL,
                    term=None,
                    explanation="Client accepted a proposal; confirmation is still needed.",
                    detected_by="rule",
                    state=AmbiguityState.OPEN,
                )
            )
            req_ambiguities.append(amb_id)

        if item.speech_act == "question":
            amb_id = f"AMB-{amb_index:03d}"
            amb_index += 1
            state.ambiguities.append(
                Ambiguity(
                    id=amb_id,
                    requirement_id=req_id,
                    kind=AmbiguityKind.MULTIPLE_READINGS,
                    term=None,
                    explanation="Client asked a question; it is not a confirmed requirement.",
                    detected_by="rule",
                    state=AmbiguityState.OPEN,
                )
            )
            req_ambiguities.append(amb_id)

        vague = _has_vague_term(evidence.quote)
        if vague:
            amb_id = f"AMB-{amb_index:03d}"
            amb_index += 1
            state.ambiguities.append(
                Ambiguity(
                    id=amb_id,
                    requirement_id=req_id,
                    kind=AmbiguityKind.VAGUE_TERM,
                    term=vague,
                    explanation=f'The term "{vague}" is vague and needs clarification.',
                    detected_by="rule",
                    state=AmbiguityState.OPEN,
                )
            )
            req_ambiguities.append(amb_id)

        status = RequirementStatus.UNCLEAR if req_ambiguities else RequirementStatus.CONFIRMED
        state.requirements.append(
            Requirement(
                id=req_id,
                statement=statement[:300],
                category=_safe_category(item.category),
                polarity=Polarity(item.polarity),
                status=status,
                evidence=[evidence],
                slot_ids=slot_ids,
                ambiguity_ids=req_ambiguities,
                contradiction_ids=[],
                superseded_by=None,
            )
        )

    # Missing items from checklist coverage (code-owned)
    covered: set[str] = set()
    for req in state.requirements:
        if req.superseded_by:
            continue
        for slot_id in req.slot_ids:
            covered.add(slot_id)

    # handle depends_on
    slot_by_id = checklist_slots
    def is_applicable(slot: dict[str, Any]) -> bool:
        dep = slot.get("depends_on")
        if not dep:
            return True
        dep_id = dep.get("slot_id")
        dep_polarity = dep.get("polarity")
        for req in state.requirements:
            if dep_id in req.slot_ids and req.polarity.value == dep_polarity and not req.superseded_by:
                return True
        return False

    for slot in checklist.get("slots", []):
        slot_id = slot["slot_id"]
        if slot_id in covered:
            continue
        if not is_applicable(slot):
            continue
        state.missing_items.append(
            MissingItem(
                id=f"MIS-{slot_id}",
                slot_id=slot_id,
                label=slot.get("label", slot_id),
                blocks=slot.get("blocks", "quote"),
                deferred=False,
            )
        )

    # Questions: deterministic ranking of missing slots only in P0
    missing_rank = {"quote": 2, "build": 4}
    ranked_missing = sorted(
        state.missing_items,
        key=lambda m: (missing_rank.get(m.blocks, 9), checklist_slots.get(m.slot_id, {}).get("order", 999), m.id),
    )
    for idx, miss in enumerate(ranked_missing[:], start=1):
        slot = checklist_slots.get(miss.slot_id, {})
        options = [
            QuestionOption(id=o["id"], label=o["label"], statement=o.get("statement"), polarity=Polarity(o["polarity"]) if o.get("polarity") else None)
            for o in slot.get("options", [])
        ]
        answer_type = AnswerType(slot.get("answer_type", "free_text"))
        state.questions.append(
            Question(
                id=f"Q-{idx:03d}",
                target_type=QuestionTarget.MISSING,
                target_id=miss.id,
                text=slot.get("question", f"Please clarify: {miss.label}"),
                why=slot.get("why", "This information is needed to define scope."),
                answer_type=answer_type,
                options=options,
                wording_source="checklist",
            )
        )

    # Uncovered client text (simple sentence split)
    covered_spans: dict[str, list[tuple[int, int]]] = {}
    for req in state.requirements:
        for ev in req.evidence:
            covered_spans.setdefault(ev.segment_id, []).append((ev.start, ev.end))
    for p in prepared_segments:
        if p.segment.author_role != AuthorRole.CLIENT:
            continue
        text = p.segment.text
        for m in re.finditer(r"[^.!?\n]+[.!?]?", text):
            s, e = m.start(), m.end()
            frag = text[s:e].strip()
            if len(frag) < 3:
                continue
            if frag.lower() in {"hi", "hello", "hey", "thanks", "thank you"}:
                continue
            spans = covered_spans.get(p.segment.segment_id, [])
            if any(not (e <= a or s >= b) for a, b in spans):
                continue
            # map char offsets in python string to codepoint offsets: since we use codepoints for evidence, compute
            start_cp = len(list(text[:s]))
            end_cp = len(list(text[:e]))
            state.uncovered_text.append(UncoveredText(segment_id=p.segment.segment_id, start=start_cp, end=end_cp))

    if not state.requirements and not state.provider_statements:
        state.warnings.append("NO_REQUIREMENTS_FOUND")

    summary = Summary(
        confirmed=sum(1 for r in state.requirements if r.status == RequirementStatus.CONFIRMED and not r.superseded_by),
        unclear=sum(1 for r in state.requirements if r.status == RequirementStatus.UNCLEAR and not r.superseded_by),
        missing=len([m for m in state.missing_items if not m.deferred]),
        open_contradictions=0,
    )

    result = AnalysisResult(
        analysis_id=analysis_id,
        revision=1,
        project_type=project_type,
        status=AnalysisStatus.COMPLETE,
        checks=Checks(ambiguities=CheckState.NOT_RUN, contradictions=CheckState.NOT_RUN),
        segments=segments,
        requirements=state.requirements,
        provider_statements=state.provider_statements,
        ambiguities=state.ambiguities,
        missing_items=state.missing_items,
        contradictions=[],
        ai_suggestions=[],
        questions=state.questions[:5],
        deferred_target_ids=[],
        uncovered_text=state.uncovered_text,
        summary=summary,
        diagnostics=Diagnostics(
            model_id=model_id,
            prompt_version=prompt_version,
            checklist_version=checklist.get("version"),
            call_count=call_count,
            rejected_item_counts=state.rejected_item_counts,
            warning_codes=state.warnings,
        ),
    )
    _assert_invariants(result, seg_by_id={s.segment_id: s for s in segments})
    return result


def _assert_invariants(result: AnalysisResult, *, seg_by_id: dict[str, Any]) -> None:
    # 1. each requirement has evidence and quote equals slice
    for req in result.requirements:
        if not req.evidence:
            raise ValueError("invariant: requirement missing evidence")
        for ev in req.evidence:
            seg = seg_by_id.get(ev.segment_id)
            if seg is None:
                raise ValueError("invariant: unknown evidence segment")
            chars = list(seg.text)
            if ev.start < 0 or ev.end > len(chars) or ev.end <= ev.start:
                raise ValueError("invariant: bad evidence offsets")
            if "".join(chars[ev.start : ev.end]) != ev.quote:
                raise ValueError("invariant: evidence quote mismatch")
            # 2. no evidence points to provider segment alone
            if seg.author_role == AuthorRole.PROVIDER:
                # provider evidence is only allowed in ProviderStatement, not Requirement
                raise ValueError("invariant: requirement cites provider segment")
    # 4. confirmed has no open ambiguity or contradiction
    amb_by_id = {a.id: a for a in result.ambiguities}
    contra_by_id = {c.id: c for c in result.contradictions}
    for req in result.requirements:
        if req.status == RequirementStatus.CONFIRMED:
            for aid in req.ambiguity_ids:
                amb = amb_by_id.get(aid)
                if amb and amb.state.value == "open":
                    raise ValueError("invariant: confirmed has open ambiguity")
            for cid in req.contradiction_ids:
                con = contra_by_id.get(cid)
                if con and con.state.value == "open":
                    raise ValueError("invariant: confirmed has open contradiction")
    # 5. no slot both covered and missing
    covered = set()
    for req in result.requirements:
        if req.superseded_by:
            continue
        covered.update(req.slot_ids)
    missing = {m.slot_id for m in result.missing_items}
    if covered & missing:
        raise ValueError("invariant: slot both covered and missing")
    # 6. question targets exist
    missing_ids = {m.id for m in result.missing_items}
    amb_ids = set(amb_by_id.keys())
    contra_ids = set(contra_by_id.keys())
    for q in result.questions:
        if q.target_type == QuestionTarget.MISSING and q.target_id not in missing_ids:
            raise ValueError("invariant: question target missing")
        if q.target_type == QuestionTarget.AMBIGUITY and q.target_id not in amb_ids:
            raise ValueError("invariant: question target missing")
        if q.target_type == QuestionTarget.CONTRADICTION and q.target_id not in contra_ids:
            raise ValueError("invariant: question target missing")
    # 7. summary matches
    if result.summary.confirmed != sum(1 for r in result.requirements if r.status == RequirementStatus.CONFIRMED and not r.superseded_by):
        raise ValueError("invariant: summary confirmed mismatch")
    if result.summary.unclear != sum(1 for r in result.requirements if r.status == RequirementStatus.UNCLEAR and not r.superseded_by):
        raise ValueError("invariant: summary unclear mismatch")
    if result.summary.missing != len([m for m in result.missing_items if not m.deferred]):
        raise ValueError("invariant: summary missing mismatch")
