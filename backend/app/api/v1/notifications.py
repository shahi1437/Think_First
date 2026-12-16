"""API endpoints for the In-App Notification Center and Teacher Classroom Announcements."""

from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter, Depends, Header, Query, Request, status

from app.api.v1.deps import (
    get_notification_service,
    get_push_notification_service,
    require_roles,
)
from app.core.config import Settings, get_settings
from app.core.errors import AppError
from app.repositories.identity import UserRecord
from app.schemas.identity import RoleName
from app.schemas.notifications import (
    NotificationCategory,
    NotificationItemView,
    NotificationListResponse,
    NotificationPreferencesUpdateRequest,
    NotificationPreferencesView,
    NotificationReadAllRequest,
    NotificationReadAllResponse,
    PushPublicConfigView,
    PushSubscriptionCreateRequest,
    PushSubscriptionDeleteRequest,
    PushSubscriptionView,
    ReminderDispatchResponse,
    TeacherAnnouncementCreateRequest,
    TeacherAnnouncementResponse,
)
from app.services.notifications.push_service import (
    PushNotificationService,
    verify_reminder_secret,
)
from app.services.notifications.service import NotificationService

notifications_router = APIRouter(prefix="/notifications", tags=["Notifications"])
teacher_announcements_router = APIRouter(prefix="/teacher/classes", tags=["Teacher Announcements"])

_ANY_ROLE = require_roles("student", "teacher", "admin")
_TEACHER_ROLES = require_roles("teacher", "admin")


@notifications_router.get("", response_model=NotificationListResponse)
async def list_notifications(
    role: RoleName | None = Query(default=None),
    category: NotificationCategory | None = Query(default=None),
    unread_only: bool = Query(default=False),
    limit: int = Query(default=30, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    user: UserRecord = Depends(_ANY_ROLE),
    service: NotificationService = Depends(get_notification_service),
) -> NotificationListResponse:
    """List role-scoped in-app notifications with unread badge count."""
    return await service.list_notifications(
        user=user,
        role=role,
        category=category,
        unread_only=unread_only,
        limit=limit,
        offset=offset,
    )


@notifications_router.patch(
    "/{notification_id}/read",
    response_model=NotificationItemView,
)
async def mark_notification_read(
    notification_id: UUID,
    user: UserRecord = Depends(_ANY_ROLE),
    service: NotificationService = Depends(get_notification_service),
) -> NotificationItemView:
    """Mark a single notification owned by the authenticated user as read."""
    return await service.mark_read(user=user, notification_id=notification_id)


@notifications_router.post(
    "/read-all",
    response_model=NotificationReadAllResponse,
)
async def mark_all_notifications_read(
    payload: NotificationReadAllRequest | None = None,
    user: UserRecord = Depends(_ANY_ROLE),
    service: NotificationService = Depends(get_notification_service),
) -> NotificationReadAllResponse:
    """Mark all unread notifications for the authenticated user as read."""
    role_filter = payload.role if payload is not None else None
    return await service.mark_all_read(user=user, role=role_filter)


def _require_reminder_secret(
    request: Request,
    x_reminder_secret: str | None = Header(default=None, alias="X-Reminder-Secret"),
    settings: Settings = Depends(get_settings),
) -> str:
    active_settings: Settings = getattr(request.app.state, "settings", settings)
    expected = (
        active_settings.reminder_cron_secret.get_secret_value()
        if active_settings.reminder_cron_secret
        else None
    )
    if not expected:
        raise AppError(
            status_code=503,
            code="reminder_cron_unconfigured",
            message="Reminder dispatch secret is not configured on this server.",
        )
    if not verify_reminder_secret(x_reminder_secret, expected):
        raise AppError(
            status_code=401,
            code="invalid_reminder_secret",
            message="Invalid reminder authorization secret.",
        )
    return x_reminder_secret or ""


@notifications_router.get("/push-config", response_model=PushPublicConfigView)
async def get_push_public_config(
    request: Request,
    settings: Settings = Depends(get_settings),
) -> PushPublicConfigView:
    """Return whether Web Push is configured and the public VAPID key (never private keys)."""
    active_settings: Settings = getattr(request.app.state, "settings", settings)
    enabled = bool(active_settings.vapid_public_key and active_settings.vapid_private_key)
    return PushPublicConfigView(
        vapid_public_key=active_settings.vapid_public_key if enabled else None,
        web_push_enabled=enabled,
    )


@notifications_router.post(
    "/push-subscriptions",
    response_model=PushSubscriptionView,
    status_code=status.HTTP_201_CREATED,
)
async def register_push_subscription(
    payload: PushSubscriptionCreateRequest,
    user: UserRecord = Depends(_ANY_ROLE),
    service: PushNotificationService = Depends(get_push_notification_service),
) -> PushSubscriptionView:
    """Register or refresh a Web Push (VAPID) or Android Capacitor (FCM) device subscription."""
    return await service.upsert_subscription(user=user, payload=payload)


@notifications_router.delete(
    "/push-subscriptions",
    status_code=status.HTTP_200_OK,
)
async def delete_push_subscription(
    payload: PushSubscriptionDeleteRequest,
    user: UserRecord = Depends(_ANY_ROLE),
    service: PushNotificationService = Depends(get_push_notification_service),
) -> dict[str, bool]:
    """Revoke an owned push subscription."""
    revoked = await service.revoke_subscription(
        user=user, endpoint_or_token=payload.endpoint_or_token
    )
    return {"revoked": revoked}


@notifications_router.get("/preferences", response_model=NotificationPreferencesView)
async def get_notification_preferences(
    user: UserRecord = Depends(_ANY_ROLE),
    service: PushNotificationService = Depends(get_push_notification_service),
) -> NotificationPreferencesView:
    """Return per-category opt-in and quiet-hours notification settings."""
    return await service.get_preferences(user)


@notifications_router.put("/preferences", response_model=NotificationPreferencesView)
async def update_notification_preferences(
    payload: NotificationPreferencesUpdateRequest,
    user: UserRecord = Depends(_ANY_ROLE),
    service: PushNotificationService = Depends(get_push_notification_service),
) -> NotificationPreferencesView:
    """Update opt-in categories, quiet hours, timezone, and daily cap."""
    return await service.update_preferences(user=user, payload=payload)


@notifications_router.post(
    "/internal/send-reminders",
    response_model=ReminderDispatchResponse,
)
async def send_scheduled_reminders(
    verified_secret: str = Depends(_require_reminder_secret),
    service: PushNotificationService = Depends(get_push_notification_service),
) -> ReminderDispatchResponse:
    """Protected cron endpoint for sending streak/retention reminders via free GitHub Actions."""
    return await service.dispatch_scheduled_reminders(provided_secret=verified_secret)


@teacher_announcements_router.post(
    "/{course_id}/announcements",
    response_model=TeacherAnnouncementResponse,
    status_code=status.HTTP_201_CREATED,
)
async def post_teacher_class_announcement(
    course_id: UUID,
    payload: TeacherAnnouncementCreateRequest,
    teacher: UserRecord = Depends(_TEACHER_ROLES),
    service: NotificationService = Depends(get_notification_service),
) -> TeacherAnnouncementResponse:
    """Broadcast a real teacher announcement to active students enrolled in the course."""
    return await service.publish_course_announcement(
        teacher=teacher,
        course_id=course_id,
        payload=payload,
    )
