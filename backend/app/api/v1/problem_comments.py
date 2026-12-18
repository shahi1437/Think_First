"""Stage 6.2: Problem Q&A and Comments API with spoiler flag, rate limit, block & report."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from uuid import UUID

from fastapi import APIRouter, Depends, Query, status
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.deps import get_current_user
from app.core.database import get_db_session
from app.core.errors import AppError
from app.repositories.identity import UserRecord
from app.services.social.service import contains_profanity

problem_comments_router = APIRouter(prefix="/problems", tags=["Problem Q&A"])

MAX_COMMENTS_PER_HOUR = 10


class ProblemCommentItem(BaseModel):
    id: UUID
    problem_id: UUID
    parent_comment_id: UUID | None = None
    author_user_id: UUID
    author_display_name: str
    author_avatar_url: str | None = None
    body: str
    is_spoiler: bool
    is_own: bool
    created_at: datetime


class ProblemCommentListResponse(BaseModel):
    items: list[ProblemCommentItem]
    total: int
    limit: int
    offset: int


class ProblemCommentCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    body: str = Field(..., min_length=3, max_length=1500)
    is_spoiler: bool = False
    parent_comment_id: UUID | None = None


class ProblemCommentReportRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    reason: str = Field(..., min_length=4, max_length=400)


@problem_comments_router.get(
    "/{problem_id}/comments",
    response_model=ProblemCommentListResponse,
    summary="List non-hidden Q&A comments for a problem (excludes blocked users; no emails)",
)
async def list_problem_comments(
    problem_id: UUID,
    limit: int = Query(default=25, ge=1, le=50),
    offset: int = Query(default=0, ge=0),
    user: UserRecord = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> ProblemCommentListResponse:
    rows = (
        (
            await session.execute(
                text(
                    """
                SELECT
                    c.id,
                    c.problem_id,
                    c.parent_comment_id,
                    c.author_user_id,
                    COALESCE(NULLIF(btrim(p.full_name), ''), 'Learner') AS author_display_name,
                    p.avatar_url AS author_avatar_url,
                    c.body,
                    c.is_spoiler,
                    c.created_at
                FROM public.problem_comments c
                JOIN public.profiles p ON p.id = c.author_user_id
                WHERE c.problem_id = :problem_id
                  AND c.is_hidden = false
                  AND NOT EXISTS (
                      SELECT 1 FROM public.social_blocks sb
                      WHERE (sb.blocker_user_id = :uid AND sb.blocked_user_id = c.author_user_id)
                         OR (sb.blocker_user_id = c.author_user_id AND sb.blocked_user_id = :uid)
                  )
                ORDER BY c.created_at DESC
                LIMIT :limit OFFSET :offset
                """
                ),
                {
                    "problem_id": str(problem_id),
                    "uid": str(user.id),
                    "limit": limit,
                    "offset": offset,
                },
            )
        )
        .mappings()
        .all()
    )

    total_val = (
        await session.execute(
            text(
                """
                SELECT count(*) FROM public.problem_comments c
                WHERE c.problem_id = :problem_id
                  AND c.is_hidden = false
                  AND NOT EXISTS (
                      SELECT 1 FROM public.social_blocks sb
                      WHERE (sb.blocker_user_id = :uid AND sb.blocked_user_id = c.author_user_id)
                         OR (sb.blocker_user_id = c.author_user_id AND sb.blocked_user_id = :uid)
                  )
                """
            ),
            {"problem_id": str(problem_id), "uid": str(user.id)},
        )
    ).scalar_one()

    items = [
        ProblemCommentItem(
            id=row["id"],
            problem_id=row["problem_id"],
            parent_comment_id=row["parent_comment_id"],
            author_user_id=row["author_user_id"],
            author_display_name=str(row["author_display_name"]),
            author_avatar_url=row["author_avatar_url"],
            body=str(row["body"]),
            is_spoiler=bool(row["is_spoiler"]),
            is_own=(row["author_user_id"] == user.id),
            created_at=row["created_at"],
        )
        for row in rows
    ]
    return ProblemCommentListResponse(
        items=items, total=int(total_val or 0), limit=limit, offset=offset
    )


@problem_comments_router.post(
    "/{problem_id}/comments",
    response_model=ProblemCommentItem,
    status_code=status.HTTP_201_CREATED,
    summary="Post a question or comment under a problem (rate-limited, profanity-checked)",
)
async def create_problem_comment(
    problem_id: UUID,
    payload: ProblemCommentCreateRequest,
    user: UserRecord = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> ProblemCommentItem:
    cleaned = payload.body.strip()
    if len(cleaned) < 3:
        raise AppError(
            code="VALIDATION_ERROR",
            message="Comment must be at least 3 characters.",
            status_code=status.HTTP_400_BAD_REQUEST,
        )
    if contains_profanity(cleaned):
        raise AppError(
            code="PROFANITY_REJECTED",
            message="Please keep questions and comments respectful.",
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    since = datetime.now(UTC) - timedelta(hours=1)
    recent_count = (
        await session.execute(
            text(
                """
                SELECT count(*) FROM public.problem_comments
                WHERE author_user_id = :uid AND created_at >= :since
                """
            ),
            {"uid": str(user.id), "since": since},
        )
    ).scalar_one()
    if int(recent_count or 0) >= MAX_COMMENTS_PER_HOUR:
        raise AppError(
            code="RATE_LIMITED",
            message="Too many comments posted recently. Please wait before posting again.",
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
        )

    inserted = (
        (
            await session.execute(
                text(
                    """
                INSERT INTO public.problem_comments
                    (problem_id, author_user_id, parent_comment_id, body, is_spoiler)
                VALUES (:problem_id, :uid, :parent_id, :body, :is_spoiler)
                RETURNING id, problem_id, parent_comment_id, author_user_id,
                          body, is_spoiler, created_at
                """
                ),
                {
                    "problem_id": str(problem_id),
                    "uid": str(user.id),
                    "parent_id": str(payload.parent_comment_id)
                    if payload.parent_comment_id
                    else None,
                    "body": cleaned,
                    "is_spoiler": payload.is_spoiler,
                },
            )
        )
        .mappings()
        .one()
    )
    await session.commit()

    return ProblemCommentItem(
        id=inserted["id"],
        problem_id=inserted["problem_id"],
        parent_comment_id=inserted["parent_comment_id"],
        author_user_id=inserted["author_user_id"],
        author_display_name=(user.full_name or "Learner").strip() or "Learner",
        author_avatar_url=user.avatar_url,
        body=str(inserted["body"]),
        is_spoiler=bool(inserted["is_spoiler"]),
        is_own=True,
        created_at=inserted["created_at"],
    )


@problem_comments_router.post(
    "/{problem_id}/comments/{comment_id}/report",
    status_code=status.HTTP_201_CREATED,
    summary="Report a problem comment for moderation",
)
async def report_problem_comment(
    problem_id: UUID,
    comment_id: UUID,
    payload: ProblemCommentReportRequest,
    user: UserRecord = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, str]:
    row = (
        await session.execute(
            text(
                """
                SELECT author_user_id FROM public.problem_comments
                WHERE id = :cid AND problem_id = :pid
                LIMIT 1
                """
            ),
            {"cid": str(comment_id), "pid": str(problem_id)},
        )
    ).first()
    if row is None:
        raise AppError(
            code="NOT_FOUND",
            message="Comment not found.",
            status_code=status.HTTP_404_NOT_FOUND,
        )
    await session.execute(
        text(
            """
            INSERT INTO public.social_reports (reporter_user_id, target_user_id, reason)
            VALUES (:reporter, :target, :reason)
            """
        ),
        {
            "reporter": str(user.id),
            "target": str(row[0]),
            "reason": f"[problem_comment:{comment_id}] {payload.reason.strip()}",
        },
    )
    await session.commit()
    return {"status": "reported"}


@problem_comments_router.delete(
    "/{problem_id}/comments/{comment_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete/hide own comment (or any comment as teacher/admin)",
)
async def delete_problem_comment(
    problem_id: UUID,
    comment_id: UUID,
    user: UserRecord = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> None:
    is_staff = "admin" in user.roles or "teacher" in user.roles
    deleted = (
        await session.execute(
            text(
                """
                UPDATE public.problem_comments
                SET is_hidden = true, updated_at = now()
                WHERE id = :cid AND problem_id = :pid
                  AND (:is_staff = true OR author_user_id = :uid)
                RETURNING id
                """
            ),
            {
                "cid": str(comment_id),
                "pid": str(problem_id),
                "is_staff": is_staff,
                "uid": str(user.id),
            },
        )
    ).first()
    await session.commit()
    if deleted is None:
        raise AppError(
            code="NOT_FOUND",
            message="Comment not found or not permitted.",
            status_code=status.HTTP_404_NOT_FOUND,
        )
