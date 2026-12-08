"""Explainable prerequisite-based Adaptive Recommendations & Learning Dashboard service.

Connects real evidence across Phases 2-5:
- Onboarding preferences
- Diagnostic assessment results (8 domains)
- Beginner lesson completion & Judge0 guided exercises
- Phase 3 coding/debugging submissions
- Phase 4 AI Mentor hint usage & Transfer Verification outcomes

Uses deterministic, auditable prerequisite rules — never fabricates AI personalization claims.
"""

from __future__ import annotations

from typing import TYPE_CHECKING, Any
from uuid import UUID

from app.models.mentor import VerificationLink
from app.models.problems import Problem, ProblemVersion
from app.repositories.identity import UserRecord
from app.repositories.learning import LearningRepository
from app.repositories.mentor import MentorRepository
from app.repositories.problems import ProblemRepository
from app.schemas.learning import (
    DiagnosticSessionView,
    LearningDashboardView,
    LessonSummaryView,
    RecommendationItemView,
    SkillGraphView,
    StudentTrackStatus,
)
from app.services.learning.diagnostics_service import DiagnosticAssessmentService
from app.services.learning.lessons_service import (
    LessonsAndTracksService,
    resolve_user_language,
)
from app.services.learning.skill_graph import STATE_RANK, SkillGraphService

if TYPE_CHECKING:
    from app.services.learning.journey_engine import LearningJourneyService


