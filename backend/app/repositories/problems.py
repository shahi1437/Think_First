from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID

from sqlalchemy import and_, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import defer, selectinload

from app.models.identity import AuditLog
from app.models.learning import StudentSkillState
from app.models.problems import (
    CodeRevision,
    ContentReview,
    ExecutionResult,
    Problem,
    ProblemLanguageVariant,
    ProblemReferenceSolution,
    ProblemVersion,
    Submission,
    SupportedLanguage,
    TestCase,
)
from app.schemas.problems import (
    AdminProblemCreateRequest,
    AdminProblemUpdateRequest,
    Difficulty,
    ProblemMode,
    ProblemStatus,
)


class ProblemRepository:
    """Async SQLAlchemy repository for Problem Bank, Execution, Revisions, and Governance."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    # --- Languages ---

    async def list_languages(self, *, enabled_only: bool = True) -> list[SupportedLanguage]:
        stmt = select(SupportedLanguage).order_by(SupportedLanguage.display_name.asc())
        if enabled_only:
            stmt = stmt.where(SupportedLanguage.is_enabled.is_(True))
        return list((await self._session.execute(stmt)).scalars().all())

    async def get_language_by_slug(self, slug: str) -> SupportedLanguage | None:
        stmt = select(SupportedLanguage).where(SupportedLanguage.slug == slug)
        return (await self._session.execute(stmt)).scalar_one_or_none()

    async def upsert_language(
        self,
        *,
        slug: str,
        display_name: str,
        judge0_language_id: int,
        monaco_language: str,
        version_label: str,
        is_enabled: bool,
    ) -> SupportedLanguage:
        existing = await self.get_language_by_slug(slug)
        if existing is None:
            lang = SupportedLanguage(
                slug=slug,
                display_name=display_name,
                judge0_language_id=judge0_language_id,
                monaco_language=monaco_language,
                version_label=version_label,
                is_enabled=is_enabled,
            )
            self._session.add(lang)
            await self._session.flush()
            return lang
        existing.display_name = display_name
        existing.judge0_language_id = judge0_language_id
        existing.monaco_language = monaco_language
        existing.version_label = version_label
        await self._session.flush()
        return existing

    # --- Student Published Problem Queries ---

    async def get_student_problem_progress_map(
        self, student_id: UUID
    ) -> dict[UUID, tuple[int, bool]]:
        """Return {problem_id: (attempts_count, has_accepted_submit)} from real submissions."""
        stmt = (
            select(
                Submission.problem_id,
                func.count(Submission.id),
                func.bool_or(
                    and_(
                        Submission.submission_kind == "submit",
                        Submission.verdict == "accepted",
                    )
                ),
            )
            .where(Submission.student_id == student_id)
            .group_by(Submission.problem_id)
        )
        rows = (await self._session.execute(stmt)).all()
        return {row[0]: (int(row[1]), bool(row[2])) for row in rows}

    async def list_student_weak_skills(
        self, student_id: UUID, *, language_slug: str | None = None
    ) -> set[str]:
        """Return developing skill slugs for adaptive problem recommendations (CR-76)."""
        stmt = select(StudentSkillState.skill_slug).where(
            StudentSkillState.student_id == student_id,
            StudentSkillState.state.in_(["unobserved", "introduced", "guided"]),
        )
        if language_slug:
            stmt = stmt.where(StudentSkillState.language_slug == language_slug)
        rows = (await self._session.execute(stmt)).scalars().all()
        return {str(s) for s in rows}

    async def list_published_problems(
        self,
        *,
        search: str | None = None,
        difficulty: Difficulty | None = None,
        mode: ProblemMode | None = None,
        topic: str | None = None,
        track: str | None = None,
        language: str | None = None,
        limit: int = 20,
        offset: int = 0,
    ) -> tuple[list[tuple[Problem, ProblemVersion]], int]:
        base = (
            select(Problem, ProblemVersion)
            .join(ProblemVersion, Problem.current_published_version_id == ProblemVersion.id)
            .where(Problem.is_archived.is_(False), ProblemVersion.status == "published")
            .options(
                defer(ProblemVersion.statement_md),
                defer(ProblemVersion.examples),
                defer(ProblemVersion.learning_objectives),
                selectinload(ProblemVersion.variants).load_only(
                    ProblemLanguageVariant.id,
                    ProblemLanguageVariant.problem_version_id,
                    ProblemLanguageVariant.language_slug,
                ),
            )
        )

        if search:
            pattern = f"%{search.strip()}%"
            base = base.where(
                or_(
                    ProblemVersion.title.ilike(pattern),
                    Problem.slug.ilike(pattern),
                    ProblemVersion.statement_md.ilike(pattern),
                )
            )
        if difficulty:
            base = base.where(ProblemVersion.difficulty == difficulty)
        if mode:
            base = base.where(ProblemVersion.mode == mode)
        if topic:
            base = base.where(ProblemVersion.topics.contains([topic]))
        if track:
            base = base.where(ProblemVersion.track_slug == track)
        if language:
            base = base.where(
                ProblemVersion.variants.any(ProblemLanguageVariant.language_slug == language)
            )

        count_stmt = select(func.count()).select_from(base.subquery())
        total = int((await self._session.execute(count_stmt)).scalar_one())

        rows_stmt = (
            base.order_by(ProblemVersion.published_at.desc(), ProblemVersion.title.asc())
            .limit(limit)
            .offset(offset)
        )
        rows = [(p, pv) for p, pv in (await self._session.execute(rows_stmt)).all()]
        return rows, total

    async def get_published_problem(
        self, problem_id: UUID
    ) -> tuple[Problem, ProblemVersion] | None:
        stmt = (
            select(Problem, ProblemVersion)
            .join(ProblemVersion, Problem.current_published_version_id == ProblemVersion.id)
            .where(
                Problem.id == problem_id,
                Problem.is_archived.is_(False),
                ProblemVersion.status == "published",
            )
            .options(
                selectinload(ProblemVersion.variants),
                selectinload(ProblemVersion.test_cases),
            )
            .execution_options(populate_existing=True)
        )
        row = (await self._session.execute(stmt)).one_or_none()
        if row is None:
            return None
        return row[0], row[1]

    async def get_published_problems_by_ids(
        self,
        problem_ids: list[UUID],
        *,
        include_variants: bool = True,
        include_test_cases: bool = False,
    ) -> dict[UUID, tuple[Problem, ProblemVersion]]:
        """Batch-fetch published problems by IDs without redundant per-problem queries."""
        unique_ids = list(dict.fromkeys(problem_ids))
        if not unique_ids:
            return {}
        stmt = (
            select(Problem, ProblemVersion)
            .join(ProblemVersion, Problem.current_published_version_id == ProblemVersion.id)
            .where(
                Problem.id.in_(unique_ids),
                Problem.is_archived.is_(False),
                ProblemVersion.status == "published",
            )
        )
        if include_variants:
            stmt = stmt.options(selectinload(ProblemVersion.variants))
        if include_test_cases:
            stmt = stmt.options(selectinload(ProblemVersion.test_cases))
        rows = (await self._session.execute(stmt)).all()
        return {row[0].id: (row[0], row[1]) for row in rows}

    async def get_problem_version_for_execution(
        self,
        *,
        problem_id: UUID,
        problem_version_id: UUID,
    ) -> tuple[Problem, ProblemVersion] | None:
        """Load an exact pinned ProblemVersion (for assignments) even if archived (CR-19)."""
        stmt = (
            select(Problem, ProblemVersion)
            .join(ProblemVersion, ProblemVersion.problem_id == Problem.id)
            .where(
                Problem.id == problem_id,
                ProblemVersion.id == problem_version_id,
                ProblemVersion.status.in_(("published", "archived")),
            )
            .options(
                selectinload(ProblemVersion.variants),
                selectinload(ProblemVersion.test_cases),
            )
            .execution_options(populate_existing=True)
        )
        row = (await self._session.execute(stmt)).one_or_none()
        if row is None:
            return None
        return row[0], row[1]

    async def get_problem_version_by_id(self, problem_version_id: UUID) -> ProblemVersion | None:
        """Load a ProblemVersion row by ID to validate revision/submission references (CR-40)."""
        stmt = select(ProblemVersion).where(ProblemVersion.id == problem_version_id)
        return (await self._session.execute(stmt)).scalar_one_or_none()

    # --- Admin Problem Queries & Mutations ---

    async def get_problem_by_slug(self, slug: str) -> Problem | None:
        stmt = select(Problem).where(Problem.slug == slug)
        return (await self._session.execute(stmt)).scalar_one_or_none()

    async def list_admin_problems(
        self,
        *,
        status_filter: ProblemStatus | None = None,
        mode: ProblemMode | None = None,
        search: str | None = None,
        limit: int = 25,
        offset: int = 0,
    ) -> tuple[list[tuple[Problem, ProblemVersion]], int]:
        latest_subq = (
            select(
                ProblemVersion.problem_id,
                func.max(ProblemVersion.version_number).label("max_ver"),
            )
            .group_by(ProblemVersion.problem_id)
            .subquery()
        )
        base = (
            select(Problem, ProblemVersion)
            .join(latest_subq, Problem.id == latest_subq.c.problem_id)
            .join(
                ProblemVersion,
                (ProblemVersion.problem_id == latest_subq.c.problem_id)
                & (ProblemVersion.version_number == latest_subq.c.max_ver),
            )
        )
        if status_filter:
            base = base.where(ProblemVersion.status == status_filter)
        if mode:
            base = base.where(ProblemVersion.mode == mode)
        if search:
            pattern = f"%{search.strip()}%"
            base = base.where(or_(ProblemVersion.title.ilike(pattern), Problem.slug.ilike(pattern)))

        total = int(
            (
                await self._session.execute(select(func.count()).select_from(base.subquery()))
            ).scalar_one()
        )
        rows_stmt = base.order_by(ProblemVersion.updated_at.desc()).limit(limit).offset(offset)
        rows = [(p, pv) for p, pv in (await self._session.execute(rows_stmt)).all()]
        return rows, total

    async def get_admin_problem_latest(
        self, problem_id: UUID
    ) -> tuple[Problem, ProblemVersion] | None:
        stmt = (
            select(Problem, ProblemVersion)
            .join(ProblemVersion, ProblemVersion.problem_id == Problem.id)
            .where(Problem.id == problem_id)
            .order_by(ProblemVersion.version_number.desc())
            .limit(1)
            .options(
                selectinload(ProblemVersion.variants).selectinload(
                    ProblemLanguageVariant.reference_solution
                ),
                selectinload(ProblemVersion.test_cases),
                selectinload(ProblemVersion.reviews),
            )
            .execution_options(populate_existing=True)
        )
        row = (await self._session.execute(stmt)).one_or_none()
        if row is None:
            return None
        return row[0], row[1]

    async def create_problem_with_draft_version(
        self, *, payload: AdminProblemCreateRequest, actor_id: UUID
    ) -> tuple[Problem, ProblemVersion]:
        problem = Problem(slug=payload.slug, created_by=actor_id)
        self._session.add(problem)
        await self._session.flush()

        version = ProblemVersion(
            problem_id=problem.id,
            version_number=1,
            title=payload.title.strip(),
            statement_md=payload.statement_md,
            difficulty=payload.difficulty,
            track_slug=payload.track_slug,
            mode=payload.mode,
            topics=payload.topics,
            skills=payload.skills,
            prerequisites=payload.prerequisites,
            learning_objectives=payload.learning_objectives,
            examples=[e.model_dump() for e in payload.examples],
            time_limit_ms=payload.time_limit_ms,
            memory_limit_kb=payload.memory_limit_kb,
            status="draft",
            created_by=actor_id,
        )
        self._session.add(version)
        await self._session.flush()

        await self._replace_version_children(
            version=version,
            variants=payload.variants,
            test_cases=payload.test_cases,
        )
        await self._session.commit()

        loaded = await self.get_admin_problem_latest(problem.id)
        if loaded is None:
            raise RuntimeError("Failed to reload created problem")
        return loaded

    async def update_or_branch_problem_version(
        self,
        *,
        problem: Problem,
        latest_version: ProblemVersion,
        payload: AdminProblemUpdateRequest,
        actor_id: UUID,
    ) -> tuple[Problem, ProblemVersion]:
        # Preserve published versions immutably by creating a new version_number
        if latest_version.status == "published":
            new_version = ProblemVersion(
                problem_id=problem.id,
                version_number=latest_version.version_number + 1,
                title=payload.title.strip(),
                statement_md=payload.statement_md,
                difficulty=payload.difficulty,
                track_slug=payload.track_slug,
                mode=payload.mode,
                topics=payload.topics,
                skills=payload.skills,
                prerequisites=payload.prerequisites,
                learning_objectives=payload.learning_objectives,
                examples=[e.model_dump() for e in payload.examples],
                time_limit_ms=payload.time_limit_ms,
                memory_limit_kb=payload.memory_limit_kb,
                status="draft",
                created_by=actor_id,
            )
            self._session.add(new_version)
            await self._session.flush()
            target_version = new_version
        else:
            latest_version.title = payload.title.strip()
            latest_version.statement_md = payload.statement_md
            latest_version.difficulty = payload.difficulty
            latest_version.track_slug = payload.track_slug
            latest_version.mode = payload.mode
            latest_version.topics = payload.topics
            latest_version.skills = payload.skills
            latest_version.prerequisites = payload.prerequisites
            latest_version.learning_objectives = payload.learning_objectives
            latest_version.examples = [e.model_dump() for e in payload.examples]
            latest_version.time_limit_ms = payload.time_limit_ms
            latest_version.memory_limit_kb = payload.memory_limit_kb
            # Any content edit resets governance status back to draft
            latest_version.status = "draft"
            latest_version.validated_at = None
            target_version = latest_version

        await self._replace_version_children(
            version=target_version,
            variants=payload.variants,
            test_cases=payload.test_cases,
        )
        await self._session.commit()

        loaded = await self.get_admin_problem_latest(problem.id)
        if loaded is None:
            raise RuntimeError("Failed to reload updated problem")
        return loaded

    async def _replace_version_children(
        self,
        *,
        version: ProblemVersion,
        variants: list[Any],
        test_cases: list[Any],
    ) -> None:
        existing_variants = list(
            (
                await self._session.execute(
                    select(ProblemLanguageVariant).where(
                        ProblemLanguageVariant.problem_version_id == version.id
                    )
                )
            )
            .scalars()
            .all()
        )
        for v in existing_variants:
            await self._session.delete(v)

        existing_tests = list(
            (
                await self._session.execute(
                    select(TestCase).where(TestCase.problem_version_id == version.id)
                )
            )
            .scalars()
            .all()
        )
        for t in existing_tests:
            await self._session.delete(t)
        await self._session.flush()

        for v_in in variants:
            variant = ProblemLanguageVariant(
                problem_version_id=version.id,
                language_slug=v_in.language_slug,
                starter_code=v_in.starter_code,
                buggy_starter_code=v_in.buggy_starter_code,
                debugging_prompt=v_in.debugging_prompt,
            )
            self._session.add(variant)
            await self._session.flush()
            ref = ProblemReferenceSolution(
                variant_id=variant.id,
                reference_solution=v_in.reference_solution,
                expected_bug_summary=v_in.expected_bug_summary,
                expected_failure_category=getattr(v_in, "expected_failure_category", None),
            )
            self._session.add(ref)

        for t_in in test_cases:
            tc = TestCase(
                problem_version_id=version.id,
                ordinal=t_in.ordinal,
                name=t_in.name,
                input_data=t_in.input_data,
                expected_output=t_in.expected_output,
                is_hidden=t_in.is_hidden,
                weight=t_in.weight,
            )
            self._session.add(tc)

    async def record_content_review(
        self,
        *,
        version: ProblemVersion,
        reviewer_id: UUID,
        action: str,
        new_status: ProblemStatus,
        notes: str = "",
        validation_summary: dict[str, Any] | None = None,
        publish_problem: Problem | None = None,
    ) -> None:
        now = datetime.now(UTC)
        version.status = new_status
        if action == "validated" and new_status == "validated":
            version.validated_at = now
        if action == "published" and publish_problem is not None:
            version.published_at = now
            publish_problem.current_published_version_id = version.id

        review = ContentReview(
            problem_version_id=version.id,
            reviewer_id=reviewer_id,
            action=action,
            notes=notes,
            validation_summary=validation_summary or {},
        )
        self._session.add(review)
        await self._session.commit()

    async def list_problem_versions(
        self, problem_id: UUID
    ) -> tuple[Problem, list[ProblemVersion]] | None:
        problem = (
            await self._session.execute(select(Problem).where(Problem.id == problem_id))
        ).scalar_one_or_none()
        if problem is None:
            return None
        stmt = (
            select(ProblemVersion)
            .where(ProblemVersion.problem_id == problem_id)
            .order_by(ProblemVersion.version_number.desc())
            .options(
                selectinload(ProblemVersion.test_cases),
                selectinload(ProblemVersion.reviews),
            )
            .execution_options(populate_existing=True)
        )
        versions = list((await self._session.execute(stmt)).scalars().all())
        return problem, versions

    async def count_assigned_courses_for_problem(self, problem_id: UUID) -> int:
        from app.models.classroom import Assignment, AssignmentProblemLink

        stmt = (
            select(func.count(func.distinct(Assignment.course_id)))
            .select_from(AssignmentProblemLink)
            .join(Assignment, Assignment.id == AssignmentProblemLink.assignment_id)
            .where(AssignmentProblemLink.problem_id == problem_id)
        )
        return int((await self._session.execute(stmt)).scalar_one() or 0)

    async def archive_problem_version(
        self,
        *,
        problem: Problem,
        version: ProblemVersion,
        reviewer_id: UUID,
        notes: str,
    ) -> None:
        problem.is_archived = True
        version.status = "archived"
        self._session.add(
            ContentReview(
                problem_version_id=version.id,
                reviewer_id=reviewer_id,
                action="archived",
                notes=notes or "Archived in Admin Problem Studio.",
                validation_summary={},
            )
        )
        await self._session.commit()

    async def record_curriculum_validation(
        self,
        *,
        target_type: str,
        target_id: UUID,
        validator_id: UUID,
        passed: bool,
        summary: dict[str, Any],
    ) -> None:
        from app.models.learning import CurriculumValidation

        self._session.add(
            CurriculumValidation(
                target_type=target_type,
                target_id=target_id,
                validator_id=validator_id,
                passed=passed,
                summary=summary,
            )
        )
        await self._session.commit()

    # --- Submissions, Execution Results, Quotas & Revisions ---

    async def count_recent_submissions(self, *, student_id: UUID, since: datetime) -> int:
        """Count all recent sandbox executions (submissions + guided lessons + coding diagnostics).

        Includes reserved `lesson.exercise_run` and `diagnostic.code_run` learning events plus
        unmatched legacy `DiagnosticResponse` code executions so non-submission sandbox paths
        share exact per-minute and daily quotas atomically without double-counting (CR2-20, CR5-02).
        """
        from app.models.learning import DiagnosticResponse
        from app.models.mentor import LearningEvent

        sub_stmt = (
            select(func.count())
            .select_from(Submission)
            .where(Submission.student_id == student_id, Submission.created_at >= since)
        )
        lesson_stmt = (
            select(func.count())
            .select_from(LearningEvent)
            .where(
                LearningEvent.student_id == student_id,
                LearningEvent.event_type.in_(("lesson.exercise_run", "submission.custom_run")),
                LearningEvent.created_at >= since,
            )
        )
        from sqlalchemy import String, cast, exists

        diag_event_stmt = (
            select(func.count())
            .select_from(LearningEvent)
            .where(
                LearningEvent.student_id == student_id,
                LearningEvent.event_type == "diagnostic.code_run",
                LearningEvent.created_at >= since,
            )
        )
        # Count legacy/unreserved diagnostic execution responses that have no correlated
        # reservation LearningEvent in the window so distinct runs are counted exactly once
        # while failed reservations without responses still consume quota (CR5-02).
        matched_reservation = exists(
            select(1).where(
                LearningEvent.student_id == DiagnosticResponse.student_id,
                LearningEvent.event_type == "diagnostic.code_run",
                LearningEvent.created_at >= since,
                LearningEvent.metadata_json["session_id"].astext
                == cast(DiagnosticResponse.session_id, String),
                LearningEvent.metadata_json["question_id"].astext
                == cast(DiagnosticResponse.question_id, String),
            )
        )
        legacy_diag_stmt = (
            select(func.count())
            .select_from(DiagnosticResponse)
            .where(
                DiagnosticResponse.student_id == student_id,
                DiagnosticResponse.execution_verdict.is_not(None),
                DiagnosticResponse.created_at >= since,
                ~matched_reservation,
            )
        )
        sub_cnt = int((await self._session.execute(sub_stmt)).scalar_one())
        lesson_cnt = int((await self._session.execute(lesson_stmt)).scalar_one())
        diag_event_cnt = int((await self._session.execute(diag_event_stmt)).scalar_one())
        legacy_diag_cnt = int((await self._session.execute(legacy_diag_stmt)).scalar_one())
        return sub_cnt + lesson_cnt + diag_event_cnt + legacy_diag_cnt

    async def get_quota_counts(self, student_id: UUID) -> tuple[int, int]:
        """Compute 1-minute and 24-hour shared sandbox quota counts in a single SQL round-trip."""
        from sqlalchemy import String, cast, exists

        from app.models.learning import DiagnosticResponse
        from app.models.mentor import LearningEvent

        now = datetime.now(UTC)
        since_1m = now - timedelta(minutes=1)
        since_24h = now - timedelta(hours=24)

        sub_1m = (
            select(func.count())
            .select_from(Submission)
            .where(Submission.student_id == student_id, Submission.created_at >= since_1m)
            .scalar_subquery()
        )
        sub_24h = (
            select(func.count())
            .select_from(Submission)
            .where(Submission.student_id == student_id, Submission.created_at >= since_24h)
            .scalar_subquery()
        )
        lesson_1m = (
            select(func.count())
            .select_from(LearningEvent)
            .where(
                LearningEvent.student_id == student_id,
                LearningEvent.event_type.in_(("lesson.exercise_run", "submission.custom_run")),
                LearningEvent.created_at >= since_1m,
            )
            .scalar_subquery()
        )
        lesson_24h = (
            select(func.count())
            .select_from(LearningEvent)
            .where(
                LearningEvent.student_id == student_id,
                LearningEvent.event_type.in_(("lesson.exercise_run", "submission.custom_run")),
                LearningEvent.created_at >= since_24h,
            )
            .scalar_subquery()
        )
        diag_1m = (
            select(func.count())
            .select_from(LearningEvent)
            .where(
                LearningEvent.student_id == student_id,
                LearningEvent.event_type == "diagnostic.code_run",
                LearningEvent.created_at >= since_1m,
            )
            .scalar_subquery()
        )
        diag_24h = (
            select(func.count())
            .select_from(LearningEvent)
            .where(
                LearningEvent.student_id == student_id,
                LearningEvent.event_type == "diagnostic.code_run",
                LearningEvent.created_at >= since_24h,
            )
            .scalar_subquery()
        )
        matched_1m = exists(
            select(1).where(
                LearningEvent.student_id == DiagnosticResponse.student_id,
                LearningEvent.event_type == "diagnostic.code_run",
                LearningEvent.created_at >= since_1m,
                LearningEvent.metadata_json["session_id"].astext
                == cast(DiagnosticResponse.session_id, String),
                LearningEvent.metadata_json["question_id"].astext
                == cast(DiagnosticResponse.question_id, String),
            )
        )
        legacy_1m = (
            select(func.count())
            .select_from(DiagnosticResponse)
            .where(
                DiagnosticResponse.student_id == student_id,
                DiagnosticResponse.execution_verdict.is_not(None),
                DiagnosticResponse.created_at >= since_1m,
                ~matched_1m,
            )
            .scalar_subquery()
        )
        matched_24h = exists(
            select(1).where(
                LearningEvent.student_id == DiagnosticResponse.student_id,
                LearningEvent.event_type == "diagnostic.code_run",
                LearningEvent.created_at >= since_24h,
                LearningEvent.metadata_json["session_id"].astext
                == cast(DiagnosticResponse.session_id, String),
                LearningEvent.metadata_json["question_id"].astext
                == cast(DiagnosticResponse.question_id, String),
            )
        )
        legacy_24h = (
            select(func.count())
            .select_from(DiagnosticResponse)
            .where(
                DiagnosticResponse.student_id == student_id,
                DiagnosticResponse.execution_verdict.is_not(None),
                DiagnosticResponse.created_at >= since_24h,
                ~matched_24h,
            )
            .scalar_subquery()
        )
        row = (
            await self._session.execute(
                select(
                    sub_1m + lesson_1m + diag_1m + legacy_1m,
                    sub_24h + lesson_24h + diag_24h + legacy_24h,
                )
            )
        ).one()
        return int(row[0] or 0), int(row[1] or 0)

    async def reserve_execution_quota(
        self,
        *,
        student_id: UUID,
        per_minute_limit: int,
        daily_limit: int,
        event_type: str = "diagnostic.code_run",
        metadata: dict[str, Any] | None = None,
    ) -> tuple[int, int]:
        """Atomically check and reserve one sandbox execution slot under a per-user PG lock.

        Serializes concurrent requests for the same student via `pg_advisory_xact_lock`,
        checks both per-minute and 24-hour shared quotas, and persists a `LearningEvent`
        BEFORE invoking Judge0 so concurrent callers or failed runs cannot bypass quotas.
        """
        from sqlalchemy import text

        from app.models.mentor import LearningEvent

        await self._session.execute(
            text("SELECT pg_advisory_xact_lock(hashtext(:lock_key))"),
            {"lock_key": f"exec_quota:{student_id}"},
        )
        per_minute, per_day = await self.get_quota_counts(student_id)
        if per_minute >= per_minute_limit:
            raise ValueError("RATE_LIMIT_EXCEEDED")
        if per_day >= daily_limit:
            raise ValueError("DAILY_QUOTA_EXCEEDED")

        self._session.add(
            LearningEvent(
                student_id=student_id,
                event_type=event_type,
                metadata_json=dict(metadata or {}),
            )
        )
        await self._session.commit()
        return per_minute + 1, per_day + 1

    async def create_submission(
        self,
        *,
        student_id: UUID,
        problem_id: UUID,
        problem_version_id: UUID,
        language_slug: str,
        submission_kind: str,
        source_code: str,
        prediction_text: str | None,
        explanation_text: str | None,
        total_tests: int,
        initial_status: str = "running",
    ) -> Submission:
        sub = Submission(
            student_id=student_id,
            problem_id=problem_id,
            problem_version_id=problem_version_id,
            language_slug=language_slug,
            submission_kind=submission_kind,
            source_code=source_code,
            prediction_text=prediction_text,
            explanation_text=explanation_text,
            status=initial_status,
            verdict="pending",
            passed_tests=0,
            total_tests=total_tests,
        )
        self._session.add(sub)
        await self._session.commit()
        await self._session.refresh(sub)
        return sub

    async def finalize_submission(
        self,
        *,
        submission: Submission,
        status_value: str,
        verdict: str,
        passed_tests: int,
        total_tests: int,
        runtime_ms: int | None,
        memory_kb: int | None,
        execution_evidence: dict[str, Any],
        results: list[ExecutionResult],
        execution_provider: str = "judge0",
    ) -> Submission:
        submission.status = status_value
        submission.verdict = verdict
        submission.passed_tests = passed_tests
        submission.total_tests = total_tests
        submission.runtime_ms = runtime_ms
        submission.memory_kb = memory_kb
        submission.execution_provider = execution_provider
        submission.execution_evidence = execution_evidence
        for res in results:
            self._session.add(res)
        await self._session.commit()

        loaded = await self.get_submission_by_id(submission.id)
        if loaded is None:
            raise RuntimeError("Failed to reload finalized submission")
        return loaded

    async def get_submission_by_id(self, submission_id: UUID) -> Submission | None:
        stmt = (
            select(Submission)
            .where(Submission.id == submission_id)
            .options(selectinload(Submission.results))
            .execution_options(populate_existing=True)
        )
        return (await self._session.execute(stmt)).scalar_one_or_none()

    async def get_test_cases_map(self, version_id: UUID) -> dict[UUID, TestCase]:
        stmt = select(TestCase).where(TestCase.problem_version_id == version_id)
        tests = list((await self._session.execute(stmt)).scalars().all())
        return {tc.id: tc for tc in tests}

    async def list_student_submissions(
        self,
        *,
        student_id: UUID,
        problem_id: UUID | None = None,
        limit: int = 25,
        offset: int = 0,
    ) -> tuple[list[Submission], int]:
        base = select(Submission).where(Submission.student_id == student_id)
        if problem_id:
            base = base.where(Submission.problem_id == problem_id)

        total = int(
            (
                await self._session.execute(select(func.count()).select_from(base.subquery()))
            ).scalar_one()
        )
        rows = list(
            (
                await self._session.execute(
                    base.order_by(Submission.created_at.desc()).limit(limit).offset(offset)
                )
            )
            .scalars()
            .all()
        )
        return rows, total

    async def count_student_submissions_by_language(self, student_id: UUID) -> dict[str, int]:
        stmt = (
            select(Submission.language_slug, func.count(Submission.id))
            .where(Submission.student_id == student_id)
            .group_by(Submission.language_slug)
        )
        return {str(row[0]): int(row[1]) for row in (await self._session.execute(stmt)).all()}

    async def save_revision(
        self,
        *,
        student_id: UUID,
        problem_version_id: UUID,
        language_slug: str,
        source_code: str,
        prediction_text: str | None,
        explanation_text: str | None,
        revision_type: str,
    ) -> CodeRevision:
        revision = CodeRevision(
            student_id=student_id,
            problem_version_id=problem_version_id,
            language_slug=language_slug,
            source_code=source_code,
            prediction_text=prediction_text,
            explanation_text=explanation_text,
            revision_type=revision_type,
        )
        self._session.add(revision)
        await self._session.commit()
        await self._session.refresh(revision)
        return revision

    async def list_revisions(
        self,
        *,
        student_id: UUID,
        problem_version_id: UUID,
        limit: int = 20,
    ) -> list[CodeRevision]:
        stmt = (
            select(CodeRevision)
            .where(
                CodeRevision.student_id == student_id,
                CodeRevision.problem_version_id == problem_version_id,
            )
            .order_by(CodeRevision.created_at.desc())
            .limit(limit)
        )
        return list((await self._session.execute(stmt)).scalars().all())

    async def record_audit(
        self,
        *,
        actor_user_id: UUID,
        action: str,
        target_type: str,
        target_id: str,
        metadata: dict[str, Any],
        request_id: str | None,
    ) -> None:
        self._session.add(
            AuditLog(
                actor_user_id=actor_user_id,
                action=action,
                target_type=target_type,
                target_id=target_id,
                metadata_json=metadata,
                request_id=request_id,
            )
        )
        await self._session.commit()
