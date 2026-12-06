import re
from datetime import date, datetime
from typing import Annotated, Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, Request, status
from pydantic import BaseModel, ConfigDict, Field, HttpUrl, StringConstraints
from sqlalchemy import bindparam, text, update
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.deps import get_current_user
from app.core.config import Settings, get_settings
from app.core.database import get_db_manager, get_db_session
from app.core.errors import AppError
from app.core.logging import get_logger
from app.models.identity import AuditLog, Profile
from app.repositories.identity import UserRecord
from app.services.profile_avatar import (
    MAX_AVATAR_UPLOAD_BYTES,
    SupabaseProfileAvatarStorage,
    optimize_avatar_image_bounded,
)

router = APIRouter(prefix="/users/me/profile", tags=["Profiles"])
logger = get_logger(__name__)
Portal = Literal["student", "teacher", "admin"]
AVATAR_CLEANUP_BATCH_SIZE = 3
AVATAR_RETIRED_OBJECT_GRACE_SECONDS = 65 * 60
ShortText = Annotated[str, StringConstraints(strip_whitespace=True, max_length=160)]
LongText = Annotated[str, StringConstraints(strip_whitespace=True, max_length=1200)]
DisplayName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]


class CommonDetails(BaseModel):
    model_config = ConfigDict(extra="forbid")
    institution: ShortText | None = None
    department: ShortText | None = None
    biography: LongText | None = None


class StudentDetails(BaseModel):
    model_config = ConfigDict(extra="forbid")
    academic_id: ShortText | None = None
    semester: ShortText | None = None
    github: HttpUrl | None = None
    linkedin: HttpUrl | None = None
    portfolio: HttpUrl | None = None


class TeacherDetails(BaseModel):
    model_config = ConfigDict(extra="forbid")
    designation: ShortText | None = None
    qualifications: LongText | None = None
    teaching_years: Annotated[int, Field(ge=0, le=80)] | None = None
    expertise: LongText | None = None
    research_interests: LongText | None = None
    github: HttpUrl | None = None
    linkedin: HttpUrl | None = None
    scholar: HttpUrl | None = None
    website: HttpUrl | None = None


class ProfileUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    full_name: DisplayName | None = None
    common: CommonDetails | None = None
    student: StudentDetails | None = None
    teacher: TeacherDetails | None = None


class ProfileView(ProfileUpdate):
    full_name: str | None = None
    email: str
    portal: Portal
    authorized_instructor: bool
    account_created_at: datetime
    completion_percent: int
    learning_preferences: dict[str, str | int] | None = None


class StudentProfileStats(BaseModel):
    distinct_problems_solved: int
    accepted_submissions: int
    submission_success_rate: float | None
    completed_lessons: int
    learning_streak_days: int
    recent_activity_days: list[date]
    joined_classrooms: int


class TeacherProfileStats(BaseModel):
    active_classrooms: int
    distinct_enrolled_students: int
    published_assignments: int
    reviewed_submissions: int
    pending_reviews: int


class ProfileSummary(BaseModel):
    portal: Portal
    completion_percent: int
    student: StudentProfileStats | None = None
    teacher: TeacherProfileStats | None = None


class AvatarResponse(BaseModel):
    avatar_path: str | None
    signed_url: str | None
    cleanup_pending: bool = False


def _is_owned_avatar_path(user_id: UUID, path: str | None) -> bool:
    if not path:
        return False
    return re.fullmatch(rf"{re.escape(str(user_id))}/[0-9a-f]{{32}}\.webp", path) is not None


async def _record_avatar_upload_intent(user_id: UUID, path: str) -> None:
    if not _is_owned_avatar_path(user_id, path):
        raise ValueError("Avatar upload intents must use a user-owned object path.")
    try:
        async with get_db_manager().session_scope() as intent_session:
            result = await intent_session.execute(
                text("""
                    INSERT INTO public.profile_avatar_cleanup_queue
                        (object_path, user_id, retry_after)
                    VALUES (:path, :user_id, now() + interval '30 minutes')
                    ON CONFLICT (object_path) DO NOTHING
                    RETURNING object_path
                """),
                {"path": path, "user_id": user_id},
            )
            if result.scalar_one_or_none() != path:
                raise AppError(
                    code="PROFILE_UPDATE_UNAVAILABLE",
                    message="The profile photo upload could not be prepared safely.",
                    status_code=503,
                )
            await intent_session.commit()
    except SQLAlchemyError as exc:
        logger.error(
            "profile_avatar_upload_intent_failed",
            user_id=str(user_id),
            object_path=path,
        )
        raise AppError(
            code="PROFILE_UPDATE_UNAVAILABLE",
            message="The profile photo upload could not be prepared safely.",
            status_code=503,
            details={"cleanup_pending": False},
        ) from exc


