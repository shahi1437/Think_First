"""Live PostgreSQL async SQLAlchemy concurrency & fail-closed migration tests (PR #16).

Automatically skips cleanly in environments without a reachable PostgreSQL instance (such as
unit-only CI runners), and executes real multi-session concurrency assertions when local
Supabase/PostgreSQL is online.
"""

from __future__ import annotations

import asyncio
import os
import re
from datetime import UTC, datetime
from pathlib import Path
from typing import Any
from uuid import UUID, uuid4

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.database import normalize_database_url_and_connect_args
from app.models.classroom import Assignment, AssignmentSubmission, Course
from app.models.learning import Lesson, LessonVersion
from app.models.problems import Problem, ProblemVersion
from app.repositories.admin import AdminRepository
from app.repositories.classroom import ClassroomRepository
from app.repositories.problems import ProblemRepository

pytestmark = pytest.mark.live


def _is_live_opted_in() -> bool:
    for var_name in ("RUN_LIVE_INTEGRATION_TESTS", "RUN_LIVE_TESTS"):
        if os.getenv(var_name, "").strip().lower() in {"1", "true", "yes"}:
            return True
    return False


def _resolve_test_db_url() -> str | None:
    """Require explicit opt-in & dedicated test DB URL (never fall back to app DATABASE_URL)."""
    if not _is_live_opted_in():
        return None
    raw = (os.getenv("LIVE_TEST_DATABASE_URL") or "").strip()
    if not raw.startswith("postgresql"):
        pytest.fail(
            "RUN_LIVE_INTEGRATION_TESTS is enabled but LIVE_TEST_DATABASE_URL is missing or not a "
            "PostgreSQL URL."
        )
    return raw


async def _try_open_session_factory() -> tuple[Any, async_sessionmaker[AsyncSession]] | None:
    raw_url = _resolve_test_db_url()
    if raw_url is None:
        return None
    engine: Any | None = None
    failure_type: str | None = None
    try:
        norm_url, connect_args = normalize_database_url_and_connect_args(raw_url)
        engine = create_async_engine(norm_url, connect_args=connect_args, pool_pre_ping=True)
        async with engine.connect() as conn:
            await conn.execute(text("SELECT 1"))
    except Exception as exc:
        failure_type = type(exc).__name__
        if engine is not None:
            await engine.dispose()
    if failure_type is not None:
        pytest.fail(
            f"Opted-in live PostgreSQL test database could not be reached ({failure_type}). "
            "Verify LIVE_TEST_DATABASE_URL points to a running disposable PostgreSQL instance."
        )
    assert engine is not None
    factory = async_sessionmaker(engine, expire_on_commit=False, class_=AsyncSession)
    return engine, factory


async def _seed_temp_auth_user(session: AsyncSession, *, email_prefix: str) -> UUID:
    uid = uuid4()
    email = f"{email_prefix}-{uid.hex[:8]}@thinkfirst-conc.test"
    await session.execute(
        text(
            """
            INSERT INTO auth.users (
                id, instance_id, aud, role, email, encrypted_password,
                email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data
            ) VALUES (
                :uid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
                :email, '$2a$10$aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
                NOW(), NOW(), NOW(), '{}'::jsonb, '{}'::jsonb
            )
            """
        ),
        {"uid": uid, "email": email},
    )
    await session.execute(
        text(
            """
            INSERT INTO public.profiles (id, email, full_name, onboarding_completed)
            VALUES (:uid, :email, 'Concurrency Test User', true)
            ON CONFLICT (id) DO NOTHING
            """
        ),
        {"uid": uid, "email": email},
    )
    await session.commit()
    return uid


async def _cleanup_temp_auth_user(session: AsyncSession, uid: UUID) -> None:
    await session.execute(text("DELETE FROM auth.users WHERE id = :uid"), {"uid": uid})
    await session.commit()


