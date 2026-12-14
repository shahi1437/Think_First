"""V2 Phase 6 server-verified Engagement, XP, Streak, Level, Badge & Bug-of-the-Day service."""

from __future__ import annotations

import hashlib
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from uuid import UUID
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError
from app.models.growth import (
    DailyGoalSetting,
    UserBadge,
    UserEngagementState,
    XpEvent,
)
from app.models.problems import Problem, ProblemVersion, Submission
from app.repositories.growth import GrowthRepository
from app.repositories.identity import UserRecord
from app.schemas.growth import (
    BadgeSlug,
    BadgeView,
    BugOfTheDayView,
    DailyGoalUpdateRequest,
    EngagementOverviewView,
    LevelInfoView,
    WeeklyChestView,
    XpSourceType,
)

DEFAULT_TIMEZONE = "Asia/Dhaka"
DEFAULT_DAILY_XP_TARGET = 50


@dataclass(frozen=True, slots=True)
class LevelDefinition:
    level: int
    min_xp: int
    title_en: str
    title_bn: str


LEVEL_DEFINITIONS: tuple[LevelDefinition, ...] = (
    LevelDefinition(1, 0, "Seed Coder", "নতুন কোডার"),
    LevelDefinition(2, 100, "Bug Spotter", "বাগ খোঁজার সৈনিক"),
    LevelDefinition(3, 250, "Logic Builder", "লজিক নির্মাতা"),
    LevelDefinition(4, 450, "Loop Navigator", "লুপ অভিযাত্রী"),
    LevelDefinition(5, 700, "Function Crafter", "ফাংশন শিল্পী"),
    LevelDefinition(6, 1050, "Algorithm Explorer", "অ্যালগরিদম অভিযাত্রী"),
    LevelDefinition(7, 1500, "Problem Solver", "সমস্যা সমাধানকারী"),
    LevelDefinition(8, 2100, "Master Thinker", "দক্ষ চিন্তাবিদ"),
)


@dataclass(frozen=True, slots=True)
class BadgeDefinition:
    slug: BadgeSlug
    name_en: str
    name_bn: str
    description_en: str
    description_bn: str


BADGE_DEFINITIONS: tuple[BadgeDefinition, ...] = (
    BadgeDefinition(
        "first_run",
        "First Run",
        "প্রথম রান",
        "Ran or submitted code for the first time.",
        "প্রথমবার কোড চালিয়ে বা জমা দিয়ে শুরু করেছেন।",
    ),
    BadgeDefinition(
        "first_fix",
        "First Fix",
        "প্রথম সমাধান",
        "Earned your first accepted solution.",
        "প্রথম সঠিক সমাধান অর্জন করেছেন।",
    ),
    BadgeDefinition(
        "streak_3",
        "3-Day Streak",
        "৩ দিনের ধারা",
        "Practiced for 3 consecutive days.",
        "টানা ৩ দিন অনুশীলন করেছেন।",
    ),
    BadgeDefinition(
        "streak_7",
        "7-Day Streak",
        "৭ দিনের ধারা",  # noqa: RUF001
        "Practiced for 7 consecutive days.",
        "টানা ৭ দিন অনুশীলন করেছেন।",  # noqa: RUF001
    ),
    BadgeDefinition(
        "streak_30",
        "30-Day Streak",
        "৩০ দিনের ধারা",
        "Practiced for 30 consecutive days.",
        "টানা ৩০ দিন অনুশীলন করেছেন।",
    ),
    BadgeDefinition(
        "lesson_explorer",
        "Lesson Explorer",
        "পাঠ অভিযাত্রী",
        "Completed reading and exercise for a guided lesson.",
        "একটি পাঠের পড়া ও অনুশীলন সম্পন্ন করেছেন।",
    ),
    BadgeDefinition(
        "transfer_master",
        "Transfer Master",
        "নতুন সমস্যায় দক্ষ",
        "Passed a transfer check on a fresh problem.",
        "নতুন সমস্যায় পরীক্ষা সফলভাবে উত্তীর্ণ হয়েছেন।",
    ),
    BadgeDefinition(
        "retention_keeper",
        "Retention Keeper",
        "স্মরণ রক্ষক",
        "Passed a 24h+ retention verification check.",
        "২৪ ঘণ্টা পরের স্মরণ পরীক্ষা উত্তীর্ণ হয়েছেন।",
    ),
    BadgeDefinition(
        "bug_hunter",
        "Bug Hunter",
        "বাগ হান্টার",
        "Solved 3 or more debugging problems.",
        "৩টি বা তার বেশি ডিবাগিং সমস্যা সমাধান করেছেন।",
    ),
)


