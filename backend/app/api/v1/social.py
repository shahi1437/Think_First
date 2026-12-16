"""V2 Phase 10 Privacy-First Social API endpoints (Weekly Leaderboard & Study Groups)."""

from __future__ import annotations

from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Query, status

from app.api.v1.deps import get_social_service, require_roles
from app.repositories.identity import UserRecord
from app.schemas.social import (
    SocialBlockRequest,
    SocialModerationRequest,
    SocialPrivacyUpdateRequest,
    SocialReportRequest,
    SocialReportResolveRequest,
    SocialReportView,
    StudyGroupCreateRequest,
    StudyGroupJoinRequest,
    StudyGroupView,
    WeeklyLeaderboardView,
)
from app.services.social.service import SocialService

social_router = APIRouter(prefix="/social", tags=["social-v2"])

_ANY_ROLE = require_roles("student", "teacher", "admin")
_ADMIN_ONLY = require_roles("admin")
_MODERATOR_ROLES = require_roles("teacher", "admin")


@social_router.get("/leaderboard", response_model=WeeklyLeaderboardView)
async def get_weekly_leaderboard(
    user: UserRecord = Depends(_ANY_ROLE),
    service: SocialService = Depends(get_social_service),
) -> WeeklyLeaderboardView:
    """Return weekly XP leaderboard scoped to class & study-group peers who opted in."""
    return await service.get_weekly_leaderboard(user)


@social_router.put("/privacy", response_model=WeeklyLeaderboardView)
async def update_social_privacy(
    payload: SocialPrivacyUpdateRequest,
    user: UserRecord = Depends(_ANY_ROLE),
    service: SocialService = Depends(get_social_service),
) -> WeeklyLeaderboardView:
    """Opt in or out of appearing on the scoped weekly leaderboard (default false)."""
    return await service.set_leaderboard_opt_in(
        user=user, show_on_leaderboard=payload.show_on_leaderboard
    )


@social_router.get("/study-groups", response_model=list[StudyGroupView])
async def list_study_groups(
    user: UserRecord = Depends(_ANY_ROLE),
    service: SocialService = Depends(get_social_service),
) -> list[StudyGroupView]:
    """List study groups the authenticated learner belongs to (milestones only)."""
    return await service.list_my_study_groups(user)


@social_router.post(
    "/study-groups",
    response_model=StudyGroupView,
    status_code=status.HTTP_201_CREATED,
)
async def create_study_group(
    payload: StudyGroupCreateRequest,
    user: UserRecord = Depends(_ANY_ROLE),
    service: SocialService = Depends(get_social_service),
) -> StudyGroupView:
    """Create a study group with a hashed invite code and profanity filtering."""
    return await service.create_study_group(user=user, payload=payload)


@social_router.post("/study-groups/join", response_model=StudyGroupView)
async def join_study_group(
    payload: StudyGroupJoinRequest,
    user: UserRecord = Depends(_ANY_ROLE),
    service: SocialService = Depends(get_social_service),
) -> StudyGroupView:
    """Join a study group using a rate-limited hashed invite code."""
    return await service.join_study_group(user=user, invite_code=payload.invite_code)


@social_router.post("/study-groups/{group_id}/leave")
async def leave_study_group(
    group_id: UUID,
    user: UserRecord = Depends(_ANY_ROLE),
    service: SocialService = Depends(get_social_service),
) -> dict[str, bool]:
    """Leave a study group (transfers ownership or archives if empty)."""
    return await service.leave_study_group(user=user, group_id=group_id)


@social_router.post("/blocks", status_code=status.HTTP_201_CREATED)
async def block_social_user(
    payload: SocialBlockRequest,
    user: UserRecord = Depends(_ANY_ROLE),
    service: SocialService = Depends(get_social_service),
) -> dict[str, bool]:
    """Block another user so neither appears in each other's leaderboard or group views."""
    return await service.block_user(user=user, target_user_id=payload.target_user_id)


@social_router.post("/reports", status_code=status.HTTP_201_CREATED)
async def report_social_abuse(
    payload: SocialReportRequest,
    user: UserRecord = Depends(_ANY_ROLE),
    service: SocialService = Depends(get_social_service),
) -> dict[str, str]:
    """Submit a safety report for moderation review."""
    return await service.submit_report(user=user, payload=payload)


@social_router.get("/reports", response_model=list[SocialReportView])
async def list_social_reports(
    report_status: Literal["open", "reviewed", "dismissed"] = Query(default="open", alias="status"),
    limit: int = Query(default=50, ge=1, le=100),
    _admin: UserRecord = Depends(_ADMIN_ONLY),
    service: SocialService = Depends(get_social_service),
) -> list[SocialReportView]:
    """List safety reports for an admin to review."""
    return await service.list_reports(status=report_status, limit=limit)


@social_router.post("/reports/{report_id}/resolve")
async def resolve_social_report(
    report_id: UUID,
    payload: SocialReportResolveRequest,
    admin: UserRecord = Depends(_ADMIN_ONLY),
    service: SocialService = Depends(get_social_service),
) -> dict[str, str]:
    """Close a safety report as handled or dismissed."""
    return await service.resolve_report(admin=admin, report_id=report_id, status=payload.status)


@social_router.post("/study-groups/{group_id}/moderate")
async def moderate_study_group(
    group_id: UUID,
    payload: SocialModerationRequest,
    moderator: UserRecord = Depends(_MODERATOR_ROLES),
    service: SocialService = Depends(get_social_service),
) -> dict[str, str]:
    """Moderate a class-linked study group (teacher of class or admin) with audit logging."""
    return await service.moderate_group(moderator=moderator, group_id=group_id, payload=payload)