class AdaptiveRecommendationService:
    """Generates explainable prerequisite-based next lessons, diagnostics, and practice items."""

    def __init__(
        self,
        *,
        learning_repo: LearningRepository,
        problem_repo: ProblemRepository,
        mentor_repo: MentorRepository,
        lessons_service: LessonsAndTracksService,
        diagnostics_service: DiagnosticAssessmentService,
        skill_graph_service: SkillGraphService,
        journey_service: LearningJourneyService | None = None,
    ) -> None:
        self._learning_repo = learning_repo
        self._problem_repo = problem_repo
        self._mentor_repo = mentor_repo
        self._lessons = lessons_service
        self._diagnostics = diagnostics_service
        self._skill_graph = skill_graph_service
        self._journey = journey_service

    async def compute_recommendations(
        self,
        user: UserRecord,
        *,
        language_slug: str | None = None,
        track_status: StudentTrackStatus | None = None,
        lessons: list[LessonSummaryView] | None = None,
        skill_graph: SkillGraphView | None = None,
        diag_sessions: list[DiagnosticSessionView] | None = None,
        preloaded_candidates: tuple[
            list[tuple[Problem, ProblemVersion]],
            set[UUID],
            dict[UUID, tuple[VerificationLink, Problem, ProblemVersion]],
            set[str],
        ]
        | None = None,
    ) -> list[RecommendationItemView]:
        lang = resolve_user_language(user, language_slug)
        if track_status is None:
            track_status = await self._lessons.get_track_status(user, language_slug=lang)
        if lessons is None:
            lessons = await self._lessons.list_lessons(user=user, language_slug=lang)
        if skill_graph is None:
            skill_graph = await self._skill_graph.get_student_skill_graph(
                user.id, language_slug=lang
            )
        if diag_sessions is None:
            diag_sessions = await self._diagnostics.list_my_sessions(user=user, language_slug=lang)
        completed_diags = [s for s in diag_sessions if s.status == "completed"]
        latest_diag = completed_diags[0] if completed_diags else None

        skill_state_map = {n.slug: n.state for n in skill_graph.nodes}
        recommendations: list[RecommendationItemView] = []
        priority = 1

        # 1. If student has NOT completed an 8-domain diagnostic yet, recommend it cleanly
        if latest_diag is None:
            recommendations.append(
                RecommendationItemView(
                    recommendation_type="diagnostic_assessment",
                    target_id="diagnostic-8-domain",
                    target_slug="diagnostic-assessment",
                    title="8-Domain Adaptive Diagnostic Assessment",
                    priority=priority,
                    reason_en=(
                        "No diagnostic evidence recorded yet. Complete the adaptive 8-domain check "
                        "so your starting track is grounded in observed evidence rather than self-report."
                    ),
                    reason_bn=(
                        "এখনো কোনো ডায়াগনস্টিক প্রমাণ নেই। নিজের অনুমান নয়, বরং আসল দক্ষতা যাচাই করে "
                        "সঠিক ট্র্যাক নির্ধারণ করতে ৮-ডোমেইন ডায়াগনস্টিক টেস্ট দাও।"
                    ),
                    evidence_factors=[
                        "onboarding_only_no_diagnostic",
                        f"current_track:{track_status.selected_track_slug}",
                    ],
                    href="/student/diagnostic",
                )
            )
            priority += 1

        # 2. Identify highest-priority incomplete lesson whose prerequisites are satisfied,
        #    prioritizing domains with diagnostic gaps first!
        gap_skills: set[str] = set()
        if latest_diag is not None:
            domain_to_skill = {
                "variables": "variables",
                "syntax_runtime_debugging": "debugging_basics",
                "conditions": "conditions",
                "loop_boundaries": "loops",
                "arrays_lists": "lists",
                "indexing": "indexing",
                "functions": "functions",
                "mixed_logic": "mixed_problem_solving",
            }
            for ev in latest_diag.domain_evidence:
                if ev.evidence_status in ("gap_detected", "guided_needed"):
                    gap_skills.add(domain_to_skill.get(ev.domain_slug, ev.domain_slug))

        incomplete_lessons = [lsn for lsn in lessons if lsn.progress_status != "completed"]
        ready_gap_lessons = [
            lsn
            for lsn in incomplete_lessons
            if lsn.prerequisites_met and lsn.skill_slug in gap_skills
        ]
        ready_track_lessons = [
            lsn
            for lsn in incomplete_lessons
            if lsn.prerequisites_met
            and track_status.selected_track_slug in lsn.track_slugs
            and lsn not in ready_gap_lessons
        ]
        ready_fallback_lessons = [
            lsn
            for lsn in incomplete_lessons
            if lsn.prerequisites_met
            and lsn not in ready_gap_lessons
            and lsn not in ready_track_lessons
        ]

        ordered_next_lessons = (ready_gap_lessons + ready_track_lessons + ready_fallback_lessons)[
            :2
        ]

        for lsn in ordered_next_lessons:
            is_gap = lsn.skill_slug in gap_skills
            cur_state = skill_state_map.get(lsn.skill_slug, "unobserved")
            reason_en = (
                f"Diagnostic detected a gap in '{lsn.skill_slug.replace('_', ' ')}' "
                f"(current skill state: {cur_state}). All prerequisites are satisfied."
                if is_gap
                else f"Next prerequisite-ready lesson in your {track_status.selected_track_slug.replace('_', ' ')} "
                f"track (current skill state: {cur_state})."
            )
            reason_bn = (
                f"ডায়াগনস্টিকে '{lsn.title_bn}' বিষয়ে ঘাটতি পাওয়া গেছে এবং পূর্বশর্ত সম্পন্ন হয়েছে।"
                if is_gap
                else f"তোমার নির্বাচিত ট্র্যাকের পরবর্তী পূর্বশর্ত-সম্পন্ন লেসন: {lsn.title_bn}।"
            )
            recommendations.append(
                RecommendationItemView(
                    recommendation_type="lesson",
                    target_id=str(lsn.lesson_id),
                    target_slug=lsn.slug,
                    title=lsn.title_en,
                    priority=priority,
                    reason_en=reason_en,
                    reason_bn=reason_bn,
                    evidence_factors=[
                        f"skill_state:{lsn.skill_slug}={cur_state}",
                        "prerequisites_satisfied",
                        "diagnostic_gap" if is_gap else f"track:{track_status.selected_track_slug}",
                    ],
                    href=f"/student/lessons/{lsn.slug}",
                )
            )
            priority += 1

        # 3. Connect Phase 3 & Phase 4 Debugging + Transfer Verification problems for this language
        unverified_transfer_source_ids: set[str] | None = None
        if preloaded_candidates is not None:
            (
                candidate_problems,
                accepted_ids,
                links_by_source,
                unverified_transfer_source_ids,
            ) = preloaded_candidates
        else:
            problems, _ = await self._problem_repo.list_published_problems(
                language=lang, limit=20, offset=0
            )
            if not problems:
                problems, _ = await self._problem_repo.list_published_problems(limit=20, offset=0)
            candidate_problems = [
                (prob, ver) for prob, ver in problems if not prob.slug.startswith("transfer-")
            ]
            candidate_ids = [prob.id for prob, _ in candidate_problems]
            accepted_ids = await self._mentor_repo.list_accepted_submit_problem_ids(
                student_id=user.id, problem_ids=candidate_ids
            )
            links_by_source = await self._mentor_repo.list_active_verification_links_by_source(
                candidate_ids
            )
        # Preload latest verification attempts in 1 batched query instead of N per-problem queries
        attempts_by_link: dict[UUID, Any] | None = None
        if unverified_transfer_source_ids is None:
            needed_link_ids = [
                links_by_source[prob.id][0].id
                for prob, _ in candidate_problems
                if prob.id in accepted_ids and prob.id in links_by_source
            ]
            batch_attempts = getattr(
                self._mentor_repo, "list_latest_verification_attempts_by_links", None
            )
            if needed_link_ids and callable(batch_attempts):
                attempts_by_link = await batch_attempts(
                    student_id=user.id, verification_link_ids=needed_link_ids
                )
        for prob, ver in candidate_problems:
            if len(recommendations) >= 4:
                break
            is_accepted = prob.id in accepted_ids
            link_tuple = links_by_source.get(prob.id)

            if is_accepted and link_tuple is not None:
                link, _, transfer_ver = link_tuple
                if unverified_transfer_source_ids is not None:
                    needs_transfer = str(prob.id) in unverified_transfer_source_ids
                else:
                    latest_att = (
                        attempts_by_link.get(link.id)
                        if attempts_by_link is not None
                        else await self._mentor_repo.get_latest_verification_attempt(
                            student_id=user.id, verification_link_id=link.id
                        )
                    )
                    needs_transfer = (
                        latest_att is None or latest_att.outcome != "verified_independent"
                    )
                if needs_transfer:
                    recommendations.append(
                        RecommendationItemView(
                            recommendation_type="transfer_challenge",
                            target_id=str(prob.id),
                            target_slug=prob.slug,
                            title=transfer_ver.title,
                            priority=priority,
                            reason_en=(
                                f"You fixed '{ver.title}' on Judge0! Complete its unlocked zero-hint "
                                "transfer challenge to advance your Skill Graph to Transferred."
                            ),
                            reason_bn=(
                                f"তুমি '{ver.title}' Judge0-তে সমাধান করেছ! Skill Graph-এ Transferred "
                                "অর্জনের জন্য হিন্ট ছাড়া নতুন ট্রান্সফার চ্যালেঞ্জটি সমাধান করো।"
                            ),
                            evidence_factors=[
                                f"accepted_source:{prob.slug}",
                                "transfer_unlocked_unverified",
                            ],
                            href=f"/student/problems/{prob.id}",
                        )
                    )
                    priority += 1
                    continue

            # Recommend debugging problem if loops/variables are at least introduced or track >= basic
            if not is_accepted and ver.mode == "debugging":
                loops_rank = STATE_RANK.get(skill_state_map.get("loops", "unobserved"), 0)
                if loops_rank >= 1 or track_status.selected_track_slug != "absolute_beginner":
                    recommendations.append(
                        RecommendationItemView(
                            recommendation_type="problem",
                            target_id=str(prob.id),
                            target_slug=prob.slug,
                            title=ver.title,
                            priority=priority,
                            reason_en=(
                                f"Practice real Judge0 debugging with ML diagnosis & Socratic Mentor "
                                f"on '{ver.title}' to build independent debugging evidence."
                            ),
                            reason_bn=(
                                f"আসল Judge0, ML ডায়াগনোসিস এবং Socratic AI Mentor-এর সাহায্যে '{ver.title}' "
                                "ডিবাগ করে স্বাধীন দক্ষতার প্রমাণ তৈরি করো।"
                            ),
                            evidence_factors=[
                                "unsolved_debugging_problem",
                                f"track:{track_status.selected_track_slug}",
                            ],
                            href=f"/student/problems/{prob.id}",
                        )
                    )
                    priority += 1

        await self._learning_repo.replace_student_recommendations(
            student_id=user.id,
            language_slug=lang,
            items=[
                {
                    "recommendation_type": r.recommendation_type,
                    "target_id": r.target_id,
                    "target_slug": r.target_slug,
                    "title": r.title,
                    "priority": r.priority,
                    "reason_en": r.reason_en,
                    "reason_bn": r.reason_bn,
                    "evidence_factors": r.evidence_factors,
                }
                for r in recommendations
            ],
        )
        return recommendations

    async def get_dashboard(
        self, user: UserRecord, *, language_slug: str | None = None
    ) -> LearningDashboardView:
        from app.services.learning.journey_engine import (
            PracticeProblemCandidate,
            TransferCandidate,
        )

        lang = resolve_user_language(user, language_slug)
        diag_sessions = await self._diagnostics.list_my_sessions(user=user, language_slug=lang)
        completed_diags = [s for s in diag_sessions if s.status == "completed"]
        track_status = await self._lessons.get_track_status(
            user,
            language_slug=lang,
            completed_diag_override=len(completed_diags) > 0,
        )
        lessons = await self._lessons.list_lessons(user=user, language_slug=lang)
        skill_graph = await self._skill_graph.get_student_skill_graph(user.id, language_slug=lang)

        problems, _ = await self._problem_repo.list_published_problems(
            language=lang, limit=20, offset=0
        )
        if not problems:
            problems, _ = await self._problem_repo.list_published_problems(limit=20, offset=0)
        candidate_problems = [
            (prob, ver) for prob, ver in problems if not prob.slug.startswith("transfer-")
        ]
        candidate_ids = [prob.id for prob, _ in candidate_problems]
        accepted_ids = await self._mentor_repo.list_accepted_submit_problem_ids(
            student_id=user.id, problem_ids=candidate_ids
        )
        links_by_source = await self._mentor_repo.list_active_verification_links_by_source(
            candidate_ids
        )
        needed_link_ids = [
            links_by_source[prob.id][0].id
            for prob, _ in candidate_problems
            if prob.id in accepted_ids and prob.id in links_by_source
        ]
        batch_attempts = getattr(
            self._mentor_repo, "list_latest_verification_attempts_by_links", None
        )
        attempts_by_link = (
            await batch_attempts(student_id=user.id, verification_link_ids=needed_link_ids)
            if needed_link_ids and callable(batch_attempts)
            else None
        )

        unlocked_transfers: list[TransferCandidate] = []
        unsolved_problems: list[PracticeProblemCandidate] = []
        for prob, ver in candidate_problems:
            if prob.id in accepted_ids:
                link_tuple = links_by_source.get(prob.id)
                if link_tuple is not None:
                    link, _, transfer_ver = link_tuple
                    latest_att = (
                        attempts_by_link.get(link.id)
                        if attempts_by_link is not None
                        else await self._mentor_repo.get_latest_verification_attempt(
                            student_id=user.id, verification_link_id=link.id
                        )
                    )
                    if latest_att is None or latest_att.outcome != "verified_independent":
                        unlocked_transfers.append(
                            TransferCandidate(
                                source_problem_id=str(prob.id),
                                source_problem_slug=prob.slug,
                                source_problem_title=ver.title,
                                transfer_problem_title=transfer_ver.title,
                                skill_focus=link.skill_focus,
                            )
                        )
            else:
                unsolved_problems.append(
                    PracticeProblemCandidate(
                        problem_id=str(prob.id),
                        slug=prob.slug,
                        title=ver.title,
                        mode=ver.mode,
                        difficulty=ver.difficulty,
                    )
                )
        unsolved_problems.sort(key=lambda p: (0 if p.mode == "debugging" else 1, p.difficulty))

        recommendations = await self.compute_recommendations(
            user,
            language_slug=lang,
            track_status=track_status,
            lessons=lessons,
            skill_graph=skill_graph,
            diag_sessions=diag_sessions,
            preloaded_candidates=(
                candidate_problems,
                accepted_ids,
                links_by_source,
                {t.source_problem_id for t in unlocked_transfers},
            ),
        )
        journey = (
            await self._journey.evaluate(
                user,
                language_slug=lang,
                track_status=track_status,
                lessons=lessons,
                skill_graph=skill_graph,
                diag_sessions=diag_sessions,
                preloaded_transfers_and_problems=(unlocked_transfers, unsolved_problems),
            )
            if self._journey is not None
            else None
        )

        return LearningDashboardView(
            language_slug=lang,
            track_status=track_status,
            lessons_completed=sum(1 for lsn in lessons if lsn.progress_status == "completed"),
            lessons_total=len(lessons),
            diagnostic_sessions_completed=len(completed_diags),
            latest_diagnostic=completed_diags[0] if completed_diags else None,
            skill_graph=skill_graph,
            recommendations=recommendations,
            journey=journey,
        )