@pytest.mark.asyncio
async def test_pg_concurrent_assignment_attempts_respect_max_attempts_with_stale_sessions() -> None:
    """PR #16 Thread #5: Pre-loaded stale ORM sessions cannot exceed assignment max_attempts."""
    opened = await _try_open_session_factory()
    if opened is None:
        pytest.skip("Local PostgreSQL is not reachable for concurrency integration test.")
    engine, session_factory = opened

    teacher_id: UUID | None = None
    student_id: UUID | None = None
    course_id: UUID | None = None
    problem_id: UUID | None = None
    try:
        async with session_factory() as setup:
            teacher_id = await _seed_temp_auth_user(setup, email_prefix="teacher-conc")
            student_id = await _seed_temp_auth_user(setup, email_prefix="student-conc")

            problem = Problem(slug=f"conc-prob-{uuid4().hex[:8]}", created_by=teacher_id)
            setup.add(problem)
            await setup.flush()
            problem_id = problem.id

            pver = ProblemVersion(
                problem_id=problem.id,
                version_number=1,
                title="Concurrency Problem",
                statement_md="Write a program that prints 1 to standard output.",
                difficulty="beginner",
                track_slug="absolute_beginner",
                mode="coding",
                status="published",
                time_limit_ms=2000,
                memory_limit_kb=131072,
            )
            setup.add(pver)
            await setup.flush()
            problem.current_published_version_id = pver.id

            course = Course(
                teacher_id=teacher_id,
                title="Concurrency Course",
                code=f"CONC-{uuid4().hex[:6].upper()}",
                description="Test",
            )
            setup.add(course)
            await setup.flush()
            course_id = course.id

            asg = Assignment(
                course_id=course.id,
                teacher_id=teacher_id,
                title="Max Attempts 1",
                instructions_md="Test",
                max_marks=10,
                max_attempts=1,
                status="published",
                published_at=datetime.now(UTC),
            )
            setup.add(asg)
            await setup.flush()

            sub = AssignmentSubmission(
                assignment_id=asg.id,
                course_id=course.id,
                student_id=student_id,
                status="in_progress",
                attempts_used=0,
            )
            setup.add(sub)
            await setup.commit()
            sub_id = sub.id
            pver_id = pver.id

        # Pre-load the SAME AssignmentSubmission (attempts_used=0) in TWO separate
        # expire_on_commit=False sessions BEFORE either calls record_assignment_attempt.
        async with session_factory() as s1, session_factory() as s2:
            repo1 = ClassroomRepository(s1)
            repo2 = ClassroomRepository(s2)
            stale_sub_1 = await repo1.get_assignment_submission_by_id(sub_id)
            stale_sub_2 = await repo2.get_assignment_submission_by_id(sub_id)
            assert stale_sub_1 is not None and stale_sub_1.attempts_used == 0
            assert stale_sub_2 is not None and stale_sub_2.attempts_used == 0

            async def _attempt(repo: ClassroomRepository, stale_sub: AssignmentSubmission) -> str:
                try:
                    await repo.record_assignment_attempt(
                        submission=stale_sub,
                        problem_id=problem_id,
                        problem_version_id=pver_id,
                        execution_submission_id=None,
                        language_slug="python",
                        source_code="print(1)",
                        student_notes="",
                        verdict="accepted",
                        passed_tests=1,
                        total_tests=1,
                        hints_used=0,
                        is_late=False,
                        max_attempts=1,
                        allow_resubmission_on_revision=False,
                    )
                    return "ok"
                except ValueError as exc:
                    return str(exc)

            outcomes = await asyncio.gather(
                _attempt(repo1, stale_sub_1),
                _attempt(repo2, stale_sub_2),
            )
            assert sorted(outcomes) == ["MAX_ATTEMPTS_REACHED", "ok"]

        async with session_factory() as verify:
            cnt = int(
                (
                    await verify.execute(
                        text(
                            "SELECT COUNT(*) FROM public.assignment_attempts "
                            "WHERE assignment_submission_id = :sid"
                        ),
                        {"sid": sub_id},
                    )
                ).scalar_one()
            )
            used = int(
                (
                    await verify.execute(
                        text(
                            "SELECT attempts_used FROM public.assignment_submissions "
                            "WHERE id = :sid"
                        ),
                        {"sid": sub_id},
                    )
                ).scalar_one()
            )
            assert cnt == 1
            assert used == 1
    finally:
        async with session_factory() as cleanup:
            if course_id is not None:
                await cleanup.execute(
                    text("DELETE FROM public.courses WHERE id = :cid"), {"cid": course_id}
                )
            if problem_id is not None:
                await cleanup.execute(
                    text("DELETE FROM public.problems WHERE id = :pid"), {"pid": problem_id}
                )
            await cleanup.commit()
            if student_id is not None:
                await _cleanup_temp_auth_user(cleanup, student_id)
            if teacher_id is not None:
                await _cleanup_temp_auth_user(cleanup, teacher_id)
        await engine.dispose()


