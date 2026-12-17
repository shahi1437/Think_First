"""V2 Phase 7 Free Push Notification service (Web Push VAPID + FCM v1 + Safe Reminders)."""

from __future__ import annotations

import asyncio
import hmac
import importlib
import json
import re
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any, Literal
from uuid import UUID

import httpx
import jwt
import structlog
from sqlalchemy import Select, func, or_, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.errors import AppError
from app.models.classroom import Assignment, AssignmentSubmission, Course, CourseMembership
from app.models.growth import RetentionSchedule, UserEngagementState
from app.models.notifications import (
    NotificationPreference,
    PushDeliveryLog,
    PushSubscription,
)
from app.repositories.identity import UserRecord
from app.schemas.notifications import (
    NotificationPreferencesUpdateRequest,
    NotificationPreferencesView,
    PushPublicConfigView,
    PushSubscriptionCreateRequest,
    PushSubscriptionView,
    ReminderDispatchResponse,
    is_push_service_url,
)
from app.services.growth.engagement_service import resolve_timezone
from app.services.notifications.vapid import vapid_key_pair

logger = structlog.get_logger(__name__)

_EMAIL_RE = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
_SECRET_RE = re.compile(r"(Bearer\s+[A-Za-z0-9._-]+|sk-[A-Za-z0-9_-]{10,}|eyJ[A-Za-z0-9._-]{12,})")

# The reminder job runs twice a day, so every deadline falls inside at least one window.
_ASSIGNMENT_NOTICE = timedelta(hours=24)

ReminderKind = Literal["streak_at_risk", "retention_due", "assignment_deadline"]


def is_in_quiet_hours(local_hour: int, quiet_start: int, quiet_end: int) -> bool:
    """Return True if local_hour (0..23) falls inside [quiet_start, quiet_end).

    Handles overnight windows such as 22 -> 7 cleanly.
    """
    hour = local_hour % 24
    start = quiet_start % 24
    end = quiet_end % 24
    if start == end:
        return False
    if start < end:
        return start <= hour < end
    return hour >= start or hour < end


def sanitize_push_payload(
    *,
    title: str,
    body: str,
    href: str = "/student",
    category: str = "system",
) -> dict[str, str]:
    """Ensure push payloads never carry sensitive tokens/emails or external redirect URLs."""

    def _clean(raw: str, max_len: int) -> str:
        scrubbed = _SECRET_RE.sub("[redacted]", _EMAIL_RE.sub("[redacted]", raw or ""))
        single_line = " ".join(scrubbed.split())
        return single_line[:max_len]

    safe_href = href if (href.startswith("/") and not href.startswith("//")) else "/student"
    return {
        "title": _clean(title, 90) or "Think First",
        "body": _clean(body, 180) or "Open Think First to continue learning.",
        "href": safe_href,
        "category": category[:32],
    }


def assignments_due_soon_query(student_id: UUID, now_utc: datetime) -> Select[int]:
    """Count open assignments due within a day that the student has not handed in."""
    handed_in = (
        select(AssignmentSubmission.id)
        .where(
            AssignmentSubmission.assignment_id == Assignment.id,
            AssignmentSubmission.student_id == student_id,
            AssignmentSubmission.submitted_at.is_not(None),
        )
        .exists()
    )
    return (
        select(func.count(Assignment.id))
        .join(CourseMembership, CourseMembership.course_id == Assignment.course_id)
        .join(Course, Course.id == Assignment.course_id)
        .where(
            CourseMembership.student_id == student_id,
            CourseMembership.status == "active",
            Course.status != "archived",
            Assignment.status == "published",
            or_(Assignment.opens_at.is_(None), Assignment.opens_at <= now_utc),
            Assignment.due_at > now_utc,
            Assignment.due_at <= now_utc + _ASSIGNMENT_NOTICE,
            ~handed_in,
        )
    )


