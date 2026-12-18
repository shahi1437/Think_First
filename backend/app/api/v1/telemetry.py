"""Privacy-safe Core Web Vitals telemetry intake endpoint."""

from __future__ import annotations

import re
from typing import Literal

from fastapi import APIRouter, Response, status
from pydantic import BaseModel, ConfigDict, Field

from app.core.logging import get_logger

telemetry_router = APIRouter(prefix="/telemetry", tags=["Observability"])
logger = get_logger(__name__)

_UUID_SEGMENT_RE = re.compile(
    r"/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}(?=/|$)"
)
_NUMERIC_SEGMENT_RE = re.compile(r"/\d+(?=/|$)")
_SAFE_PATH_RE = re.compile(r"^[A-Za-z0-9/_:-]+$")


def sanitize_telemetry_pathname(raw_path: str) -> str:
    """Strip query/hash and normalize dynamic IDs so telemetry never logs PII or resource IDs."""
    cleaned = raw_path.strip().split("?", 1)[0].split("#", 1)[0]
    if not cleaned.startswith("/"):
        cleaned = f"/{cleaned}"
    cleaned = _UUID_SEGMENT_RE.sub("/:id", cleaned)
    cleaned = _NUMERIC_SEGMENT_RE.sub("/:id", cleaned)
    cleaned = re.sub(r"/{2,}", "/", cleaned)[:120]
    if not _SAFE_PATH_RE.match(cleaned):
        return "/unknown"
    return cleaned


class WebVitalReportRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    metric: Literal["LCP", "INP", "CLS", "FCP", "TTFB"]
    value: float = Field(..., ge=0.0, le=60_000.0)
    rating: Literal["good", "needs-improvement", "poor"] | None = None
    pathname: str = Field(default="/", min_length=1, max_length=160)


@telemetry_router.post(
    "/web-vitals",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Ingest privacy-safe aggregate Core Web Vitals metrics",
)
async def record_web_vital(payload: WebVitalReportRequest) -> Response:
    """Log aggregate Core Web Vitals without storing PII, tokens, or user identifiers."""
    safe_path = sanitize_telemetry_pathname(payload.pathname)
    rounded_value = round(payload.value, 4) if payload.metric == "CLS" else round(payload.value, 1)
    logger.info(
        "web_vital_recorded",
        metric=payload.metric,
        value=rounded_value,
        rating=payload.rating,
        route=safe_path,
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)
