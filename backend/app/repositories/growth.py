"""Async SQLAlchemy repository for Phase 6 Learning DNA, Daily Plans, History & Retention."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, date, datetime
from typing import Any
from uuid import UUID

from sqlalchemy import desc, func, select, text, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import defer, selectinload

from app.models.growth import (
    DailyLearningPlan,
    DailyPlanTask,
    LearningDnaSnapshot,
    RetentionAttempt,
    RetentionSchedule,
)
from app.models.learning import (
    DiagnosticResponse,
    DiagnosticSession,
    Lesson,
    LessonProgress,
    LessonVersion,
    SkillStateTransition,
)
from app.models.mentor import (
    ErrorDiagnosis,
    HintEvent,
    MentorSession,
    MentorTurn,
    VerificationAttempt,
)
from app.models.problems import CodeRevision, Problem, ProblemVersion, Submission


@dataclass(frozen=True, slots=True)
class LearningDnaAggregates:
    """Single-query SQL aggregate summary powering LearningDnaService."""

    submissions_total: int = 0
    accepted_submits: int = 0
    debug_submissions: int = 0
    debug_accepted: int = 0
    public_runs: int = 0
    hidden_submits: int = 0
    full_hidden_passes: int = 0
    total_tests_passed: int = 0
    total_tests_run: int = 0
    sub_predictions_written: int = 0
    sub_explanations_written: int = 0
    revisions_total: int = 0
    rev_predictions_written: int = 0
    rev_explanations_written: int = 0
    diagnoses_total: int = 0
    hints_total: int = 0
    diag_responses_total: int = 0
    trace_diag_total: int = 0
    trace_diag_correct: int = 0
    diag_code_passed: int = 0
    lessons_with_progress: int = 0
    lessons_read: int = 0
    lessons_passed: int = 0
    verifications_total: int = 0
    verified_transfers: int = 0
    zero_hint_transfers: int = 0
    retention_schedules_total: int = 0
    retention_attempts_total: int = 0
    verified_retentions: int = 0
    early_retentions: int = 0


class GrowthRepository:
    """Data access layer for Phase 6 adaptive growth features."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    # ------------------------------------------------------------------
    # Learning DNA Snapshots
    # ------------------------------------------------------------------

    async def create_dna_snapshot(
        self,
        *,
        student_id: UUID,
        selected_track_slug: str,
        dimensions_json: list[dict[str, Any]],
        skill_state_summary: dict[str, int],
        strengths: list[str],
        growth_areas: list[str],
        source_counts: dict[str, int],
        language_slug: str = "python",
    ) -> LearningDnaSnapshot:
        snap = LearningDnaSnapshot(
            student_id=student_id,
            language_slug=language_slug,
            selected_track_slug=selected_track_slug,
            dimensions_json=dimensions_json,
            skill_state_summary=skill_state_summary,
            strengths=strengths,
            growth_areas=growth_areas,
            source_counts=source_counts,
        )
        self._session.add(snap)
        await self._session.commit()
        await self._session.refresh(snap)
        return snap

    async def list_dna_snapshots(
        self, *, student_id: UUID, limit: int = 10, language_slug: str | None = None
    ) -> list[LearningDnaSnapshot]:
        stmt = select(LearningDnaSnapshot).where(LearningDnaSnapshot.student_id == student_id)
        if language_slug is not None:
            stmt = stmt.where(LearningDnaSnapshot.language_slug == language_slug)
        res = await self._session.execute(
            stmt.order_by(desc(LearningDnaSnapshot.computed_at)).limit(limit)
        )
        return list(res.scalars().all())

    # ------------------------------------------------------------------
    # Daily Learning Plans & Tasks
    # ------------------------------------------------------------------

    async def get_active_daily_plan(
        self, *, student_id: UUID, plan_date: date, language_slug: str = "python"
    ) -> DailyLearningPlan | None:
        res = await self._session.execute(
            select(DailyLearningPlan)
            .options(selectinload(DailyLearningPlan.tasks))
            .where(
                DailyLearningPlan.student_id == student_id,
                DailyLearningPlan.language_slug == language_slug,
                DailyLearningPlan.plan_date == plan_date,
                DailyLearningPlan.is_active.is_(True),
            )
        )
        return res.scalar_one_or_none()

    async def list_daily_plan_history(
        self, *, student_id: UUID, limit: int = 14, language_slug: str | None = None
    ) -> list[DailyLearningPlan]:
        stmt = (
            select(DailyLearningPlan)
            .options(selectinload(DailyLearningPlan.tasks))
            .where(DailyLearningPlan.student_id == student_id)
        )
        if language_slug is not None:
            stmt = stmt.where(DailyLearningPlan.language_slug == language_slug)
        res = await self._session.execute(
            stmt.order_by(
                desc(DailyLearningPlan.plan_date), desc(DailyLearningPlan.version_number)
            ).limit(limit)
        )
        return list(res.scalars().all())

    async def create_daily_plan(
        self,
        *,
        student_id: UUID,
        plan_date: date,
        selected_track_slug: str,
        available_minutes: int,
        generation_reason_en: str,
        generation_reason_bn: str,
        evidence_snapshot: dict[str, Any],
        tasks_payload: list[dict[str, Any]],
        reuse_if_active_exists: bool = False,
        language_slug: str = "python",
    ) -> DailyLearningPlan:
        # Serialize concurrent plan creations per student+language (e.g. parallel Next.js RSC loads)
        await self._session.execute(
            text("SELECT pg_advisory_xact_lock(hashtext(:lock_key))"),
            {"lock_key": f"daily_plan:{student_id}:{language_slug}:{plan_date.isoformat()}"},
        )
        if reuse_if_active_exists:
            existing = await self.get_active_daily_plan(
                student_id=student_id, plan_date=plan_date, language_slug=language_slug
            )
            if existing is not None:
                return existing

        # Deactivate any currently active plan for this student, language & date
        await self._session.execute(
            update(DailyLearningPlan)
            .where(
                DailyLearningPlan.student_id == student_id,
                DailyLearningPlan.language_slug == language_slug,
                DailyLearningPlan.plan_date == plan_date,
                DailyLearningPlan.is_active.is_(True),
            )
            .values(is_active=False)
        )
        max_ver_res = await self._session.execute(
            select(func.coalesce(func.max(DailyLearningPlan.version_number), 0)).where(
                DailyLearningPlan.student_id == student_id,
                DailyLearningPlan.language_slug == language_slug,
                DailyLearningPlan.plan_date == plan_date,
            )
        )
        next_version = int(max_ver_res.scalar_one()) + 1
        total_minutes = sum(int(t["estimated_minutes"]) for t in tasks_payload)

        plan = DailyLearningPlan(
            student_id=student_id,
            language_slug=language_slug,
            plan_date=plan_date,
            version_number=next_version,
            is_active=True,
            selected_track_slug=selected_track_slug,
            available_minutes=available_minutes,
            total_estimated_minutes=total_minutes,
            generation_reason_en=generation_reason_en,
            generation_reason_bn=generation_reason_bn,
            evidence_snapshot=evidence_snapshot,
        )
        self._session.add(plan)
        await self._session.flush()

        for idx, t in enumerate(tasks_payload, start=1):
            task = DailyPlanTask(
                plan_id=plan.id,
                student_id=student_id,
                task_order=idx,
                task_type=t["task_type"],
                skill_slug=t.get("skill_slug"),
                target_id=t["target_id"],
                target_slug=t["target_slug"],
                title_en=t["title_en"],
                title_bn=t["title_bn"],
                reason_en=t["reason_en"],
                reason_bn=t["reason_bn"],
                href=t["href"],
                estimated_minutes=int(t["estimated_minutes"]),
                status="pending",
            )
            self._session.add(task)

        await self._session.commit()
        reloaded = await self.get_active_daily_plan(
            student_id=student_id, plan_date=plan_date, language_slug=language_slug
        )
        assert reloaded is not None
        return reloaded

    async def get_daily_task_by_id(self, task_id: UUID) -> DailyPlanTask | None:
        res = await self._session.execute(select(DailyPlanTask).where(DailyPlanTask.id == task_id))
        return res.scalar_one_or_none()

    async def update_daily_task_status(
        self,
        *,
        task: DailyPlanTask,
        status: str,
        completion_evidence_ref: str | None = None,
    ) -> DailyPlanTask:
        task.status = status
        if status == "completed":
            task.completed_at = datetime.now(UTC)
            if completion_evidence_ref:
                task.completion_evidence_ref = completion_evidence_ref
        else:
            task.completed_at = None
        await self._session.commit()
        await self._session.refresh(task)
        return task

    async def get_daily_plan_by_id(self, plan_id: UUID) -> DailyLearningPlan | None:
        res = await self._session.execute(
            select(DailyLearningPlan)
            .options(selectinload(DailyLearningPlan.tasks))
            .where(DailyLearningPlan.id == plan_id)
        )
        return res.scalar_one_or_none()

    # ------------------------------------------------------------------
    # Retention Verification Schedules & Attempts
    # ------------------------------------------------------------------

    async def list_retention_schedules(
        self, student_id: UUID, *, language_slug: str | None = None
    ) -> list[RetentionSchedule]:
        stmt = select(RetentionSchedule).where(RetentionSchedule.student_id == student_id)
        if language_slug is not None:
            stmt = stmt.where(RetentionSchedule.language_slug == language_slug)
        res = await self._session.execute(stmt.order_by(RetentionSchedule.due_at.asc()))
        return list(res.scalars().all())

    async def get_retention_schedule_by_id(self, schedule_id: UUID) -> RetentionSchedule | None:
        res = await self._session.execute(
            select(RetentionSchedule).where(RetentionSchedule.id == schedule_id)
        )
        return res.scalar_one_or_none()

    async def create_retention_schedule(
        self,
        *,
        student_id: UUID,
        skill_slug: str,
        problem_id: UUID,
        source_evidence_type: str,
        source_evidence_ref_id: str | None,
        source_verified_at: datetime,
        due_at: datetime,
        interval_hours: int = 24,
        language_slug: str = "python",
    ) -> RetentionSchedule:
        now = datetime.now(UTC)
        initial_status = "due" if due_at <= now else "scheduled"
        sched = RetentionSchedule(
            student_id=student_id,
            language_slug=language_slug,
            skill_slug=skill_slug,
            problem_id=problem_id,
            source_evidence_type=source_evidence_type,
            source_evidence_ref_id=source_evidence_ref_id,
            source_verified_at=source_verified_at,
            due_at=due_at,
            interval_hours=max(interval_hours, 24),
            status=initial_status,
        )
        # Conflict-safe insert via nested savepoint so concurrent overview requests converge
        # on the winning schedule WITHOUT rolling back the caller's outer session (CR2-24, CR3-04).
        try:
            async with self._session.begin_nested():
                self._session.add(sched)
                await self._session.flush()
            await self._session.commit()
            await self._session.refresh(sched)
            return sched
        except IntegrityError:
            existing_res = await self._session.execute(
                select(RetentionSchedule).where(
                    RetentionSchedule.student_id == student_id,
                    RetentionSchedule.language_slug == language_slug,
                    RetentionSchedule.skill_slug == skill_slug,
                )
            )
            existing = existing_res.scalar_one_or_none()
            if existing is not None:
                return existing
            raise

    async def update_retention_schedule(
        self,
        *,
        schedule: RetentionSchedule,
        status: str,
        due_at: datetime | None = None,
        interval_hours: int | None = None,
        last_attempt_at: datetime | None = None,
    ) -> RetentionSchedule:
        schedule.status = status
        if due_at is not None:
            schedule.due_at = due_at
        if interval_hours is not None:
            schedule.interval_hours = max(interval_hours, 24)
        if last_attempt_at is not None:
            schedule.last_attempt_at = last_attempt_at
        await self._session.commit()
        await self._session.refresh(schedule)
        return schedule

    async def bulk_mark_retention_schedules_due(
        self,
        *,
        student_id: UUID,
        language_slug: str,
        now: datetime,
    ) -> int:
        """Promote all overdue 'scheduled' retention checks to 'due' in a single SQL UPDATE."""
        stmt = (
            update(RetentionSchedule)
            .where(
                RetentionSchedule.student_id == student_id,
                RetentionSchedule.language_slug == language_slug,
                RetentionSchedule.status == "scheduled",
                RetentionSchedule.due_at <= now,
            )
            .values(status="due")
        )
        res = await self._session.execute(stmt)
        affected = int(getattr(res, "rowcount", 0) or 0)
        if affected > 0:
            await self._session.commit()
        return affected

    async def record_retention_attempt(
        self,
        *,
        schedule_id: UUID,
        student_id: UUID,
        skill_slug: str,
        problem_id: UUID,
        submission_id: UUID | None,
        language_slug: str,
        source_code: str,
        student_explanation: str,
        verdict: str,
        passed_tests: int,
        total_tests: int,
        elapsed_hours_since_initial: float,
        outcome: str,
        summary_message: str,
    ) -> RetentionAttempt:
        attempt = RetentionAttempt(
            schedule_id=schedule_id,
            student_id=student_id,
            skill_slug=skill_slug,
            problem_id=problem_id,
            submission_id=submission_id,
            language_slug=language_slug,
            source_code=source_code,
            student_explanation=student_explanation,
            verdict=verdict,
            passed_tests=passed_tests,
            total_tests=total_tests,
            elapsed_hours_since_initial=round(elapsed_hours_since_initial, 2),
            outcome=outcome,
            summary_message=summary_message,
        )
        self._session.add(attempt)
        await self._session.commit()
        await self._session.refresh(attempt)
        return attempt

    async def list_retention_attempts(
        self, *, student_id: UUID, limit: int = 30, language_slug: str | None = None
    ) -> list[RetentionAttempt]:
        stmt = select(RetentionAttempt).where(RetentionAttempt.student_id == student_id)
        if language_slug is not None:
            stmt = stmt.where(RetentionAttempt.language_slug == language_slug)
        res = await self._session.execute(
            stmt.order_by(desc(RetentionAttempt.created_at)).limit(limit)
        )
        return list(res.scalars().all())

    # ------------------------------------------------------------------
    # Cross-Phase Evidence Queries for Learning DNA & Persistent History
    # ------------------------------------------------------------------

    async def list_student_submissions_all(
        self, *, student_id: UUID, limit: int = 120, language_slug: str | None = None
    ) -> list[tuple[Submission, Problem, ProblemVersion]]:
        stmt = (
            select(Submission, Problem, ProblemVersion)
            .join(Problem, Problem.id == Submission.problem_id)
            .join(ProblemVersion, ProblemVersion.id == Submission.problem_version_id)
            .options(selectinload(ProblemVersion.variants))
            .where(Submission.student_id == student_id)
        )
        if language_slug is not None:
            stmt = stmt.where(Submission.language_slug == language_slug)
        res = await self._session.execute(stmt.order_by(desc(Submission.created_at)).limit(limit))
        return [(row[0], row[1], row[2]) for row in res.all()]

    async def list_student_revisions(
        self, *, student_id: UUID, limit: int = 80, language_slug: str | None = None
    ) -> list[tuple[CodeRevision, ProblemVersion]]:
        stmt = (
            select(CodeRevision, ProblemVersion)
            .join(ProblemVersion, ProblemVersion.id == CodeRevision.problem_version_id)
            .where(CodeRevision.student_id == student_id)
        )
        if language_slug is not None:
            stmt = stmt.where(CodeRevision.language_slug == language_slug)
        res = await self._session.execute(stmt.order_by(desc(CodeRevision.created_at)).limit(limit))
        return [(row[0], row[1]) for row in res.all()]

    async def list_student_diagnoses(
        self, *, student_id: UUID, limit: int = 80
    ) -> list[ErrorDiagnosis]:
        res = await self._session.execute(
            select(ErrorDiagnosis)
            .where(ErrorDiagnosis.student_id == student_id)
            .order_by(desc(ErrorDiagnosis.created_at))
            .limit(limit)
        )
        return list(res.scalars().all())

    async def list_student_mentor_turns(
        self, *, student_id: UUID, limit: int = 80
    ) -> list[tuple[MentorTurn, MentorSession]]:
        res = await self._session.execute(
            select(MentorTurn, MentorSession)
            .join(MentorSession, MentorSession.id == MentorTurn.session_id)
            .where(MentorSession.student_id == student_id, MentorTurn.role == "mentor")
            .order_by(desc(MentorTurn.created_at))
            .limit(limit)
        )
        return [(row[0], row[1]) for row in res.all()]

    async def list_student_hint_events(
        self, *, student_id: UUID, limit: int = 80
    ) -> list[HintEvent]:
        res = await self._session.execute(
            select(HintEvent)
            .where(HintEvent.student_id == student_id)
            .order_by(desc(HintEvent.created_at))
            .limit(limit)
        )
        return list(res.scalars().all())

    async def list_student_hint_events_with_sessions(
        self, *, student_id: UUID, limit: int = 80
    ) -> list[tuple[HintEvent, MentorSession]]:
        res = await self._session.execute(
            select(HintEvent, MentorSession)
            .join(MentorSession, MentorSession.id == HintEvent.session_id)
            .where(HintEvent.student_id == student_id)
            .order_by(desc(HintEvent.created_at))
            .limit(limit)
        )
        return [(row[0], row[1]) for row in res.all()]

    async def list_student_diagnostic_responses(
        self, *, student_id: UUID, limit: int = 120, language_slug: str | None = None
    ) -> list[DiagnosticResponse]:
        stmt = select(DiagnosticResponse).where(DiagnosticResponse.student_id == student_id)
        if language_slug is not None:
            stmt = stmt.join(
                DiagnosticSession, DiagnosticSession.id == DiagnosticResponse.session_id
            ).where(DiagnosticSession.language_slug == language_slug)
        res = await self._session.execute(
            stmt.order_by(desc(DiagnosticResponse.created_at)).limit(limit)
        )
        return list(res.scalars().all())

    async def list_student_diagnostic_sessions(
        self, *, student_id: UUID, limit: int = 30, language_slug: str | None = None
    ) -> list[DiagnosticSession]:
        stmt = select(DiagnosticSession).where(DiagnosticSession.student_id == student_id)
        if language_slug is not None:
            stmt = stmt.where(DiagnosticSession.language_slug == language_slug)
        res = await self._session.execute(
            stmt.order_by(desc(DiagnosticSession.started_at)).limit(limit)
        )
        return list(res.scalars().all())

    async def list_student_lesson_progress_with_meta(
        self, *, student_id: UUID, language_slug: str | None = None
    ) -> list[tuple[LessonProgress, Lesson, LessonVersion]]:
        stmt = (
            select(LessonProgress, Lesson, LessonVersion)
            .join(Lesson, Lesson.id == LessonProgress.lesson_id)
            .join(LessonVersion, LessonVersion.id == LessonProgress.lesson_version_id)
            .where(LessonProgress.student_id == student_id)
            .options(
                defer(LessonProgress.last_code),
                defer(LessonProgress.last_stdout),
                defer(LessonProgress.last_stderr),
                defer(LessonVersion.content_en_md),
                defer(LessonVersion.content_bn_md),
                defer(LessonVersion.interactive_examples),
                defer(LessonVersion.guided_exercise),
                defer(LessonVersion.learning_objectives),
            )
        )
        if language_slug is not None:
            stmt = stmt.where(Lesson.language_slug == language_slug)
        res = await self._session.execute(stmt.order_by(desc(LessonProgress.updated_at)))
        return [(row[0], row[1], row[2]) for row in res.all()]

    async def list_student_verification_attempts_all(
        self, *, student_id: UUID, limit: int = 50
    ) -> list[VerificationAttempt]:
        res = await self._session.execute(
            select(VerificationAttempt)
            .where(VerificationAttempt.student_id == student_id)
            .order_by(desc(VerificationAttempt.created_at))
            .limit(limit)
        )
        return list(res.scalars().all())

    async def list_student_skill_transitions_all(
        self, *, student_id: UUID, limit: int = 80, language_slug: str | None = None
    ) -> list[SkillStateTransition]:
        stmt = select(SkillStateTransition).where(SkillStateTransition.student_id == student_id)
        if language_slug is not None:
            stmt = stmt.where(SkillStateTransition.language_slug == language_slug)
        res = await self._session.execute(
            stmt.order_by(desc(SkillStateTransition.created_at)).limit(limit)
        )
        return list(res.scalars().all())

    async def list_student_completed_daily_tasks(
        self, *, student_id: UUID, limit: int = 60
    ) -> list[DailyPlanTask]:
        res = await self._session.execute(
            select(DailyPlanTask)
            .where(
                DailyPlanTask.student_id == student_id,
                DailyPlanTask.status == "completed",
            )
            .order_by(desc(DailyPlanTask.completed_at))
            .limit(limit)
        )
        return list(res.scalars().all())

    async def get_learning_dna_aggregates(
        self, *, student_id: UUID, language_slug: str | None = None
    ) -> LearningDnaAggregates:
        """Compute all Learning DNA evidence counts in a single SQL COUNT(*) FILTER query.

        Replaces 9 sequential ORM row fetches (+ selectinload variant hydration) with
        one round-trip returning only scalar aggregates, preserving identical semantics
        and per-source window caps.
        """
        sql = text(
            """
            WITH recent_subs AS (
                SELECT
                    s.submission_kind,
                    s.verdict,
                    s.passed_tests,
                    s.total_tests,
                    s.prediction_text,
                    s.explanation_text,
                    pv.mode AS pv_mode
                FROM public.submissions s
                JOIN public.problems p ON p.id = s.problem_id
                JOIN public.problem_versions pv ON pv.id = s.problem_version_id
                WHERE s.student_id = :student_id
                  AND (
                      CAST(:language_slug AS text) IS NULL
                      OR s.language_slug = CAST(:language_slug AS text)
                  )
                ORDER BY s.created_at DESC
                LIMIT 120
            ),
            sub_agg AS (
                SELECT
                    COUNT(*)::int AS submissions_total,
                    COUNT(*) FILTER (
                        WHERE submission_kind = 'submit' AND verdict = 'accepted'
                    )::int AS accepted_submits,
                    COUNT(*) FILTER (WHERE pv_mode = 'debugging')::int AS debug_submissions,
                    COUNT(*) FILTER (
                        WHERE pv_mode = 'debugging'
                          AND submission_kind = 'submit'
                          AND verdict = 'accepted'
                    )::int AS debug_accepted,
                    COUNT(*) FILTER (WHERE submission_kind = 'run')::int AS public_runs,
                    COUNT(*) FILTER (WHERE submission_kind = 'submit')::int AS hidden_submits,
                    COUNT(*) FILTER (
                        WHERE submission_kind = 'submit'
                          AND verdict = 'accepted'
                          AND total_tests > 0
                    )::int AS full_hidden_passes,
                    COALESCE(SUM(passed_tests), 0)::int AS total_tests_passed,
                    COALESCE(SUM(total_tests), 0)::int AS total_tests_run,
                    COUNT(*) FILTER (
                        WHERE NULLIF(BTRIM(COALESCE(prediction_text, '')), '') IS NOT NULL
                    )::int AS sub_predictions_written,
                    COUNT(*) FILTER (
                        WHERE NULLIF(BTRIM(COALESCE(explanation_text, '')), '') IS NOT NULL
                    )::int AS sub_explanations_written
                FROM recent_subs
            ),
            recent_revs AS (
                SELECT
                    cr.revision_type,
                    cr.prediction_text,
                    cr.explanation_text
                FROM public.code_revisions cr
                JOIN public.problem_versions pv ON pv.id = cr.problem_version_id
                WHERE cr.student_id = :student_id
                  AND (
                      CAST(:language_slug AS text) IS NULL
                      OR cr.language_slug = CAST(:language_slug AS text)
                  )
                ORDER BY cr.created_at DESC
                LIMIT 80
            ),
            rev_agg AS (
                SELECT
                    COUNT(*)::int AS revisions_total,
                    COUNT(*) FILTER (
                        WHERE COALESCE(revision_type, 'autosave') NOT IN ('run', 'submit')
                          AND NULLIF(BTRIM(COALESCE(prediction_text, '')), '') IS NOT NULL
                    )::int AS rev_predictions_written,
                    COUNT(*) FILTER (
                        WHERE COALESCE(revision_type, 'autosave') NOT IN ('run', 'submit')
                          AND NULLIF(BTRIM(COALESCE(explanation_text, '')), '') IS NOT NULL
                    )::int AS rev_explanations_written
                FROM recent_revs
            ),
            diag_err_agg AS (
                SELECT COUNT(*)::int AS diagnoses_total
                FROM (
                    SELECT 1
                    FROM public.error_diagnoses
                    WHERE student_id = :student_id
                    ORDER BY created_at DESC
                    LIMIT 80
                ) t
            ),
            hint_agg AS (
                SELECT COUNT(*)::int AS hints_total
                FROM (
                    SELECT 1
                    FROM public.hint_events
                    WHERE student_id = :student_id
                    ORDER BY created_at DESC
                    LIMIT 80
                ) t
            ),
            recent_diag_resps AS (
                SELECT dr.question_type, dr.is_correct
                FROM public.diagnostic_responses dr
                LEFT JOIN public.diagnostic_sessions ds
                  ON ds.id = dr.session_id
                WHERE dr.student_id = :student_id
                  AND (
                      CAST(:language_slug AS text) IS NULL
                      OR ds.language_slug = CAST(:language_slug AS text)
                  )
                ORDER BY dr.created_at DESC
                LIMIT 120
            ),
            diag_resp_agg AS (
                SELECT
                    COUNT(*)::int AS diag_responses_total,
                    COUNT(*) FILTER (
                        WHERE question_type IN ('trace', 'mcq')
                    )::int AS trace_diag_total,
                    COUNT(*) FILTER (
                        WHERE question_type IN ('trace', 'mcq') AND is_correct
                    )::int AS trace_diag_correct,
                    COUNT(*) FILTER (
                        WHERE question_type = 'code_execution' AND is_correct
                    )::int AS diag_code_passed
                FROM recent_diag_resps
            ),
            lesson_agg AS (
                SELECT
                    COUNT(*)::int AS lessons_with_progress,
                    COUNT(*) FILTER (WHERE lp.reading_completed)::int AS lessons_read,
                    COUNT(*) FILTER (WHERE lp.exercise_passed)::int AS lessons_passed
                FROM public.lesson_progress lp
                JOIN public.lessons l ON l.id = lp.lesson_id
                JOIN public.lesson_versions lv ON lv.id = lp.lesson_version_id
                WHERE lp.student_id = :student_id
                  AND (
                      CAST(:language_slug AS text) IS NULL
                      OR l.language_slug = CAST(:language_slug AS text)
                  )
            ),
            recent_verifs AS (
                SELECT va.outcome, va.hints_used
                FROM public.verification_attempts va
                WHERE va.student_id = :student_id
                ORDER BY va.created_at DESC
                LIMIT 50
            ),
            verif_agg AS (
                SELECT
                    COUNT(*)::int AS verifications_total,
                    COUNT(*) FILTER (
                        WHERE outcome = 'verified_independent'
                    )::int AS verified_transfers,
                    COUNT(*) FILTER (
                        WHERE outcome = 'verified_independent' AND hints_used = 0
                    )::int AS zero_hint_transfers
                FROM recent_verifs
            ),
            ret_sched_agg AS (
                SELECT COUNT(*)::int AS retention_schedules_total
                FROM public.retention_schedules rs
                WHERE rs.student_id = :student_id
                  AND (
                      CAST(:language_slug AS text) IS NULL
                      OR rs.language_slug = CAST(:language_slug AS text)
                  )
            ),
            recent_ret_att AS (
                SELECT ra.outcome
                FROM public.retention_attempts ra
                WHERE ra.student_id = :student_id
                  AND (
                      CAST(:language_slug AS text) IS NULL
                      OR ra.language_slug = CAST(:language_slug AS text)
                  )
                ORDER BY ra.created_at DESC
                LIMIT 30
            ),
            ret_att_agg AS (
                SELECT
                    COUNT(*)::int AS retention_attempts_total,
                    COUNT(*) FILTER (
                        WHERE outcome = 'retained_verified'
                    )::int AS verified_retentions,
                    COUNT(*) FILTER (
                        WHERE outcome = 'passed_too_early'
                    )::int AS early_retentions
                FROM recent_ret_att
            )
            SELECT
                sub_agg.*,
                rev_agg.*,
                diag_err_agg.*,
                hint_agg.*,
                diag_resp_agg.*,
                lesson_agg.*,
                verif_agg.*,
                ret_sched_agg.*,
                ret_att_agg.*
            FROM sub_agg
            CROSS JOIN rev_agg
            CROSS JOIN diag_err_agg
            CROSS JOIN hint_agg
            CROSS JOIN diag_resp_agg
            CROSS JOIN lesson_agg
            CROSS JOIN verif_agg
            CROSS JOIN ret_sched_agg
            CROSS JOIN ret_att_agg
            """
        )
        res = await self._session.execute(
            sql, {"student_id": student_id, "language_slug": language_slug}
        )
        row = res.mappings().one()
        return LearningDnaAggregates(
            submissions_total=int(row["submissions_total"]),
            accepted_submits=int(row["accepted_submits"]),
            debug_submissions=int(row["debug_submissions"]),
            debug_accepted=int(row["debug_accepted"]),
            public_runs=int(row["public_runs"]),
            hidden_submits=int(row["hidden_submits"]),
            full_hidden_passes=int(row["full_hidden_passes"]),
            total_tests_passed=int(row["total_tests_passed"]),
            total_tests_run=int(row["total_tests_run"]),
            sub_predictions_written=int(row["sub_predictions_written"]),
            sub_explanations_written=int(row["sub_explanations_written"]),
            revisions_total=int(row["revisions_total"]),
            rev_predictions_written=int(row["rev_predictions_written"]),
            rev_explanations_written=int(row["rev_explanations_written"]),
            diagnoses_total=int(row["diagnoses_total"]),
            hints_total=int(row["hints_total"]),
            diag_responses_total=int(row["diag_responses_total"]),
            trace_diag_total=int(row["trace_diag_total"]),
            trace_diag_correct=int(row["trace_diag_correct"]),
            diag_code_passed=int(row["diag_code_passed"]),
            lessons_with_progress=int(row["lessons_with_progress"]),
            lessons_read=int(row["lessons_read"]),
            lessons_passed=int(row["lessons_passed"]),
            verifications_total=int(row["verifications_total"]),
            verified_transfers=int(row["verified_transfers"]),
            zero_hint_transfers=int(row["zero_hint_transfers"]),
            retention_schedules_total=int(row["retention_schedules_total"]),
            retention_attempts_total=int(row["retention_attempts_total"]),
            verified_retentions=int(row["verified_retentions"]),
            early_retentions=int(row["early_retentions"]),
        )
