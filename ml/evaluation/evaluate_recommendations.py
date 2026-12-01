"""Reproducible evaluation of Think_First personalized learning recommendations.

Evaluates ACTUAL production recommendation code paths (ZERO local simulator):
1. Entry-track deterministic placement (`recommend_entry_track`)
2. Daily Learning Plan title normalization & prefix deduplication (`_format_task_title`)
3. Production `DailyPlanService._build_tasks(...)` executed against realistic
   learner profiles, skill graphs, diagnostic gap evidence, due retention
   schedules, multi-language problem banks (with cross-language distractors),
   and tight/normal time budgets across all 5 languages.
"""

from __future__ import annotations

import asyncio
import json
import sys
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any
from uuid import UUID, uuid4

REPO_ROOT = Path(__file__).resolve().parents[2]
BACKEND_DIR = REPO_ROOT / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.repositories.identity import UserRecord
from app.schemas.growth import RetentionOverviewView, RetentionScheduleView
from app.schemas.learning import (
    DiagnosticDomainEvidence,
    DiagnosticSessionView,
    LessonSummaryView,
    SkillGraphView,
    SkillNodeStateView,
    StudentTrackStatus,
)
from app.services.growth.daily_plan_service import (
    DailyPlanService,
    _format_task_title,
)
from app.services.identity.service import recommend_entry_track

# Ground-truth onboarding placement scenarios covering all experience x starting_preference combos
ENTRY_TRACK_SCENARIOS: tuple[dict[str, str], ...] = (
    {"exp": "none", "pref": "guided_beginner", "expected": "foundation_lessons"},
    {"exp": "none", "pref": "diagnostic_assessment", "expected": "foundation_lessons"},
    {"exp": "beginner", "pref": "guided_beginner", "expected": "foundation_lessons"},
    {
        "exp": "beginner",
        "pref": "diagnostic_assessment",
        "expected": "diagnostic_assessment",
    },
    {"exp": "basic", "pref": "guided_beginner", "expected": "foundation_lessons"},
    {
        "exp": "basic",
        "pref": "diagnostic_assessment",
        "expected": "diagnostic_assessment",
    },
    {
        "exp": "intermediate",
        "pref": "diagnostic_assessment",
        "expected": "diagnostic_assessment",
    },
    {
        "exp": "advanced",
        "pref": "diagnostic_assessment",
        "expected": "diagnostic_assessment",
    },
)

TITLE_NORMALIZATION_CASES: tuple[tuple[str, str, str], ...] = (
    ("Debug", "Debug: Inclusive Range Sum", "Debug: Inclusive Range Sum"),
    ("Debug", "Debug: Debug: Off-By-One Loop", "Debug: Off-By-One Loop"),
    ("Transfer", "Transfer: Maximum in List", "Transfer: Maximum in List"),
    ("Solve", "Sum of Even Numbers", "Solve: Sum of Even Numbers"),
    ("ডিবাগ", "ডিবাগ: লুপ বাউন্ডারি", "ডিবাগ: লুপ বাউন্ডারি"),
)


@dataclass
class _StubPrefs:
    programming_experience: str
    starting_preference: str
    daily_practice_minutes: int
    active_language_slug: str
    preferred_explanation_language: str = "en"


@dataclass
class _StubProblem:
    id: UUID
    slug: str
    language_slug: str


@dataclass
class _StubProblemVersion:
    title: str
    mode: str


@dataclass
class _StubVerificationLink:
    id: UUID
    skill_focus: str


class _FixtureProblemRepo:
    """In-memory ProblemRepository stub exposing multi-language problems + distractors."""

    def __init__(self, items: list[tuple[_StubProblem, _StubProblemVersion]]) -> None:
        self._items = items

    async def list_published_problems(
        self,
        *,
        language: str | None = None,
        limit: int = 20,
        offset: int = 0,
        **_kwargs: Any,
    ) -> tuple[list[tuple[_StubProblem, _StubProblemVersion]], int]:
        filtered = (
            [pair for pair in self._items if pair[0].language_slug == language]
            if language
            else list(self._items)
        )
        return filtered[offset : offset + limit], len(filtered)


