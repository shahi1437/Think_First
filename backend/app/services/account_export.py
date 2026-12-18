"""Download of everything a student has in the app, as one JSON document."""

from datetime import UTC, datetime
from typing import Any
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError
from app.core.rate_limit import InMemorySlidingWindowRateLimiter
from app.repositories.identity import UserRecord

_EXPORT_RATE_LIMITER = InMemorySlidingWindowRateLimiter(window_seconds=3600.0, max_keys=4096)
_MAX_ROWS = 2000

# Columns are listed by hand so that a new column never leaks by accident. Left out on purpose:
# answer keys and question queues, raw test output and device push tokens.
_OWNER_AND_COLUMNS: dict[str, tuple[str, str, str]] = {
    "user_preferences": (
        "user_id",
        "programming_experience, preferred_language, active_language_slug, learning_goal, "
        "daily_practice_minutes, preferred_explanation_language, starting_preference, updated_at",
        "updated_at",
    ),
    "user_engagement_state": (
        "user_id",
        "total_xp, current_streak, longest_streak, last_active_date",
        "updated_at",
    ),
    "daily_goal_settings": ("user_id", "daily_xp_target, timezone", "updated_at"),
    "notification_preferences": (
        "user_id",
        "push_enabled, streak_reminders, retention_reminders, assignment_reminders, "
        "announcement_alerts, quiet_hours_start, quiet_hours_end, timezone, daily_push_limit",
        "updated_at",
    ),
    "social_privacy_settings": ("user_id", "show_on_leaderboard, updated_at", "updated_at"),
    "xp_events": ("user_id", "source_type, xp_amount, occurred_at", "occurred_at"),
    "user_badges": ("user_id", "badge_slug, unlocked_at", "unlocked_at"),
    "student_skill_states": (
        "student_id",
        "language_slug, skill_slug, state, evidence_count, last_evidence_at, first_verified_at",
        "updated_at",
    ),
    "lesson_progress": (
        "student_id",
        "lesson_id, status, reading_completed, exercise_passed, exercise_attempts, last_code, "
        "completed_at, updated_at",
        "updated_at",
    ),
    "submissions": (
        "student_id",
        "id, problem_id, language_slug, submission_kind, source_code, prediction_text, "
        "explanation_text, verdict, passed_tests, total_tests, created_at",
        "created_at",
    ),
    "diagnostic_sessions": (
        "student_id",
        "language_slug, status, recommended_track_slug, started_at, completed_at",
        "created_at",
    ),
    "diagnostic_responses": (
        "student_id",
        "domain_slug, difficulty, question_type, submitted_code, is_correct, created_at",
        "created_at",
    ),
    "verification_attempts": (
        "student_id",
        "student_explanation, outcome, verdict, passed_tests, total_tests, created_at",
        "created_at",
    ),
    "retention_attempts": (
        "student_id",
        "skill_slug, language_slug, source_code, student_explanation, verdict, outcome, created_at",
        "created_at",
    ),
    "hint_events": ("student_id", "hint_level, hint_text, created_at", "created_at"),
    "course_memberships": ("student_id", "course_id, status, joined_at", "created_at"),
    "assignment_attempts": (
        "student_id",
        "assignment_id, attempt_number, language_slug, source_code, student_notes, verdict, "
        "passed_tests, total_tests, hints_used, is_late, submitted_at",
        "submitted_at",
    ),
    "study_group_members": ("user_id", "group_id, role, joined_at", "joined_at"),
}

# A teacher's draft stays with the teacher until it is published to the student.
_PUBLISHED_ONLY = {
    "assignment_grades": text(
        "SELECT assignment_id, marks_awarded, max_marks, published_at "
        "FROM public.assignment_grades "
        "WHERE student_id = :user_id AND status = 'published' ORDER BY created_at DESC LIMIT :rows"
    ),
    "teacher_feedback": text(
        "SELECT assignment_id, feedback_type, body_md, created_at "
        "FROM public.teacher_feedback "
        "WHERE student_id = :user_id AND is_visible_to_student "
        "ORDER BY created_at DESC LIMIT :rows"
    ),
}


class AccountExportService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def _rows(self, statement: Any, user_id: UUID) -> list[dict[str, Any]]:
        result = await self._session.execute(statement, {"user_id": user_id, "rows": _MAX_ROWS})
        return [dict(row) for row in result.mappings().all()]

    async def export(self, user: UserRecord) -> dict[str, Any]:
        if not _EXPORT_RATE_LIMITER.check(f"export:{user.id}", limit=5).allowed:
            raise AppError(
                status_code=429,
                code="ACCOUNT_EXPORT_RATE_LIMITED",
                message="You downloaded your data several times already. Please try again later.",
            )
        data: dict[str, Any] = {}
        for table, (owner, columns, newest) in _OWNER_AND_COLUMNS.items():
            # Every part of this statement is a constant from the table above.
            statement = text(
                f"SELECT {columns} FROM public.{table} "
                f"WHERE {owner} = :user_id ORDER BY {newest} DESC LIMIT :rows"
            )
            data[table] = await self._rows(statement, user.id)
        for table, statement in _PUBLISHED_ONLY.items():
            data[table] = await self._rows(statement, user.id)
        return {
            "exported_at": datetime.now(UTC),
            "newest_rows_per_section": _MAX_ROWS,
            "account": {
                "email": user.email,
                "full_name": user.full_name,
                "roles": list(user.roles),
                "created_at": user.created_at,
            },
            "data": data,
        }
