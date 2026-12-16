"""Regression tests for the V2 security review: push targets, class links and report handling."""

from __future__ import annotations

import json
from datetime import UTC, datetime
from types import SimpleNamespace
from typing import Any
from unittest.mock import AsyncMock, MagicMock
from uuid import uuid4

import pytest
import sentry_sdk
from httpx import ASGITransport, AsyncClient
from pydantic import SecretStr, ValidationError
from scripts.generate_vapid_keys import generate_vapid_keypair
from sentry_sdk.transport import Transport

from app.core.config import Settings
from app.core.errors import AppError
from app.core.monitoring import init_error_reporting
from app.main import create_app
from app.models.base import Base
from app.models.identity import AuditLog
from app.models.notifications import PushSubscription
from app.models.social import SocialReport, StudyGroup
from app.repositories.identity import UserRecord
from app.schemas.notifications import PushSubscriptionCreateRequest, is_push_service_url
from app.schemas.social import (
    SocialModerationRequest,
    SocialReportRequest,
    StudyGroupCreateRequest,
)
from app.services.account_export import _OWNER_AND_COLUMNS
from app.services.notifications.push_service import PushSenderTransport
from app.services.notifications.vapid import vapid_key_pair
from app.services.social import service as social_module
from app.services.social.service import SocialService


def _user(*roles: str) -> UserRecord:
    return UserRecord(
        id=uuid4(),
        email="person@example.edu",
        full_name="Person",
        avatar_url=None,
        roles=roles,
        onboarding_completed=True,
        onboarding_completed_at=None,
        created_at=datetime.now(UTC),
    )


@pytest.mark.parametrize(
    "url",
    [
        "https://fcm.googleapis.com/fcm/send/abc",
        "https://updates.push.services.mozilla.com/wpush/v2/abc",
        "https://web.push.apple.com/abc",
        "https://wns2-sg2p.notify.windows.com/w/?token=abc",
    ],
)
def test_real_push_services_are_accepted(url: str) -> None:
    assert is_push_service_url(url)
    assert PushSubscriptionCreateRequest(platform="web", endpoint_or_token=url)


@pytest.mark.parametrize(
    "url",
    [
        "http://fcm.googleapis.com/fcm/send/abc",
        "https://169.254.169.254/latest/meta-data",
        "https://localhost:8000/api/v1/health",
        "https://fcm.googleapis.com.attacker.example/send",
        "https://evilfcm.googleapis.com.example/send",
        "https://notfcm.googleapis.com@10.0.0.1/send",
        "https://fcm.googleapis.com:8443/fcm/send/abc",
        "https://fcm.googleapis.com:bad/fcm/send/abc",
    ],
)
def test_other_addresses_cannot_become_push_targets(url: str) -> None:
    assert not is_push_service_url(url)
    with pytest.raises(ValidationError):
        PushSubscriptionCreateRequest(platform="web", endpoint_or_token=url)


@pytest.mark.asyncio
async def test_stored_bad_push_target_is_revoked_without_a_request() -> None:
    transport = PushSenderTransport(Settings(app_env="test", vapid_private_key=SecretStr("s" * 40)))
    sub = PushSubscription(
        user_id=uuid4(), platform="web", endpoint_or_token="https://10.0.0.1/hook", keys_json={}
    )
    result = await transport.send(sub, {"title": "t", "body": "b", "href": "/", "category": "c"})
    assert result.ok is False
    assert result.should_revoke is True
    assert result.reason == "endpoint_not_allowed"


@pytest.mark.asyncio
async def test_group_cannot_be_linked_to_a_class_the_learner_is_not_in() -> None:
    social_module._GROUP_CREATE_RATE_LIMITER._buckets.clear()
    owned, course = MagicMock(), MagicMock()
    owned.scalar_one.return_value = 0
    course.scalar_one_or_none.return_value = None
    session = MagicMock()
    session.execute = AsyncMock(side_effect=[owned, course])
    with pytest.raises(AppError) as error:
        await SocialService(session=session).create_study_group(
            user=_user("student"),
            payload=StudyGroupCreateRequest(name="Loops club", course_id=uuid4()),
        )
    assert error.value.status_code == 404
    session.add.assert_not_called()


@pytest.mark.asyncio
async def test_reports_need_a_real_target_and_are_rate_limited() -> None:
    social_module._REPORT_RATE_LIMITER._buckets.clear()
    session = MagicMock()
    session.get = AsyncMock(return_value=None)
    service, user = SocialService(session=session), _user("student")
    payload = SocialReportRequest(target_user_id=uuid4(), reason="Bad name")
    codes = []
    for _ in range(11):
        with pytest.raises(AppError) as error:
            await service.submit_report(user=user, payload=payload)
        codes.append(error.value.status_code)
    assert codes == [404] * 10 + [429]