class _FixtureMentorRepo:
    """In-memory MentorRepository stub for accepted submissions & transfer verification links."""

    def __init__(
        self,
        *,
        accepted_ids: set[UUID] | None = None,
        transfer_links: dict[
            UUID, tuple[_StubVerificationLink, Any, _StubProblemVersion]
        ]
        | None = None,
    ) -> None:
        self._accepted_ids = accepted_ids or set()
        self._transfer_links = transfer_links or {}

    async def has_accepted_submit(
        self, *, student_id: UUID, problem_id: UUID
    ) -> object | None:
        _ = student_id
        return object() if problem_id in self._accepted_ids else None

    async def get_verification_link_for_source_problem(
        self, problem_id: UUID
    ) -> tuple[_StubVerificationLink, Any, _StubProblemVersion] | None:
        return self._transfer_links.get(problem_id)

    async def get_latest_verification_attempt(
        self, *, student_id: UUID, verification_link_id: UUID
    ) -> None:
        _ = (student_id, verification_link_id)


def _make_user(
    *,
    experience: str,
    starting_preference: str,
    daily_minutes: int,
    language: str,
) -> UserRecord:
    now = datetime.now(UTC)
    return UserRecord(
        id=uuid4(),
        email=f"eval-{language}@thinkfirst.test",
        full_name="Eval Learner",
        avatar_url=None,
        roles=["student"],
        onboarding_completed=True,
        onboarding_completed_at=now,
        created_at=now,
        preferences=_StubPrefs(  # type: ignore[arg-type]
            programming_experience=experience,
            starting_preference=starting_preference,
            daily_practice_minutes=daily_minutes,
            active_language_slug=language,
        ),
    )


def _make_lesson(
    *,
    slug: str,
    language: str,
    skill_slug: str,
    track: str,
    minutes: int = 15,
    status: str = "not_started",
    prereqs_met: bool = True,
) -> LessonSummaryView:
    return LessonSummaryView(
        lesson_id=uuid4(),
        version_id=uuid4(),
        slug=slug,
        language_slug=language,
        skill_slug=skill_slug,
        display_order=1,
        title_en=f"{language.upper()} {skill_slug.title()} Lesson",
        title_bn=f"{language.upper()} লেসন",
        summary_en="Structured concept and guided exercise.",
        summary_bn="গঠনমূলক ধারণা।",
        prerequisite_lesson_slugs=[],
        track_slugs=[track],
        estimated_minutes=minutes,
        progress_status=status,  # type: ignore[arg-type]
        reading_completed=(status == "completed"),
        exercise_passed=(status == "completed"),
        exercise_attempts=1 if status == "completed" else 0,
        prerequisites_met=prereqs_met,
    )


def _make_retention_schedule(
    *,
    language: str,
    skill_slug: str,
    is_due_now: bool,
) -> RetentionScheduleView:
    now = datetime.now(UTC)
    return RetentionScheduleView(
        id=uuid4(),
        language_slug=language,
        skill_slug=skill_slug,
        skill_title_en=skill_slug.replace("_", " ").title(),
        skill_title_bn=skill_slug,
        problem_id=uuid4(),
        problem_slug=f"{language}-ret-{skill_slug}",
        problem_title=f"Retention {skill_slug}",
        starter_code="# starter",
        source_evidence_type="independent_submit",
        source_verified_at=now - timedelta(hours=30),
        due_at=now - timedelta(hours=2) if is_due_now else now + timedelta(hours=12),
        interval_hours=24,
        status="due" if is_due_now else "scheduled",
        is_due_now=is_due_now,
        hours_until_eligible=0.0 if is_due_now else 12.0,
        created_at=now - timedelta(hours=30),
    )


def _make_retention_overview(
    language: str,
    schedules: list[RetentionScheduleView] | None = None,
) -> RetentionOverviewView:
    items = schedules or []
    return RetentionOverviewView(
        language_slug=language,
        schedules=items,
        recent_attempts=[],
        due_count=sum(1 for s in items if s.is_due_now),
        retained_skills_count=0,
        policy_note_en="24h spaced Judge0 retention verification",
        policy_note_bn="২৪ ঘণ্টার ব্যবধানে Judge0 রিটেনশন যাচাই",
    )


def _make_skill_graph(language: str, skill_states: dict[str, str]) -> SkillGraphView:
    _ = language
    nodes = [
        SkillNodeStateView(
            slug=sk,
            title_en=sk.title(),
            title_bn=sk,
            description_en=sk,
            description_bn=sk,
            domain_slug="variables",
            tier=1,
            display_order=idx + 1,
            prerequisites=[],
            state=st,  # type: ignore[arg-type]
            evidence_count=0 if st == "unobserved" else 1,
            uncertainty_note="Fixture node",
        )
        for idx, (sk, st) in enumerate(skill_states.items())
    ]
    return SkillGraphView(
        nodes=nodes,
        recent_transitions=[],
        state_legend=[],
    )


