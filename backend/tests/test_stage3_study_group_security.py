"""Stage 3 security tests for study group trigger function privileges & RLS helper guards."""

from __future__ import annotations

from pathlib import Path

MIGRATIONS_DIR = Path(__file__).resolve().parents[2] / "supabase" / "migrations"


def test_migration_0031_revokes_trigger_execute_and_hardens_membership_helper() -> None:
    mig = MIGRATIONS_DIR / "20261217000031_revoke_study_group_trigger_execute.sql"
    assert mig.exists(), "Migration 0031 must exist"
    sql = mig.read_text(encoding="utf-8")

    # 1. Both trigger functions must have EXECUTE revoked from PUBLIC, anon, authenticated
    assert (
        "REVOKE ALL ON FUNCTION public.enforce_study_group_creation_limit()" in sql
        and "FROM PUBLIC, anon, authenticated;" in sql
    )
    assert "REVOKE ALL ON FUNCTION public.enforce_study_group_member_limit()" in sql

    # 2. is_study_group_member must enforce caller-identity guard to prevent cross-user probing
    assert "CREATE OR REPLACE FUNCTION public.is_study_group_member(" in sql
    assert "p_user_id = (SELECT auth.uid())" in sql
    assert "'service_role'" in sql

    # 3. RLS helper functions must NOT have authenticated revoked
    assert "GRANT EXECUTE ON FUNCTION public.is_study_group_member(uuid, uuid)" in sql
    assert "TO authenticated, service_role;" in sql
    for helper in ("has_role", "is_course_teacher", "is_enrolled_student"):
        assert f"REVOKE ALL ON FUNCTION public.{helper}" not in sql