def build_localized_reminder(kind: ReminderKind, locale: str) -> dict[str, str]:
    """Return friendly, non-shaming bilingual reminder text with zero sensitive content."""
    is_bn = locale == "bn"
    if kind == "streak_at_risk":
        return sanitize_push_payload(
            title="টানা দিন ধরে রাখো" if is_bn else "Keep your learning rhythm going",
            body=(
                "আজ একটা ছোট লেসন বা অনুশীলন করলেই তোমার টানা দিন থাকবে।"
                if is_bn
                else "Complete one short lesson or practice step today to keep your streak alive."
            ),
            href="/student/daily-plan",
            category="streak_reminder",
        )
    if kind == "retention_due":
        return sanitize_push_payload(
            title="ঝালাইয়ের সময় হয়েছে" if is_bn else "Quick Review is ready",
            body=(
                "আগে যা শিখেছ মনে আছে কি না, ২ মিনিটে দেখে নাও।"
                if is_bn
                else "A quick 2-minute review is ready to lock in what you learned."
            ),
            href="/student/retention",
            category="retention_reminder",
        )
    return sanitize_push_payload(
        title="অ্যাসাইনমেন্টের সময় শেষ হচ্ছে" if is_bn else "An assignment is due soon",
        body=(
            "২৪ ঘণ্টার মধ্যে একটা অ্যাসাইনমেন্ট জমা দিতে হবে।"
            if is_bn
            else "You have an assignment to hand in within 24 hours."
        ),
        href="/student/assignments",
        category="assignment_reminder",
    )


def verify_reminder_secret(provided: str | None, expected: str | None) -> bool:
    """Constant-time check for the scheduled reminder cron secret."""
    if not provided or not expected:
        return False
    return hmac.compare_digest(provided.encode("utf-8"), expected.encode("utf-8"))


@dataclass(frozen=True, slots=True)
class PushSendResult:
    ok: bool
    status_code: int | None = None
    should_revoke: bool = False
    reason: str | None = None


class PushSenderTransport:
    """Unified sender interface choosing Web Push (VAPID) or FCM v1 by subscription platform."""

    def __init__(self, settings: Settings) -> None:
        self._settings = settings

    async def send(self, sub: PushSubscription, payload: dict[str, str]) -> PushSendResult:
        if sub.platform == "web":
            return await self._send_web_push(sub, payload)
        if sub.platform == "fcm":
            return await self._send_fcm_v1(sub, payload)
        return PushSendResult(ok=False, reason="unsupported_platform")

    async def _send_web_push(
        self, sub: PushSubscription, payload: dict[str, str]
    ) -> PushSendResult:
        keys = vapid_key_pair(self._settings)
        if keys is None:
            return PushSendResult(ok=False, reason="vapid_not_configured")
        if not is_push_service_url(sub.endpoint_or_token):
            return PushSendResult(ok=False, should_revoke=True, reason="endpoint_not_allowed")

        try:
            pywebpush = importlib.import_module("pywebpush")
        except ImportError:
            return PushSendResult(ok=False, reason="pywebpush_not_installed")

        subscription_info: dict[str, Any] = {
            "endpoint": sub.endpoint_or_token,
            "keys": dict(sub.keys_json or {}),
        }

        def _invoke() -> PushSendResult:
            try:
                pywebpush.webpush(
                    subscription_info=subscription_info,
                    data=json.dumps(payload),
                    vapid_private_key=keys[1],
                    vapid_claims={"sub": self._settings.vapid_subject},
                    ttl=3600,
                    timeout=8,
                )
                return PushSendResult(ok=True, status_code=201)
            except Exception as exc:  # pragma: no cover - network/pywebpush exception path
                resp = getattr(exc, "response", None)
                code = getattr(resp, "status_code", None)
                return PushSendResult(
                    ok=False,
                    status_code=code,
                    should_revoke=code in (404, 410),
                    reason=type(exc).__name__,
                )

        return await asyncio.to_thread(_invoke)

    async def _send_fcm_v1(self, sub: PushSubscription, payload: dict[str, str]) -> PushSendResult:
        raw_sa = (
            self._settings.fcm_service_account_json.get_secret_value()
            if self._settings.fcm_service_account_json
            else None
        )
        if not raw_sa:
            return PushSendResult(ok=False, reason="fcm_not_configured")
        try:
            sa = json.loads(raw_sa)
            project_id = str(sa["project_id"])
            client_email = str(sa["client_email"])
            private_key = str(sa["private_key"])
            token_uri = str(sa.get("token_uri") or "https://oauth2.googleapis.com/token")
        except (ValueError, KeyError):
            return PushSendResult(ok=False, reason="fcm_invalid_service_account")

        now_ts = int(datetime.now(UTC).timestamp())
        assertion = jwt.encode(
            {
                "iss": client_email,
                "scope": "https://www.googleapis.com/auth/firebase.messaging",
                "aud": token_uri,
                "iat": now_ts,
                "exp": now_ts + 3600,
            },
            private_key,
            algorithm="RS256",
        )
        try:
            async with httpx.AsyncClient(timeout=8.0) as client:
                tok_res = await client.post(
                    token_uri,
                    data={
                        "grant_type": "urn:ietf:params:oauth:grant-type:jwt-bearer",
                        "assertion": assertion,
                    },
                )
                if tok_res.status_code != 200:
                    return PushSendResult(
                        ok=False, status_code=tok_res.status_code, reason="fcm_oauth_failed"
                    )
                access_token = str(tok_res.json().get("access_token", ""))
                fcm_url = f"https://fcm.googleapis.com/v1/projects/{project_id}/messages:send"
                send_res = await client.post(
                    fcm_url,
                    headers={"Authorization": f"Bearer {access_token}"},
                    json={
                        "message": {
                            "token": sub.endpoint_or_token,
                            "notification": {
                                "title": payload["title"],
                                "body": payload["body"],
                            },
                            "data": {"href": payload["href"], "category": payload["category"]},
                        }
                    },
                )
                if 200 <= send_res.status_code < 300:
                    return PushSendResult(ok=True, status_code=send_res.status_code)
                return PushSendResult(
                    ok=False,
                    status_code=send_res.status_code,
                    should_revoke=send_res.status_code in (404, 410),
                    reason="fcm_send_rejected",
                )
        except Exception as exc:
            return PushSendResult(ok=False, reason=type(exc).__name__)


