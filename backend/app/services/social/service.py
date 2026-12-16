"""V2 Phase 10 Privacy-First Weekly Leaderboard, Study Groups & Safety Moderation service."""

from __future__ import annotations

import hashlib
import re
import secrets
from datetime import UTC, datetime, timedelta
from typing import Literal
from uuid import UUID

from sqlalchemy import delete, func, or_, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from app.core.errors import AppError
from app.core.rate_limit import InMemorySlidingWindowRateLimiter
from app.models.classroom import Course, CourseMembership
from app.models.growth import UserBadge, UserEngagementState, XpEvent
from app.models.identity import AuditLog, Profile
from app.models.social import (
    SocialBlock,
    SocialPrivacySetting,
    SocialReport,
    StudyGroup,
    StudyGroupMember,
)
from app.repositories.identity import UserRecord
from app.schemas.social import (
    GroupMemberMilestoneView,
    LeaderboardEntryView,
    SocialModerationRequest,
    SocialReportRequest,
    SocialReportView,
    StudyGroupCreateRequest,
    StudyGroupView,
    WeeklyLeaderboardView,
)
from app.services.growth.engagement_service import iso_week_key

_JOIN_CODE_RATE_LIMITER = InMemorySlidingWindowRateLimiter(window_seconds=60.0, max_keys=4096)
_REPORT_RATE_LIMITER = InMemorySlidingWindowRateLimiter(window_seconds=3600.0, max_keys=4096)
_GROUP_CREATE_RATE_LIMITER = InMemorySlidingWindowRateLimiter(window_seconds=3600.0, max_keys=4096)

# Concise EN + BN profanity blocklist for group names & titles (whole-word / normalized substring)
_PROFANITY_TERMS: tuple[str, ...] = (
    "fuck",
    "shit",
    "bitch",
    "bastard",
    "asshole",
    "dick",
    "slut",
    "whore",
    "porn",
    "nude",
    "খানকি",
    "মাগি",
    "চোদা",
    "বাল",
    "হারামজাদা",
    "কুত্তার বাচ্চা",
)


def contains_profanity(text: str) -> bool:
    """Detect abusive EN or BN profanity in study group names and titles."""
    normalized = re.sub(r"[\s_\-\.]+", " ", (text or "").lower()).strip()
    if not normalized:
        return False
    tokens = set(re.findall(r"[a-z]+", normalized))
    for term in _PROFANITY_TERMS:
        if term.isascii():
            if term in tokens:
                return True
        else:
            if term in normalized:
                return True
    return False


def hash_invite_code(code: str) -> str:
    """Hash a study group invite code with SHA-256 (matching classroom invite pattern)."""
    clean = (code or "").strip().upper()
    return hashlib.sha256(f"thinkfirst-sg:{clean}".encode()).hexdigest()


def generate_invite_code() -> str:
    """Generate a readable 8-character uppercase invite code."""
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    return "".join(secrets.choice(alphabet) for _ in range(8))


def _initials(name: str) -> str:
    parts = [p for p in (name or "").strip().split() if p]
    if not parts:
        return "TF"
    return "".join(p[0].upper() for p in parts[:2])


def _safe_display_name(full_name: str | None) -> str:
    cleaned = (full_name or "").strip()
    return cleaned if cleaned else "Learner"


def _current_week_start_utc(now: datetime | None = None) -> datetime:
    ref = now or datetime.now(UTC)
    monday = ref.date() - timedelta(days=ref.weekday())
    return datetime(monday.year, monday.month, monday.day, tzinfo=UTC)


