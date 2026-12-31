from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass

from .schemas_public import AnalyzeRequest, AuthorRole, InputMessage, Segment, SourceKind

ZERO_WIDTH = re.compile(r"[\u200B-\u200D\u2060\uFEFF]")
SECRET_PATTERNS = [
    re.compile(r"(?i)\b(password|passcode|pwd|otp|one[- ]time password)\s*[:=]\s*\S+"),
    re.compile(r"(?i)\b(otp|pin)\s*(is|:)\s*\d{4,8}\b"),
]
EMAIL_RE = re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b")
PHONE_RE = re.compile(r"(?<!\w)(?:\+?\d[\d\s().-]{7,}\d)(?!\w)")
_DATE_RE = re.compile(r"^(?:\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4})$")
_CURRENCY_PREFIX_RE = re.compile(r"(?:[₹$€£]|(?i:\b(?:rs\.?|inr|usd|eur|gbp)))\s*$")


def _is_likely_phone(text: str, start: int, end: int) -> bool:
    candidate = text[start:end].strip()
    if _DATE_RE.match(candidate):
        return False
    prefix = text[max(0, start - 6) : start]
    if _CURRENCY_PREFIX_RE.search(prefix):
        return False
    digits = re.sub(r"\D", "", candidate)
    if len(digits) < 7 or len(digits) > 15:
        return False
    has_formatting = candidate.startswith("+") or any(ch in candidate for ch in " ()-.")
    if not has_formatting and len(digits) != 10:
        return False
    return True


@dataclass
class PreparedSegment:
    segment: Segment
    masked_text: str
    masked_to_canonical: list[int]
    masked_to_canonical_end: list[int]


def _normalize(text: str) -> str:
    text = unicodedata.normalize("NFC", text).replace("\r\n", "\n").replace("\r", "\n")
    text = ZERO_WIDTH.sub("", text)
    return text.strip()


def _redact_secrets(text: str) -> str:
    redacted = text
    for pattern in SECRET_PATTERNS:
        redacted = pattern.sub("[REDACTED_SECRET]", redacted)
    return redacted


def _split_paragraphs(text: str) -> list[str]:
    parts = [p.strip() for p in re.split(r"\n\s*\n+", text) if p.strip()]
    if not parts:
        return [text.strip()] if text.strip() else []
    out: list[str] = []
    for part in parts:
        out.extend(_split_long(part))
    return out


def _split_long(text: str) -> list[str]:
    if len(text) <= 600:
        return [text]
    sentences = re.split(r"(?<=[.!?])\s+(?=[A-Z0-9\"'])", text)
    sentences = [s.strip() for s in sentences if s.strip()]
    if len(sentences) <= 1:
        return [text]
    chunks: list[str] = []
    current = ""
    for sentence in sentences:
        candidate = f"{current} {sentence}".strip() if current else sentence
        if current and len(candidate) > 600:
            chunks.append(current)
            current = sentence
        else:
            current = candidate
    if current:
        chunks.append(current)
    return chunks or [text]


def _mask_text(text: str) -> tuple[str, list[int], list[int]]:
    # Build masked text and mapping from masked char index -> canonical char index.
    matches: list[tuple[int, int, str]] = []
    counters = {"email": 0, "phone": 0}

    def add_matches(pattern: re.Pattern[str], kind: str) -> None:
        for m in pattern.finditer(text):
            start, end = m.span()
            if start == end:
                continue
            # avoid masking inside existing placeholders
            if text[max(0, start - 1):start] == "[" and text[end:end + 1] == "]":
                continue
            if kind == "phone" and not _is_likely_phone(text, start, end):
                continue
            matches.append((start, end, kind))

    add_matches(EMAIL_RE, "email")
    add_matches(PHONE_RE, "phone")
    # resolve overlaps by keeping earliest/longest
    matches.sort(key=lambda x: (x[0], -(x[1] - x[0])))
    filtered: list[tuple[int, int, str]] = []
    last_end = -1
    for start, end, kind in matches:
        if start < last_end:
            continue
        filtered.append((start, end, kind))
        last_end = end

    out: list[str] = []
    mapping: list[int] = []
    end_mapping: list[int] = []
    cursor = 0
    for start, end, kind in filtered:
        for i in range(cursor, start):
            out.append(text[i])
            mapping.append(i)
            end_mapping.append(i + 1)
        counters[kind] += 1
        token = f"[{kind.upper()}_{counters[kind]}]"
        for _ch in token:
            # map token chars to the replaced span in canonical text
            out.append(_ch)
            mapping.append(start)
            end_mapping.append(end)
        cursor = end
    for i in range(cursor, len(text)):
        out.append(text[i])
        mapping.append(i)
        end_mapping.append(i + 1)
    return "".join(out), mapping, end_mapping


def prepare_segments(request: AnalyzeRequest) -> list[PreparedSegment]:
    prepared: list[PreparedSegment] = []
    if request.messages is not None:
        for idx, message in enumerate(request.messages, start=1):
            canonical = _redact_secrets(_normalize(message.text))
            if not canonical:
                continue
            masked_text, mapping, end_mapping = _mask_text(canonical)
            prepared.append(
                PreparedSegment(
                    segment=Segment(
                        segment_id=f"S{idx}",
                        author_role=message.author_role,
                        author_label=message.author_label or "",
                        text=canonical,
                        source=SourceKind.REQUEST,
                    ),
                    masked_text=masked_text,
                    masked_to_canonical=mapping,
                    masked_to_canonical_end=end_mapping,
                )
            )
        return prepared

    raw = _redact_secrets(_normalize(request.raw_text or ""))
    parts = _split_paragraphs(raw)
    for idx, part in enumerate(parts, start=1):
        canonical = part
        masked_text, mapping, end_mapping = _mask_text(canonical)
        prepared.append(
            PreparedSegment(
                segment=Segment(
                    segment_id=f"S{idx}",
                    author_role=request.default_author_role,
                    author_label="",
                    text=canonical,
                    source=SourceKind.REQUEST,
                ),
                masked_text=masked_text,
                masked_to_canonical=mapping,
                masked_to_canonical_end=end_mapping,
            )
        )
    return prepared