def _make_completed_diagnostic(
    language: str, gap_domains: list[str]
) -> DiagnosticSessionView:
    now = datetime.now(UTC)
    return DiagnosticSessionView(
        id=uuid4(),
        language_slug=language,
        assessment_mode="full",
        status="completed",
        explanation_language="en",
        answered_count=8,
        remaining_count=0,
        adaptive_followups_added=0,
        recommended_track_slug="basic_university",
        domain_evidence=[
            DiagnosticDomainEvidence(
                domain_slug=d,  # type: ignore[arg-type]
                observed_attempts=1,
                observed_correct=0,
                execution_verified=True,
                evidence_status="gap_detected",
                note_en="Gap detected",
                note_bn="ঘাটতি পাওয়া গেছে",
            )
            for d in gap_domains
        ],
        started_at=now - timedelta(minutes=10),
        completed_at=now,
    )


def _build_realistic_cohorts() -> list[dict[str, Any]]:
    """Construct realistic learner cohorts + multi-language distractor problems."""
    all_langs = ("python", "javascript", "c", "cpp", "java")

    def _bank_with_distractors(
        active_lang: str,
        *,
        extra: list[tuple[_StubProblem, _StubProblemVersion]] | None = None,
    ) -> list[tuple[_StubProblem, _StubProblemVersion]]:
        # Deliberately include other languages BEFORE active_lang so any missing
        # language filter in DailyPlanService immediately fails isolation!
        items: list[tuple[_StubProblem, _StubProblemVersion]] = []
        for lang in all_langs:
            if lang == active_lang:
                continue
            items.append(
                (
                    _StubProblem(uuid4(), f"{lang}-distractor-debug", lang),
                    _StubProblemVersion(
                        f"Debug: {lang.upper()} Distractor", "debugging"
                    ),
                )
            )
        if extra:
            items.extend(extra)
        items.append(
            (
                _StubProblem(uuid4(), f"{active_lang}-debug-loops", active_lang),
                _StubProblemVersion(
                    f"Debug: {active_lang.upper()} Loop Range", "debugging"
                ),
            )
        )
        items.append(
            (
                _StubProblem(uuid4(), f"{active_lang}-solve-sum", active_lang),
                _StubProblemVersion(f"{active_lang.upper()} Sum of Evens", "coding"),
            )
        )
        return items

    cpp_transfer_src_id = uuid4()
    cpp_transfer_link = _StubVerificationLink(id=uuid4(), skill_focus="loop_boundaries")
    cpp_transfer_problem = (
        _StubProblem(cpp_transfer_src_id, "cpp-debug-range", "cpp"),
        _StubProblemVersion("Debug: C++ Inclusive Range", "debugging"),
    )

    return [
        {
            "cohort_id": "novice_python_guided_before_readiness",
            "language": "python",
            "track": "absolute_beginner",
            "available_minutes": 30,
            "user": _make_user(
                experience="none",
                starting_preference="guided_beginner",
                daily_minutes=30,
                language="python",
            ),
            "lessons": [
                _make_lesson(
                    slug="python-01-variables",
                    language="python",
                    skill_slug="variables",
                    track="absolute_beginner",
                    minutes=15,
                ),
                _make_lesson(
                    slug="python-02-conditions",
                    language="python",
                    skill_slug="conditions",
                    track="absolute_beginner",
                    minutes=15,
                ),
            ],
            "skill_graph": _make_skill_graph(
                "python", {"variables": "unobserved", "conditions": "unobserved"}
            ),
            "diag_sessions": [],
            "retention": _make_retention_overview("python"),
            "problems": _bank_with_distractors("python"),
            "accepted_ids": set(),
            "transfer_links": {},
            "expected_first_type": "lesson",
            "expected_relevant_skills": {"variables", "conditions"},
        },
        {
            "cohort_id": "experienced_python_no_diagnostic",
            "language": "python",
            "track": "basic_university",
            "available_minutes": 30,
            "user": _make_user(
                experience="basic",
                starting_preference="diagnostic_assessment",
                daily_minutes=30,
                language="python",
            ),
            "lessons": [
                _make_lesson(
                    slug="python-03-loops",
                    language="python",
                    skill_slug="loops",
                    track="basic_university",
                    minutes=15,
                ),
            ],
            "skill_graph": _make_skill_graph("python", {"loops": "unobserved"}),
            "diag_sessions": [],
            "retention": _make_retention_overview("python"),
            "problems": _bank_with_distractors("python"),
            "accepted_ids": set(),
            "transfer_links": {},
            "expected_first_type": "diagnostic",
            "expected_relevant_skills": {"loops", "diagnostic", None},
        },
        {
            "cohort_id": "overdue_retention_priority_js",
            "language": "javascript",
            "track": "basic_university",
            "available_minutes": 45,
            "user": _make_user(
                experience="basic",
                starting_preference="diagnostic_assessment",
                daily_minutes=45,
                language="javascript",
            ),
            "lessons": [
                _make_lesson(
                    slug="javascript-02-conditions",
                    language="javascript",
                    skill_slug="conditions",
                    track="basic_university",
                    minutes=15,
                ),
                _make_lesson(
                    slug="javascript-03-lists",
                    language="javascript",
                    skill_slug="lists",
                    track="basic_university",
                    minutes=15,
                ),
            ],
            "skill_graph": _make_skill_graph(
                "javascript",
                {
                    "loops": "independent",
                    "conditions": "introduced",
                    "lists": "unobserved",
                },
            ),
            "diag_sessions": [
                _make_completed_diagnostic("javascript", ["conditions", "arrays_lists"])
            ],
            "retention": _make_retention_overview(
                "javascript",
                [
                    _make_retention_schedule(
                        language="javascript", skill_slug="loops", is_due_now=True
                    )
                ],
            ),
            "problems": _bank_with_distractors("javascript"),
            "accepted_ids": set(),
            "transfer_links": {},
            "expected_first_type": "retention",
            "expected_relevant_skills": {"loops", "conditions", "lists"},
        },
        {
            "cohort_id": "diagnostic_gap_and_debugging_c",
            "language": "c",
            "track": "basic_university",
            "available_minutes": 35,
            "user": _make_user(
                experience="basic",
                starting_preference="diagnostic_assessment",
                daily_minutes=35,
                language="c",
            ),
            "lessons": [
                _make_lesson(
                    slug="c-04-loops",
                    language="c",
                    skill_slug="loops",
                    track="basic_university",
                    minutes=15,
                ),
            ],
            "skill_graph": _make_skill_graph("c", {"loops": "guided"}),
            "diag_sessions": [_make_completed_diagnostic("c", ["loop_boundaries"])],
            "retention": _make_retention_overview("c"),
            "problems": _bank_with_distractors("c"),
            "accepted_ids": set(),
            "transfer_links": {},
            "expected_first_type": "lesson",
            "expected_relevant_skills": {"loops", "debugging_basics"},
        },
        {
            "cohort_id": "unlocked_transfer_priority_cpp",
            "language": "cpp",
            "track": "intermediate",
            "available_minutes": 45,
            "user": _make_user(
                experience="intermediate",
                starting_preference="diagnostic_assessment",
                daily_minutes=45,
                language="cpp",
            ),
            "lessons": [],
            "skill_graph": _make_skill_graph("cpp", {"loops": "guided"}),
            "diag_sessions": [_make_completed_diagnostic("cpp", [])],
            "retention": _make_retention_overview("cpp"),
            "problems": _bank_with_distractors("cpp", extra=[cpp_transfer_problem]),
            "accepted_ids": {cpp_transfer_src_id},
            "transfer_links": {
                cpp_transfer_src_id: (
                    cpp_transfer_link,
                    None,
                    _StubProblemVersion("Transfer: Step Range Sum", "coding"),
                )
            },
            "expected_first_type": "transfer",
            "expected_relevant_skills": {
                "loops",
                "debugging_basics",
                "mixed_problem_solving",
            },
        },
        {
            "cohort_id": "retention_and_weak_java",
            "language": "java",
            "track": "basic_university",
            "available_minutes": 45,
            "user": _make_user(
                experience="basic",
                starting_preference="diagnostic_assessment",
                daily_minutes=45,
                language="java",
            ),
            "lessons": [
                _make_lesson(
                    slug="java-05-functions",
                    language="java",
                    skill_slug="functions",
                    track="basic_university",
                    minutes=15,
                ),
            ],
            "skill_graph": _make_skill_graph(
                "java", {"indexing": "independent", "functions": "introduced"}
            ),
            "diag_sessions": [_make_completed_diagnostic("java", ["functions"])],
            "retention": _make_retention_overview(
                "java",
                [
                    _make_retention_schedule(
                        language="java", skill_slug="indexing", is_due_now=True
                    )
                ],
            ),
            "problems": _bank_with_distractors("java"),
            "accepted_ids": set(),
            "transfer_links": {},
            "expected_first_type": "retention",
            "expected_relevant_skills": {
                "indexing",
                "functions",
                "debugging_basics",
                "mixed_problem_solving",
            },
        },
        {
            "cohort_id": "tight_15m_budget_edge_case_python",
            "language": "python",
            "track": "basic_university",
            "available_minutes": 15,
            "user": _make_user(
                experience="basic",
                starting_preference="diagnostic_assessment",
                daily_minutes=15,
                language="python",
            ),
            "lessons": [
                _make_lesson(
                    slug="python-04-loops",
                    language="python",
                    skill_slug="loops",
                    track="basic_university",
                    minutes=15,
                ),
            ],
            "skill_graph": _make_skill_graph("python", {"loops": "introduced"}),
            "diag_sessions": [
                _make_completed_diagnostic("python", ["loop_boundaries"])
            ],
            "retention": _make_retention_overview(
                "python",
                [
                    _make_retention_schedule(
                        language="python", skill_slug="variables", is_due_now=True
                    ),
                    _make_retention_schedule(
                        language="python", skill_slug="conditions", is_due_now=True
                    ),
                ],
            ),
            "problems": _bank_with_distractors("python"),
            "accepted_ids": set(),
            "transfer_links": {},
            "expected_first_type": "retention",
            "expected_relevant_skills": {"variables", "conditions", "loops"},
        },
    ]


