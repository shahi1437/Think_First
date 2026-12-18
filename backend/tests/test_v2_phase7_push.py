"""V2 Phase 7 Free Push Notification tests: quiet hours, payload safety, 410 cleanup, auth & RLS."""

from __future__ import annotations

from pathlib import Path
from unittest.mock import AsyncMock, MagicMock
from uuid import uuid4

import pytest
from httpx import ASGITransport, AsyncClient
from pydantic import SecretStr
from scripts.generate_vapid_keys import generate_vapid_keypair

from app.core.config import Settings
from app.main import create_app
from app.models.notifications import PushSubscription
from app.services.notifications.push_service import (
    PushNotificationService,
    PushSenderTransport,
    PushSendResult,
    build_localized_reminder,
    is_in_quiet_hours,
    sanitize_push_payload,
    verify_reminder_secret,
)


def test_quiet_hours_handles_overnight_and_daytime_windows() -> None:
    # Overnight window 22:00 -> 07:00
    assert is_in_quiet_hours(22, 22, 7) is True
    assert is_in_quiet_hours(0, 22, 7) is True
    assert is_in_quiet_hours(6, 22, 7) is True
    assert is_in_quiet_hours(7, 22, 7) is False
    assert is_in_quiet_hours(14, 22, 7) is False

    # Daytime window 13:00 -> 15:00
    assert is_in_quiet_hours(13, 13, 15) is True
    assert is_in_quiet_hours(15, 13, 15) is False

    # Equal start & end disables quiet hours
    assert is_in_quiet_hours(23, 22, 22) is False


def test_payload_sanitization_strips_secrets_emails_and_external_urls() -> None:
    clean = sanitize_push_payload(
        title="Alert for student@example.com",
        body="Token Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig leaked!",
        href="https://evil.example/phish",
        category="system",
    )
    assert "student@example.com" not in clean["title"]
    assert "eyJhbGciOiJIUzI1NiJ9" not in clean["body"]
    assert clean["href"] == "/student"

    bn_msg = build_localized_reminder("streak_at_risk", "bn")
    assert bn_msg["href"] == "/student/daily-plan"
    assert "টানা দিন" in bn_msg["title"]

    en_msg = build_localized_reminder("retention_due", "en")
    assert en_msg["href"] == "/student/retention"


def test_vapid_keypair_generator_produces_valid_b64url_keys() -> None:
    pub, priv = generate_vapid_keypair()
    assert len(pub) >= 80
    assert len(priv) >= 40
    assert "=" not in pub
    assert "=" not in priv


@pytest.mark.asyncio
async def test_push_send_revokes_410_gone_subscription_without_blocking() -> None:
    sub = PushSubscription(
        id=uuid4(),
        user_id=uuid4(),
        platform="web",
        endpoint_or_token="https://push.example.test/sub/expired-410",
        keys_json={"p256dh": "abc", "auth": "def"},
        locale="en",
    )

    class GoneTransport(PushSenderTransport):
        async def send(self, _sub: PushSubscription, _payload: dict[str, str]) -> PushSendResult:
            return PushSendResult(ok=False, status_code=410, should_revoke=True, reason="Gone")

    exec_result = MagicMock()
    exec_result.scalars.return_value.all.return_value = [sub]
    session = MagicMock()
    session.execute = AsyncMock(return_value=exec_result)
    session.commit = AsyncMock()
    session.add = MagicMock()

    service = PushNotificationService(
        session=session,
        settings=Settings(app_env="test"),
        transport=GoneTransport(Settings(app_env="test")),
    )
    sent, revoked = await service.send_best_effort_to_user(
        user_id=sub.user_id,
        title="Streak",
        body="Keep going!",
        href="/student",
        category="streak_reminder",
    )
    assert sent == 0
    assert revoked == 1
    assert sub.revoked_at is not None


@pytest.mark.asyncio
async def test_reminder_endpoint_requires_constant_time_secret_and_auth_on_user_routes() -> None:
    assert verify_reminder_secret("secret-123", "secret-123") is True
    assert verify_reminder_secret("wrong", "secret-123") is False
    assert verify_reminder_secret(None, "secret-123") is False

    settings = Settings(app_env="test", reminder_cron_secret=SecretStr("super-cron-secret"))
    app = create_app(settings=settings)
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://testserver"
    ) as client:
        # Wrong reminder secret -> 401
        bad = await client.post(
            "/api/v1/notifications/internal/send-reminders",
            headers={"X-Reminder-Secret": "wrong-secret"},
        )
        assert bad.status_code == 401

        # Protected user endpoints -> 401 without JWT
        for method, path in (
            ("POST", "/api/v1/notifications/push-subscriptions"),
            ("DELETE", "/api/v1/notifications/push-subscriptions"),
            ("GET", "/api/v1/notifications/preferences"),
            ("PUT", "/api/v1/notifications/preferences"),
        ):
            r = await client.request(
                method,
                path,
                json={"endpoint_or_token": "x" * 24, "platform": "web"}
                if method in ("POST", "DELETE")
                else ({} if method == "PUT" else None),
            )
            assert r.status_code == 401

        # Public push config returns no private key
        cfg = await client.get("/api/v1/notifications/push-config")
        assert cfg.status_code == 200
        body = cfg.json()
        assert "vapid_private_key" not in body
        assert body["web_push_enabled"] is False


def test_phase7_migration_enforces_rls_force_and_unique_endpoint() -> None:
    migration = (
        Path(__file__).resolve().parents[2]
        / "supabase"
        / "migrations"
        / "20261214000026_v2_push_subscriptions.sql"
    )
    sql = migration.read_text(encoding="utf-8")
    for table in ("push_subscriptions", "notification_preferences", "push_delivery_log"):
        assert f"ALTER TABLE public.{table} ENABLE ROW LEVEL SECURITY;" in sql
        assert f"ALTER TABLE public.{table} FORCE ROW LEVEL SECURITY;" in sql
    assert "UNIQUE (endpoint_or_token)" in sql
    assert "DROP TABLE" not in sql.upper()