@pytest.mark.asyncio
async def test_pg_concurrent_diagnostic_quota_reservation_enforces_exact_cap() -> None:
    """PR #16 Thread #1: Concurrent reserve_execution_quota calls never exceed per_minute_limit."""
    opened = await _try_open_session_factory()
    if opened is None:
        pytest.skip("Local PostgreSQL is not reachable for concurrency integration test.")
    engine, session_factory = opened

    student_id: UUID | None = None
    try:
        async with session_factory() as setup:
            student_id = await _seed_temp_auth_user(setup, email_prefix="quota-conc")

        async def _try_reserve() -> str:
            async with session_factory() as s:
                repo = ProblemRepository(s)
                try:
                    await repo.reserve_execution_quota(
                        student_id=student_id,
                        per_minute_limit=2,
                        daily_limit=10,
                        event_type="diagnostic.code_run",
                        metadata={"test": True},
                    )
                    return "allowed"
                except ValueError as exc:
                    return str(exc)

        results = await asyncio.gather(*[_try_reserve() for _ in range(6)])
        assert results.count("allowed") == 2
        assert results.count("RATE_LIMIT_EXCEEDED") == 4
    finally:
        async with session_factory() as cleanup:
            if student_id is not None:
                await cleanup.execute(
                    text("DELETE FROM public.learning_events WHERE student_id = :uid"),
                    {"uid": student_id},
                )
                await cleanup.commit()
                await _cleanup_temp_auth_user(cleanup, student_id)
        await engine.dispose()


@pytest.mark.asyncio
async def test_pg_set_lesson_status_conditional_update_preserves_newer_publish() -> None:
    """PR #16 Thread #14: Demoting v1 must never NULL current_published_version_id on v2."""
    opened = await _try_open_session_factory()
    if opened is None:
        pytest.skip("Local PostgreSQL is not reachable for concurrency integration test.")
    engine, session_factory = opened

    actor_id: UUID | None = None
    lesson_id: UUID | None = None
    try:
        async with session_factory() as setup:
            actor_id = await _seed_temp_auth_user(setup, email_prefix="lesson-conc")
            lesson = Lesson(
                slug=f"conc-lesson-{uuid4().hex[:8]}",
                language_slug="python",
                skill_slug="loops",
                display_order=1,
            )
            setup.add(lesson)
            await setup.flush()
            lesson_id = lesson.id

            v1 = LessonVersion(
                lesson_id=lesson.id,
                version_number=1,
                status="published",
                title_en="V1",
                title_bn="V1",
                summary_en="V1",
                summary_bn="V1",
                content_en_md="V1",
                content_bn_md="V1",
            )
            v2 = LessonVersion(
                lesson_id=lesson.id,
                version_number=2,
                status="published",
                title_en="V2",
                title_bn="V2",
                summary_en="V2",
                summary_bn="V2",
                content_en_md="V2",
                content_bn_md="V2",
            )
            setup.add_all([v1, v2])
            await setup.flush()
            # Commit V1 as the published version FIRST so the demotion session genuinely loads
            # a stale Lesson(current_published_version_id=v1.id) before V2 is published (CR5-11).
            lesson.current_published_version_id = v1.id
            await setup.commit()
            v1_id = v1.id
            v2_id = v2.id

        # Session 1 loads the lesson while V1 is still published (stale identity map state).
        async with session_factory() as s1:
            repo1 = AdminRepository(s1)
            stale_lesson = await s1.get(Lesson, lesson_id)
            v1_obj = await s1.get(LessonVersion, v1_id)
            assert stale_lesson is not None and v1_obj is not None
            assert stale_lesson.current_published_version_id == v1_id

            # Session 2 concurrently publishes V2 and advances the DB pointer to v2.id.
            async with session_factory() as s2:
                repo2 = AdminRepository(s2)
                lesson_s2 = await s2.get(Lesson, lesson_id)
                v2_obj = await s2.get(LessonVersion, v2_id)
                assert lesson_s2 is not None and v2_obj is not None
                await repo2.set_lesson_status(
                    lesson=lesson_s2,
                    version=v2_obj,
                    status_value="published",
                    actor_id=actor_id,
                )

            # Session 1 now demotes V1 using its stale Lesson object; conditional UPDATE MUST
            # leave lessons.current_published_version_id pointing to v2_id!
            await repo1.set_lesson_status(
                lesson=stale_lesson,
                version=v1_obj,
                status_value="draft",
                actor_id=actor_id,
            )
            assert stale_lesson.current_published_version_id == v2_id

        async with session_factory() as verify:
            pub_id = (
                await verify.execute(
                    text("SELECT current_published_version_id FROM public.lessons WHERE id = :lid"),
                    {"lid": lesson_id},
                )
            ).scalar_one()
            assert pub_id == v2_id
    finally:
        async with session_factory() as cleanup:
            if lesson_id is not None:
                await cleanup.execute(
                    text("DELETE FROM public.lessons WHERE id = :lid"), {"lid": lesson_id}
                )
                await cleanup.commit()
            if actor_id is not None:
                await _cleanup_temp_auth_user(cleanup, actor_id)
        await engine.dispose()


