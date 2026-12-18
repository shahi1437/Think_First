import hashlib
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request, Response, status

from app.api.v1.deps import get_current_user, get_problem_service
from app.repositories.identity import UserRecord
from app.schemas.common import PaginatedResponse
from app.schemas.problems import (
    Difficulty,
    LanguageItem,
    ProblemCompletionStatus,
    ProblemMode,
    StudentProblemDetail,
    StudentProblemListItem,
    TrackSlug,
)
from app.services.problems.service import ProblemService

languages_router = APIRouter(prefix="/languages", tags=["Languages"])
problems_router = APIRouter(prefix="/problems", tags=["Problem Bank"])


def _etag_matches(if_none_match: str | None, etag: str) -> bool:
    if not if_none_match:
        return False
    cleaned_target = etag.removeprefix("W/").strip()
    for candidate in if_none_match.split(","):
        token = candidate.strip()
        if token == "*" or token == etag or token.removeprefix("W/").strip() == cleaned_target:
            return True
    return False


@languages_router.get("", response_model=list[LanguageItem])
async def list_enabled_languages(
    request: Request,
    response: Response,
    _user: UserRecord = Depends(get_current_user),
    service: ProblemService = Depends(get_problem_service),
) -> list[LanguageItem] | Response:
    """Return enabled execution languages from the platform language registry."""
    items = await service.list_languages(enabled_only=True)
    digest = hashlib.sha256(
        "|".join(
            f"{i.slug}:{i.judge0_language_id}:{i.version_label}:{i.is_enabled}" for i in items
        ).encode("utf-8")
    ).hexdigest()[:16]
    etag = f'W/"languages-{digest}"'
    headers = {
        "Cache-Control": "private, max-age=300, must-revalidate",
        "Vary": "Authorization",
        "ETag": etag,
    }
    if _etag_matches(request.headers.get("if-none-match"), etag):
        return Response(status_code=status.HTTP_304_NOT_MODIFIED, headers=headers)
    for k, v in headers.items():
        response.headers[k] = v
    return items


@problems_router.get("", response_model=PaginatedResponse[StudentProblemListItem])
async def list_problems(
    search: str | None = Query(default=None, max_length=120),
    difficulty: Difficulty | None = Query(default=None),
    mode: ProblemMode | None = Query(default=None),
    topic: str | None = Query(default=None, max_length=64),
    track: TrackSlug | None = Query(default=None),
    language: str | None = Query(default=None, max_length=32),
    completion_status: ProblemCompletionStatus | None = Query(default=None),
    recommended_only: bool = Query(default=False),
    limit: int = Query(default=20, ge=1, le=50),
    offset: int = Query(default=0, ge=0),
    user: UserRecord = Depends(get_current_user),
    service: ProblemService = Depends(get_problem_service),
) -> PaginatedResponse[StudentProblemListItem]:
    """Search and filter published programming & debugging problems with real adaptive signals."""
    return await service.list_published_problems(
        search=search,
        difficulty=difficulty,
        mode=mode,
        topic=topic,
        track=track,
        language=language,
        student_id=user.id,
        completion_status=completion_status,
        recommended_only=recommended_only,
        limit=limit,
        offset=offset,
    )


@problems_router.get("/{problem_id}", response_model=StudentProblemDetail)
async def get_problem_detail(
    problem_id: UUID,
    request: Request,
    response: Response,
    _user: UserRecord = Depends(get_current_user),
    service: ProblemService = Depends(get_problem_service),
) -> StudentProblemDetail | Response:
    """Return a published problem's statement, starter code, and public test cases only."""
    detail = await service.get_published_problem(problem_id)
    etag = f'W/"problem-{detail.problem_id}-{detail.version_id}"'
    headers = {
        "Cache-Control": "private, max-age=120, must-revalidate",
        "Vary": "Authorization",
        "ETag": etag,
    }
    if _etag_matches(request.headers.get("if-none-match"), etag):
        return Response(status_code=status.HTTP_304_NOT_MODIFIED, headers=headers)
    for k, v in headers.items():
        response.headers[k] = v
    return detail