class SocialService:
    """Privacy-first weekly leaderboard, study groups, reporting, blocking & moderation."""

    def __init__(self, *, session: AsyncSession) -> None:
        self._session = session

    async def _blocked_peer_ids(self, user_id: UUID) -> set[UUID]:
        rows = (
            await self._session.execute(
                select(SocialBlock.blocker_user_id, SocialBlock.blocked_user_id).where(
                    or_(
                        SocialBlock.blocker_user_id == user_id,
                        SocialBlock.blocked_user_id == user_id,
                    )
                )
            )
        ).all()
        blocked: set[UUID] = set()
        for blocker_id, blocked_id in rows:
            if blocker_id == user_id:
                blocked.add(blocked_id)
            else:
                blocked.add(blocker_id)
        return blocked

    async def get_weekly_leaderboard(self, user: UserRecord) -> WeeklyLeaderboardView:
        """Compute weekly XP leaderboard scoped to class + study group peers who opted in."""
        privacy = await self._session.get(SocialPrivacySetting, user.id)
        opted_in = bool(privacy.show_on_leaderboard) if privacy else False

        now = datetime.now(UTC)
        week_start = _current_week_start_utc(now)
        week_label = iso_week_key(now.date())

        # Collect scoped peers: active classmates + study group members (+ self if opted in)
        peer_ids: set[UUID] = {user.id}

        my_courses = list(
            (
                await self._session.execute(
                    select(CourseMembership.course_id).where(
                        CourseMembership.student_id == user.id,
                        CourseMembership.status == "active",
                    )
                )
            )
            .scalars()
            .all()
        )
        if my_courses:
            classmates = (
                await self._session.execute(
                    select(CourseMembership.student_id).where(
                        CourseMembership.course_id.in_(my_courses),
                        CourseMembership.status == "active",
                    )
                )
            ).scalars()
            peer_ids.update(classmates.all())

        my_groups = list(
            (
                await self._session.execute(
                    select(StudyGroupMember.group_id).where(StudyGroupMember.user_id == user.id)
                )
            )
            .scalars()
            .all()
        )
        if my_groups:
            group_peers = (
                await self._session.execute(
                    select(StudyGroupMember.user_id).where(StudyGroupMember.group_id.in_(my_groups))
                )
            ).scalars()
            peer_ids.update(group_peers.all())

        blocked = await self._blocked_peer_ids(user.id)
        peer_ids -= blocked

        # Strictly filter to opted-in users ONLY (default false -> never exposed)
        opted_in_ids = set(
            (
                await self._session.execute(
                    select(SocialPrivacySetting.user_id).where(
                        SocialPrivacySetting.user_id.in_(list(peer_ids)),
                        SocialPrivacySetting.show_on_leaderboard.is_(True),
                    )
                )
            )
            .scalars()
            .all()
        )
        if not opted_in_ids:
            return WeeklyLeaderboardView(
                iso_week=week_label,
                show_on_leaderboard=opted_in,
                entries=[],
            )

        profiles = {
            p.id: p
            for p in (
                await self._session.execute(
                    select(Profile).where(Profile.id.in_(list(opted_in_ids)))
                )
            )
            .scalars()
            .all()
        }

        xp_rows = (
            await self._session.execute(
                select(XpEvent.user_id, func.coalesce(func.sum(XpEvent.xp_amount), 0))
                .where(
                    XpEvent.user_id.in_(list(opted_in_ids)),
                    XpEvent.occurred_at >= week_start,
                )
                .group_by(XpEvent.user_id)
            )
        ).all()
        xp_map: dict[UUID, int] = {uid: int(total or 0) for uid, total in xp_rows}

        ranked = sorted(
            opted_in_ids,
            key=lambda uid: (
                -xp_map.get(uid, 0),
                _safe_display_name(profiles[uid].full_name if uid in profiles else None).lower(),
            ),
        )[:50]

        entries: list[LeaderboardEntryView] = []
        for idx, uid in enumerate(ranked, start=1):
            prof = profiles.get(uid)
            dname = _safe_display_name(prof.full_name if prof else None)
            entries.append(
                LeaderboardEntryView(
                    rank=idx,
                    user_id=uid,
                    display_name=dname,
                    avatar_initials=_initials(dname),
                    weekly_xp=xp_map.get(uid, 0),
                    is_current_user=(uid == user.id),
                )
            )

        return WeeklyLeaderboardView(
            iso_week=week_label,
            show_on_leaderboard=opted_in,
            entries=entries,
        )

    async def set_leaderboard_opt_in(
        self, *, user: UserRecord, show_on_leaderboard: bool
    ) -> WeeklyLeaderboardView:
        stmt = (
            pg_insert(SocialPrivacySetting)
            .values(user_id=user.id, show_on_leaderboard=show_on_leaderboard)
            .on_conflict_do_update(
                index_elements=["user_id"],
                set_={"show_on_leaderboard": show_on_leaderboard, "updated_at": datetime.now(UTC)},
            )
        )
        await self._session.execute(stmt)
        await self._session.commit()
        return await self.get_weekly_leaderboard(user)

    async def create_study_group(
        self, *, user: UserRecord, payload: StudyGroupCreateRequest
    ) -> StudyGroupView:
        decision = _GROUP_CREATE_RATE_LIMITER.check(f"sg-create:{user.id}", limit=3)
        if not decision.allowed:
            raise AppError(
                status_code=429,
                code="study_group_create_rate_limited",
                message="Too many study groups created recently. Please try again later.",
            )

        if contains_profanity(payload.name) or contains_profanity(payload.description):
            raise AppError(
                status_code=422,
                code="inappropriate_group_text",
                message="Group name or description contains disallowed language.",
            )

        owned_count = (
            await self._session.execute(
                select(func.count(StudyGroup.id)).where(
                    StudyGroup.owner_user_id == user.id,
                    StudyGroup.is_archived.is_(False),
                )
            )
        ).scalar_one()
        if int(owned_count or 0) >= 5:
            raise AppError(
                status_code=400,
                code="study_group_owner_limit_reached",
                message="You can own at most 5 active study groups.",
            )

        if payload.course_id is not None:
            await self._require_course_access(user, payload.course_id)

        plain_code = generate_invite_code()
        group = StudyGroup(
            name=payload.name.strip(),
            description=payload.description.strip(),
            owner_user_id=user.id,
            course_id=payload.course_id,
            invite_code_hash=hash_invite_code(plain_code),
            max_members=payload.max_members,
        )
        self._session.add(group)
        await self._session.flush()
        self._session.add(StudyGroupMember(group_id=group.id, user_id=user.id, role="owner"))
        await self._session.commit()
        await self._session.refresh(group)

        view = await self._build_group_view(group, requester_id=user.id)
        view.invite_code_plain = plain_code
        return view

    async def _require_course_access(self, user: UserRecord, course_id: UUID) -> None:
        """Only the class teacher, its active students or an admin may link a group to a class."""
        if "admin" in user.roles and await self._session.get(Course, course_id) is not None:
            return
        allowed = (
            await self._session.execute(
                select(Course.id)
                .outerjoin(
                    CourseMembership,
                    (CourseMembership.course_id == Course.id)
                    & (CourseMembership.student_id == user.id)
                    & (CourseMembership.status == "active"),
                )
                .where(
                    Course.id == course_id,
                    or_(Course.teacher_id == user.id, CourseMembership.student_id.is_not(None)),
                )
                .limit(1)
            )
        ).scalar_one_or_none()
        if allowed is None:
            raise AppError(
                status_code=404, code="course_not_found", message="This class was not found."
            )

    async def join_study_group(self, *, user: UserRecord, invite_code: str) -> StudyGroupView:
        decision = _JOIN_CODE_RATE_LIMITER.check(f"sg-join:{user.id}", limit=10)
        if not decision.allowed:
            raise AppError(
                status_code=429,
                code="study_group_join_rate_limited",
                message="Too many invite-code attempts. Please wait a minute.",
            )

        code_hash = hash_invite_code(invite_code)
        group = (
            await self._session.execute(
                select(StudyGroup)
                .where(
                    StudyGroup.invite_code_hash == code_hash,
                    StudyGroup.is_archived.is_(False),
                )
                .with_for_update()  # two people cannot take the last place
            )
        ).scalar_one_or_none()
        if group is None:
            raise AppError(
                status_code=404,
                code="invalid_invite_code",
                message="Study group invite code is invalid or expired.",
            )

        existing = (
            await self._session.execute(
                select(StudyGroupMember).where(
                    StudyGroupMember.group_id == group.id,
                    StudyGroupMember.user_id == user.id,
                )
            )
        ).scalar_one_or_none()
        if existing is None:
            member_count = (
                await self._session.execute(
                    select(func.count(StudyGroupMember.id)).where(
                        StudyGroupMember.group_id == group.id
                    )
                )
            ).scalar_one()
            if int(member_count or 0) >= group.max_members:
                raise AppError(
                    status_code=400,
                    code="study_group_full",
                    message="This study group has reached its member limit.",
                )
            self._session.add(StudyGroupMember(group_id=group.id, user_id=user.id, role="member"))
            await self._session.commit()

        return await self._build_group_view(group, requester_id=user.id)

    async def leave_study_group(self, *, user: UserRecord, group_id: UUID) -> dict[str, bool]:
        """Remove the authenticated learner from a study group (archives if sole owner leaves)."""
        group = await self._session.get(StudyGroup, group_id)
        if group is None:
            raise AppError(
                status_code=404, code="study_group_not_found", message="Study group not found."
            )
        membership = (
            await self._session.execute(
                select(StudyGroupMember).where(
                    StudyGroupMember.group_id == group_id,
                    StudyGroupMember.user_id == user.id,
                )
            )
        ).scalar_one_or_none()
        if membership is None:
            raise AppError(
                status_code=404,
                code="study_group_membership_not_found",
                message="You are not a member of this study group.",
            )
        await self._session.execute(
            delete(StudyGroupMember).where(
                StudyGroupMember.group_id == group_id,
                StudyGroupMember.user_id == user.id,
            )
        )
        if group.owner_user_id == user.id:
            remaining = (
                await self._session.execute(
                    select(StudyGroupMember)
                    .where(StudyGroupMember.group_id == group_id)
                    .order_by(StudyGroupMember.joined_at.asc())
                    .limit(1)
                )
            ).scalar_one_or_none()
            if remaining is None:
                group.is_archived = True
            else:
                group.owner_user_id = remaining.user_id
                remaining.role = "owner"
        await self._session.commit()
        return {"left": True}

    async def list_my_study_groups(self, user: UserRecord) -> list[StudyGroupView]:
        rows = (
            await self._session.execute(
                select(StudyGroup)
                .join(StudyGroupMember, StudyGroupMember.group_id == StudyGroup.id)
                .where(
                    StudyGroupMember.user_id == user.id,
                    StudyGroup.is_archived.is_(False),
                )
                .order_by(StudyGroup.created_at.desc())
            )
        ).scalars()
        views: list[StudyGroupView] = []
        for grp in rows.all():
            views.append(await self._build_group_view(grp, requester_id=user.id))
        return views

    async def _build_group_view(self, group: StudyGroup, *, requester_id: UUID) -> StudyGroupView:
        blocked = await self._blocked_peer_ids(requester_id)
        member_rows = list(
            (
                await self._session.execute(
                    select(StudyGroupMember).where(StudyGroupMember.group_id == group.id)
                )
            )
            .scalars()
            .all()
        )
        visible_members = [m for m in member_rows if m.user_id not in blocked]
        member_ids = [m.user_id for m in visible_members]

        profiles: dict[UUID, Profile] = {}
        streaks: dict[UUID, int] = {}
        badge_counts: dict[UUID, int] = {}
        weekly_xp: dict[UUID, int] = {}

        if member_ids:
            profiles = {
                p.id: p
                for p in (
                    await self._session.execute(select(Profile).where(Profile.id.in_(member_ids)))
                )
                .scalars()
                .all()
            }
            streaks = {
                s.user_id: s.current_streak
                for s in (
                    await self._session.execute(
                        select(UserEngagementState).where(
                            UserEngagementState.user_id.in_(member_ids)
                        )
                    )
                )
                .scalars()
                .all()
            }
            badge_rows = (
                await self._session.execute(
                    select(UserBadge.user_id, func.count(UserBadge.id))
                    .where(UserBadge.user_id.in_(member_ids))
                    .group_by(UserBadge.user_id)
                )
            ).all()
            badge_counts = {uid: int(c or 0) for uid, c in badge_rows}

            week_start = _current_week_start_utc()
            xp_rows = (
                await self._session.execute(
                    select(XpEvent.user_id, func.coalesce(func.sum(XpEvent.xp_amount), 0))
                    .where(
                        XpEvent.user_id.in_(member_ids),
                        XpEvent.occurred_at >= week_start,
                    )
                    .group_by(XpEvent.user_id)
                )
            ).all()
            weekly_xp = {uid: int(x or 0) for uid, x in xp_rows}

        milestones = [
            GroupMemberMilestoneView(
                user_id=m.user_id,
                display_name=_safe_display_name(
                    profiles[m.user_id].full_name if m.user_id in profiles else None
                ),
                avatar_initials=_initials(
                    _safe_display_name(
                        profiles[m.user_id].full_name if m.user_id in profiles else None
                    )
                ),
                role="owner" if m.role == "owner" else "member",
                current_streak=streaks.get(m.user_id, 0),
                badges_unlocked=badge_counts.get(m.user_id, 0),
                weekly_xp=weekly_xp.get(m.user_id, 0),
            )
            for m in visible_members
        ]

        return StudyGroupView(
            id=group.id,
            name=group.name,
            description=group.description,
            course_id=group.course_id,
            max_members=group.max_members,
            member_count=len(member_rows),
            is_owner=(group.owner_user_id == requester_id),
            members=milestones,
            created_at=group.created_at,
        )

    async def _require_profile(self, user_id: UUID) -> Profile:
        profile = await self._session.get(Profile, user_id)
        if profile is None:
            raise AppError(
                status_code=404, code="social_user_not_found", message="This user was not found."
            )
        return profile

    async def block_user(self, *, user: UserRecord, target_user_id: UUID) -> dict[str, bool]:
        if target_user_id == user.id:
            raise AppError(status_code=400, code="cannot_block_self", message="Cannot block self.")
        await self._require_profile(target_user_id)
        stmt = (
            pg_insert(SocialBlock)
            .values(blocker_user_id=user.id, blocked_user_id=target_user_id)
            .on_conflict_do_nothing(index_elements=["blocker_user_id", "blocked_user_id"])
        )
        await self._session.execute(stmt)
        await self._session.commit()
        return {"blocked": True}

    async def submit_report(
        self, *, user: UserRecord, payload: SocialReportRequest
    ) -> dict[str, str]:
        if payload.target_user_id is None and payload.group_id is None:
            raise AppError(
                status_code=422,
                code="report_target_required",
                message="Specify either a user or a study group to report.",
            )
        if not _REPORT_RATE_LIMITER.check(f"report:{user.id}", limit=10).allowed:
            raise AppError(
                status_code=429,
                code="social_report_rate_limited",
                message="You have sent many reports recently. Please try again later.",
            )
        if payload.target_user_id is not None:
            await self._require_profile(payload.target_user_id)
        if (
            payload.group_id is not None
            and await self._session.get(StudyGroup, payload.group_id) is None
        ):
            raise AppError(
                status_code=404, code="study_group_not_found", message="Study group not found."
            )
        report = SocialReport(
            reporter_user_id=user.id,
            target_user_id=payload.target_user_id,
            group_id=payload.group_id,
            reason=payload.reason.strip(),
            status="open",
        )
        self._session.add(report)
        await self._session.commit()
        await self._session.refresh(report)
        return {"report_id": str(report.id), "status": report.status}

    async def list_reports(
        self, *, status: Literal["open", "reviewed", "dismissed"], limit: int
    ) -> list[SocialReportView]:
        """List safety reports, newest first, with the names a moderator needs."""
        reporter, target = aliased(Profile), aliased(Profile)
        rows = (
            await self._session.execute(
                select(SocialReport, reporter.full_name, target.full_name, StudyGroup.name)
                .outerjoin(reporter, reporter.id == SocialReport.reporter_user_id)
                .outerjoin(target, target.id == SocialReport.target_user_id)
                .outerjoin(StudyGroup, StudyGroup.id == SocialReport.group_id)
                .where(SocialReport.status == status)
                .order_by(SocialReport.created_at.desc())
                .limit(limit)
            )
        ).all()
        return [
            SocialReportView(
                id=report.id,
                status=status,
                reason=report.reason,
                reporter_name=_safe_display_name(reporter_name),
                target_user_id=report.target_user_id,
                target_user_name=(
                    _safe_display_name(target_name) if report.target_user_id else None
                ),
                group_id=report.group_id,
                group_name=group_name,
                created_at=report.created_at,
            )
            for report, reporter_name, target_name, group_name in rows
        ]

    async def resolve_report(
        self, *, admin: UserRecord, report_id: UUID, status: Literal["reviewed", "dismissed"]
    ) -> dict[str, str]:
        """Close a safety report and record who closed it."""
        report = await self._session.get(SocialReport, report_id)
        if report is None:
            raise AppError(
                status_code=404, code="social_report_not_found", message="Report not found."
            )
        report.status = status
        report.reviewed_by = admin.id
        self._session.add(
            AuditLog(
                actor_user_id=admin.id,
                action=f"social.report.{status}",
                target_type="social_report",
                target_id=str(report.id),
                metadata_json={},
            )
        )
        await self._session.commit()
        return {"report_id": str(report.id), "status": status}

    async def moderate_group(
        self,
        *,
        moderator: UserRecord,
        group_id: UUID,
        payload: SocialModerationRequest,
    ) -> dict[str, str]:
        """Allow Admins or the Teacher of a class-linked study group to moderate with audit logs."""
        group = await self._session.get(StudyGroup, group_id)
        if group is None:
            raise AppError(
                status_code=404, code="study_group_not_found", message="Study group not found."
            )

        is_admin = "admin" in moderator.roles
        is_class_teacher = False
        if not is_admin and "teacher" in moderator.roles and group.course_id is not None:
            course = await self._session.get(Course, group.course_id)
            is_class_teacher = course is not None and course.teacher_id == moderator.id

        if not (is_admin or is_class_teacher):
            raise AppError(
                status_code=403,
                code="moderation_forbidden",
                message="Only admins or the linked class teacher can moderate this study group.",
            )

        if payload.action == "archive_group":
            group.is_archived = True
        elif payload.action == "remove_member":
            if payload.target_user_id is None:
                raise AppError(
                    status_code=422,
                    code="target_user_required",
                    message="target_user_id is required when removing a member.",
                )
            if payload.target_user_id == group.owner_user_id:
                raise AppError(
                    status_code=409,
                    code="cannot_remove_group_owner",
                    message="The group owner cannot be removed. Close the group instead.",
                )
            await self._session.execute(
                delete(StudyGroupMember).where(
                    StudyGroupMember.group_id == group.id,
                    StudyGroupMember.user_id == payload.target_user_id,
                )
            )

        self._session.add(
            AuditLog(
                actor_user_id=moderator.id,
                action=f"social.study_group.{payload.action}",
                target_type="study_group",
                target_id=str(group.id),
                metadata_json={
                    "reason": payload.reason.strip(),
                    "target_user_id": str(payload.target_user_id)
                    if payload.target_user_id
                    else None,
                },
            )
        )
        await self._session.commit()
        return {"status": "moderated", "action": payload.action}
