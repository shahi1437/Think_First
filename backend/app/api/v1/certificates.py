"""Stage 6.5: Verifiable Completion Certificates API (opt-in public verification)."""

from __future__ import annotations

import secrets
from datetime import datetime
from uuid import UUID

from fastapi import APIRouter, Depends, status
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.deps import get_current_user
from app.core.database import get_db_session
from app.core.errors import AppError
from app.repositories.identity import UserRecord

certificates_router = APIRouter(prefix="/certificates", tags=["Completion Certificates"])


class CertificateIssueRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    track_slug: str = Field(..., min_length=2, max_length=64)
    language_slug: str = Field(default="python", min_length=1, max_length=32)


class CertificateVisibilityRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    is_public: bool


class CertificateView(BaseModel):
    id: UUID
    verification_code: str
    track_slug: str
    language_slug: str
    recipient_display_name: str
    is_public: bool
    issued_at: datetime


class PublicCertificateVerificationView(BaseModel):
    verification_code: str
    recipient_display_name: str
    track_slug: str
    language_slug: str
    issued_at: datetime


def _safe_recipient_name(full_name: str | None) -> str:
    cleaned = (full_name or "").strip()
    if not cleaned or "@" in cleaned:
        return "Think First Learner"
    return cleaned[:80]


@certificates_router.get(
    "",
    response_model=list[CertificateView],
    summary="List the authenticated student's issued completion certificates",
)
async def list_my_certificates(
    user: UserRecord = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> list[CertificateView]:
    rows = (
        (
            await session.execute(
                text(
                    """
                SELECT id, verification_code, track_slug, language_slug,
                       recipient_display_name, is_public, issued_at
                FROM public.completion_certificates
                WHERE user_id = :uid
                ORDER BY issued_at DESC
                """
                ),
                {"uid": str(user.id)},
            )
        )
        .mappings()
        .all()
    )
    return [CertificateView(**dict(row)) for row in rows]


@certificates_router.post(
    "/issue",
    response_model=CertificateView,
    status_code=status.HTTP_201_CREATED,
    summary="Issue a server-verified completion certificate only if 100% of track lessons are done",
)
async def issue_certificate(
    payload: CertificateIssueRequest,
    user: UserRecord = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> CertificateView:
    # Verify real server-side completion of all published lessons in this track + language
    stats = (
        (
            await session.execute(
                text(
                    """
                SELECT
                    count(l.id) AS total_lessons,
                    count(lp.lesson_id) FILTER (WHERE lp.status = 'completed') AS completed_lessons
                FROM public.lessons l
                JOIN public.lesson_versions lv
                  ON lv.id = l.current_published_version_id
                 AND lv.status = 'published'
                LEFT JOIN public.lesson_progress lp
                  ON lp.lesson_id = l.id
                 AND lp.student_id = :uid
                WHERE l.language_slug = :lang
                  AND :track = ANY(lv.track_slugs)
                """
                ),
                {"uid": str(user.id), "lang": payload.language_slug, "track": payload.track_slug},
            )
        )
        .mappings()
        .one()
    )

    total_lessons = int(stats["total_lessons"] or 0)
    completed_lessons = int(stats["completed_lessons"] or 0)
    if total_lessons == 0 or completed_lessons < total_lessons:
        raise AppError(
            code="PATH_NOT_COMPLETED",
            message="Complete all lessons in this path before requesting a certificate.",
            status_code=status.HTTP_409_CONFLICT,
        )

    code = f"TF-{secrets.token_urlsafe(12)}"
    recipient = _safe_recipient_name(user.full_name)
    row = (
        (
            await session.execute(
                text(
                    """
                INSERT INTO public.completion_certificates
                    (verification_code, user_id, track_slug, language_slug,
                     recipient_display_name, is_public)
                VALUES (:code, :uid, :track, :lang, :name, false)
                ON CONFLICT (user_id, track_slug, language_slug)
                DO UPDATE SET recipient_display_name = EXCLUDED.recipient_display_name
                RETURNING id, verification_code, track_slug, language_slug,
                          recipient_display_name, is_public, issued_at
                """
                ),
                {
                    "code": code,
                    "uid": str(user.id),
                    "track": payload.track_slug,
                    "lang": payload.language_slug,
                    "name": recipient,
                },
            )
        )
        .mappings()
        .one()
    )
    await session.commit()
    return CertificateView(**dict(row))


@certificates_router.patch(
    "/{certificate_id}/visibility",
    response_model=CertificateView,
    summary="Let the student choose whether their certificate verification link is public",
)
async def update_certificate_visibility(
    certificate_id: UUID,
    payload: CertificateVisibilityRequest,
    user: UserRecord = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> CertificateView:
    row = (
        (
            await session.execute(
                text(
                    """
                UPDATE public.completion_certificates
                SET is_public = :is_public
                WHERE id = :cid AND user_id = :uid
                RETURNING id, verification_code, track_slug, language_slug,
                          recipient_display_name, is_public, issued_at
                """
                ),
                {"cid": str(certificate_id), "uid": str(user.id), "is_public": payload.is_public},
            )
        )
        .mappings()
        .first()
    )
    await session.commit()
    if row is None:
        raise AppError(
            code="NOT_FOUND",
            message="Certificate not found.",
            status_code=status.HTTP_404_NOT_FOUND,
        )
    return CertificateView(**dict(row))


@certificates_router.get(
    "/verify/{verification_code}",
    response_model=PublicCertificateVerificationView,
    summary="Public verification endpoint (returns 404 unless student opted in to is_public=true)",
)
async def verify_public_certificate(
    verification_code: str,
    session: AsyncSession = Depends(get_db_session),
) -> PublicCertificateVerificationView:
    row = (
        (
            await session.execute(
                text(
                    """
                SELECT verification_code, recipient_display_name,
                       track_slug, language_slug, issued_at
                FROM public.completion_certificates
                WHERE verification_code = :code AND is_public = true
                LIMIT 1
                """
                ),
                {"code": verification_code.strip()},
            )
        )
        .mappings()
        .first()
    )
    if row is None:
        raise AppError(
            code="NOT_FOUND",
            message="Certificate not found or set to private.",
            status_code=status.HTTP_404_NOT_FOUND,
        )
    return PublicCertificateVerificationView(**dict(row))
