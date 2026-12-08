"""Regression tests for N+1 elimination, index migration safety, and HTTP/TTL caching."""

from __future__ import annotations

import re
from datetime import UTC, datetime, timedelta
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock
from uuid import uuid4

import httpx
import pytest

from app.api.v1.deps import get_current_user, get_problem_service
from app.core.config import Settings
from app.core.database import get_db_manager
from app.main import create_app
from app.repositories.identity import PreferencesRecord, UserRecord
from app.schemas.problems import (
    LanguageItem,
    PublicTestCaseView,
    StudentLanguageVariantView,
    StudentProblemDetail,
)
from app.services.classroom.assignment_service import AssignmentService
from app.services.growth.retention_service import RetentionVerificationService
from app.services.learning.diagnostics_service import DiagnosticAssessmentService
from app.services.learning.journey_engine import LearningJourneyService
from app.services.learning.recommendations_service import AdaptiveRecommendationService
from app.services.learning.skill_graph import SkillGraphService
from app.services.mentor.rag_service import RagKnowledgeService
from app.services.notifications.service import NotificationService


def _fake_student() -> UserRecord:
    now = datetime.now(UTC)
    uid = uuid4()
    return UserRecord(
        id=uid,
        email="student.perf@thinkfirst.edu",
        full_name="Perf Student",
        roles=["student"],
        onboarding_completed=True,
        onboarding_completed_at=now,
        created_at=now,
        avatar_url=None,
        preferences=PreferencesRecord(
            user_id=uid,
            programming_experience="beginner",
            preferred_language="python",
            learning_goal="university_coursework",
            daily_practice_minutes=30,
            preferred_explanation_language="en",
            starting_preference="guided_beginner",
            recommended_entry_track="foundation_lessons",
            active_language_slug="python",
        ),
    )


def _fake_teacher() -> UserRecord:
    now = datetime.now(UTC)
    return UserRecord(
        id=uuid4(),
        email="teacher.perf@thinkfirst.edu",
        full_name="Perf Teacher",
        roles=["student", "teacher"],
        onboarding_completed=True,
        onboarding_completed_at=now,
        created_at=now,
        avatar_url=None,
        preferences=None,
    )


@pytest.mark.asyncio
async def test_skill_graph_sync_eliminates_n_plus_one_queries() -> None:
    """N=20 verified independent attempts must execute O(1) batched reads, not 1+4N."""
    student_id = uuid4()
    attempts_ctx = [
        (
            SimpleNamespace(
                id=uuid4(),
                outcome="verified_independent",
                passed_tests=5,
                total_tests=5,
                hints_used=0,
            ),
            "loops" if i % 2 == 0 else "conditionals",
        )
        for i in range(20)
    ]

    learning_repo = SimpleNamespace(
        list_student_skill_states=AsyncMock(
            return_value=[
                SimpleNamespace(skill_slug="loops", state="transferred"),
                SimpleNamespace(skill_slug="conditions", state="retained"),
            ]
        ),
        get_student_skill_state=AsyncMock(
            side_effect=AssertionError("Per-attempt get_student_skill_state N+1 must not run")
        ),
    )
    mentor_repo = SimpleNamespace(
        list_verified_independent_attempts_with_context=AsyncMock(return_value=attempts_ctx),
        list_verification_attempts=AsyncMock(
            side_effect=AssertionError("Unbatched list_verification_attempts must not run")
        ),
        get_verification_link_by_id=AsyncMock(
            side_effect=AssertionError("Per-attempt get_verification_link_by_id N+1 must not run")
        ),
    )
    problem_repo = SimpleNamespace(
        get_submission_by_id=AsyncMock(
            side_effect=AssertionError("Per-attempt get_submission_by_id N+1 must not run")
        )
    )

    svc = SkillGraphService(
        learning_repo=learning_repo,  # type: ignore[arg-type]
        mentor_repo=mentor_repo,  # type: ignore[arg-type]
        problem_repo=problem_repo,  # type: ignore[arg-type]
    )
    await svc.sync_phase3_and_phase4_evidence(student_id, language_slug="python")

    assert mentor_repo.list_verified_independent_attempts_with_context.await_count == 1
    assert learning_repo.list_student_skill_states.await_count == 1


