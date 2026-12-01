"""Shared PII and credential redaction utilities for external LLM calls and ML dataset export."""

from __future__ import annotations

import re

_PEM_PRIVATE_KEY_RE = re.compile(
    r"-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----",
    re.IGNORECASE,
)
_EMAIL_RE = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
# E.164 international phone numbers (e.g. +8801712345678, +1-555-234-5678) without
# touching bare integers or arithmetic expressions.
_PHONE_RE = re.compile(r"(?<!\w)\+[1-9]\d{1,3}(?:[\s.-]?\d{2,4}){2,4}(?!\d)")
# Recognizes IPv4, domain, and bracketed IPv6 URLs including semicolon-delimited
# path/query parameters while stopping at surrounding quotes/brackets/whitespace.
_URL_RE = re.compile(
    r"https?://(?:\[[0-9A-Fa-f:.]+\]|[^\s'\"`<>()\[\]{},;]+)(?::\d+)?(?:[/?#;][^\s'\"`<>()\[\]{},]*)?"
)
_BEARER_RE = re.compile(r"\bBearer\s+[A-Za-z0-9._\-~+/]+=*", re.IGNORECASE)
_TOKEN_PREFIX_RE = re.compile(
    r"\b(?:sk-[A-Za-z0-9_-]{16,}|AIza[0-9A-Za-z_-]{20,}|gh[pousr]_[A-Za-z0-9]{20,}|"
    r"github_pat_[A-Za-z0-9_]{20,}|"
    r"eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,})\b"
)
# Matches triple-quoted literals BEFORE ordinary quoted literals (CR-12), accepts optional
# Python string-literal prefixes (r/b/u/f), consumes escaped delimiters as content (CR3-02),
# allows an optional trailing backslash before EOF (CR4-10), and keeps backslash/quote
# branches disjoint to prevent catastrophic backtracking (ReDoS).
_SECRET_ASSIGN_RE = re.compile(
    r"(?i)(([\"']?)\b(?:api[_-]?key|access[_-]?token|auth[_-]?token|secret[_-]?key|"
    r"password|passwd|client[_-]?secret|private[_-]?key)\b\2\s*[:=]\s*)"
    r"(?:(?:[rRbBuUfF]{1,2})?\"\"\"((?:[^\"\\]|\\[\s\S]|\"(?!\"\"))*)(?:\"\"\"|\\?$)|"
    r"(?:[rRbBuUfF]{1,2})?'''((?:[^'\\]|\\[\s\S]|'(?!''))*)(?:'''|\\?$)|"
    r"(?:[rRbBuUfF]{1,2})?\"((?:[^\"\\]|\\.)*)\"|"
    r"(?:[rRbBuUfF]{1,2})?'((?:[^'\\]|\\.)*)'|"
    r"([^\s'\"`<>()\[\]{},;]{4,}))"
)


def _redact_secret_assign(match: re.Match[str]) -> str:
    prefix = match.group(1)
    if match.group(3) is not None:
        return f'{prefix}"""<redacted-secret>"""'
    if match.group(4) is not None:
        return f"{prefix}'''<redacted-secret>'''"
    if match.group(5) is not None:
        return f'{prefix}"<redacted-secret>"'
    if match.group(6) is not None:
        return f"{prefix}'<redacted-secret>'"
    return f"{prefix}<redacted-secret>"


def redact_pii_and_secrets(text: str) -> str:
    """Strip PEM keys, emails, phones, URLs, credential assignments, and standalone tokens."""
    if not text:
        return ""
    cleaned = _PEM_PRIVATE_KEY_RE.sub("<redacted-private-key>", text)
    cleaned = _EMAIL_RE.sub("<redacted-email>", cleaned)
    cleaned = _PHONE_RE.sub("<redacted-phone>", cleaned)
    cleaned = _URL_RE.sub("<redacted-url>", cleaned)
    cleaned = _BEARER_RE.sub("Bearer <redacted-token>", cleaned)
    # Redact credential assignments BEFORE standalone token placeholders so an unquoted
    # value starting with a token prefix (e.g. password=github_pat_...suffix) cannot
    # inject `<redacted-token>` and leave the suffix unredacted (CR4-01).
    cleaned = _SECRET_ASSIGN_RE.sub(_redact_secret_assign, cleaned)
    cleaned = _TOKEN_PREFIX_RE.sub("<redacted-token>", cleaned)
    return cleaned
