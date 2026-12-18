"""Role-scoped In-App Notification Center service backed by persisted PostgreSQL data."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import TYPE_CHECKING, Any
from uuid import UUID

from fastapi import status

from app.core.config import get_settings
from app.core.errors import AppError
from app.core.ttl_cache import notification_sync_throttle
from app.repositories.classroom import ClassroomRepository
from app.repositories.growth import GrowthRepository
from app.repositories.identity import UserRecord
from app.repositories.notifications import NotificationRepository
from app.schemas.identity import RoleName
from app.schemas.notifications import (
    NotificationCategory,
    NotificationItemView,
    NotificationListResponse,
    NotificationReadAllResponse,
    TeacherAnnouncementCreateRequest,
    TeacherAnnouncementResponse,
)

if TYPE_CHECKING:
    from app.services.notifications.push_service import PushNotificationService


def _to_item_view(row: Any) -> NotificationItemView:
    role_val = str(row.recipient_role)
    resolved_role: RoleName = (
        role_val if role_val in ("student", "teacher", "admin") else "student"  # type: ignore[assignment]
    )
    cat_val = str(row.category)
    resolved_cat: NotificationCategory = (
        cat_val  # type: ignore[assignment]
        if cat_val
        in (
            "assignment",
            "submission_feedback",
            "grading",
            "announcement",
            "classroom",
            "ai_reminder",
            "system",
        )
        else "system"
    )
    return NotificationItemView(
        id=row.id,
        recipient_role=resolved_role,
        category=resolved_cat,
        title=row.title,
        body=row.body,
        href=row.href,
        metadata=dict(row.metadata_json or {}),
        is_read=bool(row.is_read),
        read_at=row.read_at,
        created_at=row.created_at,
    )


class NotificationService:
    """Derives real idempotent notifications and delivers explicit classroom announcements."""

    def __init__(
        self,
        *,
        notification_repo: NotificationRepository,
        classroom_repo: ClassroomRepository | None = None,
        growth_repo: GrowthRepository | None = None,
        push_service: PushNotificationService | None = None,
    ) -> None:
        self._repo = notification_repo
        self._classroom_repo = classroom_repo
        self._growth_repo = growth_repo
        self._push_service = push_service

    async def _flush_upserts(self, pending_rows: list[dict[str, object]]) -> None:
        if not pending_rows:
            return
        bulk_fn = getattr(self._repo, "bulk_upsert_notifications_by_source_key", None)
        if bulk_fn is not None:
            await bulk_fn(pending_rows)
            return
        for row in pending_rows:
            await self._repo.upsert_notification_by_source_key(
                recipient_user_id=row["recipient_user_id"],  # type: ignore[arg-type]
                actor_user_id=row.get("actor_user_id"),  # type: ignore[arg-type]
                recipient_role=row["recipient_role"],  # type: ignore[arg-type]
                category=row["category"],  # type: ignore[arg-type]
                title=row["title"],  # type: ignore[arg-type]
                body=row["body"],  # type: ignore[arg-type]
                href=row.get("href"),  # type: ignore[arg-type]
                source_key=row["source_key"],  # type: ignore[arg-type]
                metadata=row.get("metadata"),  # type: ignore[arg-type]
            )

    async def _sync_student_notifications(self, user: UserRecord) -> None:
        pending_rows: list[dict[str, object]] = []
        if self._classroom_repo is not None:
            memberships = await self._classroom_repo.list_student_memberships(student_id=user.id)
            active_course_ids: list[UUID] = []
            for mem, course in memberships:
                if mem.status == "active":
                    active_course_ids.append(course.id)
                    pending_rows.append(
                        {
                            "recipient_user_id": user.id,
                            "actor_user_id": course.teacher_id,
                            "recipient_role": "student",
                            "category": "classroom",
                            "title": f"Enrolled in {course.code}: {course.title}",
                            "body": (
                                f"You are actively enrolled in {course.title}. "
                                "Check published assignments and deadlines in your "
                                "classroom workspace."
                            ),
                            "href": "/student/classes",
                            "source_key": f"student:enrolled:{mem.id}",
                            "metadata": {"course_id": str(course.id), "course_code": course.code},
                        }
                    )
            if active_course_ids:
                assignments = await self._classroom_repo.list_assignments_for_courses(
                    course_ids=active_course_ids, published_only=True
                )
                subs_by_asn = await self._classroom_repo.list_submissions_for_student(
                    student_id=user.id, assignment_ids=[a.id for a in assignments]
                )
                now_utc = datetime.now(UTC)
                for asn in assignments:
                    due_note = (
                        f" Due {asn.due_at.strftime('%b %d, %Y %H:%M UTC')}."
                        if asn.due_at is not None
                        else ""
                    )
                    pending_rows.append(
                        {
                            "recipient_user_id": user.id,
                            "actor_user_id": asn.teacher_id,
                            "recipient_role": "student",
                            "category": "assignment",
                            "title": f"Assignment published: {asn.title}",
                            "body": f"New classroom coding assignment available.{due_note}",
                            "href": f"/student/assignments/{asn.id}",
                            "source_key": f"student:assignment:{asn.id}",
                            "metadata": {"assignment_id": str(asn.id)},
                        }
                    )
                    sub = subs_by_asn.get(asn.id)

                    # Automated upcoming deadline reminder (within 48 hours and not yet submitted)
                    if (
                        asn.due_at is not None
                        and now_utc < asn.due_at <= now_utc + timedelta(hours=48)
                        and (
                            sub is None
                            or sub.status in ("not_started", "in_progress", "revision_requested")
                        )
                    ):
                        hours_left = max(1, int((asn.due_at - now_utc).total_seconds() // 3600))
                        pending_rows.append(
                            {
                                "recipient_user_id": user.id,
                                "actor_user_id": asn.teacher_id,
                                "recipient_role": "student",
                                "category": "assignment",
                                "title": f"Deadline approaching: {asn.title}",
                                "body": (
                                    f"Due in ~{hours_left} hour(s) "
                                    f"({asn.due_at.strftime('%b %d, %Y %H:%M UTC')}). "
                                    "Submit your verified code before the deadline."
                                ),
                                "href": f"/student/assignments/{asn.id}",
                                "source_key": (
                                    f"student:deadline:{asn.id}:{now_utc.date().isoformat()}"
                                ),
                                "metadata": {
                                    "assignment_id": str(asn.id),
                                    "hours_remaining": hours_left,
                                },
                            }
                        )

                    if sub is None:
                        continue
                    if sub.status == "revision_requested":
                        pending_rows.append(
                            {
                                "recipient_user_id": user.id,
                                "actor_user_id": asn.teacher_id,
                                "recipient_role": "student",
                                "category": "submission_feedback",
                                "title": f"Revision requested: {asn.title}",
                                "body": (
                                    "Your instructor requested a revision on your assignment "
                                    "submission. Review the feedback and resubmit."
                                ),
                                "href": f"/student/assignments/{asn.id}",
                                "source_key": f"student:revision:{sub.id}:{sub.attempts_used}",
                                "metadata": {"assignment_id": str(asn.id)},
                            }
                        )
                    for fb in getattr(sub, "feedback_entries", []) or []:
                        if getattr(fb, "is_visible_to_student", True):
                            preview = str(getattr(fb, "body_md", "")).strip()[:160]
                            pending_rows.append(
                                {
                                    "recipient_user_id": user.id,
                                    "actor_user_id": getattr(fb, "teacher_id", asn.teacher_id),
                                    "recipient_role": "student",
                                    "category": "submission_feedback",
                                    "title": f"Instructor feedback: {asn.title}",
                                    "body": (
                                        preview
                                        if preview
                                        else "Your instructor posted feedback on your submission."
                                    ),
                                    "href": f"/student/assignments/{asn.id}",
                                    "source_key": f"student:feedback:{fb.id}",
                                    "metadata": {
                                        "assignment_id": str(asn.id),
                                        "feedback_id": str(fb.id),
                                    },
                                }
                            )
                    grade = sub.grade
                    if grade is not None and grade.status == "published":
                        grade_rev = (
                            grade.updated_at.isoformat()
                            if getattr(grade, "updated_at", None) is not None
                            else str(grade.marks_awarded)
                        )
                        pending_rows.append(
                            {
                                "recipient_user_id": user.id,
                                "actor_user_id": grade.graded_by,
                                "recipient_role": "student",
                                "category": "grading",
                                "title": f"Grade published: {asn.title}",
                                "body": (
                                    f"Awarded {grade.marks_awarded} / {grade.max_marks}. "
                                    "Open the assignment to review instructor feedback."
                                ),
                                "href": f"/student/assignments/{asn.id}",
                                "source_key": f"student:grade:{grade.id}:{grade_rev}",
                                "metadata": {
                                    "assignment_id": str(asn.id),
                                    "marks_awarded": float(grade.marks_awarded),
                                    "max_marks": float(grade.max_marks),
                                },
                            }
                        )

        if self._growth_repo is not None:
            schedules = await self._growth_repo.list_retention_schedules(student_id=user.id)
            now = datetime.now(UTC)
            for sched in schedules:
                if sched.status in ("due", "needs_review") or (
                    sched.status == "scheduled" and sched.due_at <= now
                ):
                    pending_rows.append(
                        {
                            "recipient_user_id": user.id,
                            "actor_user_id": None,
                            "recipient_role": "student",
                            "category": "ai_reminder",
                            "title": f"Quick Review ready: {sched.skill_slug}",
                            "body": (
                                "24-hour spaced verification is ready for skill "
                                f"'{sched.skill_slug}' ({sched.language_slug}). "
                                "Pass without hints to show you still remember."
                            ),
                            "href": "/student/retention",
                            "source_key": (
                                f"student:retention:{sched.id}:{sched.due_at.date().isoformat()}"
                            ),
                            "metadata": {
                                "skill_slug": sched.skill_slug,
                                "language_slug": sched.language_slug,
                            },
                        }
                    )

        await self._flush_upserts(pending_rows)

    async def _sync_teacher_notifications(self, user: UserRecord) -> None:
        if self._classroom_repo is None or "teacher" not in user.roles:
            return
        courses = await self._classroom_repo.list_teacher_courses(teacher_id=user.id)
        if not courses:
            return
        course_ids = [c.id for c in courses]
        assignments = await self._classroom_repo.list_assignments_for_courses(
            course_ids=course_ids, published_only=False
        )
        if not assignments:
            return
        assignment_by_id = {asn.id: asn for asn in assignments}
        pending_rows: list[dict[str, object]] = []

        batched_subs_loader = getattr(
            self._classroom_repo, "list_pending_grading_submissions_for_assignments", None
        )
        if callable(batched_subs_loader):
            pending_subs = await batched_subs_loader(list(assignment_by_id.keys()))
            for sub, latest_verdict_raw in pending_subs:
                asn = assignment_by_id.get(sub.assignment_id)
                if asn is None:
                    continue
                latest_verdict = latest_verdict_raw or "pending"
                pending_rows.append(
                    {
                        "recipient_user_id": user.id,
                        "actor_user_id": sub.student_id,
                        "recipient_role": "teacher",
                        "category": "submission_feedback",
                        "title": f"Submission ready to grade: {asn.title}",
                        "body": (
                            f"A student {sub.status} attempt #{sub.attempts_used} "
                            f"(latest verdict: {latest_verdict})."
                        ),
                        "href": f"/teacher/assignments/{asn.id}",
                        "source_key": f"teacher:sub:{sub.id}:{sub.attempts_used}",
                        "metadata": {"assignment_id": str(asn.id)},
                    }
                )
        else:
            for asn in assignments:
                subs = await self._classroom_repo.list_submissions_for_assignment(
                    assignment_id=asn.id
                )
                for sub in subs:
                    if sub.status in ("submitted", "resubmitted"):
                        latest_verdict = sub.attempts[0].verdict if sub.attempts else "pending"
                        pending_rows.append(
                            {
                                "recipient_user_id": user.id,
                                "actor_user_id": sub.student_id,
                                "recipient_role": "teacher",
                                "category": "submission_feedback",
                                "title": f"Submission ready to grade: {asn.title}",
                                "body": (
                                    f"A student {sub.status} attempt #{sub.attempts_used} "
                                    f"(latest verdict: {latest_verdict})."
                                ),
                                "href": f"/teacher/assignments/{asn.id}",
                                "source_key": f"teacher:sub:{sub.id}:{sub.attempts_used}",
                                "metadata": {"assignment_id": str(asn.id)},
                            }
                        )
        bulk_upsert = getattr(self._repo, "bulk_upsert_notifications_by_source_key", None)
        if bulk_upsert is not None:
            await bulk_upsert(pending_rows)
        else:
            for row in pending_rows:
                await self._repo.upsert_notification_by_source_key(**row)  # type: ignore[arg-type]

    async def list_notifications(
        self,
        *,
        user: UserRecord,
        role: RoleName | None = None,
        category: NotificationCategory | None = None,
        unread_only: bool = False,
        limit: int = 30,
        offset: int = 0,
    ) -> NotificationListResponse:
        # Enforce strict RBAC on role filter: users may only query roles they actually hold
        effective_role: RoleName | None = role
        if effective_role is not None and effective_role not in user.roles:
            raise AppError(
                code="FORBIDDEN",
                message="You cannot inspect notifications for an unauthorized role.",
                status_code=status.HTTP_403_FORBIDDEN,
            )

        should_throttle = get_settings().app_env != "test"
        if effective_role in (None, "student") and "student" in user.roles:
            sync_key = f"notif:student:{user.id}"
            if not should_throttle or notification_sync_throttle.get(sync_key) is None:
                await self._sync_student_notifications(user)
                if should_throttle:
                    notification_sync_throttle.set(sync_key, 1.0, ttl_seconds=60.0)
        if effective_role in (None, "teacher") and "teacher" in user.roles:
            sync_key = f"notif:teacher:{user.id}"
            if not should_throttle or notification_sync_throttle.get(sync_key) is None:
                await self._sync_teacher_notifications(user)
                if should_throttle:
                    notification_sync_throttle.set(sync_key, 1.0, ttl_seconds=60.0)

        rows, total, unread_count = await self._repo.list_notifications(
            recipient_user_id=user.id,
            role=effective_role,
            category=category,
            unread_only=unread_only,
            limit=limit,
            offset=offset,
        )
        return NotificationListResponse(
            items=[_to_item_view(r) for r in rows],
            total=total,
            unread_count=unread_count,
            limit=limit,
            offset=offset,
        )

    async def mark_read(
        self,
        *,
        user: UserRecord,
        notification_id: UUID,
    ) -> NotificationItemView:
        updated = await self._repo.mark_read(
            recipient_user_id=user.id,
            notification_id=notification_id,
        )
        if updated is None:
            raise AppError(
                code="NOTIFICATION_NOT_FOUND",
                message="Notification not found.",
                status_code=status.HTTP_404_NOT_FOUND,
            )
        return _to_item_view(updated)

    async def mark_all_read(
        self,
        *,
        user: UserRecord,
        role: RoleName | None = None,
    ) -> NotificationReadAllResponse:
        if role is not None and role not in user.roles:
            raise AppError(
                code="FORBIDDEN",
                message="You cannot modify notifications for an unauthorized role.",
                status_code=status.HTTP_403_FORBIDDEN,
            )
        marked = await self._repo.mark_all_read(recipient_user_id=user.id, role=role)
        _, _, remaining_unread = await self._repo.list_notifications(
            recipient_user_id=user.id,
            role=role,
            limit=1,
            offset=0,
        )
        return NotificationReadAllResponse(
            marked_count=marked,
            unread_count=remaining_unread,
        )

    async def publish_course_announcement(
        self,
        *,
        teacher: UserRecord,
        course_id: UUID,
        payload: TeacherAnnouncementCreateRequest,
    ) -> TeacherAnnouncementResponse:
        if self._classroom_repo is None:
            raise AppError(
                code="SERVICE_UNAVAILABLE",
                message="Classroom repository unavailable.",
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        course = await self._classroom_repo.get_course_by_id(course_id)
        if course is None:
            raise AppError(
                code="COURSE_NOT_FOUND",
                message="Course not found.",
                status_code=status.HTTP_404_NOT_FOUND,
            )
        if course.teacher_id != teacher.id and "admin" not in teacher.roles:
            raise AppError(
                code="FORBIDDEN",
                message="Only the assigned teacher or an admin can post class announcements.",
                status_code=status.HTTP_403_FORBIDDEN,
            )

        roster = await self._classroom_repo.list_course_memberships(course_id=course.id)
        now = datetime.now(UTC)
        clean_title = payload.title.strip()
        clean_body = payload.body.strip()
        announcement_rows: list[dict[str, object]] = [
            {
                "recipient_user_id": mem.student_id,
                "actor_user_id": teacher.id,
                "recipient_role": "student",
                "category": "announcement",
                "title": f"[{course.code}] {clean_title}",
                "body": clean_body,
                "href": "/student/classes",
                "metadata": {
                    "course_id": str(course.id),
                    "course_code": course.code,
                    "teacher_name": teacher.full_name or teacher.email,
                },
            }
            for mem in roster
            if mem.status == "active"
        ]
        bulk_create = getattr(self._repo, "bulk_create_notifications", None)
        if bulk_create is not None:
            notified = int(await bulk_create(announcement_rows))
        else:
            notified = 0
            for row in announcement_rows:
                await self._repo.create_notification(**row)  # type: ignore[arg-type]
                notified += 1

        if self._push_service is not None and announcement_rows:
            for row in announcement_rows[:200]:
                recipient_id = row["recipient_user_id"]
                if isinstance(
                    recipient_id, UUID
                ) and await self._push_service.may_push_announcement(recipient_id):
                    await self._push_service.send_best_effort_to_user(
                        user_id=recipient_id,
                        title=f"[{course.code}] {clean_title}",
                        body=clean_body,
                        href="/student/classes",
                        category="announcement",
                    )

        return TeacherAnnouncementResponse(
            course_id=course.id,
            course_code=course.code,
            recipients_notified=notified,
            title=clean_title,
            created_at=now,
        )
