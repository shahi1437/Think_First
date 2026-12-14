"""V2 Phase 6 Engagement tests: XP idempotency, streak timezone/freeze, levels, Bug of Day & RLS."""

from __future__ import annotations

from datetime import UTC, date, datetime
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock
from uuid import uuid4

import pytest
from httpx import ASGITransport, AsyncClient

from app.core.errors import AppError
from app.main import create_app
from app.services.growth.engagement_service import (
    EngagementService,
    compute_level_info,
    compute_streak_from_dates,
    compute_xp_for_event,
    pick_deterministic_bug_index,
    resolve_timezone,
)


def test_xp_formula_rewards_zero_hint_transfers_most_and_reduces_with_hints() -> None:
    transfer_zero = compute_xp_for_event("transfer_check", hints_used=0)
    transfer_two = compute_xp_for_event("transfer_check", hints_used=2)
    accepted_zero = compute_xp_for_event("accepted_submission", hints_used=0)
    accepted_two = compute_xp_for_event("accepted_submission", hints_used=2)
    retention = compute_xp_for_event("retention_check")

    assert transfer_zero > retention > accepted_zero > accepted_two >= 15
    assert transfer_zero > transfer_two >= 25
    assert compute_xp_for_event("lesson_exercise") > compute_xp_for_event("lesson_reading")


def test_streak_timezone_midnight_and_weekly_freeze_logic() -> None:
    dhaka = resolve_timezone("Asia/Dhaka")
    # 2026-12-13 18:30 UTC is 2026-12-14 00:30 Asia/Dhaka!
    utc_event = datetime(2026, 12, 13, 18, 30, tzinfo=UTC)
    assert utc_event.astimezone(dhaka).date() == date(2026, 12, 14)

    # Invalid timezone is rejected cleanly
    with pytest.raises(AppError):
        resolve_timezone("Mars/Olympus_Mons")

    # Consecutive 3-day streak with no freeze used
    res = compute_streak_from_dates(
        {date(2026, 12, 12), date(2026, 12, 13), date(2026, 12, 14)},
        today=date(2026, 12, 14),
    )
    assert res.current_streak == 3
    assert res.longest_streak == 3
    assert res.freeze_used_this_week is False

    # Single missed day (Dec 13) bridged by weekly freeze
    bridged = compute_streak_from_dates(
        {date(2026, 12, 11), date(2026, 12, 12), date(2026, 12, 14)},
        today=date(2026, 12, 14),
    )
    assert bridged.current_streak == 3
    assert bridged.longest_streak == 3

    # Two missed days in the same ISO week break the streak (no double freeze)
    broken = compute_streak_from_dates(
        {date(2026, 12, 7), date(2026, 12, 9), date(2026, 12, 11)},
        today=date(2026, 12, 11),
    )
    # Mon Dec 7 -> miss Tue (freeze used) -> Wed Dec 9 -> miss Thu (no 2nd freeze) -> Fri Dec 11
    assert broken.current_streak == 2

    # Two consecutive missed days always break the streak
    gap_two = compute_streak_from_dates(
        {date(2026, 12, 10), date(2026, 12, 11)},
        today=date(2026, 12, 14),
    )
    assert gap_two.current_streak == 0
    assert gap_two.longest_streak == 2


def test_level_progression_and_deterministic_bug_of_day() -> None:
    lvl1 = compute_level_info(0)
    assert lvl1.level == 1
    assert lvl1.title_en == "Seed Coder"
    assert lvl1.title_bn

    lvl3 = compute_level_info(300)
    assert lvl3.level == 3
    assert 0 <= lvl3.progress_pct <= 100

    top = compute_level_info(9999)
    assert top.level == 8
    assert top.progress_pct == 100

    idx_a = pick_deterministic_bug_index("2026-12-14", 12)
    idx_b = pick_deterministic_bug_index("2026-12-14", 12)
    assert idx_a == idx_b
    assert 0 <= idx_a < 12


@pytest.mark.asyncio
async def test_award_xp_idempotent_prevents_duplicate_source_awards() -> None:
    seen_keys: set[tuple[str, str, str]] = set()

    async def fake_execute(stmt):  # type: ignore[no-untyped-def]
        compiled = stmt.compile()
        params = compiled.params
        key = (str(params["user_id"]), str(params["source_type"]), str(params["source_id"]))
        res = MagicMock()
        if key in seen_keys:
            res.scalar_one_or_none.return_value = None
        else:
            seen_keys.add(key)
            res.scalar_one_or_none.return_value = uuid4()
        return res

    session = MagicMock()
    session.execute = AsyncMock(side_effect=fake_execute)
    service = EngagementService(session=session, growth_repo=MagicMock())
    uid = uuid4()

    first = await service.award_xp_idempotent(
        user_id=uid, source_type="accepted_submission", source_id="problem:123"
    )
    second = await service.award_xp_idempotent(
        user_id=uid, source_type="accepted_submission", source_id="problem:123"
    )
    assert first is True
    assert second is False


@pytest.mark.asyncio
async def test_engagement_endpoints_require_auth() -> None:
    app = create_app()
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://testserver"
    ) as client:
        for method, path in (
            ("GET", "/api/v1/growth/engagement"),
            ("PUT", "/api/v1/growth/daily-goal"),
            ("GET", "/api/v1/growth/bug-of-the-day"),
        ):
            resp = await client.request(
                method,
                path,
                json={"daily_xp_target": 50} if method == "PUT" else None,
            )
            assert resp.status_code == 401


def test_phase6_migration_enforces_rls_force_and_search_path() -> None:
    migration = (
        Path(__file__).resolve().parents[2]
        / "supabase"
        / "migrations"
        / "20261214000025_v2_engagement_xp_streaks_badges.sql"
    )
    sql = migration.read_text(encoding="utf-8")
    for table in ("xp_events", "user_badges", "daily_goal_settings", "user_engagement_state"):
        assert f"ALTER TABLE public.{table} ENABLE ROW LEVEL SECURITY;" in sql
        assert f"ALTER TABLE public.{table} FORCE ROW LEVEL SECURITY;" in sql
    assert "UNIQUE (user_id, source_type, source_id)" in sql
    assert "SECURITY DEFINER" in sql
    assert "SET search_path = public, pg_temp" in sql
    assert "DROP TABLE" not in sql.upper()
    assert "DROP COLUMN" not in sql.upper()
