"""Async SQLAlchemy repository for Phase 8 Admin Overview, Curriculum & Audit inspection."""

from __future__ import annotations

import hashlib
import json
from datetime import UTC, datetime
from typing import Any
from uuid import UUID

from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import defer, selectinload

from app.models.classroom import Assignment, Course, CourseMembership
from app.models.identity import AuditLog, Profile, UserRole
from app.models.learning import (
    CurriculumValidation,
    DiagnosticQuestion,
    DiagnosticQuestionAnswer,
    LearningTrack,
    Lesson,
    LessonVersion,
    SkillNode,
)
from app.models.mentor import KnowledgeDocument
from app.models.problems import Problem, ProblemVersion


class AdminRepository:
    """Queries and updates for Admin Studio overview, audit logs, tracks, lessons & diagnostics."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def get_latest_problem_status_rows(self) -> list[tuple[Problem, ProblemVersion]]:
        latest_subq = (
            select(
                ProblemVersion.problem_id,
                func.max(ProblemVersion.version_number).label("max_ver"),
            )
            .group_by(ProblemVersion.problem_id)
            .subquery()
        )
        stmt = (
            select(Problem, ProblemVersion)
            .options(defer(ProblemVersion.statement_md))
            .join(latest_subq, Problem.id == latest_subq.c.problem_id)
            .join(
                ProblemVersion,
                (ProblemVersion.problem_id == latest_subq.c.problem_id)
                & (ProblemVersion.version_number == latest_subq.c.max_ver),
            )
            .order_by(ProblemVersion.updated_at.desc())
        )
        rows = (await self._session.execute(stmt)).all()
        return [(r[0], r[1]) for r in rows]

    async def list_all_lessons_with_latest(self) -> list[tuple[Lesson, LessonVersion]]:
        latest_subq = (
            select(
                LessonVersion.lesson_id,
                func.max(LessonVersion.version_number).label("max_ver"),
            )
            .group_by(LessonVersion.lesson_id)
            .subquery()
        )
        stmt = (
            select(Lesson, LessonVersion)
            .join(latest_subq, Lesson.id == latest_subq.c.lesson_id)
            .join(
                LessonVersion,
                (LessonVersion.lesson_id == latest_subq.c.lesson_id)
                & (LessonVersion.version_number == latest_subq.c.max_ver),
            )
            .order_by(Lesson.display_order.asc())
        )
        rows = (await self._session.execute(stmt)).all()
        return [(r[0], r[1]) for r in rows]

    async def list_lesson_overview_rows(self) -> list[tuple[UUID | None, list[str]]]:
        """Lightweight projection for Admin Overview (skips large markdown/exercise columns)."""
        latest_subq = (
            select(
                LessonVersion.lesson_id,
                func.max(LessonVersion.version_number).label("max_ver"),
            )
            .group_by(LessonVersion.lesson_id)
            .subquery()
        )
        stmt = (
            select(Lesson.current_published_version_id, LessonVersion.track_slugs)
            .join(latest_subq, Lesson.id == latest_subq.c.lesson_id)
            .join(
                LessonVersion,
                (LessonVersion.lesson_id == latest_subq.c.lesson_id)
                & (LessonVersion.version_number == latest_subq.c.max_ver),
            )
        )
        rows = (await self._session.execute(stmt)).all()
        return [(r[0], list(r[1] or [])) for r in rows]

    async def get_diagnostic_question_counts(self) -> tuple[int, int]:
        """Aggregate published and stretch diagnostic counts in one SQL query."""
        stmt = select(
            func.count().filter(DiagnosticQuestion.status == "published"),
            func.count().filter(
                (DiagnosticQuestion.status == "published")
                & (DiagnosticQuestion.difficulty == "stretch")
            ),
        ).select_from(DiagnosticQuestion)
        row = (await self._session.execute(stmt)).one()
        return int(row[0] or 0), int(row[1] or 0)

    async def get_lesson_latest(self, lesson_id: UUID) -> tuple[Lesson, LessonVersion] | None:
        stmt = (
            select(Lesson, LessonVersion)
            .join(LessonVersion, LessonVersion.lesson_id == Lesson.id)
            .where(Lesson.id == lesson_id)
            .order_by(LessonVersion.version_number.desc())
            .limit(1)
            .execution_options(populate_existing=True)
        )
        row = (await self._session.execute(stmt)).one_or_none()
        return (row[0], row[1]) if row else None

    async def get_lesson_version_by_id(
        self, lesson_id: UUID, version_id: UUID
    ) -> tuple[Lesson, LessonVersion] | None:
        stmt = (
            select(Lesson, LessonVersion)
            .join(LessonVersion, LessonVersion.lesson_id == Lesson.id)
            .where(Lesson.id == lesson_id, LessonVersion.id == version_id)
            .execution_options(populate_existing=True)
        )
        row = (await self._session.execute(stmt)).one_or_none()
        return (row[0], row[1]) if row else None

    async def set_lesson_status(
        self, *, lesson: Lesson, version: LessonVersion, status_value: str, actor_id: UUID
    ) -> LessonVersion:
        version.status = status_value
        if status_value == "published":
            version.published_by = actor_id
            version.published_at = datetime.now(UTC)
            lesson.current_published_version_id = version.id
        elif status_value in ("draft", "archived"):
            # Conditional atomic UPDATE preserves a concurrent publish of a newer version
            # when this version is no longer the active published pointer (CR4-02).
            await self._session.execute(
                update(Lesson)
                .where(
                    Lesson.id == lesson.id,
                    Lesson.current_published_version_id == version.id,
                )
                .values(current_published_version_id=None)
            )
        await self._session.commit()
        await self._session.refresh(version)
        await self._session.refresh(lesson)
        return version

    async def list_all_diagnostic_questions(self) -> list[DiagnosticQuestion]:
        stmt = (
            select(DiagnosticQuestion)
            .options(selectinload(DiagnosticQuestion.answer_key))
            .order_by(
                DiagnosticQuestion.domain_slug.asc(),
                DiagnosticQuestion.difficulty.asc(),
                DiagnosticQuestion.slug.asc(),
            )
            .execution_options(populate_existing=True)
        )
        return list((await self._session.execute(stmt)).scalars().all())

    async def get_diagnostic_question(self, question_id: UUID) -> DiagnosticQuestion | None:
        stmt = (
            select(DiagnosticQuestion)
            .where(DiagnosticQuestion.id == question_id)
            .options(selectinload(DiagnosticQuestion.answer_key))
            .execution_options(populate_existing=True)
        )
        return (await self._session.execute(stmt)).scalar_one_or_none()

    async def get_diagnostic_question_by_slug(self, slug: str) -> DiagnosticQuestion | None:
        stmt = (
            select(DiagnosticQuestion)
            .where(DiagnosticQuestion.slug == slug)
            .options(selectinload(DiagnosticQuestion.answer_key))
            .execution_options(populate_existing=True)
        )
        return (await self._session.execute(stmt)).scalar_one_or_none()

    async def update_diagnostic_question(
        self,
        *,
        question: DiagnosticQuestion,
        question_data: dict[str, Any],
        answer_data: dict[str, Any],
        status_value: str | None = None,
        demote_if_published: bool = False,
        actor_id: UUID | None = None,
    ) -> DiagnosticQuestion:
        # Lock and reload the row inside this transaction using the same FOR UPDATE row
        # lock as set_diagnostic_status_if_fingerprint_matches so concurrent publish and
        # replacement serialize cleanly and status decisions use the live DB value (CR6-03).
        lock_stmt = (
            select(DiagnosticQuestion)
            .where(DiagnosticQuestion.id == question.id)
            .options(selectinload(DiagnosticQuestion.answer_key))
            .with_for_update()
            .execution_options(populate_existing=True)
        )
        locked = (await self._session.execute(lock_stmt)).scalar_one_or_none()
        target = locked if locked is not None else question
        for k, v in question_data.items():
            setattr(target, k, v)
        effective_status: str | None = status_value
        if demote_if_published and target.status == "published":
            effective_status = "draft"
        if effective_status is not None:
            target.status = effective_status
            if effective_status in ("approved", "published") and actor_id is not None:
                target.reviewed_by = actor_id
            if effective_status == "published":
                target.published_at = datetime.now(UTC)
            elif effective_status == "draft":
                target.published_at = None
        if target.answer_key is None:
            self._session.add(DiagnosticQuestionAnswer(question_id=target.id, **answer_data))
        else:
            for k, v in answer_data.items():
                setattr(target.answer_key, k, v)
        await self._session.commit()
        reloaded = await self.get_diagnostic_question(target.id)
        assert reloaded is not None
        return reloaded

    @staticmethod
    def compute_diagnostic_content_fingerprint(question: DiagnosticQuestion) -> str:
        """Compute SHA-256 over all validated diagnostic content and answer-key fields."""
        ak = question.answer_key
        payload = {
            "language_slug": question.language_slug,
            "domain_slug": question.domain_slug,
            "skill_slug": question.skill_slug,
            "difficulty": question.difficulty,
            "question_type": question.question_type,
            "prompt_en": question.prompt_en,
            "prompt_bn": question.prompt_bn,
            "code_snippet": question.code_snippet,
            "options": question.options or [],
            "starter_code": question.starter_code,
            "correct_option_id": ak.correct_option_id if ak else None,
            "evaluation_tests": (ak.evaluation_tests or []) if ak else [],
            "reference_solution": ak.reference_solution if ak else None,
        }
        canonical = json.dumps(payload, sort_keys=True, separators=(",", ":"), default=str)
        return hashlib.sha256(canonical.encode("utf-8")).hexdigest()

    async def set_diagnostic_status(
        self, *, question: DiagnosticQuestion, status_value: str, actor_id: UUID
    ) -> DiagnosticQuestion:
        question.status = status_value
        if status_value in ("approved", "published"):
            question.reviewed_by = actor_id
        if status_value == "published":
            question.published_at = datetime.now(UTC)
        await self._session.commit()
        reloaded = await self.get_diagnostic_question(question.id)
        assert reloaded is not None
        return reloaded

    async def set_diagnostic_status_if_fingerprint_matches(
        self,
        *,
        question_id: UUID,
        expected_fingerprint: str,
        status_value: str,
        actor_id: UUID,
    ) -> tuple[bool, DiagnosticQuestion | None]:
        """Atomically lock the diagnostic row and publish ONLY if content matches validation."""
        stmt = (
            select(DiagnosticQuestion)
            .where(DiagnosticQuestion.id == question_id)
            .options(selectinload(DiagnosticQuestion.answer_key))
            .with_for_update()
            .execution_options(populate_existing=True)
        )
        locked = (await self._session.execute(stmt)).scalar_one_or_none()
        if locked is None:
            return False, None
        current_fp = self.compute_diagnostic_content_fingerprint(locked)
        if current_fp != expected_fingerprint:
            return False, locked
        locked.status = status_value
        if status_value in ("approved", "published"):
            locked.reviewed_by = actor_id
        if status_value == "published":
            locked.published_at = datetime.now(UTC)
        await self._session.commit()
        reloaded = await self.get_diagnostic_question(locked.id)
        return True, reloaded

    async def update_track(
        self,
        *,
        track_slug: str,
        title_en: str,
        title_bn: str,
        summary_en: str,
        summary_bn: str,
        recommended_focus_skills: list[str],
    ) -> LearningTrack | None:
        track = (
            await self._session.execute(
                select(LearningTrack).where(LearningTrack.slug == track_slug)
            )
        ).scalar_one_or_none()
        if track is None:
            return None
        track.title_en = title_en
        track.title_bn = title_bn
        track.summary_en = summary_en
        track.summary_bn = summary_bn
        track.recommended_focus_skills = recommended_focus_skills
        await self._session.commit()
        await self._session.refresh(track)
        return track

    async def list_knowledge_status_counts(self) -> tuple[int, int]:
        stmt = select(
            func.count().filter(KnowledgeDocument.status == "approved"),
            func.count(),
        ).select_from(KnowledgeDocument)
        row = (await self._session.execute(stmt)).one()
        return int(row[0] or 0), int(row[1] or 0)

    async def count_skill_nodes(self) -> int:
        return int(
            (await self._session.execute(select(func.count()).select_from(SkillNode))).scalar_one()
        )

    async def get_role_and_classroom_counts(self) -> dict[str, int]:
        role_rows = (
            await self._session.execute(
                select(UserRole.role, func.count(func.distinct(UserRole.user_id))).group_by(
                    UserRole.role
                )
            )
        ).all()
        role_map = {str(role): int(cnt) for role, cnt in role_rows}

        classroom_stmt = select(
            select(func.count()).select_from(Course).scalar_subquery(),
            select(func.count())
            .select_from(Course)
            .where(Course.status == "active")
            .scalar_subquery(),
            select(func.count())
            .select_from(CourseMembership)
            .where(CourseMembership.status == "active")
            .scalar_subquery(),
            select(func.count())
            .select_from(Assignment)
            .where(Assignment.status == "published")
            .scalar_subquery(),
        )
        c_row = (await self._session.execute(classroom_stmt)).one()
        return {
            "students_count": role_map.get("student", 0),
            "teachers_count": role_map.get("teacher", 0),
            "admins_count": role_map.get("admin", 0),
            "courses_total": int(c_row[0] or 0),
            "courses_active": int(c_row[1] or 0),
            "enrollments_active": int(c_row[2] or 0),
            "assignments_published": int(c_row[3] or 0),
        }

    async def list_tracks(self) -> list[LearningTrack]:
        stmt = select(LearningTrack).order_by(LearningTrack.display_order.asc())
        return list((await self._session.execute(stmt)).scalars().all())

    async def get_overview_aggregate_counts(self) -> dict[str, int]:
        """Consolidate diagnostic, knowledge, skill-node, role, and classroom counts in 1 query."""
        stmt = select(
            select(func.count())
            .select_from(DiagnosticQuestion)
            .where(DiagnosticQuestion.status == "published")
            .scalar_subquery(),
            select(func.count())
            .select_from(DiagnosticQuestion)
            .where(
                (DiagnosticQuestion.status == "published")
                & (DiagnosticQuestion.difficulty == "stretch")
            )
            .scalar_subquery(),
            select(func.count())
            .select_from(KnowledgeDocument)
            .where(KnowledgeDocument.status == "approved")
            .scalar_subquery(),
            select(func.count()).select_from(KnowledgeDocument).scalar_subquery(),
            select(func.count()).select_from(SkillNode).scalar_subquery(),
            select(func.count(func.distinct(UserRole.user_id)))
            .select_from(UserRole)
            .where(UserRole.role == "student")
            .scalar_subquery(),
            select(func.count(func.distinct(UserRole.user_id)))
            .select_from(UserRole)
            .where(UserRole.role == "teacher")
            .scalar_subquery(),
            select(func.count(func.distinct(UserRole.user_id)))
            .select_from(UserRole)
            .where(UserRole.role == "admin")
            .scalar_subquery(),
            select(func.count()).select_from(Course).scalar_subquery(),
            select(func.count())
            .select_from(Course)
            .where(Course.status == "active")
            .scalar_subquery(),
            select(func.count())
            .select_from(CourseMembership)
            .where(CourseMembership.status == "active")
            .scalar_subquery(),
            select(func.count())
            .select_from(Assignment)
            .where(Assignment.status == "published")
            .scalar_subquery(),
        )
        row = (await self._session.execute(stmt)).one()
        return {
            "diagnostic_published": int(row[0] or 0),
            "diagnostic_stretch": int(row[1] or 0),
            "knowledge_approved": int(row[2] or 0),
            "knowledge_total": int(row[3] or 0),
            "skill_nodes_count": int(row[4] or 0),
            "students_count": int(row[5] or 0),
            "teachers_count": int(row[6] or 0),
            "admins_count": int(row[7] or 0),
            "courses_total": int(row[8] or 0),
            "courses_active": int(row[9] or 0),
            "enrollments_active": int(row[10] or 0),
            "assignments_published": int(row[11] or 0),
        }

    async def list_audit_logs(
        self,
        *,
        action_prefix: str | None = None,
        target_type: str | None = None,
        limit: int = 40,
        offset: int = 0,
        include_total: bool = True,
    ) -> tuple[list[tuple[AuditLog, Profile | None]], int]:
        base = select(AuditLog, Profile).outerjoin(Profile, AuditLog.actor_user_id == Profile.id)
        if action_prefix:
            base = base.where(AuditLog.action.ilike(f"{action_prefix.strip()}%"))
        if target_type:
            base = base.where(AuditLog.target_type == target_type.strip())
        total = (
            int(
                (
                    await self._session.execute(select(func.count()).select_from(base.subquery()))
                ).scalar_one()
            )
            if include_total
            else 0
        )
        rows = (
            await self._session.execute(
                base.order_by(AuditLog.created_at.desc()).limit(limit).offset(offset)
            )
        ).all()
        return [(r[0], r[1]) for r in rows], total

    async def record_validation(
        self,
        *,
        target_type: str,
        target_id: UUID,
        validator_id: UUID,
        passed: bool,
        summary: dict[str, Any],
    ) -> None:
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
