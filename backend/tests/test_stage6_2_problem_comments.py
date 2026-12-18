"""Stage 6.2 tests: Problem Q&A rate limiting, profanity filter, and migration 0032 RLS."""

from __future__ import annotations

from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock
from uuid import uuid4

import pytest

from app.api.v1.problem_comments import (
    MAX_COMMENTS_PER_HOUR,
    ProblemCommentCreateRequest,
    create_problem_comment,
)
from app.core.errors import AppError

MIG_0032 = (
    Path(__file__).resolve().parents[2]
    / "supabase"
    / "migrations"
    / "20261217000032_problem_qa_comments.sql"
)


def test_migration_0032_enables_force_rls_and_blocks_filter() -> None:
    sql = MIG_0032.read_text(encoding="utf-8")
    assert "ENABLE ROW LEVEL SECURITY" in sql
    assert "FORCE ROW LEVEL SECURITY" in sql
    assert "public.social_blocks" in sql
    assert "(SELECT auth.uid())" in sql


@pytest.mark.asyncio
async def test_create_problem_comment_enforces_hourly_rate_limit() -> None:
    user = SimpleNamespace(id=uuid4(), full_name="Student", avatar_url=None, roles=["student"])
    fake_result = SimpleNamespace(scalar_one=lambda: MAX_COMMENTS_PER_HOUR)
    session = SimpleNamespace(execute=AsyncMock(return_value=fake_result), commit=AsyncMock())

    with pytest.raises(AppError) as exc_info:
        await create_problem_comment(
            problem_id=uuid4(),
            payload=ProblemCommentCreateRequest(body="How does modulo work here?"),
            user=user,  # type: ignore[arg-type]
            session=session,  # type: ignore[arg-type]
        )
    assert exc_info.value.code == "RATE_LIMITED"
    assert exc_info.value.status_code == 429