def resolve_timezone(tz_name: str | None) -> ZoneInfo:
    """Validate and return a ZoneInfo object, falling back to Asia/Dhaka."""
    candidate = (tz_name or DEFAULT_TIMEZONE).strip() or DEFAULT_TIMEZONE
    try:
        return ZoneInfo(candidate)
    except ZoneInfoNotFoundError as exc:
        raise AppError(
            status_code=422,
            code="invalid_timezone",
            message=f"Unsupported timezone: {candidate}",
        ) from exc


def compute_xp_for_event(source_type: XpSourceType, *, hints_used: int = 0) -> int:
    """Pure deterministic XP award formula.

    - Fewer XP when hints were used.
    - Highest XP for zero-hint transfer checks.
    - Always positive and capped.
    """
    safe_hints = max(0, int(hints_used))
    if source_type == "transfer_check":
        return max(25, 50 - safe_hints * 8)
    if source_type == "retention_check":
        return 45
    if source_type == "accepted_submission":
        return max(15, 30 - safe_hints * 5)
    if source_type == "lesson_exercise":
        return 25
    if source_type == "lesson_reading":
        return 15
    return 15


def compute_level_info(total_xp: int) -> LevelInfoView:
    """Map verified total XP to a friendly bilingual level."""
    xp = max(0, int(total_xp))
    current = LEVEL_DEFINITIONS[0]
    next_def: LevelDefinition | None = None
    for idx, defn in enumerate(LEVEL_DEFINITIONS):
        if xp >= defn.min_xp:
            current = defn
            next_def = LEVEL_DEFINITIONS[idx + 1] if idx + 1 < len(LEVEL_DEFINITIONS) else None
        else:
            break

    if next_def is None:
        return LevelInfoView(
            level=current.level,
            title_en=current.title_en,
            title_bn=current.title_bn,
            current_xp=xp,
            xp_for_current_level=current.min_xp,
            xp_for_next_level=max(current.min_xp + 500, xp),
            progress_pct=100,
        )

    span = max(1, next_def.min_xp - current.min_xp)
    pct = min(100, max(0, round(((xp - current.min_xp) / span) * 100)))
    return LevelInfoView(
        level=current.level,
        title_en=current.title_en,
        title_bn=current.title_bn,
        current_xp=xp,
        xp_for_current_level=current.min_xp,
        xp_for_next_level=next_def.min_xp,
        progress_pct=pct,
    )


def iso_week_key(day: date) -> str:
    iso = day.isocalendar()
    return f"{iso.year}-W{iso.week:02d}"


@dataclass(frozen=True, slots=True)
class StreakCalculation:
    current_streak: int
    longest_streak: int
    last_active_date: date | None
    freeze_used_week: str | None
    freeze_used_this_week: bool