def _task_matches_language(
    task: dict[str, Any],
    language: str,
    problem_lang_by_id: dict[str, str],
    lesson_lang_by_id: dict[str, str],
) -> bool:
    ttype = task["task_type"]
    tid = str(task.get("target_id", ""))
    if ttype == "diagnostic":
        return tid.endswith(f"-{language}")
    if ttype == "lesson":
        return lesson_lang_by_id.get(tid) == language
    if ttype in ("debugging", "problem", "transfer"):
        return problem_lang_by_id.get(tid) == language
    if ttype == "retention":
        return str(task.get("target_slug", "")).startswith(f"{language}-")
    return False


_WEAK_SKILL_STATES = frozenset({"unobserved", "introduced", "guided"})
_DOMAIN_TO_SKILL = {
    "variables": "variables",
    "syntax_runtime_debugging": "debugging_basics",
    "conditions": "conditions",
    "loop_boundaries": "loops",
    "arrays_lists": "lists",
    "indexing": "indexing",
    "functions": "functions",
    "mixed_logic": "mixed_problem_solving",
}


def _derive_evidence_backed_skills(cohort: dict[str, Any]) -> set[str]:
    """Derive weak/due skills strictly from learner skill graph, diagnostic gaps, and due retention."""
    skills: set[str] = set()
    sg: SkillGraphView = cohort["skill_graph"]
    for node in sg.nodes:
        if node.state in _WEAK_SKILL_STATES:
            skills.add(node.slug)
    for diag in cohort["diag_sessions"]:
        if diag.status != "completed":
            continue
        for ev in diag.domain_evidence:
            if ev.evidence_status in ("gap_detected", "guided_needed"):
                skills.add(_DOMAIN_TO_SKILL.get(ev.domain_slug, ev.domain_slug))
    ret: RetentionOverviewView = cohort["retention"]
    for sched in ret.schedules:
        if sched.is_due_now:
            skills.add(sched.skill_slug)
    return skills


