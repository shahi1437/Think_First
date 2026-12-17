"""Stage 1 & Stage 2 regression tests:
- LearningDnaService.get_profile_for_read avoids write-on-read when a stored snapshot exists.
- PushNotificationService.dispatch_scheduled_reminders is idempotent across duplicate triggers.
- BoundedTTLCache stores/expires/invalidates public catalog keys safely.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
from unittest.mock import AsyncMock
from uuid import uuid4

import pytest

from app.core.config import Settings
from app.core.ttl_cache import (
    BoundedTTLCache,
    invalidate_public_catalog_cache,
    public_catalog_cache,
)
from app.services.growth.dna_service import LearningDnaService
from app.services.notifications.push_service import PushNotificationService, PushSendResult


def test_bounded_ttl_cache_and_invalidation() -> None:
    cache: BoundedTTLCache[str] = BoundedTTLCache(max_entries=2, default_ttl_seconds=60.0)
    cache.set("k1", "v1")
    cache.set("k2", "v2")
    assert cache.get("k1") == "v1"
    # Exceeding max_entries evicts oldest
    cache.set("k3", "v3")
    assert cache.get("k1") is None
    assert cache.get("k3") == "v3"

    public_catalog_cache.set("tracks:all", ["t1"])
    assert public_catalog_cache.get("tracks:all") == ["t1"]
    invalidate_public_catalog_cache()
    assert public_catalog_cache.get("tracks:all") is None


@pytest.mark.asyncio
async def test_learning_dna_get_profile_for_read_skips_recompute_and_write() -> None:
    user_id = uuid4()
    snap_id = uuid4()
    now = datetime.now(UTC)
    stored_dim = {
        "dimension": "tracing",
        "label_en": "Tracing",
        "label_bn": "ট্রেসিং",
        "evidence_band": "developing",
        "evidence_count": 3,
        "factual_metrics": {"diagnostic_trace_checks": 3},
        "summary_en": "Based on 3 real evidence item(s).",
        "summary_bn": "৩টি বাস্তব প্রমাণের ওপর ভিত্তি করে।",
        "uncertainty_note": "Backed by real work.",
    }
    snap = SimpleNamespace(
        id=snap_id,
        selected_track_slug="beginner",
        computed_at=now,
        dimensions_json=[stored_dim],
        skill_state_summary={"verified": 1},
        strengths=[],
        growth_areas=["Tracing"],
        source_counts={"judge0_submissions": 2},
    )

    growth_repo = SimpleNamespace(
        list_dna_snapshots=AsyncMock(return_value=[snap]),
        get_learning_dna_aggregates=AsyncMock(side_effect=AssertionError("must not recompute")),
        create_dna_snapshot=AsyncMock(side_effect=AssertionError("must not write on read")),
    )
    service = LearningDnaService(
        growth_repo=growth_repo,  # type: ignore[arg-type]
        lessons_service=SimpleNamespace(),  # type: ignore[arg-type]
        skill_graph_service=SimpleNamespace(),  # type: ignore[arg-type]
    )
    user = SimpleNamespace(
        id=user_id,
        preferences=SimpleNamespace(active_language_slug="python"),
    )
    track_status = SimpleNamespace(selected_track_slug="beginner")

    profile = await service.get_profile_for_read(
        user,  # type: ignore[arg-type]
        language_slug="python",
        track_status=track_status,  # type: ignore[arg-type]
    )
    assert profile.snapshot_id == snap_id
    assert profile.selected_track_slug == "beginner"
    assert len(profile.dimensions) == 1
    assert profile.dimensions[0].dimension == "tracing"
    growth_repo.list_dna_snapshots.assert_awaited_once()
    growth_repo.get_learning_dna_aggregates.assert_not_called()
    growth_repo.create_dna_snapshot.assert_not_called()


@pytest.mark.asyncio
async def test_dispatch_scheduled_reminders_is_idempotent_when_called_twice() -> None:
    user_id = uuid4()
    pref = SimpleNamespace(
        user_id=user_id,
        push_enabled=True,
        timezone="UTC",
        quiet_hours_start=0,
        quiet_hours_end=0,  # disabled quiet hours for deterministic test
        daily_push_limit=5,
        assignment_reminders=False,
        retention_reminders=True,
        streak_reminders=False,
    )
    sub = SimpleNamespace(
        id=uuid4(),
        user_id=user_id,
        platform="web",
        endpoint_or_token="https://push.example/sub-1",
        keys_json={"p256dh": "k", "auth": "a"},
        locale="bn",
        revoked_at=None,
    )

    delivery_log_count = 0

    class _FakeResult:
        def __init__(self, *, scalar: object = None, items: list[object] | None = None) -> None:
            self._scalar = scalar
            self._items = items or []

        def scalar_one(self) -> object:
            return self._scalar

        def scalars(self) -> _FakeResult:
            return self

        def all(self) -> list[object]:
            return self._items

    call_idx = 0

    async def fake_execute(stmt: object) -> _FakeResult:
        nonlocal call_idx
        sql_str = str(stmt)
        call_idx += 1
        if "notification_preferences" in sql_str:
            return _FakeResult(items=[pref])
        if "push_delivery_log" in sql_str:
            return _FakeResult(scalar=delivery_log_count)
        if "retention_schedules" in sql_str:
            return _FakeResult(scalar=1)
        if "push_subscriptions" in sql_str:
            return _FakeResult(items=[sub])
        return _FakeResult(scalar=0)

    def fake_add(obj: object) -> None:
        nonlocal delivery_log_count
        if obj.__class__.__name__ == "PushDeliveryLog":
            delivery_log_count += 1

    fake_session = SimpleNamespace(
        execute=AsyncMock(side_effect=fake_execute),
        add=fake_add,
        commit=AsyncMock(),
        get=AsyncMock(return_value=None),
    )

    transport = SimpleNamespace(
        send=AsyncMock(return_value=PushSendResult(ok=True, status_code=201))
    )
    settings = Settings(
        app_env="test",
        reminder_cron_secret="super-secret-cron-token",  # type: ignore[arg-type]
        push_daily_max_per_user=5,
    )
    svc = PushNotificationService(
        session=fake_session,  # type: ignore[arg-type]
        settings=settings,
        transport=transport,  # type: ignore[arg-type]
    )

    first = await svc.dispatch_scheduled_reminders(provided_secret="super-secret-cron-token")
    assert first.sent_count == 1
    assert first.skipped_daily_cap == 0

    # Second immediate call (simulating duplicate cron trigger) MUST NOT re-send!
    second = await svc.dispatch_scheduled_reminders(provided_secret="super-secret-cron-token")
    assert second.sent_count == 0
    assert second.skipped_daily_cap == 1
    assert transport.send.await_count == 1
    assert datetime.now(UTC) - timedelta(hours=1) < datetime.now(UTC)
