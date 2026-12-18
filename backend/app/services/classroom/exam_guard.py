"""Stage 6.4: Server-side enforcement for Teacher Exam Mode time windows & AI Helper lockout."""

from __future__ import annotations

from datetime import UTC, datetime

from fastapi import status

from app.core.errors import AppError


def enforce_exam_window(
    *,
    is_exam_mode: bool,
    exam_starts_at: datetime | None,
    exam_ends_at: datetime | None,
    now: datetime | None = None,
) -> int | None:
    """Enforce server-side start & end timestamps for exam assignments.

    Returns remaining seconds when exam is active, or None for non-exam assignments.
    Raises 403 EXAM_NOT_STARTED or EXAM_ENDED outside the server clock window.
    """
    if not is_exam_mode:
        return None
    if exam_starts_at is None or exam_ends_at is None or exam_ends_at <= exam_starts_at:
        raise AppError(
            code="EXAM_MISCONFIGURED",
            message="Exam schedule is invalid.",
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    current = now or datetime.now(UTC)
    start_utc = (
        exam_starts_at.replace(tzinfo=UTC)
        if exam_starts_at.tzinfo is None
        else exam_starts_at.astimezone(UTC)
    )
    end_utc = (
        exam_ends_at.replace(tzinfo=UTC)
        if exam_ends_at.tzinfo is None
        else exam_ends_at.astimezone(UTC)
    )

    if current < start_utc:
        raise AppError(
            code="EXAM_NOT_STARTED",
            message="This exam has not started yet.",
            status_code=status.HTTP_403_FORBIDDEN,
        )
    if current > end_utc:
        raise AppError(
            code="EXAM_ENDED",
            message="This exam has ended and submissions are closed.",
            status_code=status.HTTP_403_FORBIDDEN,
        )
    return max(0, int((end_utc - current).total_seconds()))


def enforce_exam_ai_restriction(
    *,
    is_exam_mode: bool,
    ai_helper_disabled: bool,
) -> None:
    """Block AI Helper / Mentor requests on the server whenever exam mode disables AI."""
    if is_exam_mode or ai_helper_disabled:
        raise AppError(
            code="EXAM_AI_DISABLED",
            message="AI Helper is disabled during exam mode.",
            status_code=status.HTTP_403_FORBIDDEN,
        )
