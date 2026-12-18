"""Stage 6.4 tests: server-enforced Teacher exam mode time windows & AI Helper lockout."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest

from app.core.errors import AppError
from app.services.classroom.exam_guard import (
    enforce_exam_ai_restriction,
    enforce_exam_window,
)

MIG_0033 = (
    Path(__file__).resolve().parents[2]
    / "supabase"
    / "migrations"
    / "20261217000033_teacher_exam_mode.sql"
)


def test_migration_0033_enforces_exam_window_and_ai_disabled_constraint() -> None:
    sql = MIG_0033.read_text(encoding="utf-8")
    assert "ADD COLUMN IF NOT EXISTS is_exam_mode" in sql
    assert "exam_starts_at" in sql and "exam_ends_at" in sql
    assert "ai_helper_disabled = true" in sql


def test_exam_window_blocks_before_start_and_after_end_and_allows_during() -> None:
    start = datetime(2026, 12, 18, 9, 0, tzinfo=UTC)
    end = start + timedelta(minutes=60)

    with pytest.raises(AppError) as early:
        enforce_exam_window(
            is_exam_mode=True,
            exam_starts_at=start,
            exam_ends_at=end,
            now=start - timedelta(seconds=1),
        )
    assert early.value.code == "EXAM_NOT_STARTED"
    assert early.value.status_code == 403

    remaining = enforce_exam_window(
        is_exam_mode=True,
        exam_starts_at=start,
        exam_ends_at=end,
        now=start + timedelta(minutes=20),
    )
    assert remaining == 2400

    with pytest.raises(AppError) as late:
        enforce_exam_window(
            is_exam_mode=True,
            exam_starts_at=start,
            exam_ends_at=end,
            now=end + timedelta(seconds=1),
        )
    assert late.value.code == "EXAM_ENDED"
    assert late.value.status_code == 403


def test_exam_ai_restriction_blocks_ai_helper() -> None:
    with pytest.raises(AppError) as exc_info:
        enforce_exam_ai_restriction(is_exam_mode=True, ai_helper_disabled=True)
    assert exc_info.value.code == "EXAM_AI_DISABLED"
    assert exc_info.value.status_code == 403