@pytest.mark.asyncio
async def test_pg_migration_0012_fail_closed_guard_aborts_on_ownership_conflict() -> None:
    """PR #16 Task 4: Migration 0012 preflight DO block aborts on conflicting ownership."""
    opened = await _try_open_session_factory()
    if opened is None:
        pytest.skip("Local PostgreSQL is not reachable for migration preflight test.")
    engine, session_factory = opened

    repo_root = Path(__file__).resolve().parents[2]
    mig12_sql = (
        repo_root
        / "supabase"
        / "migrations"
        / "20261129000012_harden_rls_security_definer_and_constraints.sql"
    ).read_text(encoding="utf-8")

    # Extract the exact fail-closed ownership preflight DECLARE..END block from Migration 0012
    match = re.search(
        r"DECLARE\s+v_bad_submissions BIGINT;.*?END;",
        mig12_sql,
        flags=re.DOTALL,
    )
    assert match is not None, "Fail-closed ownership preflight block missing from migration 0012"
    guard_do_sql = f"DO $$ {match.group(0)} $$;"

    student_a: UUID | None = None
    student_b: UUID | None = None
    try:
        async with session_factory() as setup:
            student_a = await _seed_temp_auth_user(setup, email_prefix="mig-own-a")
            student_b = await _seed_temp_auth_user(setup, email_prefix="mig-own-b")

        # Inside a rolled-back transaction, drop the composite FK temporarily, insert a
        # cross-user daily_plan_task mismatch, and prove Migration 0012's guard ABORTS!
        async with engine.connect() as conn:
            tx = await conn.begin()
            try:
                await conn.execute(
                    text(
                        "ALTER TABLE public.daily_plan_tasks "
                        "DROP CONSTRAINT IF EXISTS fk_daily_plan_tasks_plan_student"
                    )
                )
                plan_id = uuid4()
                await conn.execute(
                    text(
                        """
                        INSERT INTO public.daily_learning_plans (
                            id, student_id, language_slug, plan_date, version_number,
                            selected_track_slug, available_minutes, generation_reason_en,
                            generation_reason_bn, is_active
                        ) VALUES (
                            :pid, :sa, 'python', CURRENT_DATE, 99,
                            'absolute_beginner', 30, 'test', 'test', false
                        )
                        """
                    ),
                    {"pid": plan_id, "sa": student_a},
                )
                await conn.execute(
                    text(
                        """
                        INSERT INTO public.daily_plan_tasks (
                            plan_id, student_id, task_order, task_type, target_id, target_slug,
                            title_en, title_bn, reason_en, reason_bn, href,
                            estimated_minutes, status
                        ) VALUES (
                            :pid, :sb, 1, 'lesson', 'les-1', 'loops',
                            'Mismatch', 'Mismatch', 'test', 'test', '/student',
                            10, 'pending'
                        )
                        """
                    ),
                    {"pid": plan_id, "sb": student_b},
                )

                with pytest.raises(Exception, match="fail-closed ownership preflight"):
                    await conn.execute(text(guard_do_sql))
            finally:
                await tx.rollback()
    finally:
        async with session_factory() as cleanup:
            if student_a is not None:
                await _cleanup_temp_auth_user(cleanup, student_a)
            if student_b is not None:
                await _cleanup_temp_auth_user(cleanup, student_b)
        await engine.dispose()