async def _retry_pending_avatar_cleanup(
    session: AsyncSession,
    storage: SupabaseProfileAvatarStorage,
    user_id: UUID | None,
) -> bool:
    if user_id is not None:
        select_stmt = text("""
            SELECT object_path, user_id
            FROM public.profile_avatar_cleanup_queue
            WHERE (retry_after IS NULL OR retry_after <= now())
              AND user_id = :user_id
            ORDER BY last_attempt_at NULLS FIRST, created_at
            LIMIT :batch_size
            FOR UPDATE SKIP LOCKED
        """)
        select_params: dict[str, object] = {
            "user_id": user_id,
            "batch_size": AVATAR_CLEANUP_BATCH_SIZE,
        }
    else:
        select_stmt = text("""
            SELECT object_path, user_id
            FROM public.profile_avatar_cleanup_queue
            WHERE (retry_after IS NULL OR retry_after <= now())
            ORDER BY last_attempt_at NULLS FIRST, created_at
            LIMIT :batch_size
            FOR UPDATE SKIP LOCKED
        """)
        select_params = {"batch_size": AVATAR_CLEANUP_BATCH_SIZE}
    rows = (await session.execute(select_stmt, select_params)).mappings().all()
    for row in rows:
        path = row["object_path"]
        owner_id = row["user_id"]
        if not _is_owned_avatar_path(owner_id, path):
            logger.warning(
                "profile_avatar_cleanup_invalid_path",
                user_id=str(owner_id),
                object_path=path,
            )
            await session.execute(
                text("DELETE FROM public.profile_avatar_cleanup_queue WHERE object_path = :path"),
                {"path": path},
            )
            continue
        is_referenced = await session.scalar(
            text("SELECT EXISTS (SELECT 1 FROM public.profiles WHERE avatar_url = :path)"),
            {"path": path},
        )
        if is_referenced:
            await session.execute(
                text("DELETE FROM public.profile_avatar_cleanup_queue WHERE object_path = :path"),
                {"path": path},
            )
            continue
        try:
            await storage.remove(path)
        except AppError:
            await session.execute(
                text("""
                    UPDATE public.profile_avatar_cleanup_queue
                    SET attempts = attempts + 1,
                        last_attempt_at = now(),
                        retry_after = now() + interval '1 minute'
                    WHERE object_path = :path
                """),
                {"path": path},
            )
            logger.warning(
                "profile_avatar_orphan_cleanup_pending",
                user_id=str(owner_id),
                object_path=path,
            )
        else:
            await session.execute(
                text("DELETE FROM public.profile_avatar_cleanup_queue WHERE object_path = :path"),
                {"path": path},
            )
    if rows:
        await session.commit()
    if user_id is not None:
        return bool(
            await session.scalar(
                text(
                    "SELECT EXISTS (SELECT 1 FROM public.profile_avatar_cleanup_queue "
                    "WHERE user_id = :user_id)"
                ),
                {"user_id": user_id},
            )
        )
    return bool(
        await session.scalar(
            text("SELECT EXISTS (SELECT 1 FROM public.profile_avatar_cleanup_queue)")
        )
    )


async def process_pending_profile_avatar_cleanup_batch(settings: Settings) -> None:
    storage = SupabaseProfileAvatarStorage(settings)
    async with get_db_manager().session_scope() as cleanup_session:
        await _retry_pending_avatar_cleanup(cleanup_session, storage, None)


async def _enqueue_avatar_cleanup(
    session: AsyncSession,
    user_id: UUID,
    path: str,
) -> None:
    await session.execute(
        text("""
            INSERT INTO public.profile_avatar_cleanup_queue
                (object_path, user_id, retry_after)
            VALUES (:path, :user_id, now() + make_interval(secs => :grace_seconds))
            ON CONFLICT (object_path) DO UPDATE SET
                retry_after = EXCLUDED.retry_after
        """),
        {
            "path": path,
            "user_id": user_id,
            "grace_seconds": AVATAR_RETIRED_OBJECT_GRACE_SECONDS,
        },
    )


