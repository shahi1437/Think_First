from datetime import UTC, datetime
from unittest.mock import AsyncMock, Mock
from uuid import uuid4

import httpx
import pytest
from pydantic import SecretStr

from app.core.config import Settings
from app.core.errors import AppError
from app.repositories.identity import UserRecord
from app.services.account_deletion import AccountDeletionService


def _user(*roles):
    return UserRecord(
        id=uuid4(),
        email="student@example.test",
        full_name="Example",
        avatar_url=None,
        roles=list(roles),
        onboarding_completed=True,
        onboarding_completed_at=None,
        created_at=datetime.now(UTC),
    )


def _service(responses):
    settings = Settings(
        app_env="test",
        supabase_url="http://127.0.0.1:54321",
        supabase_service_role_key=SecretStr("service-key"),
    )
    session = Mock(execute=AsyncMock(), commit=AsyncMock(), add=Mock())
    service = AccountDeletionService(session, settings)
    service._call = AsyncMock(side_effect=responses)
    return service, session


async def test_deletes_photos_then_hands_over_groups_then_removes_the_login():
    user = _user("student")
    service, session = _service(
        [
            httpx.Response(200, json={}),
            httpx.Response(200, json=[{"name": "a.webp"}]),
            httpx.Response(200, json=[]),
            httpx.Response(200, json={}),
        ]
    )
    await service.delete(user, "right")

    calls = [(c.args[0], c.args[1]) for c in service._call.await_args_list]
    assert calls[-1] == ("DELETE", f"/auth/v1/admin/users/{user.id}")
    assert service._call.await_args_list[2].kwargs["json"] == {"prefixes": [f"{user.id}/a.webp"]}
    session.execute.assert_awaited_once()
    session.commit.assert_awaited_once()
    audit = session.add.call_args.args[0]
    assert audit.metadata_json == {}
    assert user.email not in repr(audit.__dict__)


async def test_wrong_password_changes_nothing():
    service, session = _service([httpx.Response(400, json={"error": "invalid_grant"})])
    with pytest.raises(AppError) as error:
        await service.delete(_user("student"), "wrong")
    assert error.value.code == "WRONG_PASSWORD"
    session.execute.assert_not_awaited()
    session.commit.assert_not_awaited()
    assert service._call.await_count == 1


@pytest.mark.parametrize("roles", [("teacher",), ("student", "teacher"), ("student", "admin")])
async def test_staff_accounts_are_refused_before_any_request(roles):
    service, _ = _service([])
    with pytest.raises(AppError) as error:
        await service.delete(_user(*roles), "right")
    assert error.value.code == "ACCOUNT_DELETION_NEEDS_ADMIN"
    service._call.assert_not_awaited()


async def test_login_removal_failure_is_reported_not_hidden():
    service, _ = _service(
        [
            httpx.Response(200, json={}),
            httpx.Response(200, json=[]),
            httpx.Response(500, json={}),
        ]
    )
    with pytest.raises(AppError) as error:
        await service.delete(_user("student"), "right")
    assert error.value.status_code == 503