@pytest.mark.asyncio
async def test_teacher_notifications_sync_eliminates_n_plus_one_per_assignment() -> None:
    """N=15 assignments must load pending submissions in 1 batched query instead of 4N queries."""
    teacher = _fake_teacher()
    course_id = uuid4()
    assignments = [SimpleNamespace(id=uuid4(), title=f"Assignment {i}") for i in range(15)]
    pending_subs = [
        (
            SimpleNamespace(
                id=uuid4(),
                assignment_id=assignments[i].id,
                student_id=uuid4(),
                status="submitted",
                attempts_used=1,
            ),
            "accepted",
        )
        for i in range(5)
    ]

    notif_repo = SimpleNamespace(
        bulk_upsert_notifications_by_source_key=AsyncMock(return_value=5),
    )
    classroom_repo = SimpleNamespace(
        list_teacher_courses=AsyncMock(return_value=[SimpleNamespace(id=course_id)]),
        list_assignments_for_courses=AsyncMock(return_value=assignments),
        list_pending_grading_submissions_for_assignments=AsyncMock(return_value=pending_subs),
        list_submissions_for_assignment=AsyncMock(
            side_effect=AssertionError("Per-assignment N+1 query must not run")
        ),
    )

    svc = NotificationService(
        notification_repo=notif_repo,  # type: ignore[arg-type]
        classroom_repo=classroom_repo,  # type: ignore[arg-type]
    )
    await svc._sync_teacher_notifications(teacher)

    assert classroom_repo.list_pending_grading_submissions_for_assignments.await_count == 1
    assert notif_repo.bulk_upsert_notifications_by_source_key.await_count == 1
    rows_passed = notif_repo.bulk_upsert_notifications_by_source_key.await_args.args[0]
    assert len(rows_passed) == 5


@pytest.mark.asyncio
async def test_retention_overview_and_sync_eliminate_n_plus_one_queries() -> None:
    """N=10 retention schedules must use 1 bulk due UPDATE and 1 batched problem fetch."""
    student = _fake_student()
    now = datetime.now(UTC)
    problem_ids = [uuid4() for _ in range(10)]
    schedules = [
        SimpleNamespace(
            id=uuid4(),
            student_id=student.id,
            language_slug="python",
            skill_slug=f"skill_{i}",
            problem_id=problem_ids[i],
            source_evidence_type="zero_hint_submit",
            source_verified_at=now - timedelta(hours=30),
            due_at=now - timedelta(hours=2),
            interval_hours=24,
            status="scheduled",
            last_attempt_at=None,
            created_at=now - timedelta(hours=30),
        )
        for i in range(10)
    ]
    due_schedules = [SimpleNamespace(**{**s.__dict__, "status": "due"}) for s in schedules]
    problems_map = {
        pid: (
            SimpleNamespace(id=pid, slug=f"prob-{idx}"),
            SimpleNamespace(
                id=uuid4(),
                title=f"Problem {idx}",
                status="published",
                variants=[
                    SimpleNamespace(
                        language_slug="python",
                        buggy_starter_code="print(1)",
                        starter_code="print(1)",
                    )
                ],
            ),
        )
        for idx, pid in enumerate(problem_ids)
    }

    growth_repo = SimpleNamespace(
        list_retention_schedules=AsyncMock(side_effect=[schedules, due_schedules]),
        bulk_mark_retention_schedules_due=AsyncMock(return_value=10),
        update_retention_schedule=AsyncMock(
            side_effect=AssertionError("Per-schedule UPDATE N+1 must not run")
        ),
        list_retention_attempts=AsyncMock(return_value=[]),
    )
    learning_repo = SimpleNamespace(
        list_student_skill_states=AsyncMock(return_value=[]),
        list_skill_nodes=AsyncMock(return_value=[]),
    )
    problem_repo = SimpleNamespace(
        get_published_problems_by_ids=AsyncMock(return_value=problems_map),
        get_published_problem=AsyncMock(
            side_effect=AssertionError("Per-schedule get_published_problem N+1 must not run")
        ),
    )
    skill_graph = SimpleNamespace(sync_phase3_and_phase4_evidence=AsyncMock())

    svc = RetentionVerificationService(
        growth_repo=growth_repo,  # type: ignore[arg-type]
        learning_repo=learning_repo,  # type: ignore[arg-type]
        problem_repo=problem_repo,  # type: ignore[arg-type]
        mentor_repo=SimpleNamespace(),  # type: ignore[arg-type]
        skill_graph_service=skill_graph,  # type: ignore[arg-type]
        execution_service=SimpleNamespace(),  # type: ignore[arg-type]
    )
    overview = await svc.get_retention_overview(
        student, language_slug="python", already_synced_evidence=True
    )

    assert len(overview.schedules) == 10
    assert growth_repo.bulk_mark_retention_schedules_due.await_count == 1
    assert problem_repo.get_published_problems_by_ids.await_count == 1
    kwargs = problem_repo.get_published_problems_by_ids.await_args.kwargs
    assert kwargs["include_test_cases"] is False