async def _current_avatar_path(user_id: UUID) -> str | None:
    async with get_db_manager().session_scope() as verification_session:
        avatar_path = await verification_session.scalar(
            text("SELECT avatar_url FROM public.profiles WHERE id = :user_id"),
            {"user_id": user_id},
        )
    if avatar_path is not None and not isinstance(avatar_path, str):
        raise TypeError("Profile avatar path must be a string or null.")
    return avatar_path


def _record_profile_audit(
    session: AsyncSession,
    *,
    user_id: UUID,
    action: str,
    request: Request,
) -> None:
    session.add(
        AuditLog(
            actor_user_id=user_id,
            action=action,
            target_type="profile",
            target_id=str(user_id),
            metadata_json={},
            request_id=getattr(request.state, "request_id", None),
        )
    )


def check_portal(user: UserRecord, portal: Portal, payload: ProfileUpdate | None = None) -> None:
    if portal not in user.roles and not (
        portal == "teacher" and "admin" in user.roles and payload is None
    ):
        raise AppError(
            code="FORBIDDEN", message="This profile role is unavailable.", status_code=403
        )
    if payload and (
        (payload.student is not None and (portal != "student" or "student" not in user.roles))
        or (payload.teacher is not None and (portal != "teacher" or "teacher" not in user.roles))
    ):
        raise AppError(
            code="FORBIDDEN", message="These profile fields are unavailable.", status_code=403
        )


def _completion_percent(
    portal: Portal,
    full_name: str | None,
    common: dict[str, object],
    student: dict[str, object],
    teacher: dict[str, object],
) -> int:
    if portal == "student":
        applicable_fields = [
            full_name,
            common.get("institution"),
            common.get("department"),
            common.get("biography"),
            student.get("semester"),
        ]
    elif portal == "teacher":
        applicable_fields = [
            full_name,
            common.get("institution"),
            common.get("department"),
            common.get("biography"),
            teacher.get("designation"),
            teacher.get("expertise"),
            teacher.get("teaching_years"),
        ]
    else:
        applicable_fields = [full_name]
    return round(
        100
        * sum(value is not None and str(value).strip() != "" for value in applicable_fields)
        / len(applicable_fields)
    )


async def read_profile(session: AsyncSession, user: UserRecord, portal: Portal) -> ProfileView:
    row = (
        (
            await session.execute(
                text(
                    "SELECT common, student, teacher FROM public.profile_details "
                    "WHERE user_id = :id"
                ),
                {"id": user.id},
            )
        )
        .mappings()
        .one_or_none()
    )
    common_details = dict(row["common"] if row else {})
    student_details = dict(row["student"] if row else {})
    teacher_details = dict(row["teacher"] if row else {})
    preferences = user.preferences
    return ProfileView(
        full_name=user.full_name or None,
        email=user.email,
        portal=portal,
        authorized_instructor="teacher" in user.roles,
        account_created_at=user.created_at,
        completion_percent=_completion_percent(
            portal, user.full_name, common_details, student_details, teacher_details
        ),
        learning_preferences={
            "programming_experience": preferences.programming_experience,
            "preferred_language": preferences.preferred_language,
            "learning_goal": preferences.learning_goal,
            "daily_practice_minutes": preferences.daily_practice_minutes,
            "preferred_explanation_language": preferences.preferred_explanation_language,
        }
        if portal == "student" and preferences is not None
        else None,
        common=CommonDetails.model_validate(common_details),
        student=StudentDetails.model_validate(student_details) if portal == "student" else None,
        teacher=TeacherDetails.model_validate(teacher_details) if portal == "teacher" else None,
    )


