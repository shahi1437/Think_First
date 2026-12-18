import logging
import re
import sys
from collections.abc import MutableMapping
from typing import Any

import structlog

_REDACTED_KEYS = frozenset(
    {
        "authorization",
        "password",
        "token",
        "api_key",
        "apikey",
        "secret",
        "service_role_key",
        "database_url",
        "cookie",
        "jwt",
        "credential",
        "signed_url",
    }
)

_INLINE_SECRET_PATTERNS: tuple[tuple[re.Pattern[str], str], ...] = (
    # Bearer tokens & JWTs
    (re.compile(r"Bearer\s+[A-Za-z0-9._\-+/=]{12,}", re.IGNORECASE), "Bearer [REDACTED]"),
    (
        re.compile(r"eyJ[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}"),
        "[REDACTED_JWT]",
    ),
    # Database URLs with embedded passwords (postgres://user:pass@host)
    (
        re.compile(r"(postgres(?:ql)?(?:\+\w+)?://[^:/@\s]+:)[^@\s]+(@)", re.IGNORECASE),
        r"\1[REDACTED]\2",
    ),
    # Signed URLs / query tokens
    (
        re.compile(
            r"([?&](?:token|apikey|api_key|key|signature|sig|access_token)=)[^&\s'\"]+",
            re.IGNORECASE,
        ),
        r"\1[REDACTED]",
    ),
    # Common provider API key prefixes (OpenAI, Gemini, Render, GitHub, Supabase)
    (
        re.compile(
            r"\b(?:sk-[A-Za-z0-9_\-]{16,}|AIza[A-Za-z0-9_\-]{20,}|rnd_[A-Za-z0-9]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|sbp_[A-Za-z0-9]{20,})\b"
        ),
        "[REDACTED_KEY]",
    ),
)


def scrub_sensitive_text(value: str) -> str:
    """Scrub embedded credentials, JWTs, DB URLs, and signed query tokens from text."""
    cleaned = value
    for pattern, replacement in _INLINE_SECRET_PATTERNS:
        cleaned = pattern.sub(replacement, cleaned)
    return cleaned


def _redact_value(value: Any, *, depth: int = 0) -> Any:
    if depth > 6:
        return value
    if isinstance(value, str):
        return scrub_sensitive_text(value)
    if isinstance(value, dict):
        out: dict[Any, Any] = {}
        for k, v in value.items():
            lowered = str(k).lower()
            if any(sensitive in lowered for sensitive in _REDACTED_KEYS):
                out[k] = "[REDACTED]"
            else:
                out[k] = _redact_value(v, depth=depth + 1)
        return out
    if isinstance(value, list):
        return [_redact_value(item, depth=depth + 1) for item in value]
    if isinstance(value, tuple):
        return tuple(_redact_value(item, depth=depth + 1) for item in value)
    return value


def _redact_sensitive_fields(
    _logger: Any, _method_name: str, event_dict: MutableMapping[str, Any]
) -> MutableMapping[str, Any]:
    for key in list(event_dict.keys()):
        lowered = str(key).lower()
        if any(sensitive in lowered for sensitive in _REDACTED_KEYS):
            event_dict[key] = "[REDACTED]"
        else:
            event_dict[key] = _redact_value(event_dict[key])
    return event_dict


def configure_logging(log_level: str = "INFO") -> None:
    """Configure structured JSON logging with request_id contextvar support."""
    level = getattr(logging, log_level.upper(), logging.INFO)

    logging.basicConfig(
        format="%(message)s",
        stream=sys.stdout,
        level=level,
        force=True,
    )

    # IMPORTANT: _redact_sensitive_fields MUST execute AFTER format_exc_info so
    # formatted tracebacks/exception messages are scrubbed before JSON rendering.
    structlog.configure(
        processors=[
            structlog.contextvars.merge_contextvars,
            structlog.stdlib.add_log_level,
            structlog.processors.TimeStamper(fmt="iso", utc=True),
            structlog.processors.StackInfoRenderer(),
            structlog.processors.format_exc_info,
            _redact_sensitive_fields,
            structlog.processors.JSONRenderer(),
        ],
        wrapper_class=structlog.make_filtering_bound_logger(level),
        context_class=dict,
        logger_factory=structlog.PrintLoggerFactory(),
        cache_logger_on_first_use=True,
    )


def get_logger(name: str) -> structlog.stdlib.BoundLogger:
    """Return a bound structlog logger."""
    return structlog.get_logger(name)  # type: ignore[no-any-return]
