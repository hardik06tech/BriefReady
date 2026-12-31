from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Iterator

from .schemas_public import Evidence, EvidenceType, Segment


@dataclass
class QuoteCheckResult:
    ok: bool
    evidence: Evidence | None = None
    reason: str | None = None
    warning: str | None = None


def _to_codepoints(s: str) -> list[str]:
    return list(s)


def _from_codepoints(chars: list[str]) -> str:
    return "".join(chars)


def _normalize_for_match(s: str) -> str:
    # normalize whitespace and straight/curly quotes for fallback matching
    s = s.replace("\u2019", "'").replace("\u2018", "'").replace("\u201c", '"').replace("\u201d", '"')
    s = re.sub(r"\s+", " ", s).strip()
    return s.casefold()


def _build_norm_index(text: str) -> tuple[str, list[int]]:
    # returns normalized string and mapping from normalized char index -> original codepoint index
    chars = _to_codepoints(text)
    norm_chars: list[str] = []
    mapping: list[int] = []
    i = 0
    while i < len(chars):
        ch = chars[i]
        # map curly quotes to straight
        if ch in ("\u2019", "\u2018"):
            ch = "'"
        elif ch in ("\u201c", "\u201d"):
            ch = '"'
        if ch.isspace():
            # collapse whitespace
            if norm_chars and norm_chars[-1] == " ":
                i += 1
                continue
            norm_chars.append(" ")
            mapping.append(i)
            i += 1
            continue
        for c in ch.casefold():
            norm_chars.append(c)
            mapping.append(i)
        i += 1
    # trim
    start = 0
    end = len(norm_chars)
    while start < end and norm_chars[start] == " ":
        start += 1
    while end > start and norm_chars[end - 1] == " ":
        end -= 1
    return "".join(norm_chars[start:end]), mapping[start:end]


def _iter_quote_matches(text: str, quote: str) -> Iterator[tuple[int, int, bool]]:
    chars = _to_codepoints(text)
    quote_chars = _to_codepoints(quote)

    for i in range(0, len(chars) - len(quote_chars) + 1):
        if chars[i : i + len(quote_chars)] == quote_chars:
            yield (i, i + len(quote_chars), False)

    norm_text, text_map = _build_norm_index(text)
    norm_quote, _ = _build_norm_index(quote)
    if not norm_quote:
        return
    start_search = 0
    while True:
        idx = norm_text.find(norm_quote, start_search)
        if idx == -1:
            break
        yield (text_map[idx], text_map[idx + len(norm_quote) - 1] + 1, True)
        start_search = idx + 1


def locate_quote(
    segment: Segment,
    quote: str,
    *,
    used_ranges: list[tuple[int, int]] | None = None,
    masked_text: str | None = None,
    masked_to_canonical: list[int] | None = None,
    masked_to_canonical_end: list[int] | None = None,
) -> QuoteCheckResult:
    used_ranges = used_ranges or []
    if not quote or len(quote) < 3 or len(quote) > 300:
        return QuoteCheckResult(ok=False, reason="quote_length")

    use_mask = (
        masked_text is not None
        and masked_to_canonical is not None
        and masked_to_canonical_end is not None
        and len(masked_to_canonical) == len(masked_text)
        and len(masked_to_canonical_end) == len(masked_text)
    )
    search_text = masked_text if use_mask else segment.text
    seg_chars = _to_codepoints(segment.text)

    for start, end, normalized in _iter_quote_matches(search_text, quote):
        if use_mask:
            assert masked_to_canonical is not None and masked_to_canonical_end is not None
            if start < 0 or end > len(masked_to_canonical) or end <= start:
                continue
            c_start = masked_to_canonical[start]
            c_end = masked_to_canonical_end[end - 1]
        else:
            c_start, c_end = start, end
        if c_start < 0 or c_end > len(seg_chars) or c_end <= c_start:
            continue
        real_quote = _from_codepoints(seg_chars[c_start:c_end])
        if len(real_quote) < 3 or len(real_quote) > 300:
            return QuoteCheckResult(ok=False, reason="quote_length")
        rng = (c_start, c_end)
        if all(not (rng[0] < u[1] and u[0] < rng[1]) for u in used_ranges):
            return QuoteCheckResult(
                ok=True,
                evidence=Evidence(
                    segment_id=segment.segment_id,
                    quote=real_quote,
                    start=c_start,
                    end=c_end,
                    type=EvidenceType.STATEMENT,
                ),
                warning="quote_normalized" if normalized else None,
            )

    return QuoteCheckResult(ok=False, reason="quote_not_found")