@router.get("/{portal}/summary", response_model=ProfileSummary)
async def get_profile_summary(
    portal: Portal,
    user: UserRecord = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> ProfileSummary:
    check_portal(user, portal)
    profile = await read_profile(session, user, portal)
    if portal == "student":
        row = (
            (
                await session.execute(
                    text("""
                    WITH activity_days AS (
                        SELECT created_at::date AS activity_day
                        FROM public.submissions
                        WHERE student_id = :id
                          AND submission_kind = 'submit'
                          AND status = 'completed'
                          AND verdict = 'accepted'
                        UNION
                        SELECT completed_at::date AS activity_day
                        FROM public.lesson_progress
                        WHERE student_id = :id
                          AND status = 'completed'
                          AND completed_at IS NOT NULL
                    ),
                    latest_activity AS (
                        SELECT max(activity_day) AS latest_day FROM activity_days
                    ),
                    ranked_activity AS (
                        SELECT
                            activity_days.activity_day,
                            row_number() OVER (
                                ORDER BY activity_days.activity_day DESC
                            ) - 1 AS day_offset
                        FROM activity_days
                        CROSS JOIN latest_activity
                        WHERE latest_activity.latest_day >= CURRENT_DATE - 1
                    ),
                    streak AS (
                        SELECT count(*) FILTER (
                            WHERE latest_activity.latest_day - ranked_activity.activity_day
                                = ranked_activity.day_offset
                        ) AS learning_streak_days
                        FROM ranked_activity
                        CROSS JOIN latest_activity
                    )
                    SELECT
                        count(DISTINCT problem_id) FILTER (
                            WHERE submission_kind = 'submit'
                              AND status = 'completed'
                              AND verdict = 'accepted'
                        )::integer AS distinct_problems_solved,
                        count(*) FILTER (
                            WHERE submission_kind = 'submit'
                              AND status = 'completed'
                              AND verdict = 'accepted'
                        )::integer AS accepted_submissions,
                        count(*) FILTER (
                            WHERE submission_kind = 'submit'
                              AND status = 'completed'
                              AND verdict IN (
                                  'accepted', 'wrong_answer', 'compilation_error',
                                  'runtime_error', 'time_limit_exceeded', 'memory_limit_exceeded'
                              )
                        )::integer AS gradeable_submissions,
                        (
                            SELECT count(DISTINCT lesson_id)::integer
                            FROM public.lesson_progress
                            WHERE student_id = :id
                              AND status = 'completed'
                              AND completed_at IS NOT NULL
                        ) AS completed_lessons,
                        (SELECT learning_streak_days::integer FROM streak) AS learning_streak_days,
                        ARRAY(
                            SELECT activity_day
                            FROM activity_days
                            WHERE activity_day BETWEEN CURRENT_DATE - 13 AND CURRENT_DATE
                            ORDER BY activity_day
                        ) AS recent_activity_days,
                        (
                            SELECT count(*)::integer
                            FROM public.course_memberships
                            WHERE student_id = :id AND status = 'active'
                        ) AS joined_classrooms
                    FROM public.submissions
                    WHERE student_id = :id
                """),
                    {"id": user.id},
                )
            )
            .mappings()
            .one()
        )
        graded_count = row["gradeable_submissions"]
        success_rate = (
            round(100 * row["accepted_submissions"] / graded_count, 1) if graded_count else None
        )
        return ProfileSummary(
            portal=portal,
            completion_percent=profile.completion_percent,
            student=StudentProfileStats(
                distinct_problems_solved=row["distinct_problems_solved"],
                accepted_submissions=row["accepted_submissions"],
                submission_success_rate=success_rate,
                completed_lessons=row["completed_lessons"],
                learning_streak_days=row["learning_streak_days"],
                recent_activity_days=row["recent_activity_days"],
                joined_classrooms=row["joined_classrooms"],
            ),
        )
    if portal == "teacher":
        row = (
            (
                await session.execute(
                    text("""
                    SELECT
                        count(DISTINCT course.id) FILTER (
                            WHERE course.status = 'active'
                        )::integer AS active_classrooms,
                        count(DISTINCT membership.student_id) FILTER (
                            WHERE course.status = 'active' AND membership.status = 'active'
                        )::integer AS distinct_enrolled_students,
                        count(DISTINCT assignment.id) FILTER (
                            WHERE course.status = 'active' AND assignment.status = 'published'
                        )::integer AS published_assignments,
                        count(DISTINCT assignment_submission.id) FILTER (
                            WHERE grade.graded_by = :id
                              AND grade.status IN ('published', 'revision_requested')
                        )::integer AS reviewed_submissions,
                        count(DISTINCT assignment_submission.id) FILTER (
                            WHERE course.status = 'active'
                              AND assignment.status = 'published'
                              AND assignment_submission.status IN ('submitted', 'resubmitted')
                              AND (
                                  grade.id IS NULL
                                  OR grade.status IN ('draft', 'revision_requested')
                              )
                        )::integer AS pending_reviews
                    FROM public.courses AS course
                    LEFT JOIN public.course_memberships AS membership
                        ON membership.course_id = course.id
                    LEFT JOIN public.assignments AS assignment
                        ON assignment.course_id = course.id
                       AND assignment.teacher_id = :id
                    LEFT JOIN public.assignment_submissions AS assignment_submission
                        ON assignment_submission.assignment_id = assignment.id
                       AND assignment_submission.course_id = course.id
                    LEFT JOIN public.assignment_grades AS grade
                        ON grade.assignment_submission_id = assignment_submission.id
                    WHERE course.teacher_id = :id
                """),
                    {"id": user.id},
                )
            )
            .mappings()
            .one()
        )
        return ProfileSummary(
            portal=portal,
            completion_percent=profile.completion_percent,
            teacher=TeacherProfileStats(**dict(row)),
        )
    return ProfileSummary(
        portal=portal,
        completion_percent=profile.completion_percent,
    )


@router.get("/avatar", response_model=AvatarResponse)
async def get_profile_avatar(
    user: UserRecord = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> AvatarResponse:
    avatar_path = await _current_avatar_path(user.id)
    if not settings.supabase_url or not settings.supabase_service_role_key:
        if avatar_path is None or not _is_owned_avatar_path(user.id, avatar_path):
            return AvatarResponse(avatar_path=None, signed_url=None)
        raise AppError(
            code="PROFILE_STORAGE_NOT_CONFIGURED",
            message="Profile photo storage is not configured.",
            status_code=503,
        )
    storage = SupabaseProfileAvatarStorage(settings)
    if avatar_path is None or not _is_owned_avatar_path(user.id, avatar_path):
        return AvatarResponse(avatar_path=None, signed_url=None)
    signed_url = await storage.signed_url(avatar_path)
    return AvatarResponse(avatar_path=avatar_path, signed_url=signed_url)


@router.post("/avatar", response_model=AvatarResponse, status_code=status.HTTP_201_CREATED)
async def upload_profile_avatar(
    request: Request,
    user: UserRecord = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
    settings: Settings = Depends(get_settings),
) -> AvatarResponse:
    content_length = request.headers.get("content-length")
    if content_length:
        try:
            length = int(content_length)
            if length < 0 or length > MAX_AVATAR_UPLOAD_BYTES:
                raise AppError(
                    code="INVALID_AVATAR",
                    message="Choose an image no larger than 2 MB.",
                    status_code=413,
                )
        except ValueError as exc:
            raise AppError(
                code="INVALID_AVATAR",
                message="The image upload length is invalid.",
                status_code=400,
            ) from exc

    content_type = request.headers.get("content-type", "").split(";", maxsplit=1)[0].strip().lower()
    image_data = bytearray()
    async for chunk in request.stream():
        image_data.extend(chunk)
        if len(image_data) > MAX_AVATAR_UPLOAD_BYTES:
            raise AppError(
                code="INVALID_AVATAR",
                message="Choose an image no larger than 2 MB.",
                status_code=413,
            )
    optimized_image = await optimize_avatar_image_bounded(bytes(image_data), content_type)
    storage = SupabaseProfileAvatarStorage(settings)
    avatar_path = f"{user.id}/{uuid4().hex}.webp"
    previous_path = user.avatar_url

    await _record_avatar_upload_intent(user.id, avatar_path)
    try:
        await storage.upload(avatar_path, optimized_image)
    except AppError as exc:
        logger.warning(
            "profile_avatar_upload_outcome_pending",
            user_id=str(user.id),
            object_path=avatar_path,
        )
        raise AppError(
            code="PROFILE_STORAGE_UNAVAILABLE",
            message="The photo upload outcome could not be confirmed; cleanup is queued.",
            status_code=503,
            details={"cleanup_pending": True, "outcome_unknown": True},
        ) from exc
    try:
        signed_url = await storage.signed_url(avatar_path)
    except AppError as exc:
        logger.warning(
            "profile_avatar_signed_url_failed_after_upload",
            user_id=str(user.id),
            object_path=avatar_path,
        )
        raise AppError(
            code="PROFILE_STORAGE_UNAVAILABLE",
            message="The photo was uploaded, but secure access could not be prepared.",
            status_code=503,
            details={"cleanup_pending": True},
        ) from exc

    try:
        updated_path = (
            await session.execute(
                update(Profile)
                .where(
                    Profile.id == user.id,
                    Profile.avatar_url.is_not_distinct_from(previous_path),
                )
                .values(avatar_url=avatar_path)
                .returning(Profile.avatar_url)
            )
        ).scalar_one_or_none()
        if updated_path != avatar_path:
            await session.rollback()
            raise AppError(
                code="PROFILE_UPDATE_CONFLICT",
                message="The profile photo changed in another request. Reload and try again.",
                status_code=409,
                details={"cleanup_pending": True},
            )
        if previous_path is not None and _is_owned_avatar_path(user.id, previous_path):
            await _enqueue_avatar_cleanup(session, user.id, previous_path)
        released_intent = (
            await session.execute(
                text("""
                    UPDATE public.profile_avatar_cleanup_queue
                    SET retry_after = NULL
                    WHERE object_path = :path AND user_id = :user_id
                      AND attempts = 0
                      AND retry_after > clock_timestamp()
                    RETURNING object_path
                """),
                {"path": avatar_path, "user_id": user.id},
            )
        ).scalar_one_or_none()
        if released_intent != avatar_path:
            await session.rollback()
            raise AppError(
                code="PROFILE_UPDATE_UNAVAILABLE",
                message="The profile photo could not be saved safely.",
                status_code=503,
                details={"cleanup_pending": True},
            )
        _record_profile_audit(
            session,
            user_id=user.id,
            action="user.profile_avatar_updated",
            request=request,
        )
    except AppError:
        raise
    except SQLAlchemyError as exc:
        await session.rollback()
        logger.error(
            "profile_avatar_database_update_failed",
            user_id=str(user.id),
        )
        raise AppError(
            code="PROFILE_UPDATE_UNAVAILABLE",
            message="The profile photo could not be saved.",
            status_code=503,
            details={"cleanup_pending": True},
        ) from exc

    try:
        await session.commit()
    except SQLAlchemyError as exc:
        await session.rollback()
        try:
            current_path = await _current_avatar_path(user.id)
        except SQLAlchemyError as verification_error:
            logger.error(
                "profile_avatar_commit_outcome_unknown",
                user_id=str(user.id),
            )
            raise AppError(
                code="PROFILE_UPDATE_UNAVAILABLE",
                message=(
                    "The photo save outcome could not be confirmed. "
                    "Refresh your profile before retrying."
                ),
                status_code=503,
                details={"outcome_unknown": True, "cleanup_pending": True},
            ) from verification_error
        if current_path == avatar_path:
            try:
                async with get_db_manager().session_scope() as cleanup_session:
                    cleanup_pending = await _retry_pending_avatar_cleanup(
                        cleanup_session,
                        storage,
                        user.id,
                    )
            except SQLAlchemyError:
                cleanup_pending = True
            return AvatarResponse(
                avatar_path=avatar_path,
                signed_url=signed_url,
                cleanup_pending=cleanup_pending,
            )
        logger.error(
            "profile_avatar_commit_outcome_unconfirmed",
            user_id=str(user.id),
        )
        raise AppError(
            code="PROFILE_UPDATE_UNAVAILABLE",
            message=(
                "The photo save outcome could not be confirmed. "
                "Refresh your profile before retrying."
            ),
            status_code=503,
            details={"outcome_unknown": True, "cleanup_pending": True},
        ) from exc

    try:
        cleanup_pending = await _retry_pending_avatar_cleanup(session, storage, user.id)
    except SQLAlchemyError:
        logger.error("profile_avatar_cleanup_reconciliation_failed", user_id=str(user.id))
        cleanup_pending = True
    return AvatarResponse(
        avatar_path=avatar_path,
        signed_url=signed_url,
        cleanup_pending=cleanup_pending,
    )


@router.delete("/avatar", response_model=AvatarResponse)
async def remove_profile_avatar(
    request: Request,
    user: UserRecord = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
    settings: Settings = Depends(get_settings),
) -> AvatarResponse:
    previous_path = user.avatar_url
    if not previous_path:
        return AvatarResponse(avatar_path=None, signed_url=None)

    storage = (
        SupabaseProfileAvatarStorage(settings)
        if _is_owned_avatar_path(user.id, previous_path)
        else None
    )
    try:
        updated_path = (
            await session.execute(
                update(Profile)
                .where(
                    Profile.id == user.id,
                    Profile.avatar_url.is_not_distinct_from(previous_path),
                )
                .values(avatar_url=None)
                .returning(Profile.id)
            )
        ).scalar_one_or_none()
        if updated_path != user.id:
            await session.rollback()
            raise AppError(
                code="PROFILE_UPDATE_CONFLICT",
                message="The profile photo changed in another request. Reload and try again.",
                status_code=409,
            )
        if storage is not None:
            await _enqueue_avatar_cleanup(session, user.id, previous_path)
        _record_profile_audit(
            session,
            user_id=user.id,
            action="user.profile_avatar_removed",
            request=request,
        )
    except AppError:
        raise
    except SQLAlchemyError as exc:
        await session.rollback()
        raise AppError(
            code="PROFILE_UPDATE_UNAVAILABLE",
            message="The profile photo could not be removed.",
            status_code=503,
        ) from exc

    try:
        await session.commit()
    except SQLAlchemyError as exc:
        await session.rollback()
        try:
            current_path = await _current_avatar_path(user.id)
        except SQLAlchemyError as verification_error:
            logger.error("profile_avatar_remove_outcome_unknown", user_id=str(user.id))
            raise AppError(
                code="PROFILE_UPDATE_UNAVAILABLE",
                message=(
                    "The photo removal outcome could not be confirmed. "
                    "Refresh your profile before retrying."
                ),
                status_code=503,
                details={"outcome_unknown": True, "cleanup_pending": True},
            ) from verification_error
        if current_path == previous_path:
            raise AppError(
                code="PROFILE_UPDATE_UNAVAILABLE",
                message=(
                    "The photo removal outcome could not be confirmed. "
                    "Refresh your profile before retrying."
                ),
                status_code=503,
                details={"outcome_unknown": True, "cleanup_pending": True},
            ) from exc
        if current_path is not None:
            raise AppError(
                code="PROFILE_UPDATE_CONFLICT",
                message="The profile photo changed in another request. Reload and try again.",
                status_code=409,
                details={"cleanup_pending": True},
            ) from exc
        return AvatarResponse(
            avatar_path=None,
            signed_url=None,
            cleanup_pending=storage is not None,
        )

    cleanup_pending = False
    if storage is not None:
        try:
            cleanup_pending = await _retry_pending_avatar_cleanup(session, storage, user.id)
        except SQLAlchemyError:
            logger.error("profile_avatar_cleanup_reconciliation_failed", user_id=str(user.id))
            cleanup_pending = True
    return AvatarResponse(
        avatar_path=None,
        signed_url=None,
        cleanup_pending=cleanup_pending,
    )


@router.get("/{portal}", response_model=ProfileView)
async def get_profile(
    portal: Portal,
    user: UserRecord = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> ProfileView:
    check_portal(user, portal)
    return await read_profile(session, user, portal)


@router.patch("/{portal}", response_model=ProfileView)
async def patch_profile(
    portal: Portal,
    payload: ProfileUpdate,
    request: Request,
    user: UserRecord = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> ProfileView:
    check_portal(user, portal, payload)
    values = payload.model_dump(mode="json", exclude_unset=True, exclude_none=False)
    if payload.full_name is not None:
        await session.execute(
            update(Profile).where(Profile.id == user.id).values(full_name=payload.full_name)
        )
    await session.execute(
        text("""
            INSERT INTO public.profile_details (user_id, common, student, teacher)
            VALUES (:id, :common, :student, :teacher)
            ON CONFLICT (user_id) DO UPDATE SET
                common = profile_details.common || EXCLUDED.common,
                student = profile_details.student || EXCLUDED.student,
                teacher = profile_details.teacher || EXCLUDED.teacher,
                updated_at = now()
        """).bindparams(
            *(bindparam(field, type_=JSONB) for field in ("common", "student", "teacher"))
        ),
        {
            "id": user.id,
            **{field: values.get(field) or {} for field in ("common", "student", "teacher")},
        },
    )
    session.add(
        AuditLog(
            actor_user_id=user.id,
            action="user.profile_updated",
            target_type="profile",
            target_id=str(user.id),
            metadata_json={"portal": portal},
            request_id=getattr(request.state, "request_id", None),
        )
    )
    result = await read_profile(session, user, portal)
    if payload.full_name is not None:
        result.full_name = payload.full_name
        result.completion_percent = _completion_percent(
            portal,
            payload.full_name,
            result.common.model_dump(mode="json") if result.common else {},
            result.student.model_dump(mode="json") if result.student else {},
            result.teacher.model_dump(mode="json") if result.teacher else {},
        )
    await session.commit()
    return result