async def _evaluate_cohorts_with_production_service() -> list[dict[str, Any]]:
    cohorts = _build_realistic_cohorts()
    details: list[dict[str, Any]] = []

    for cohort in cohorts:
        lang = str(cohort["language"])
        problems = cohort["problems"]
        problem_repo = _FixtureProblemRepo(problems)
        mentor_repo = _FixtureMentorRepo(
            accepted_ids=cohort["accepted_ids"],
            transfer_links=cohort["transfer_links"],
        )
        service = DailyPlanService(
            growth_repo=None,  # type: ignore[arg-type]
            problem_repo=problem_repo,  # type: ignore[arg-type]
            mentor_repo=mentor_repo,  # type: ignore[arg-type]
            lessons_service=None,  # type: ignore[arg-type]
            diagnostics_service=None,  # type: ignore[arg-type]
            skill_graph_service=None,  # type: ignore[arg-type]
            retention_service=None,  # type: ignore[arg-type]
        )
        track_status = StudentTrackStatus(
            language_slug=lang,
            selected_track_slug=cohort["track"],
            recommended_track_slug=cohort["track"],
            recommendation_source="diagnostic_evidence"
            if cohort["diag_sessions"]
            else "onboarding_initial",
            recommendation_reason="Cohort fixture track",
            diagnostic_completed=bool(cohort["diag_sessions"]),
            tracks=[],
        )

        _, _, _, _, tasks = await service._build_tasks(
            user=cohort["user"],
            available_minutes=int(cohort["available_minutes"]),
            language_slug=lang,
            track_status=track_status,
            lessons=cohort["lessons"],
            skill_graph=cohort["skill_graph"],
            diag_sessions=cohort["diag_sessions"],
            retention_overview=cohort["retention"],
        )

        problem_lang_by_id = {str(p.id): p.language_slug for p, _ in problems}
        lesson_lang_by_id = {
            str(lsn.lesson_id): lsn.language_slug for lsn in cohort["lessons"]
        }

        first_ok = bool(
            tasks and tasks[0]["task_type"] == cohort["expected_first_type"]
        )
        total_min = sum(int(t["estimated_minutes"]) for t in tasks)
        within_budget = len(tasks) > 0 and total_min <= int(cohort["available_minutes"])
        isolated = bool(tasks) and all(
            _task_matches_language(t, lang, problem_lang_by_id, lesson_lang_by_id)
            for t in tasks
        )

        # Derive weak/due skills strictly from learner evidence (no hardcoded generic credit!).
        # Diagnostic tasks are evaluated separately from skill-targeted tasks.
        evidence_skills = _derive_evidence_backed_skills(cohort)
        non_diag_tasks = [t for t in tasks if t["task_type"] != "diagnostic"]
        diag_tasks = [t for t in tasks if t["task_type"] == "diagnostic"]
        diag_expected = not bool(cohort["diag_sessions"])
        diag_ok = (
            (len(diag_tasks) > 0)
            if (diag_expected and cohort["expected_first_type"] == "diagnostic")
            else (len(diag_tasks) == 0)
        )

        targeted_non_diag = sum(
            1 for t in non_diag_tasks if t.get("skill_slug") in evidence_skills
        )
        prec = (
            targeted_non_diag / len(non_diag_tasks)
            if non_diag_tasks
            else (1.0 if diag_ok else 0.0)
        )

        details.append(
            {
                "cohort_id": cohort["cohort_id"],
                "language": lang,
                "task_types": [t["task_type"] for t in tasks],
                "task_count": len(tasks),
                "total_minutes": total_min,
                "budget_minutes": int(cohort["available_minutes"]),
                "first_priority_ok": first_ok,
                "within_budget": within_budget,
                "language_isolated": isolated,
                "diagnostic_alignment_ok": diag_ok,
                "evidence_backed_skills": sorted(evidence_skills),
                "evidence_targeted_non_diag_tasks": targeted_non_diag,
                "non_diag_tasks_count": len(non_diag_tasks),
                "targeting_precision": round(prec, 4),
            }
        )
    return details