@pytest.mark.asyncio
async def test_journey_engine_and_assignment_validation_use_batched_queries() -> None:
    """Journey transfers and assignment validation must execute 1 batched query each."""
    student_id = uuid4()
    problems = [
        (
            SimpleNamespace(id=uuid4(), slug=f"debug-prob-{i}"),
            SimpleNamespace(
                id=uuid4(),
                title=f"Debug {i}",
                mode="debugging",
                difficulty="beginner",
                status="published",
            ),
        )
        for i in range(6)
    ]
    links_map = {
        p.id: (
            SimpleNamespace(id=uuid4(), skill_focus="loops"),
            SimpleNamespace(id=uuid4()),
            SimpleNamespace(title=f"Transfer {i}"),
        )
        for i, (p, _) in enumerate(problems)
    }

    problem_repo = SimpleNamespace(
        list_published_problems=AsyncMock(return_value=(problems, len(problems))),
        get_published_problems_by_ids=AsyncMock(return_value={p.id: (p, pv) for p, pv in problems}),
        get_published_problem=AsyncMock(
            side_effect=AssertionError("Per-problem get_published_problem N+1 must not run")
        ),
    )
    mentor_repo = SimpleNamespace(
        list_accepted_submit_problem_ids=AsyncMock(return_value={p.id for p, _ in problems}),
        list_active_verification_links_by_source=AsyncMock(return_value=links_map),
        list_latest_verification_attempts_by_links=AsyncMock(return_value={}),
        get_latest_verification_attempt=AsyncMock(
            side_effect=AssertionError("Per-problem get_latest_verification_attempt must not run")
        ),
    )

    journey_svc = LearningJourneyService(
        learning_repo=SimpleNamespace(),  # type: ignore[arg-type]
        problem_repo=problem_repo,  # type: ignore[arg-type]
        mentor_repo=mentor_repo,  # type: ignore[arg-type]
        growth_repo=SimpleNamespace(),  # type: ignore[arg-type]
        classroom_repo=SimpleNamespace(),  # type: ignore[arg-type]
        lessons_service=SimpleNamespace(),  # type: ignore[arg-type]
        diagnostics_service=SimpleNamespace(),  # type: ignore[arg-type]
        skill_graph_service=SimpleNamespace(),  # type: ignore[arg-type]
    )
    transfers, unsolved = await journey_svc._load_problems_and_transfers(student_id, "python")
    assert len(transfers) == 6
    assert unsolved == []
    assert mentor_repo.list_latest_verification_attempts_by_links.await_count == 1

    # Also validate AdaptiveRecommendationService uses the batched loader
    rec_svc = AdaptiveRecommendationService(
        learning_repo=SimpleNamespace(replace_student_recommendations=AsyncMock()),  # type: ignore[arg-type]
        problem_repo=problem_repo,  # type: ignore[arg-type]
        mentor_repo=mentor_repo,  # type: ignore[arg-type]
        lessons_service=SimpleNamespace(),  # type: ignore[arg-type]
        diagnostics_service=SimpleNamespace(),  # type: ignore[arg-type]
        skill_graph_service=SimpleNamespace(),  # type: ignore[arg-type]
    )
    recs = await rec_svc.compute_recommendations(
        _fake_student(),
        language_slug="python",
        track_status=SimpleNamespace(selected_track_slug="basic_university"),  # type: ignore[arg-type]
        lessons=[],
        skill_graph=SimpleNamespace(nodes=[]),  # type: ignore[arg-type]
        diag_sessions=[SimpleNamespace(status="completed", domain_evidence=[])],  # type: ignore[arg-type]
    )
    assert len(recs) == 4
    assert mentor_repo.list_latest_verification_attempts_by_links.await_count == 2

    # Assignment problem validation batches all problem IDs into 1 query
    asg_svc = AssignmentService(
        repo=SimpleNamespace(),  # type: ignore[arg-type]
        problem_repo=problem_repo,  # type: ignore[arg-type]
        execution_service=SimpleNamespace(),  # type: ignore[arg-type]
    )
    items = [SimpleNamespace(problem_id=p.id, points=10.0) for p, _ in problems]
    resolved = await asg_svc._validate_approved_problems(items)  # type: ignore[arg-type]
    assert len(resolved) == 6
    assert problem_repo.get_published_problems_by_ids.await_count == 1


