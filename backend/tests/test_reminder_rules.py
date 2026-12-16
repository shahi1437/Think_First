"""What decides whether a reminder or an announcement reaches a learner's phone."""

from __future__ import annotations

from datetime import UTC, datetime
from types import SimpleNamespace
from typing import Any
from unittest.mock import AsyncMock, MagicMock
from uuid import uuid4

import pytest
from pydantic import SecretStr

from app.core.config import Settings
from app.models.notifications import NotificationPreference
from app.services.notifications import push_service as module
from app.services.notifications.push_service import (
    PushNotificationService,
    build_localized_reminder,
)


def _pref(**changes: Any) -> NotificationPreference:
    values: dict[str, Any] = {
        "user_id": uuid4(),
        "push_enabled": True,
        "streak_reminders": True,
        "retention_reminders": True,
        "assignment_reminders": True,
        "announcement_alerts": True,
        "quiet_hours_start": 0,
        "quiet_hours_end": 0,
        "timezone": "Asia/Dhaka",
        "daily_push_limit": 3,
    }
    return NotificationPreference(**(values | changes))


def _result(*, scalar: Any = None, rows: list[Any] | None = None) -> MagicMock:
    result = MagicMock()
    result.scalar_one.return_value = scalar
    result.scalars.return_value.all.return_value = rows or []
    return result


def _service(session: MagicMock) -> PushNotificationService:
    settings = Settings(app_env="test", reminder_cron_secret=SecretStr("cron-secret-for-tests"))
    return PushNotificationService(session=session, settings=settings)


async def _dispatch(pref: NotificationPreference, counts: list[int]) -> list[str]:
    """Run the job for one learner. `counts` answers: sent today, assignments, reviews."""
    session = MagicMock()
    session.execute = AsyncMock(
        side_effect=[
            _result(rows=[pref]),
            *(_result(scalar=n) for n in counts),
            _result(rows=[SimpleNamespace(locale="en")]),
        ]
    )
    session.get = AsyncMock(return_value=None)
    service = _service(session)
    service.send_best_effort_to_user = AsyncMock(return_value=(1, 0))  # type: ignore[method-assign]
    await service.dispatch_scheduled_reminders(provided_secret="cron-secret-for-tests")
    return [call.kwargs["category"] for call in service.send_best_effort_to_user.await_args_list]


@pytest.mark.asyncio
async def test_a_deadline_comes_before_a_review() -> None:
    assert await _dispatch(_pref(), [0, 1]) == ["assignment_reminder"]
    assert await _dispatch(_pref(), [0, 0, 1]) == ["retention_reminder"]


@pytest.mark.asyncio
async def test_the_assignment_switch_is_respected() -> None:
    assert await _dispatch(_pref(assignment_reminders=False), [0, 1]) == ["retention_reminder"]


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("pref", "expected"),
    [
        (_pref(), True),
        (_pref(announcement_alerts=False), False),
        (_pref(push_enabled=False), False),
        (_pref(quiet_hours_start=22, quiet_hours_end=7), False),
        (None, False),
    ],
)
async def test_announcements_follow_the_learners_settings(
    monkeypatch: pytest.MonkeyPatch, pref: NotificationPreference | None, expected: bool
) -> None:
    class Midnight(datetime):
        @classmethod
        def now(cls, tz: Any = None) -> datetime:
            return datetime(2026, 12, 16, 18, 30, tzinfo=UTC)  # 00:30 in Dhaka

    monkeypatch.setattr(module, "datetime", Midnight)
    session = MagicMock()
    session.get = AsyncMock(return_value=pref)
    assert await _service(session).may_push_announcement(uuid4()) is expected


def test_the_deadline_text_fits_the_rule() -> None:
    assert "24 hours" in build_localized_reminder("assignment_deadline", "en")["body"]
    assert "২৪ ঘণ্টা" in build_localized_reminder("assignment_deadline", "bn")["body"]
