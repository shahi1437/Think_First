"""V2 Phase 10 Social tests: opt-in privacy, blocks, profanity, hashed invites, moderation & RLS."""

from __future__ import annotations

from datetime import UTC, datetime
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock
from uuid import uuid4

import pytest
from httpx import ASGITransport, AsyncClient

from app.core.errors import AppError
from app.main import create_app
from app.models.identity import AuditLog
from app.models.social import StudyGroup
from app.repositories.identity import UserRecord
from app.schemas.social import SocialModerationRequest, StudyGroupCreateRequest
from app.services.social import service as social_module
from app.services.social.service import (
    SocialService,
    contains_profanity,
    generate_invite_code,
    hash_invite_code,
)


def test_profanity_filter_catches_en_and_bn_and_allows_clean_names() -> None:
    assert contains_profanity("Python Loops Squad") is False
    assert contains_profanity("ঢাকা কোডিং ক্লাব") is False
    assert contains_profanity("Some shit group") is True
    assert contains_profanity("বাজে হারামজাদা গ্রুপ") is True


def test_invite_code_hashing_is_case_insensitive_and_non_reversible() -> None:
    code = generate_invite_code()
    assert len(code) == 8
    h1 = hash_invite_code(code)
    h2 = hash_invite_code(code.lower())
    assert h1 == h2
    assert code not in h1


def _make_user(*, email: str, full_name: str, roles: tuple[str, ...]) -> UserRecord:
    return UserRecord(
        id=uuid4(),
        email=email,
        full_name=full_name,
        avatar_url=None,
        roles=roles,
        onboarding_completed=True,
        onboarding_completed_at=None,
        created_at=datetime.now(UTC),
    )


@pytest.mark.asyncio
async def test_study_group_join_rate_limit_and_profanity_rejection() -> None:
    social_module._JOIN_CODE_RATE_LIMITER._buckets.clear()
    social_module._GROUP_CREATE_RATE_LIMITER._buckets.clear()

    user = _make_user(email="student@example.edu", full_name="Amina", roles=("student",))
    session = MagicMock()
    exec_none = MagicMock()
    exec_none.scalar_one_or_none.return_value = None
    session.execute = AsyncMock(return_value=exec_none)

    svc = SocialService(session=session)

    # Profanity rejected on group creation
    with pytest.raises(AppError) as exc_info:
        await svc.create_study_group(
            user=user,
            payload=StudyGroupCreateRequest(name="Bad bitch club"),
        )
    assert exc_info.value.status_code == 422

    # 10 invalid invite tries -> 404, 11th hits 429 rate limit
    for _ in range(10):
        with pytest.raises(AppError) as err:
            await svc.join_study_group(user=user, invite_code="BADCODE1")
        assert err.value.status_code == 404

    with pytest.raises(AppError) as rate_err:
        await svc.join_study_group(user=user, invite_code="BADCODE1")
    assert rate_err.value.status_code == 429


@pytest.mark.asyncio
async def test_teacher_admin_moderation_writes_audit_log_and_blocks_non_moderators() -> None:
    gid = uuid4()
    group = StudyGroup(
        id=gid,
        name="CS101 Loops",
        description="",
        owner_user_id=uuid4(),
        course_id=None,
        invite_code_hash="abc123",
        max_members=20,
        is_archived=False,
    )
    added_rows: list[object] = []
    session = MagicMock()
    session.get = AsyncMock(return_value=group)
    session.add = MagicMock(side_effect=lambda obj: added_rows.append(obj))
    session.commit = AsyncMock()
    svc = SocialService(session=session)

    student = _make_user(email="s@example.edu", full_name="Student", roles=("student",))
    with pytest.raises(AppError) as forbidden:
        await svc.moderate_group(
            moderator=student,
            group_id=gid,
            payload=SocialModerationRequest(action="archive_group", reason="Spam group name"),
        )
    assert forbidden.value.status_code == 403

    admin = _make_user(email="admin@example.edu", full_name="Admin", roles=("admin",))
    res = await svc.moderate_group(
        moderator=admin,
        group_id=gid,
        payload=SocialModerationRequest(action="archive_group", reason="Spam group name"),
    )
    assert res["status"] == "moderated"
    assert group.is_archived is True
    assert any(isinstance(r, AuditLog) for r in added_rows)


@pytest.mark.asyncio
async def test_social_endpoints_require_auth() -> None:
    app = create_app()
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://testserver"
    ) as client:
        for method, path in (
            ("GET", "/api/v1/social/leaderboard"),
            ("PUT", "/api/v1/social/privacy"),
            ("GET", "/api/v1/social/study-groups"),
            ("POST", "/api/v1/social/study-groups"),
            ("POST", "/api/v1/social/study-groups/join"),
            ("POST", "/api/v1/social/blocks"),
            ("POST", "/api/v1/social/reports"),
        ):
            resp = await client.request(method, path, json={} if method != "GET" else None)
            assert resp.status_code == 401


def test_phase10_migration_enforces_opt_in_default_false_rls_and_search_path() -> None:
    migration = (
        Path(__file__).resolve().parents[2]
        / "supabase"
        / "migrations"
        / "20261214000028_v2_social_leaderboard_and_groups.sql"
    )
    sql = migration.read_text(encoding="utf-8")
    assert "show_on_leaderboard boolean NOT NULL DEFAULT false" in sql
    assert "sps.show_on_leaderboard = true" in sql
    assert "p.email" not in sql.lower()
    for table in (
        "social_privacy_settings",
        "study_groups",
        "study_group_members",
        "social_blocks",
        "social_reports",
    ):
        assert f"ALTER TABLE public.{table} ENABLE ROW LEVEL SECURITY;" in sql
        assert f"ALTER TABLE public.{table} FORCE ROW LEVEL SECURITY;" in sql
    assert sql.count("SET search_path = public, pg_temp") >= 3
    assert "DROP TABLE" not in sql.upper()