@pytest.mark.asyncio
async def test_admin_closes_a_report_with_an_audit_entry() -> None:
    report = SocialReport(id=uuid4(), reporter_user_id=uuid4(), reason="Bad name", status="open")
    session = MagicMock()
    session.get = AsyncMock(return_value=report)
    session.commit = AsyncMock()
    admin = _user("admin")
    await SocialService(session=session).resolve_report(
        admin=admin, report_id=report.id, status="reviewed"
    )
    assert (report.status, report.reviewed_by) == ("reviewed", admin.id)
    assert isinstance(session.add.call_args.args[0], AuditLog)


@pytest.mark.asyncio
async def test_moderator_cannot_leave_a_group_without_an_owner() -> None:
    owner_id = uuid4()
    group = StudyGroup(id=uuid4(), name="Loops", description="", owner_user_id=owner_id)
    session = MagicMock()
    session.get = AsyncMock(return_value=group)
    with pytest.raises(AppError) as error:
        await SocialService(session=session).moderate_group(
            moderator=_user("admin"),
            group_id=group.id,
            payload=SocialModerationRequest(
                action="remove_member", target_user_id=owner_id, reason="Rude name"
            ),
        )
    assert error.value.status_code == 409


@pytest.mark.asyncio
async def test_web_push_is_really_signed_and_encrypted(monkeypatch: pytest.MonkeyPatch) -> None:
    """The push library must be installed and accept the keys that our own script generates."""
    _, private_key = generate_vapid_keypair()
    browser_public, _ = generate_vapid_keypair()
    sent: dict[str, Any] = {}

    def fake_post(url: str, **kwargs: Any) -> SimpleNamespace:
        sent.update(url=url, **kwargs)
        return SimpleNamespace(status_code=201, text="", headers={})

    monkeypatch.setattr("requests.post", fake_post)
    transport = PushSenderTransport(
        Settings(app_env="test", vapid_private_key=SecretStr(private_key))
    )
    sub = PushSubscription(
        user_id=uuid4(),
        platform="web",
        endpoint_or_token="https://fcm.googleapis.com/fcm/send/abc",
        keys_json={"p256dh": browser_public, "auth": "c2l4dGVlbi1ieXRlLWtleQ"},
    )
    result = await transport.send(
        sub, {"title": "Streak", "body": "Keep going", "href": "/student", "category": "streak"}
    )
    assert result.ok is True, result.reason
    assert "vapid" in sent["headers"]["authorization"].lower()
    assert b"Keep going" not in sent["data"]


def test_export_columns_exist_and_never_include_answer_keys() -> None:
    tables = {table.name: table for table in Base.metadata.tables.values()}
    hidden = {"question_queue", "execution_evidence", "keys_json", "endpoint_or_token"}
    for name, (owner, columns, newest) in _OWNER_AND_COLUMNS.items():
        names = {column.strip() for column in columns.split(",")}
        assert names | {owner, newest} <= set(tables[name].columns.keys()), name
        assert not names & hidden


@pytest.mark.asyncio
async def test_error_report_carries_no_learner_data() -> None:
    events: list[dict[str, Any]] = []
    # Random, because the report contains lines of this file.
    email, row, token, password, query = (uuid4().hex for _ in range(5))
    settings = Settings(app_env="test", sentry_dsn=SecretStr("https://key@sentry.example/1"))
    assert init_error_reporting(settings) is False

    class Memory(Transport):
        def capture_envelope(self, envelope: Any) -> None:
            events.extend(item.payload.json for item in envelope.items if item.type == "event")

    try:
        assert init_error_reporting(settings, transport=Memory) is True
        app = create_app(settings=settings)

        @app.post("/boom")
        async def boom() -> None:
            raise RuntimeError(f"Key (email)=({email}@example.edu) exists\n[parameters: {row}]")

        async with AsyncClient(
            transport=ASGITransport(app=app, raise_app_exceptions=False),
            base_url="http://testserver",
        ) as client:
            response = await client.post(
                f"/boom?token={query}",
                json={"password": password},
                headers={"Authorization": f"Bearer {token}"},
            )
        assert response.status_code == 500
    finally:
        sentry_sdk.init()
    assert len(events) >= 1
    sent = json.dumps(events)
    for private in (email, row, token, password, query):
        assert private not in sent


def test_one_secret_is_enough_for_web_push() -> None:
    def keys(secret: str) -> tuple[str, str] | None:
        return vapid_key_pair(Settings(app_env="test", vapid_private_key=SecretStr(secret)))

    public_key, private_key = generate_vapid_keypair()
    assert keys(private_key) == (public_key, private_key)
    # Render's "Generate" button gives ordinary base64 of 32 random bytes.
    standard = private_key.replace("-", "+").replace("_", "/") + "="
    assert keys(standard) == (public_key, private_key)
    other = keys("any long random text that the owner typed in")
    assert other is not None
    assert len(other[0]) == 87
    assert keys("too short") is None
    assert vapid_key_pair(Settings(app_env="test")) is None