def compute_streak_from_dates(
    active_dates: set[date],
    *,
    today: date,
    prior_freeze_used_week: str | None = None,
) -> StreakCalculation:
    """Compute honest consecutive-day streak with up to one weekly freeze.

    Rules:
    - Active days are distinct calendar dates in the learner's local timezone.
    - Walking backward from `today`, if a single day is missed and that ISO week
      has not yet used a freeze, one freeze bridges that 1-day gap.
    - Two consecutive missed days (or a second missed day in the same ISO week)
      always break the streak.
    """
    if not active_dates:
        return StreakCalculation(
            current_streak=0,
            longest_streak=0,
            last_active_date=None,
            freeze_used_week=prior_freeze_used_week,
            freeze_used_this_week=prior_freeze_used_week == iso_week_key(today),
        )

    sorted_dates = sorted(d for d in active_dates if d <= today)
    if not sorted_dates:
        return StreakCalculation(
            current_streak=0,
            longest_streak=0,
            last_active_date=None,
            freeze_used_week=prior_freeze_used_week,
            freeze_used_this_week=prior_freeze_used_week == iso_week_key(today),
        )

    last_active = sorted_dates[-1]

    # Longest streak (with max 1 freeze per ISO week across history)
    longest = 0
    run = 0
    prev_day: date | None = None
    used_freeze_weeks_hist: set[str] = set()
    for d in sorted_dates:
        if prev_day is None:
            run = 1
        else:
            gap = (d - prev_day).days
            if gap == 1:
                run += 1
            elif gap == 2:
                missed_day = prev_day + timedelta(days=1)
                wk = iso_week_key(missed_day)
                if wk not in used_freeze_weeks_hist:
                    used_freeze_weeks_hist.add(wk)
                    run += 1
                else:
                    run = 1
            else:
                run = 1
        if run > longest:
            longest = run
        prev_day = d

    # Current streak ending at today (or yesterday if learner hasn't solved yet today,
    # or 2 days ago if yesterday was bridged by this week's freeze).
    current_week = iso_week_key(today)
    freeze_used_week = prior_freeze_used_week
    used_weeks_curr: set[str] = set()

    gap_to_today = (today - last_active).days
    if gap_to_today == 0 or gap_to_today == 1:
        cursor = last_active
    elif gap_to_today == 2:
        missed_yesterday = today - timedelta(days=1)
        wk = iso_week_key(missed_yesterday)
        if freeze_used_week == wk and wk != current_week:
            return StreakCalculation(
                current_streak=0,
                longest_streak=longest,
                last_active_date=last_active,
                freeze_used_week=freeze_used_week,
                freeze_used_this_week=freeze_used_week == current_week,
            )
        used_weeks_curr.add(wk)
        if wk == current_week:
            freeze_used_week = current_week
        cursor = last_active
    else:
        return StreakCalculation(
            current_streak=0,
            longest_streak=longest,
            last_active_date=last_active,
            freeze_used_week=freeze_used_week,
            freeze_used_this_week=freeze_used_week == current_week,
        )

    current_streak = 1
    idx = len(sorted_dates) - 2
    while idx >= 0:
        d = sorted_dates[idx]
        gap = (cursor - d).days
        if gap == 1:
            current_streak += 1
            cursor = d
            idx -= 1
        elif gap == 2:
            missed_day = d + timedelta(days=1)
            wk = iso_week_key(missed_day)
            if wk not in used_weeks_curr:
                used_weeks_curr.add(wk)
                if wk == current_week:
                    freeze_used_week = current_week
                current_streak += 1
                cursor = d
                idx -= 1
            else:
                break
        else:
            break

    longest = max(longest, current_streak)
    return StreakCalculation(
        current_streak=current_streak,
        longest_streak=longest,
        last_active_date=last_active,
        freeze_used_week=freeze_used_week,
        freeze_used_this_week=freeze_used_week == current_week,
    )


def pick_deterministic_bug_index(day_key: str, total_candidates: int) -> int:
    """Deterministically choose today's Bug of the Day index from YYYY-MM-DD."""
    if total_candidates <= 0:
        raise ValueError("total_candidates must be positive")
    digest = hashlib.sha256(f"thinkfirst-bug-of-day:{day_key}".encode()).digest()
    return int.from_bytes(digest[:4], "big") % total_candidates


