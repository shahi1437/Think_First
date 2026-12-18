"""Stage 6.5 tests: server-verified certificate issuance & opt-in public visibility."""

from __future__ import annotations

from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock
from uuid import uuid4

import pytest

from app.api.v1.certificates import (
    CertificateIssueRequest,
    issue_certificate,
    list_my_certificates,
    verify_public_certificate,
)
from app.core.errors import AppError

MIG_0034 = (
    Path(__file__).resolve().parents[2]
    / "supabase"
    / "migrations"
    / "20261217000034_completion_certificates.sql"
)


def test_migration_0034_prevents_student_self_insert_and_defaults_private() -> None:
    sql = MIG_0034.read_text(encoding="utf-8")
    assert "is_public boolean NOT NULL DEFAULT false" in sql
    assert "REVOKE INSERT, DELETE ON public.completion_certificates" in sql
    assert "FORCE ROW LEVEL SECURITY" in sql


@pytest.mark.asyncio
async def test_issue_certificate_rejects_incomplete_path() -> None:
    user = SimpleNamespace(id=uuid4(), full_name="Rafi", roles=["student"])
    fake_res = SimpleNamespace(
        mappings=lambda: SimpleNamespace(one=lambda: {"total_lessons": 8, "completed_lessons": 7})
    )
    session = SimpleNamespace(execute=AsyncMock(return_value=fake_res), commit=AsyncMock())

    with pytest.raises(AppError) as exc_info:
        await issue_certificate(
            payload=CertificateIssueRequest(track_slug="absolute_beginner"),
            user=user,  # type: ignore[arg-type]
            session=session,  # type: ignore[arg-type]
        )
    assert exc_info.value.code == "PATH_NOT_COMPLETED"
    assert exc_info.value.status_code == 409


@pytest.mark.asyncio
async def test_verify_public_certificate_returns_404_when_private_or_missing() -> None:
    fake_res = SimpleNamespace(mappings=lambda: SimpleNamespace(first=lambda: None))
    session = SimpleNamespace(execute=AsyncMock(return_value=fake_res))

    with pytest.raises(AppError) as exc_info:
        await verify_public_certificate(
            verification_code="TF-private-code",
            session=session,  # type: ignore[arg-type]
        )
    assert exc_info.value.status_code == 404


@pytest.mark.asyncio
async def test_list_my_certificates_returns_only_authenticated_users_certs() -> None:
    user = SimpleNamespace(id=uuid4(), full_name="Nadia", roles=["student"])
    fake_res = SimpleNamespace(mappings=lambda: SimpleNamespace(all=lambda: []))
    session = SimpleNamespace(execute=AsyncMock(return_value=fake_res))

    rows = await list_my_certificates(
        user=user,  # type: ignore[arg-type]
        session=session,  # type: ignore[arg-type]
    )
    assert rows == []
    assert session.execute.await_count == 1