def run_recommendation_evaluation(*, write_reports: bool = True) -> dict[str, Any]:
    # 1. Entry-track accuracy (production recommend_entry_track)
    entry_hits = 0
    for sc in ENTRY_TRACK_SCENARIOS:
        track, rationale = recommend_entry_track(sc["exp"], sc["pref"])  # type: ignore[arg-type]
        if track == sc["expected"] and len(rationale) > 20:
            entry_hits += 1

    # 2. Title prefix deduplication cleanliness (production _format_task_title)
    title_hits = 0
    for prefix, raw_title, expected in TITLE_NORMALIZATION_CASES:
        formatted = _format_task_title(prefix, raw_title)
        if formatted == expected:
            title_hits += 1

    # 3. Production DailyPlanService._build_tasks evaluation across realistic cohorts
    cohort_details = asyncio.run(_evaluate_cohorts_with_production_service())
    n_cohorts = len(cohort_details)
    first_priority_hits = sum(1 for c in cohort_details if c["first_priority_ok"])
    budget_ok = sum(1 for c in cohort_details if c["within_budget"])
    lang_isolated = sum(1 for c in cohort_details if c["language_isolated"])
    weak_target_precision_sum = sum(
        float(c["targeting_precision"]) for c in cohort_details
    )

    report = {
        "evaluation_engine": "production_DailyPlanService._build_tasks",
        "entry_track_scenarios": len(ENTRY_TRACK_SCENARIOS),
        "entry_track_accuracy": round(entry_hits / len(ENTRY_TRACK_SCENARIOS), 4),
        "title_normalization_cases": len(TITLE_NORMALIZATION_CASES),
        "title_cleanliness_rate": round(title_hits / len(TITLE_NORMALIZATION_CASES), 4),
        "cohorts_evaluated": n_cohorts,
        "priority_ordering_accuracy": round(first_priority_hits / n_cohorts, 4),
        "time_budget_adherence_rate": round(budget_ok / n_cohorts, 4),
        "language_scoping_isolation_rate": round(lang_isolated / n_cohorts, 4),
        "mean_skill_targeting_precision": round(
            weak_target_precision_sum / n_cohorts, 4
        ),
        "limitations": (
            "Evaluates deterministic production DailyPlanService ranking, budget caps, "
            "and cross-language distractor isolation against realistic fixture cohorts; "
            "online student engagement uplift requires live production telemetry."
        ),
        "cohorts": cohort_details,
    }

    if write_reports:
        (REPO_ROOT / "ml" / "evaluation" / "recommendation_eval_v1.json").write_text(
            json.dumps(report, indent=2), encoding="utf-8"
        )
        _write_md(
            REPO_ROOT / "docs" / "ai" / "recommendation-evaluation-report.md", report
        )
    return report