@pytest.mark.asyncio
async def test_diagnostic_list_sessions_and_rag_list_documents_avoid_overfetching() -> None:
    """Diagnostic list batches public questions; RAG list uses SQL chunk counts."""
    student = _fake_student()
    qids = [uuid4() for _ in range(4)]
    now = datetime.now(UTC)
    sessions = [
        SimpleNamespace(
            id=uuid4(),
            language_slug="python",
            status="in_progress",
            explanation_language="en",
            question_queue=[str(qid)],
            current_index=0,
            adaptive_followups_added=0,
            recommended_track_slug=None,
            recommendation_rationale=None,
            domain_summary={},
            responses=[],
            started_at=now,
            completed_at=None,
        )
        for qid in qids
    ]
    questions_map = {
        qid: SimpleNamespace(
            id=qid,
            slug=f"q-{i}",
            language_slug="python",
            domain_slug="variables",
            skill_slug="variables",
            question_type="mcq",
            difficulty="foundation",
            prompt_en="What prints?",
            prompt_bn="কী প্রিন্ট হবে?",
            code_snippet="print(1)",
            options=[{"id": "A", "text_en": "1", "text_bn": "১"}],
            starter_code=None,
        )
        for i, qid in enumerate(qids)
    }

    learning_repo = SimpleNamespace(
        list_student_diagnostic_sessions=AsyncMock(return_value=sessions),
        list_diagnostic_questions_by_ids=AsyncMock(return_value=questions_map),
        get_diagnostic_question_with_answer=AsyncMock(
            side_effect=AssertionError("Per-session answer-key query must not run")
        ),
    )
    diag_svc = DiagnosticAssessmentService(
        learning_repo=learning_repo,  # type: ignore[arg-type]
        problem_repo=SimpleNamespace(),  # type: ignore[arg-type]
        mentor_repo=SimpleNamespace(),  # type: ignore[arg-type]
        judge0=SimpleNamespace(),  # type: ignore[arg-type]
        skill_graph=SimpleNamespace(),  # type: ignore[arg-type]
    )
    views = await diag_svc.list_my_sessions(user=student, language_slug="python")
    assert len(views) == 4
    assert all(v.current_question is not None for v in views)
    assert learning_repo.list_diagnostic_questions_by_ids.await_count == 1

    # RAG list_documents uses SQL chunk counts instead of loading embeddings
    doc = SimpleNamespace(
        id=uuid4(),
        slug="py-loops",
        title="Python Loops",
        language_slug="python",
        topic="loops",
        error_codes=["off_by_one"],
        source_name="Think_First",
        source_version="1.0",
        status="approved",
        approved_at=now,
        updated_at=now,
    )
    mentor_repo = SimpleNamespace(
        list_knowledge_documents_with_chunk_counts=AsyncMock(return_value=[(doc, 7)]),
        list_knowledge_documents=AsyncMock(
            side_effect=AssertionError("Over-fetching list_knowledge_documents must not run")
        ),
    )
    rag_svc = RagKnowledgeService(mentor_repo, Settings())  # type: ignore[arg-type]
    docs = await rag_svc.list_documents(approved_only=True)
    assert len(docs) == 1
    assert docs[0].chunk_count == 7


