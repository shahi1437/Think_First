"""Pydantic schemas for the In-App Notification Center and Teacher Announcements."""

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal
from urllib.parse import urlsplit
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.schemas.identity import RoleName

NotificationCategory = Literal[
    "assignment",
    "submission_feedback",
    "grading",
    "announcement",
    "classroom",
    "ai_reminder",
    "system",
]


class NotificationItemView(BaseModel):
    """Single role-scoped in-app notification returned to its recipient."""

    id: UUID
    recipient_role: RoleName
    category: NotificationCategory
    title: str
    body: str
    href: str | None = None
    metadata: dict[str, Any] = Field(default_factory=dict)
    is_read: bool
    read_at: datetime | None = None
    created_at: datetime


class NotificationListResponse(BaseModel):
    """Paginated notification list with accurate unread badge count."""

    items: list[NotificationItemView]
    total: int
    unread_count: int
    limit: int
    offset: int


class NotificationReadAllRequest(BaseModel):
    """Optional role filter when marking all unread notifications as read."""

    model_config = ConfigDict(extra="forbid")

    role: RoleName | None = None


class NotificationReadAllResponse(BaseModel):
    """Result of marking all unread notifications as read."""

    marked_count: int
    unread_count: int


class TeacherAnnouncementCreateRequest(BaseModel):
    """Teacher request to broadcast an in-app announcement to active students in a class."""

    model_config = ConfigDict(extra="forbid")

    title: str = Field(..., min_length=3, max_length=140)
    body: str = Field(..., min_length=5, max_length=1200)


class TeacherAnnouncementResponse(BaseModel):
    """Confirmation of a delivered classroom announcement."""

    course_id: UUID
    course_code: str
    recipients_notified: int
    title: str
    created_at: datetime


# ---------------------------------------------------------------------------
# V2 Phase 7: Free Push Notifications (Web Push VAPID + FCM v1)
# ---------------------------------------------------------------------------

PushPlatform = Literal["web", "fcm"]


class PushPublicConfigView(BaseModel):
    vapid_public_key: str | None = None
    web_push_enabled: bool = False


# The server POSTs to this address, so it must never be one that a user picked freely.
_PUSH_SERVICE_HOSTS = (
    "fcm.googleapis.com",
    "push.services.mozilla.com",
    "push.apple.com",
    "notify.windows.com",
)


def is_push_service_url(endpoint: str) -> bool:
    """Return True only for HTTPS endpoints of the known browser push services."""
    try:
        parts = urlsplit(endpoint)
        port = parts.port
    except ValueError:
        return False
    host = (parts.hostname or "").lower()
    return (
        parts.scheme == "https"
        and port in (None, 443)
        and parts.username is None
        and parts.password is None
        and any(host == known or host.endswith(f".{known}") for known in _PUSH_SERVICE_HOSTS)
    )


class PushSubscriptionCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    platform: PushPlatform
    endpoint_or_token: str = Field(..., min_length=16, max_length=2048)
    keys: dict[str, str] = Field(default_factory=dict, max_length=4)
    locale: Literal["en", "bn"] = "en"

    @model_validator(mode="after")
    def _web_endpoint_must_be_a_push_service(self) -> PushSubscriptionCreateRequest:
        if self.platform == "web" and not is_push_service_url(self.endpoint_or_token.strip()):
            raise ValueError("endpoint_or_token must be a browser push service URL.")
        return self


class PushSubscriptionDeleteRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    endpoint_or_token: str = Field(..., min_length=16, max_length=2048)


class PushSubscriptionView(BaseModel):
    id: UUID
    platform: PushPlatform
    locale: Literal["en", "bn"]
    created_at: datetime
    last_seen_at: datetime


class NotificationPreferencesView(BaseModel):
    push_enabled: bool
    streak_reminders: bool
    retention_reminders: bool
    assignment_reminders: bool
    announcement_alerts: bool
    quiet_hours_start: int = Field(..., ge=0, le=23)
    quiet_hours_end: int = Field(..., ge=0, le=23)
    timezone: str
    daily_push_limit: int = Field(..., ge=1, le=10)
    active_subscriptions_count: int = Field(default=0, ge=0)


class NotificationPreferencesUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    push_enabled: bool | None = None
    streak_reminders: bool | None = None
    retention_reminders: bool | None = None
    assignment_reminders: bool | None = None
    announcement_alerts: bool | None = None
    quiet_hours_start: int | None = Field(default=None, ge=0, le=23)
    quiet_hours_end: int | None = Field(default=None, ge=0, le=23)
    timezone: str | None = Field(default=None, min_length=2, max_length=64)
    daily_push_limit: int | None = Field(default=None, ge=1, le=10)


class ReminderDispatchResponse(BaseModel):
    evaluated_users: int
    sent_count: int
    skipped_quiet_hours: int
    skipped_daily_cap: int
    revoked_stale_subscriptions: int
