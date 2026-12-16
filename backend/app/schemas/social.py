"""Pydantic schemas for V2 Phase 10 Privacy-First Leaderboard & Study Groups."""

from __future__ import annotations

from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class LeaderboardEntryView(BaseModel):
    """Display name & avatar only — NEVER email or private profile fields."""

    rank: int = Field(..., ge=1)
    user_id: UUID
    display_name: str
    avatar_initials: str
    weekly_xp: int = Field(..., ge=0)
    is_current_user: bool = False


class WeeklyLeaderboardView(BaseModel):
    iso_week: str
    show_on_leaderboard: bool
    entries: list[LeaderboardEntryView]


class SocialPrivacyUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    show_on_leaderboard: bool


class StudyGroupCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(..., min_length=3, max_length=60)
    description: str = Field(default="", max_length=240)
    course_id: UUID | None = None
    max_members: int = Field(default=20, ge=2, le=50)


class StudyGroupJoinRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    invite_code: str = Field(..., min_length=6, max_length=32)


class GroupMemberMilestoneView(BaseModel):
    """Milestones only (streaks, badges, weekly XP) — NEVER code or hidden tests."""

    user_id: UUID
    display_name: str
    avatar_initials: str
    role: Literal["owner", "member"]
    current_streak: int = Field(..., ge=0)
    badges_unlocked: int = Field(..., ge=0)
    weekly_xp: int = Field(..., ge=0)


class StudyGroupView(BaseModel):
    id: UUID
    name: str
    description: str
    course_id: UUID | None = None
    max_members: int
    member_count: int
    is_owner: bool
    invite_code_plain: str | None = None
    members: list[GroupMemberMilestoneView] = Field(default_factory=list)
    created_at: datetime


class SocialBlockRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    target_user_id: UUID


class SocialReportRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    target_user_id: UUID | None = None
    group_id: UUID | None = None
    reason: str = Field(..., min_length=4, max_length=400)


class SocialReportView(BaseModel):
    id: UUID
    status: Literal["open", "reviewed", "dismissed"]
    reason: str
    reporter_name: str
    target_user_id: UUID | None
    target_user_name: str | None
    group_id: UUID | None
    group_name: str | None
    created_at: datetime


class SocialReportResolveRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: Literal["reviewed", "dismissed"]


class SocialModerationRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    action: Literal["archive_group", "remove_member"]
    target_user_id: UUID | None = None
    reason: str = Field(..., min_length=4, max_length=300)