@pytest.mark.asyncio
async def test_http_caching_etags_and_security_invariants() -> None:
    """Verify safe private ETag caching on stable metadata and no-store on health/private routes."""
    app = create_app()
    student = _fake_student()
    prob_id = uuid4()
    ver_id = uuid4()

    fake_problem_service = SimpleNamespace(
        list_languages=AsyncMock(
            return_value=[
                LanguageItem(
                    slug="python",
                    display_name="Python 3",
                    judge0_language_id=71,
                    monaco_language="python",
                    version_label="Python (3.8.1)",
                    is_enabled=True,
                )
            ]
        ),
        get_published_problem=AsyncMock(
            return_value=StudentProblemDetail(
                problem_id=prob_id,
                version_id=ver_id,
                version_number=1,
                slug="sum-two",
                title="Sum Two",
                statement_md="Add two integers.",
                difficulty="beginner",
                mode="coding",
                topics=["variables"],
                skills=["variables"],
                prerequisites=[],
                learning_objectives=["Add numbers"],
                examples=[],
                time_limit_ms=2000,
                memory_limit_kb=131072,
                variants=[
                    StudentLanguageVariantView(
                        language_slug="python",
                        display_name="Python 3",
                        monaco_language="python",
                        starter_code="print(1)",
                    )
                ],
                public_test_cases=[
                    PublicTestCaseView(
                        id=uuid4(),
                        ordinal=1,
                        name="basic",
                        input_data="1 2",
                        expected_output="3",
                    )
                ],
                hidden_test_count=2,
            )
        ),
    )
    fake_db = SimpleNamespace(check_health=AsyncMock(return_value=True))

    app.dependency_overrides[get_current_user] = lambda: student
    app.dependency_overrides[get_problem_service] = lambda: fake_problem_service
    app.dependency_overrides[get_db_manager] = lambda: fake_db

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        # 1. Health endpoints must never be cached by proxies
        live_res = await client.get("/health/live")
        assert live_res.status_code == 200
        assert live_res.headers.get("cache-control") == "no-store"

        ready_res = await client.get("/health/ready")
        assert ready_res.status_code == 200
        assert ready_res.headers.get("cache-control") == "no-store"

        # 2. Languages metadata supports private Cache-Control + Vary + ETag -> 304
        lang_res = await client.get("/api/v1/languages")
        assert lang_res.status_code == 200
        assert lang_res.headers.get("cache-control") == "private, max-age=300, must-revalidate"
        assert "Authorization" in (lang_res.headers.get("vary") or "")
        etag = lang_res.headers.get("etag")
        assert etag and etag.startswith('W/"languages-')

        lang_304 = await client.get("/api/v1/languages", headers={"If-None-Match": etag})
        assert lang_304.status_code == 304

        # 3. Published problem detail supports version-keyed ETag -> 304 (strictly private)
        prob_res = await client.get(f"/api/v1/problems/{prob_id}")
        assert prob_res.status_code == 200
        assert prob_res.headers.get("cache-control") == "private, max-age=120, must-revalidate"
        assert "public" not in (prob_res.headers.get("cache-control") or "")
        prob_etag = prob_res.headers.get("etag")
        assert prob_etag == f'W/"problem-{prob_id}-{ver_id}"'

        prob_304 = await client.get(
            f"/api/v1/problems/{prob_id}", headers={"If-None-Match": prob_etag}
        )
        assert prob_304.status_code == 304

        # 4. Private /api/v1/users/me remains strictly no-store
        me_res = await client.get("/api/v1/users/me")
        assert me_res.status_code == 200
        assert me_res.headers.get("cache-control") == "no-store"