class EngagementService:
    """Server-verified XP, streak, badge, daily goal, and Bug-of-the-Day service."""

    def __init__(
        self,
        *,
        session: AsyncSession,
        growth_repo: GrowthRepository,
    ) -> None:
        self._session = session
        self._growth_repo = growth_repo

    async def award_xp_idempotent(
        self,
        *,
        user_id: UUID,
        source_type: XpSourceType,
        source_id: str,
        hints_used: int = 0,
        occurred_at: datetime | None = None,
        metadata: dict[str, object] | None = None,
    ) -> bool:
        """Insert a verified XP event idempotently. Returns True if newly awarded."""
        xp_amount = compute_xp_for_event(source_type, hints_used=hints_used)
        stmt = (
            pg_insert(XpEvent)
            .values(
                user_id=user_id,
                source_type=source_type,
                source_id=source_id,
                xp_amount=xp_amount,
                hints_used=max(0, int(hints_used)),
                occurred_at=occurred_at or datetime.now(UTC),
                metadata_json=metadata or {},
            )
            .on_conflict_do_nothing(index_elements=["user_id", "source_type", "source_id"])
            .returning(XpEvent.id)
        )
        res = await self._session.execute(stmt)
        inserted = res.scalar_one_or_none()
        return inserted is not None

    async def _unlock_badge_idempotent(
        self,
        *,
        user_id: UUID,
        badge_slug: BadgeSlug,
        evidence_ref: str | None = None,
    ) -> None:
        stmt = (
            pg_insert(UserBadge)
            .values(
                user_id=user_id,
                badge_slug=badge_slug,
                evidence_ref=evidence_ref,
            )
            .on_conflict_do_nothing(index_elements=["user_id", "badge_slug"])
        )
        await self._session.execute(stmt)

    async def _sync_verified_events_for_user(self, user_id: UUID) -> dict[str, int]:
        """Synchronize verified learning achievements into xp_events idempotently."""
        subs = await self._growth_repo.list_student_submissions_all(student_id=user_id, limit=250)
        lessons = await self._growth_repo.list_student_lesson_progress_with_meta(student_id=user_id)
        verifs = await self._growth_repo.list_student_verification_attempts_all(
            student_id=user_id, limit=100
        )
        retentions = await self._growth_repo.list_retention_attempts(student_id=user_id, limit=100)

        total_runs_or_subs = len(subs)
        accepted_problems: set[UUID] = set()
        solved_debug_problems: set[UUID] = set()
        lessons_completed = 0
        transfers_passed = 0
        retentions_passed = 0

        for sub, prob, ver in subs:
            if str(sub.verdict) == "accepted" and str(sub.submission_kind) == "submit":
                accepted_problems.add(prob.id)
                if str(ver.mode) == "debugging":
                    solved_debug_problems.add(prob.id)
                await self.award_xp_idempotent(
                    user_id=user_id,
                    source_type="accepted_submission",
                    source_id=f"problem:{prob.id}",
                    hints_used=0,
                    occurred_at=sub.created_at,
                    metadata={"submission_id": str(sub.id), "problem_slug": prob.slug},
                )

        for prog, lsn, _ in lessons:
            if prog.reading_completed:
                await self.award_xp_idempotent(
                    user_id=user_id,
                    source_type="lesson_reading",
                    source_id=f"lesson-read:{lsn.id}",
                    occurred_at=prog.updated_at,
                    metadata={"lesson_slug": lsn.slug},
                )
            if prog.exercise_passed or prog.status == "completed":
                lessons_completed += 1
                await self.award_xp_idempotent(
                    user_id=user_id,
                    source_type="lesson_exercise",
                    source_id=f"lesson-ex:{lsn.id}",
                    occurred_at=prog.completed_at or prog.updated_at,
                    metadata={"lesson_slug": lsn.slug},
                )

        for verif in verifs:
            if str(verif.outcome) == "verified_transfer" or str(verif.verdict) == "accepted":
                transfers_passed += 1
                await self.award_xp_idempotent(
                    user_id=user_id,
                    source_type="transfer_check",
                    source_id=f"transfer:{verif.id}",
                    hints_used=int(verif.hints_used or 0),
                    occurred_at=verif.created_at,
                )

        for ret in retentions:
            if str(ret.outcome) == "retained_verified":
                retentions_passed += 1
                await self.award_xp_idempotent(
                    user_id=user_id,
                    source_type="retention_check",
                    source_id=f"retention:{ret.id}",
                    occurred_at=ret.created_at,
                )

        return {
            "total_runs_or_subs": total_runs_or_subs,
            "accepted_problems": len(accepted_problems),
            "solved_debug_problems": len(solved_debug_problems),
            "lessons_completed": lessons_completed,
            "transfers_passed": transfers_passed,
            "retentions_passed": retentions_passed,
        }

    async def get_engagement_overview(self, user: UserRecord) -> EngagementOverviewView:
        """Compute, sync, and return server-verified XP, streak, level, badges, and weekly chest."""
        goal_row = await self._session.get(DailyGoalSetting, user.id)
        daily_target = goal_row.daily_xp_target if goal_row else DEFAULT_DAILY_XP_TARGET
        tz_name = goal_row.timezone if goal_row else DEFAULT_TIMEZONE
        tz = resolve_timezone(tz_name)

        counts = await self._sync_verified_events_for_user(user.id)

        events_res = await self._session.execute(
            select(XpEvent).where(XpEvent.user_id == user.id).order_by(XpEvent.occurred_at.desc())
        )
        events = list(events_res.scalars().all())

        now_local = datetime.now(tz)
        today_local = now_local.date()
        current_week = iso_week_key(today_local)

        total_xp = sum(e.xp_amount for e in events)
        today_xp = 0
        weekly_xp = 0
        active_dates: set[date] = set()

        for ev in events:
            local_dt = ev.occurred_at.astimezone(tz)
            local_day = local_dt.date()
            active_dates.add(local_day)
            if local_day == today_local:
                today_xp += ev.xp_amount
            if iso_week_key(local_day) == current_week:
                weekly_xp += ev.xp_amount

        state_row = await self._session.get(UserEngagementState, user.id)
        prior_freeze_week = state_row.freeze_used_week if state_row else None

        streak = compute_streak_from_dates(
            active_dates,
            today=today_local,
            prior_freeze_used_week=prior_freeze_week,
        )

        # Unlock server-verified badges
        if counts["total_runs_or_subs"] >= 1:
            await self._unlock_badge_idempotent(
                user_id=user.id, badge_slug="first_run", evidence_ref="submissions>=1"
            )
        if counts["accepted_problems"] >= 1:
            await self._unlock_badge_idempotent(
                user_id=user.id, badge_slug="first_fix", evidence_ref="accepted>=1"
            )
        if streak.longest_streak >= 3:
            await self._unlock_badge_idempotent(
                user_id=user.id, badge_slug="streak_3", evidence_ref="streak>=3"
            )
        if streak.longest_streak >= 7:
            await self._unlock_badge_idempotent(
                user_id=user.id, badge_slug="streak_7", evidence_ref="streak>=7"
            )
        if streak.longest_streak >= 30:
            await self._unlock_badge_idempotent(
                user_id=user.id, badge_slug="streak_30", evidence_ref="streak>=30"
            )
        if counts["lessons_completed"] >= 1:
            await self._unlock_badge_idempotent(
                user_id=user.id, badge_slug="lesson_explorer", evidence_ref="lessons>=1"
            )
        if counts["transfers_passed"] >= 1:
            await self._unlock_badge_idempotent(
                user_id=user.id, badge_slug="transfer_master", evidence_ref="transfer>=1"
            )
        if counts["retentions_passed"] >= 1:
            await self._unlock_badge_idempotent(
                user_id=user.id, badge_slug="retention_keeper", evidence_ref="retention>=1"
            )
        if counts["solved_debug_problems"] >= 3:
            await self._unlock_badge_idempotent(
                user_id=user.id, badge_slug="bug_hunter", evidence_ref="debug_solved>=3"
            )

        # Upsert materialized engagement state
        if state_row is None:
            state_row = UserEngagementState(
                user_id=user.id,
                total_xp=total_xp,
                current_streak=streak.current_streak,
                longest_streak=streak.longest_streak,
                last_active_date=streak.last_active_date,
                freeze_used_week=streak.freeze_used_week,
            )
            self._session.add(state_row)
        else:
            state_row.total_xp = total_xp
            state_row.current_streak = streak.current_streak
            state_row.longest_streak = max(state_row.longest_streak, streak.longest_streak)
            state_row.last_active_date = streak.last_active_date
            state_row.freeze_used_week = streak.freeze_used_week

        await self._session.commit()

        badges_res = await self._session.execute(
            select(UserBadge).where(UserBadge.user_id == user.id)
        )
        unlocked_map = {b.badge_slug: b.unlocked_at for b in badges_res.scalars().all()}

        badges = [
            BadgeView(
                slug=defn.slug,
                name_en=defn.name_en,
                name_bn=defn.name_bn,
                description_en=defn.description_en,
                description_bn=defn.description_bn,
                unlocked=defn.slug in unlocked_map,
                unlocked_at=unlocked_map.get(defn.slug),
            )
            for defn in BADGE_DEFINITIONS
        ]

        weekly_target = max(150, daily_target * 5)
        weekly_chest = WeeklyChestView(
            iso_week=current_week,
            weekly_xp_earned=weekly_xp,
            weekly_xp_target=weekly_target,
            unlocked=weekly_xp >= weekly_target,
            reward_title_en="Weekly Consistency Star",
            reward_title_bn="সাপ্তাহিক ধারাবাহিকতার তারকা",
        )

        return EngagementOverviewView(
            total_xp=total_xp,
            today_xp=today_xp,
            daily_xp_target=daily_target,
            daily_goal_completed=today_xp >= daily_target,
            timezone=tz_name,
            current_streak=streak.current_streak,
            longest_streak=state_row.longest_streak,
            last_active_date=streak.last_active_date,
            freeze_available_this_week=not streak.freeze_used_this_week,
            freeze_used_this_week=streak.freeze_used_this_week,
            level=compute_level_info(total_xp),
            badges=badges,
            weekly_chest=weekly_chest,
            recent_xp_events_count=len(events),
        )

    async def update_daily_goal(
        self,
        *,
        user: UserRecord,
        payload: DailyGoalUpdateRequest,
    ) -> EngagementOverviewView:
        """Persist student's daily XP goal and optional timezone."""
        tz_name = payload.timezone or DEFAULT_TIMEZONE
        resolve_timezone(tz_name)

        existing = await self._session.get(DailyGoalSetting, user.id)
        if existing is None:
            self._session.add(
                DailyGoalSetting(
                    user_id=user.id,
                    daily_xp_target=payload.daily_xp_target,
                    timezone=tz_name,
                )
            )
        else:
            existing.daily_xp_target = payload.daily_xp_target
            if payload.timezone:
                existing.timezone = tz_name
        await self._session.commit()
        return await self.get_engagement_overview(user)

    async def get_bug_of_the_day(
        self,
        *,
        user: UserRecord,
        language_slug: str | None = None,
    ) -> BugOfTheDayView:
        """Return today's deterministic Bug of the Day from student-eligible published problems.

        Never returns hidden tests or reference solutions.
        """
        goal_row = await self._session.get(DailyGoalSetting, user.id)
        tz = resolve_timezone(goal_row.timezone if goal_row else DEFAULT_TIMEZONE)
        today_key = datetime.now(tz).date().isoformat()

        # Fetch published problems (preferring debugging mode)
        stmt = (
            select(Problem, ProblemVersion)
            .join(ProblemVersion, Problem.current_published_version_id == ProblemVersion.id)
            .where(
                Problem.is_archived.is_(False),
                ProblemVersion.status == "published",
            )
            .order_by(Problem.slug.asc())
        )

        rows = list((await self._session.execute(stmt)).all())
        if not rows:
            raise AppError(
                status_code=404,
                code="bug_of_day_unavailable",
                message="No published practice problems are currently available.",
            )

        debug_rows = [row for row in rows if str(row[1].mode) == "debugging"]
        pool = debug_rows if debug_rows else rows
        chosen_problem, chosen_version = pool[pick_deterministic_bug_index(today_key, len(pool))]

        solved_count = (
            await self._session.execute(
                select(func.count(Submission.id)).where(
                    Submission.student_id == user.id,
                    Submission.problem_id == chosen_problem.id,
                    Submission.submission_kind == "submit",
                    Submission.verdict == "accepted",
                )
            )
        ).scalar_one()

        excerpt_raw = (chosen_version.statement_md or "").strip().splitlines()
        excerpt = " ".join(line.strip() for line in excerpt_raw if line.strip())[:180]
        if len(excerpt) == 180:
            excerpt = excerpt.rstrip() + "…"

        first_skill = chosen_version.skills[0] if chosen_version.skills else None
        return BugOfTheDayView(
            date_key=today_key,
            problem_id=chosen_problem.id,
            slug=chosen_problem.slug,
            title=chosen_version.title,
            difficulty=str(chosen_version.difficulty),
            mode=str(chosen_version.mode),
            language_slug=language_slug or "python",
            skill_slug=first_skill,
            prompt_excerpt=excerpt,
            already_solved=int(solved_count or 0) > 0,
            href=f"/student/problems/{chosen_problem.id}",
        )