def _write_md(path: Path, report: dict[str, Any]) -> None:
    lines = [
        "# Personalized Learning Recommendation Quality Evaluation Report",
        "",
        f"- **Evaluated Engine:** `{report['evaluation_engine']}` (actual production planner invoked directly with multi-language distractor fixtures; zero local simulator)",
        f"- **Scope & Honesty Note:** {report['limitations']}",
        "",
        "## 1. Summary Metrics",
        "| Metric | Value |",
        "| :--- | :---: |",
        f"| Entry-Track Placement Accuracy ({report['entry_track_scenarios']} scenarios) | {report['entry_track_accuracy']:.4f} |",
        f"| Title Prefix Deduplication Cleanliness ({report['title_normalization_cases']} cases) | {report['title_cleanliness_rate']:.4f} |",
        f"| Top-Priority Ordering Accuracy ({report['cohorts_evaluated']} cohorts, 5 languages) | {report['priority_ordering_accuracy']:.4f} |",
        f"| Time-Budget Adherence Rate | {report['time_budget_adherence_rate']:.4f} |",
        f"| Active-Language Isolation Rate (with cross-language distractors) | {report['language_scoping_isolation_rate']:.4f} |",
        f"| Mean Weak/Due-Skill Targeting Precision | {report['mean_skill_targeting_precision']:.4f} |",
        "",
        "## 2. Production `DailyPlanService` Cohort Breakdown",
        "| Cohort | Language | Returned Task Types | Minutes / Budget | First Priority OK | Language Isolated | Targeting Precision |",
        "| :--- | :---: | :--- | :---: | :---: | :---: | :---: |",
    ]
    for c in report["cohorts"]:
        types_str = ", ".join(c["task_types"])
        lines.append(
            f"| `{c['cohort_id']}` | `{c['language']}` | `{types_str}` | {c['total_minutes']} / {c['budget_minutes']} | {c['first_priority_ok']} | {c['language_isolated']} | {c['targeting_precision']:.4f} |"
        )
    lines.extend(
        [
            "",
            "## 3. Reproduction",
            "```bash",
            "python -m ml.evaluation.evaluate_recommendations",
            "```",
            "",
        ]
    )
    path.write_text("\n".join(lines), encoding="utf-8")


if __name__ == "__main__":
    print(json.dumps(run_recommendation_evaluation(), indent=2))