def test_index_migration_is_additive_idempotent_and_non_duplicate() -> None:
    """Migration 000023 must be additive, idempotent, keep RLS, and have no duplicate indexes."""
    repo_root = Path(__file__).resolve().parents[2]
    migrations_dir = repo_root / "supabase" / "migrations"
    target_file = migrations_dir / "20261208000023_performance_n_plus_one_and_query_indexes.sql"
    assert target_file.exists(), "Additive index migration 000023 must exist"

    sql = target_file.read_text(encoding="utf-8")
    upper_sql = sql.upper()
    assert "BEGIN;" in upper_sql and "COMMIT;" in upper_sql
    for forbidden in ("DROP INDEX", "DROP TABLE", "TRUNCATE", "DISABLE ROW LEVEL SECURITY"):
        assert forbidden not in upper_sql

    new_indexes = re.findall(
        r"CREATE\s+INDEX\s+IF\s+NOT\s+EXISTS\s+([a-z0-9_]+)", sql, flags=re.IGNORECASE
    )
    assert len(new_indexes) == 12
    assert len(set(new_indexes)) == len(new_indexes)

    prior_indexes: set[str] = set()
    for path in sorted(migrations_dir.glob("*.sql")):
        if path == target_file:
            continue
        prior_sql = path.read_text(encoding="utf-8")
        for idx_name in re.findall(
            r"CREATE\s+(?:UNIQUE\s+)?INDEX\s+(?:IF\s+NOT\s+EXISTS\s+)?([a-z0-9_]+)",
            prior_sql,
            flags=re.IGNORECASE,
        ):
            prior_indexes.add(idx_name.lower())

    overlap = set(i.lower() for i in new_indexes) & prior_indexes
    assert overlap == set(), f"Duplicate index names detected: {overlap}"