class PushNotificationService:
    """Manages push subscriptions, preferences, best-effort fanout, and scheduled reminders."""

    def __init__(
        self,
        *,
        session: AsyncSession,
        settings: Settings,
        transport: PushSenderTransport | None = None,
    ) -> None:
        self._session = session
        self._settings = settings
        self._transport = transport or PushSenderTransport(settings)

    def get_public_config(self) -> PushPublicConfigView:
        keys = vapid_key_pair(self._settings)
        return PushPublicConfigView(
            vapid_public_key=keys[0] if keys else None,
            web_push_enabled=keys is not None,
        )

    async def upsert_subscription(
        self,
        *,
        user: UserRecord,
        payload: PushSubscriptionCreateRequest,
    ) -> PushSubscriptionView:
        now = datetime.now(UTC)
        stmt = (
            pg_insert(PushSubscription)
            .values(
                user_id=user.id,
                platform=payload.platform,
                endpoint_or_token=payload.endpoint_or_token.strip(),
                keys_json=dict(payload.keys),
                locale=payload.locale,
                created_at=now,
                last_seen_at=now,
                revoked_at=None,
            )
            .on_conflict_do_update(
                index_elements=["endpoint_or_token"],
                set_={
                    "user_id": user.id,
                    "platform": payload.platform,
                    "keys_json": dict(payload.keys),
                    "locale": payload.locale,
                    "last_seen_at": now,
                    "revoked_at": None,
                },
            )
            .returning(PushSubscription)
        )
        row = (await self._session.execute(stmt)).scalar_one()

        # Enable push preference automatically upon explicit user opt-in subscription
        pref = await self._session.get(NotificationPreference, user.id)
        if pref is None:
            self._session.add(NotificationPreference(user_id=user.id, push_enabled=True))
        else:
            pref.push_enabled = True
        await self._session.commit()

        loc: Literal["en", "bn"] = "bn" if row.locale == "bn" else "en"
        plat: Literal["web", "fcm"] = "fcm" if row.platform == "fcm" else "web"
        return PushSubscriptionView(
            id=row.id,
            platform=plat,
            locale=loc,
            created_at=row.created_at,
            last_seen_at=row.last_seen_at,
        )

    async def revoke_subscription(self, *, user: UserRecord, endpoint_or_token: str) -> bool:
        res = await self._session.execute(
            select(PushSubscription).where(
                PushSubscription.user_id == user.id,
                PushSubscription.endpoint_or_token == endpoint_or_token.strip(),
            )
        )
        sub = res.scalar_one_or_none()
        if sub is None:
            return False
        sub.revoked_at = datetime.now(UTC)
        await self._session.commit()
        return True

    async def get_preferences(self, user: UserRecord) -> NotificationPreferencesView:
        pref = await self._session.get(NotificationPreference, user.id)
        active_subs = (
            await self._session.execute(
                select(func.count(PushSubscription.id)).where(
                    PushSubscription.user_id == user.id,
                    PushSubscription.revoked_at.is_(None),
                )
            )
        ).scalar_one()

        if pref is None:
            return NotificationPreferencesView(
                push_enabled=False,
                streak_reminders=True,
                retention_reminders=True,
                assignment_reminders=True,
                announcement_alerts=True,
                quiet_hours_start=22,
                quiet_hours_end=7,
                timezone="Asia/Dhaka",
                daily_push_limit=self._settings.push_daily_max_per_user,
                active_subscriptions_count=int(active_subs or 0),
            )
        return NotificationPreferencesView(
            push_enabled=pref.push_enabled,
            streak_reminders=pref.streak_reminders,
            retention_reminders=pref.retention_reminders,
            assignment_reminders=pref.assignment_reminders,
            announcement_alerts=pref.announcement_alerts,
            quiet_hours_start=pref.quiet_hours_start,
            quiet_hours_end=pref.quiet_hours_end,
            timezone=pref.timezone,
            daily_push_limit=pref.daily_push_limit,
            active_subscriptions_count=int(active_subs or 0),
        )

    async def update_preferences(
        self,
        *,
        user: UserRecord,
        payload: NotificationPreferencesUpdateRequest,
    ) -> NotificationPreferencesView:
        if payload.timezone is not None:
            resolve_timezone(payload.timezone)

        pref = await self._session.get(NotificationPreference, user.id)
        if pref is None:
            pref = NotificationPreference(user_id=user.id)
            self._session.add(pref)

        for field_name in (
            "push_enabled",
            "streak_reminders",
            "retention_reminders",
            "assignment_reminders",
            "announcement_alerts",
            "quiet_hours_start",
            "quiet_hours_end",
            "timezone",
            "daily_push_limit",
        ):
            val = getattr(payload, field_name)
            if val is not None:
                setattr(pref, field_name, val)

        await self._session.commit()
        return await self.get_preferences(user)

    async def may_push_announcement(self, user_id: UUID) -> bool:
        """True when the student wants announcement alerts and is not in their quiet hours.

        The announcement itself always stays in the app's notification list.
        """
        pref = await self._session.get(NotificationPreference, user_id)
        if pref is None or not pref.push_enabled or not pref.announcement_alerts:
            return False
        local = datetime.now(UTC).astimezone(resolve_timezone(pref.timezone))
        return not is_in_quiet_hours(local.hour, pref.quiet_hours_start, pref.quiet_hours_end)

    async def send_best_effort_to_user(
        self,
        *,
        user_id: UUID,
        title: str,
        body: str,
        href: str = "/student",
        category: str = "system",
    ) -> tuple[int, int]:
        """Deliver sanitized push to active devices for user_id with bounded concurrency.

        Returns (sent_count, revoked_count). Never raises to callers.
        """
        try:
            subs = list(
                (
                    await self._session.execute(
                        select(PushSubscription).where(
                            PushSubscription.user_id == user_id,
                            PushSubscription.revoked_at.is_(None),
                        )
                    )
                )
                .scalars()
                .all()
            )
            if not subs:
                return 0, 0

            payload = sanitize_push_payload(title=title, body=body, href=href, category=category)
            sem = asyncio.Semaphore(8)

            async def _deliver(s: PushSubscription) -> tuple[PushSubscription, PushSendResult]:
                async with sem:
                    return s, await self._transport.send(s, payload)

            results = await asyncio.gather(*(_deliver(s) for s in subs))
            sent = 0
            revoked = 0
            now = datetime.now(UTC)
            for sub, res in results:
                if res.ok:
                    sent += 1
                    sub.last_seen_at = now
                    self._session.add(
                        PushDeliveryLog(
                            user_id=user_id,
                            category=category[:32],
                            platform=sub.platform,
                            sent_at=now,
                        )
                    )
                elif res.should_revoke:
                    revoked += 1
                    sub.revoked_at = now
            await self._session.commit()
            return sent, revoked
        except Exception:
            logger.warning("push_best_effort_failed", user_id=str(user_id), exc_info=True)
            return 0, 0

    async def dispatch_scheduled_reminders(
        self, *, provided_secret: str | None
    ) -> ReminderDispatchResponse:
        """Dispatch assignment, review and streak reminders respecting quiet hours & daily cap."""
        expected = (
            self._settings.reminder_cron_secret.get_secret_value()
            if self._settings.reminder_cron_secret
            else None
        )
        if not expected:
            raise AppError(
                status_code=503,
                code="reminder_cron_unconfigured",
                message="Reminder dispatch secret is not configured on this server.",
            )
        if not verify_reminder_secret(provided_secret, expected):
            raise AppError(
                status_code=401,
                code="invalid_reminder_secret",
                message="Invalid reminder authorization secret.",
            )

        prefs = list(
            (
                await self._session.execute(
                    select(NotificationPreference).where(
                        NotificationPreference.push_enabled.is_(True)
                    )
                )
            )
            .scalars()
            .all()
        )

        now_utc = datetime.now(UTC)
        day_ago = now_utc - timedelta(hours=24)

        evaluated = 0
        sent_total = 0
        skipped_quiet = 0
        skipped_cap = 0
        revoked_total = 0

        for pref in prefs:
            evaluated += 1
            tz = resolve_timezone(pref.timezone)
            now_local = now_utc.astimezone(tz)
            if is_in_quiet_hours(now_local.hour, pref.quiet_hours_start, pref.quiet_hours_end):
                skipped_quiet += 1
                continue

            sent_last_24h = (
                await self._session.execute(
                    select(func.count(PushDeliveryLog.id)).where(
                        PushDeliveryLog.user_id == pref.user_id,
                        PushDeliveryLog.sent_at >= day_ago,
                    )
                )
            ).scalar_one()
            max_cap = min(pref.daily_push_limit, self._settings.push_daily_max_per_user)
            if int(sent_last_24h or 0) >= max_cap:
                skipped_cap += 1
                continue

            # Determine highest-priority due reminder
            reminder_kind: ReminderKind | None = None
            if pref.assignment_reminders:
                due_assignments = (
                    await self._session.execute(assignments_due_soon_query(pref.user_id, now_utc))
                ).scalar_one()
                if int(due_assignments or 0) > 0:
                    reminder_kind = "assignment_deadline"

            if reminder_kind is None and pref.retention_reminders:
                due_ret = (
                    await self._session.execute(
                        select(func.count(RetentionSchedule.id)).where(
                            RetentionSchedule.student_id == pref.user_id,
                            RetentionSchedule.status.in_(["scheduled", "due"]),
                            RetentionSchedule.due_at <= now_utc,
                        )
                    )
                ).scalar_one()
                if int(due_ret or 0) > 0:
                    reminder_kind = "retention_due"

            if reminder_kind is None and pref.streak_reminders:
                eng = await self._session.get(UserEngagementState, pref.user_id)
                if (
                    eng is not None
                    and eng.current_streak > 0
                    and eng.last_active_date != now_local.date()
                ):
                    reminder_kind = "streak_at_risk"

            if reminder_kind is None:
                continue

            subs = list(
                (
                    await self._session.execute(
                        select(PushSubscription).where(
                            PushSubscription.user_id == pref.user_id,
                            PushSubscription.revoked_at.is_(None),
                        )
                    )
                )
                .scalars()
                .all()
            )
            if not subs:
                continue

            locale = subs[0].locale if subs[0].locale in ("en", "bn") else "en"
            msg = build_localized_reminder(reminder_kind, locale)

            # Idempotency guard: never send the same reminder category twice within 6 hours
            # (prevents duplicate pushes on cron retries while allowing 03:00 & 13:00 UTC runs).
            # Skip the extra query when sent_last_24h == 0 since no push was sent recently.
            if int(sent_last_24h or 0) > 0:
                dedupe_since = now_utc - timedelta(hours=6)
                already_sent_recently = (
                    await self._session.execute(
                        select(func.count(PushDeliveryLog.id)).where(
                            PushDeliveryLog.user_id == pref.user_id,
                            PushDeliveryLog.category == msg["category"],
                            PushDeliveryLog.sent_at >= dedupe_since,
                        )
                    )
                ).scalar_one()
                if int(already_sent_recently or 0) > 0:
                    skipped_cap += 1
                    continue

            sent_n, revoked_n = await self.send_best_effort_to_user(
                user_id=pref.user_id,
                title=msg["title"],
                body=msg["body"],
                href=msg["href"],
                category=msg["category"],
            )
            sent_total += sent_n
            revoked_total += revoked_n

        return ReminderDispatchResponse(
            evaluated_users=evaluated,
            sent_count=sent_total,
            skipped_quiet_hours=skipped_quiet,
            skipped_daily_cap=skipped_cap,
            revoked_stale_subscriptions=revoked_total,
        )