def evidence_matches_source(segment: Segment, evidence: Evidence) -> bool:
    chars = _to_codepoints(segment.text)
    if evidence.start < 0 or evidence.end > len(chars) or evidence.end <= evidence.start:
        return False
    return _from_codepoints(chars[evidence.start : evidence.end]) == evidence.quote


_NUM_WORDS = {
    "zero": "0", "one": "1", "two": "2", "three": "3", "four": "4", "five": "5",
    "six": "6", "seven": "7", "eight": "8", "nine": "9", "ten": "10",
    "eleven": "11", "twelve": "12", "fifteen": "15", "twenty": "20", "thirty": "30",
}


def _number_tokens(text: str) -> set[str]:
    tokens = set(re.findall(r"\d+(?:[\.,]\d+)?", text))
    for word, num in _NUM_WORDS.items():
        if re.search(rf"\b{re.escape(word)}\b", text, re.IGNORECASE):
            tokens.add(num)
            tokens.add(word.lower())
    return tokens


_KNOWN_TECH_RE = re.compile(
    r"\b(?:Stripe|PayPal|Razorpay|Shopify|WooCommerce|WordPress|React|Next\.js|Node\.js|"
    r"AWS|Firebase|Supabase|Twilio|SendGrid|WhatsApp|Slack|HubSpot|Salesforce|Zoho|"
    r"Jira|Figma|Webflow|Wix|Squarespace|Magento|Laravel|Django|Flutter)\b",
    re.IGNORECASE,
)


def _is_sentence_start(text: str, start: int) -> bool:
    if start == 0:
        return True
    prefix = text[:start].rstrip()
    return not prefix or prefix[-1] in ".!?\n"


def _is_brand_or_acronym(word: str) -> bool:
    if any(ch.isdigit() or ch in "+.#-" for ch in word):
        return True
    if word.isupper() and len(word) >= 2:
        return True
    # Mixed case beyond initial capital (e.g., PayPal, WordPress, WhatsApp, MySQL)
    if any(ch.isupper() for ch in word[1:]):
        return True
    return False


def _named_tokens(text: str) -> set[str]:
    tokens: set[str] = set()
    for m in re.finditer(r"\b[A-Z][A-Za-z0-9+.#-]{2,}\b", text):
        word = m.group(0)
        if _is_sentence_start(text, m.start()) and not _is_brand_or_acronym(word):
            continue
        tokens.add(word.casefold())
    for m in _KNOWN_TECH_RE.finditer(text):
        tokens.add(m.group(0).casefold())
    return tokens


def statement_grounded(statement: str, quote: str) -> bool:
    # Every number/amount/date-like number and named product/tech in statement must appear in quote.
    quote_nums = _number_tokens(quote)
    quote_named = _named_tokens(quote)
    # normalize numeric equivalence (word->digit)
    quote_norm_nums = set()
    for n in quote_nums:
        quote_norm_nums.add(n)
        if n in _NUM_WORDS:
            quote_norm_nums.add(_NUM_WORDS[n])
    for word, num in _NUM_WORDS.items():
        if word in quote_nums or num in quote_nums:
            quote_norm_nums.add(word)
            quote_norm_nums.add(num)

    for n in _number_tokens(statement):
        norm = _NUM_WORDS.get(n.lower(), n)
        if norm not in quote_norm_nums and n.lower() not in quote_norm_nums:
            # also allow if digits appear
            if not (norm.isdigit() and norm in quote_norm_nums):
                return False
    for name in _named_tokens(statement):
        if name not in quote_named:
            # allow if the lowercased name appears as plain word in quote
            if re.search(rf"\b{re.escape(name)}\b", quote.casefold()):
                continue
            return False
    return True