@pytest.mark.asyncio
async def test_shared_http_client_pooling_lifecycle_and_monkeypatch_transparency(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Pooled httpx.AsyncClient reuses connections, closes cleanly, and respects mocks."""
    from app.core.http_client import (
        close_shared_http_client,
        init_shared_http_client,
        shared_http_client,
    )

    await close_shared_http_client()
    c1 = await init_shared_http_client()
    async with shared_http_client(timeout=10.0) as c2:
        assert c2 is c1
        assert not c2.is_closed

    # Monkeypatch transparency: unit tests patching httpx.AsyncClient must receive their fake client
    created_fakes: list[object] = []

    class _FakeAsyncClient:
        def __init__(self, *args: object, **kwargs: object) -> None:
            self.kwargs = kwargs
            created_fakes.append(self)

        async def __aenter__(self) -> _FakeAsyncClient:
            return self

        async def __aexit__(self, *args: object) -> None:
            return None

    monkeypatch.setattr(httpx, "AsyncClient", _FakeAsyncClient)
    async with shared_http_client(timeout=12.5) as patched:
        assert isinstance(patched, _FakeAsyncClient)
        assert patched.kwargs.get("timeout") == 12.5
    assert len(created_fakes) == 1

    monkeypatch.undo()
    await close_shared_http_client()
    assert c1.is_closed


@pytest.mark.asyncio
async def test_learning_dna_uses_single_sql_aggregate_query_matching_legacy_output() -> None:
    """LearningDnaService uses 1 SQL aggregate call and matches the legacy Python computation."""
    from app.repositories.growth import LearningDnaAggregates
    from app.services.growth.dna_service import LearningDnaService

    student = _fake_student()
    track_status = SimpleNamespace(selected_track_slug="basic_university")
    skill_graph = SimpleNamespace(
        nodes=[
            SimpleNamespace(state="independent"),
            SimpleNamespace(state="transferred"),
            SimpleNamespace(state="retained"),
            SimpleNamespace(state="guided"),
        ]
    )
    snap_stub = SimpleNamespace(
        id=uuid4(),
        computed_at=datetime.now(UTC),
        selected_track_slug="basic_university",
        strengths=[],
        growth_areas=[],
        skill_state_summary={},
        source_counts={},
        dimensions_json=[],
    )

    agg_repo = SimpleNamespace(
        get_learning_dna_aggregates=AsyncMock(
            return_value=LearningDnaAggregates(
                submissions_total=4,
                accepted_submits=2,
                debug_submissions=2,
                debug_accepted=1,
                public_runs=2,
                hidden_submits=2,
                full_hidden_passes=2,
                total_tests_passed=10,
                total_tests_run=12,
                sub_predictions_written=2,
                sub_explanations_written=1,
                revisions_total=3,
                rev_predictions_written=1,
                rev_explanations_written=1,
                diagnoses_total=2,
                hints_total=1,
                diag_responses_total=5,
                trace_diag_total=4,
                trace_diag_correct=4,
                diag_code_passed=1,
                lessons_with_progress=3,
                lessons_read=2,
                lessons_passed=2,
                verifications_total=1,
                verified_transfers=1,
                zero_hint_transfers=1,
                retention_schedules_total=1,
                retention_attempts_total=1,
                verified_retentions=1,
                early_retentions=0,
            )
        ),
        list_student_submissions_all=AsyncMock(
            side_effect=AssertionError("Legacy 9-query path must not run when aggregates exist")
        ),
        create_dna_snapshot=AsyncMock(return_value=snap_stub),
        list_dna_snapshots=AsyncMock(return_value=[snap_stub]),
    )

    svc = LearningDnaService(
        growth_repo=agg_repo,  # type: ignore[arg-type]
        lessons_service=SimpleNamespace(),  # type: ignore[arg-type]
        skill_graph_service=SimpleNamespace(),  # type: ignore[arg-type]
    )
    profile = await svc.compute_and_persist_profile(
        student,
        language_slug="python",
        track_status=track_status,  # type: ignore[arg-type]
        skill_graph=skill_graph,  # type: ignore[arg-type]
    )
    assert agg_repo.get_learning_dna_aggregates.await_count == 1
    dims = {d.dimension: d for d in profile.dimensions}
    assert dims["tracing"].evidence_band == "verified"
    assert dims["coding"].evidence_band == "verified"
    assert dims["debugging"].evidence_band == "verified"
    assert dims["testing"].evidence_band == "verified"
    assert dims["transfer"].evidence_band == "verified"
    assert dims["retention"].evidence_band == "verified"
    assert profile.source_counts["judge0_submissions"] == 4
    assert profile.source_counts["retention_attempts"] == 1


@pytest.mark.asyncio
async def test_skill_graph_promotes_zero_hint_phase3_submit_to_independent() -> None:
    """Zero-hint accepted Judge0 full submits promote mapped skills to 'independent'."""
    from app.services.learning.skill_graph import SkillGraphService

    student_id = uuid4()
    sub_id = uuid4()
    loop_node = SimpleNamespace(id=uuid4(), slug="loops", title_en="Loops", title_bn="লুপ")

    learning_repo = SimpleNamespace(
        list_skill_nodes=AsyncMock(return_value=[loop_node]),
        list_student_skill_states=AsyncMock(return_value=[]),
        get_student_skill_state=AsyncMock(return_value=None),
        upsert_skill_state=AsyncMock(return_value=SimpleNamespace(state="independent")),
    )
    mentor_repo = SimpleNamespace(
        list_verified_independent_attempts_with_context=AsyncMock(return_value=[]),
        list_zero_hint_accepted_submissions_with_skills=AsyncMock(
            return_value=[
                (SimpleNamespace(id=sub_id, passed_tests=4, total_tests=4), ["loops"], [])
            ]
        ),
    )

    svc = SkillGraphService(
        learning_repo=learning_repo,  # type: ignore[arg-type]
        problem_repo=SimpleNamespace(),  # type: ignore[arg-type]
        mentor_repo=mentor_repo,  # type: ignore[arg-type]
    )
    await svc.sync_phase3_and_phase4_evidence(student_id, language_slug="python")

    assert mentor_repo.list_zero_hint_accepted_submissions_with_skills.await_count == 1
    assert learning_repo.upsert_skill_state.await_count == 1
    kwargs = learning_repo.upsert_skill_state.await_args.kwargs
    assert kwargs["new_state"] == "independent"
    assert kwargs["skill_slug"] == "loops"
    assert kwargs["evidence_source"] == "phase3_zero_hint_submit"
    assert kwargs["evidence_ref_id"] == str(sub_id)
    assert kwargs["mark_verified"] is True
