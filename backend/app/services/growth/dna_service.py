"""Deterministic, evidence-based Learning DNA profile service.

Computes 6 core programming competency dimensions strictly from real persisted evidence:
1. Tracing   (diagnostic trace checks, output predictions, lesson concept reading)
2. Coding    (Judge0 submissions, lesson Judge0 guided exercises, diagnostic code checks)
3. Debugging (debugging-mode Judge0 fixes, ML error diagnoses, iterative code revisions)
4. Testing   (public run checks before submit, total Judge0 test cases passed, edge-case passes)
5. Transfer  (Phase 4 unseen zero-hint transfer verifications & Skill Graph transferred states)
6. Retention (spaced later Judge0 retention checks >= 24h & Skill Graph retained states)

Never fabricates numeric mastery percentages or IQ/ability marks.
"""

from __future__ import annotations

from app.repositories.growth import GrowthRepository
from app.repositories.identity import UserRecord
from app.schemas.growth import (
    DnaEvidenceBand,
    LearningDnaDimensionView,
    LearningDnaProfileView,
    LearningDnaSnapshotSummaryView,
)
from app.schemas.learning import SkillGraphView, StudentTrackStatus
from app.services.learning.lessons_service import (
    LessonsAndTracksService,
    resolve_user_language,
)
from app.services.learning.skill_graph import SkillGraphService

_LANGUAGE_LABELS_EN: dict[str, str] = {
    "python": "Python",
    "javascript": "JavaScript",
    "c": "C",
    "cpp": "C++",
    "java": "Java",
}
_LANGUAGE_LABELS_BN: dict[str, str] = {
    "python": "পাইথন",
    "javascript": "জাভাস্ক্রিপ্ট",
    "c": "সি (C)",
    "cpp": "সি++ (C++)",
    "java": "জাভা",
}


def classify_evidence_band(
    *, evidence_count: int, verified_count: int, developing_count: int
) -> DnaEvidenceBand:
    """Pure deterministic band classifier — never over-claims mastery from zero evidence."""
    if evidence_count <= 0:
        return "unobserved"
    if verified_count >= 1:
        return "verified"
    if developing_count >= 1 or evidence_count >= 3:
        return "developing"
    return "emerging"


class LearningDnaService:
    """Computes and persists evidence-backed Learning DNA profiles."""

    def __init__(
        self,
        *,
        growth_repo: GrowthRepository,
        lessons_service: LessonsAndTracksService,
        skill_graph_service: SkillGraphService,
    ) -> None:
        self._growth_repo = growth_repo
        self._lessons = lessons_service
        self._skill_graph = skill_graph_service

    async def compute_and_persist_profile(
        self,
        user: UserRecord,
        *,
        language_slug: str | None = None,
        track_status: StudentTrackStatus | None = None,
        skill_graph: SkillGraphView | None = None,
    ) -> LearningDnaProfileView:
        lang = resolve_user_language(user, language_slug)
        if track_status is None:
            track_status = await self._lessons.get_track_status(user, language_slug=lang)
        if skill_graph is None:
            skill_graph = await self._skill_graph.get_student_skill_graph(
                user.id, language_slug=lang
            )

        agg_loader = getattr(self._growth_repo, "get_learning_dna_aggregates", None)
        if callable(agg_loader):
            agg = await agg_loader(student_id=user.id, language_slug=lang)
            submissions_total = agg.submissions_total
            accepted_submits_count = agg.accepted_submits
            debug_subs_count = agg.debug_submissions
            debug_accepted_count = agg.debug_accepted
            public_runs_count = agg.public_runs
            hidden_submits_count = agg.hidden_submits
            full_hidden_passes = agg.full_hidden_passes
            total_tests_passed = agg.total_tests_passed
            total_tests_run = agg.total_tests_run
            predictions_written = agg.rev_predictions_written + agg.sub_predictions_written
            explanations_written = agg.rev_explanations_written + agg.sub_explanations_written
            revisions_total = agg.revisions_total
            diagnoses_total = agg.diagnoses_total
            hints_total = agg.hints_total
            diag_responses_total = agg.diag_responses_total
            trace_diag_total = agg.trace_diag_total
            trace_diag_correct = agg.trace_diag_correct
            diag_code_passed = agg.diag_code_passed
            lessons_with_progress = agg.lessons_with_progress
            lessons_read = agg.lessons_read
            lessons_passed = agg.lessons_passed
            verifications_total = agg.verifications_total
            verified_transfers_count = agg.verified_transfers
            zero_hint_transfers_count = agg.zero_hint_transfers
            retention_schedules_total = agg.retention_schedules_total
            retention_attempts_total = agg.retention_attempts_total
            verified_retentions_count = agg.verified_retentions
            early_retentions_count = agg.early_retentions
        else:
            submissions = await self._growth_repo.list_student_submissions_all(
                student_id=user.id, language_slug=lang
            )
            revisions = await self._growth_repo.list_student_revisions(
                student_id=user.id, language_slug=lang
            )
            diagnoses = await self._growth_repo.list_student_diagnoses(student_id=user.id)
            hints = await self._growth_repo.list_student_hint_events(student_id=user.id)
            diag_responses = await self._growth_repo.list_student_diagnostic_responses(
                student_id=user.id, language_slug=lang
            )
            lesson_rows = await self._growth_repo.list_student_lesson_progress_with_meta(
                student_id=user.id, language_slug=lang
            )
            verifications = await self._growth_repo.list_student_verification_attempts_all(
                student_id=user.id
            )
            retention_schedules = await self._growth_repo.list_retention_schedules(
                user.id, language_slug=lang
            )
            retention_attempts = await self._growth_repo.list_retention_attempts(
                student_id=user.id, language_slug=lang
            )

            trace_diag = [r for r in diag_responses if r.question_type in ("trace", "mcq")]
            trace_diag_total = len(trace_diag)
            trace_diag_correct = sum(1 for r in trace_diag if r.is_correct)
            standalone_revisions = [
                rev
                for rev, _ in revisions
                if str(getattr(rev, "revision_type", "autosave")) not in ("run", "submit")
            ]
            predictions_written = sum(
                1 for rev in standalone_revisions if (rev.prediction_text or "").strip()
            ) + sum(1 for sub, _, _ in submissions if (sub.prediction_text or "").strip())
            lessons_read = sum(1 for prog, _, _ in lesson_rows if prog.reading_completed)
            submissions_total = len(submissions)
            accepted_submits_count = sum(
                1
                for sub, _, _ in submissions
                if sub.submission_kind == "submit" and sub.verdict == "accepted"
            )
            lessons_passed = sum(1 for prog, _, _ in lesson_rows if prog.exercise_passed)
            diag_code_passed = sum(
                1 for r in diag_responses if r.question_type == "code_execution" and r.is_correct
            )
            debug_subs = [
                (sub, prob, ver) for sub, prob, ver in submissions if ver.mode == "debugging"
            ]
            debug_subs_count = len(debug_subs)
            debug_accepted_count = sum(
                1
                for sub, _, _ in debug_subs
                if sub.submission_kind == "submit" and sub.verdict == "accepted"
            )
            explanations_written = sum(
                1 for rev in standalone_revisions if (rev.explanation_text or "").strip()
            ) + sum(1 for sub, _, _ in submissions if (sub.explanation_text or "").strip())
            revisions_total = len(revisions)
            diagnoses_total = len(diagnoses)
            hints_total = len(hints)
            public_runs_count = sum(1 for sub, _, _ in submissions if sub.submission_kind == "run")
            hidden_submits = [sub for sub, _, _ in submissions if sub.submission_kind == "submit"]
            hidden_submits_count = len(hidden_submits)
            total_tests_passed = sum(sub.passed_tests for sub, _, _ in submissions)
            total_tests_run = sum(sub.total_tests for sub, _, _ in submissions)
            full_hidden_passes = sum(
                1 for sub in hidden_submits if sub.verdict == "accepted" and sub.total_tests > 0
            )
            verified_transfers = [v for v in verifications if v.outcome == "verified_independent"]
            verified_transfers_count = len(verified_transfers)
            zero_hint_transfers_count = sum(1 for v in verified_transfers if v.hints_used == 0)
            verifications_total = len(verifications)
            verified_retentions_count = sum(
                1 for a in retention_attempts if a.outcome == "retained_verified"
            )
            early_retentions_count = sum(
                1 for a in retention_attempts if a.outcome == "passed_too_early"
            )
            retention_schedules_total = len(retention_schedules)
            retention_attempts_total = len(retention_attempts)
            diag_responses_total = len(diag_responses)
            lessons_with_progress = len(lesson_rows)

        # Skill Graph state counts (authoritative)
        skill_state_summary: dict[str, int] = {
            "unobserved": 0,
            "introduced": 0,
            "guided": 0,
            "independent": 0,
            "transferred": 0,
            "retained": 0,
        }
        for node in skill_graph.nodes:
            skill_state_summary[node.state] = skill_state_summary.get(node.state, 0) + 1

        # 1. TRACING dimension
        tracing_ev = trace_diag_total + predictions_written + lessons_read
        tracing_band = classify_evidence_band(
            evidence_count=tracing_ev,
            verified_count=1 if (trace_diag_correct >= 4 and predictions_written >= 1) else 0,
            developing_count=1 if (trace_diag_correct >= 2 or predictions_written >= 1) else 0,
        )

        # 2. CODING dimension
        coding_ev = submissions_total + lessons_passed + diag_code_passed
        coding_band = classify_evidence_band(
            evidence_count=coding_ev,
            verified_count=accepted_submits_count + diag_code_passed,
            developing_count=lessons_passed,
        )

        # 3. DEBUGGING dimension
        debug_ev = debug_subs_count + diagnoses_total + revisions_total
        debug_band = classify_evidence_band(
            evidence_count=debug_ev,
            verified_count=debug_accepted_count,
            developing_count=diagnoses_total + (1 if explanations_written > 0 else 0),
        )

        # 4. TESTING dimension
        testing_ev = public_runs_count + hidden_submits_count
        testing_band = classify_evidence_band(
            evidence_count=testing_ev,
            verified_count=1 if (public_runs_count >= 1 and full_hidden_passes >= 1) else 0,
            developing_count=public_runs_count,
        )

        # 5. TRANSFER dimension
        transferred_nodes = skill_state_summary["transferred"] + skill_state_summary["retained"]
        transfer_ev = verifications_total + transferred_nodes
        transfer_band = classify_evidence_band(
            evidence_count=transfer_ev,
            verified_count=zero_hint_transfers_count + transferred_nodes,
            developing_count=verifications_total,
        )

        # 6. RETENTION dimension
        retained_nodes = skill_state_summary["retained"]
        retention_ev = retention_attempts_total + retention_schedules_total
        retention_band = classify_evidence_band(
            evidence_count=retention_ev,
            verified_count=verified_retentions_count + retained_nodes,
            developing_count=early_retentions_count,
        )

        dimensions: list[LearningDnaDimensionView] = [
            LearningDnaDimensionView(
                dimension="tracing",
                label_en="Code Tracing & Prediction",
                label_bn="কোড ট্রেসিং ও পূর্বাভাস",
                evidence_band=tracing_band,
                evidence_count=tracing_ev,
                factual_metrics={
                    "diagnostic_trace_correct": trace_diag_correct,
                    "diagnostic_trace_total": trace_diag_total,
                    "predictions_written": predictions_written,
                    "lessons_read": lessons_read,
                },
                summary_en=(
                    f"{trace_diag_correct}/{trace_diag_total} diagnostic concept/trace items correct, "
                    f"{predictions_written} output predictions recorded, {lessons_read} lessons read."
                ),
                summary_bn=(
                    f"ডায়াগনস্টিক ট্রেস/ধারণা {trace_diag_correct}/{trace_diag_total} সঠিক, "
                    f"{predictions_written}টি আউটপুট পূর্বাভাস এবং {lessons_read}টি লেসন পড়া হয়েছে।"
                ),
                uncertainty_note=(
                    "No tracing evidence yet — complete a diagnostic or write an output prediction before running code."
                    if tracing_ev == 0
                    else "Grounded in recorded trace responses and pre-run output predictions."
                ),
            ),
            LearningDnaDimensionView(
                dimension="coding",
                label_en=f"{_LANGUAGE_LABELS_EN.get(lang, lang.title())} Implementation",
                label_bn=f"{_LANGUAGE_LABELS_BN.get(lang, lang.title())} কোড রচনা",
                evidence_band=coding_band,
                evidence_count=coding_ev,
                factual_metrics={
                    "judge0_submissions_total": submissions_total,
                    "judge0_accepted_submits": accepted_submits_count,
                    "guided_lesson_exercises_passed": lessons_passed,
                    "diagnostic_code_checks_passed": diag_code_passed,
                },
                summary_en=(
                    f"{accepted_submits_count} Judge0 accepted submits, {lessons_passed} guided lesson "
                    f"exercises passed, {diag_code_passed} diagnostic Judge0 checks passed."
                ),
                summary_bn=(
                    f"Judge0-তে {accepted_submits_count}টি সম্পূর্ণ সাবমিট পাস, {lessons_passed}টি গাইডেড "
                    f"লেসন অনুশীলন এবং {diag_code_passed}টি ডায়াগনস্টিক কোড চেক সফল হয়েছে।"
                ),
                uncertainty_note=(
                    "No Judge0 coding runs recorded yet."
                    if coding_ev == 0
                    else "Based strictly on executed Judge0 results across lessons, diagnostics, and problems."
                ),
            ),
            LearningDnaDimensionView(
                dimension="debugging",
                label_en="Systematic Debugging",
                label_bn="পদ্ধতিগত ডিবাগিং",
                evidence_band=debug_band,
                evidence_count=debug_ev,
                factual_metrics={
                    "debugging_fixes_accepted": debug_accepted_count,
                    "ml_diagnoses_reviewed": diagnoses_total,
                    "code_revisions_saved": revisions_total,
                    "mentor_hints_used": hints_total,
                },
                summary_en=(
                    f"{debug_accepted_count} debugging problems fixed on Judge0, {diagnoses_total} ML error "
                    f"diagnoses inspected, {revisions_total} revisions saved, {hints_total} AI hints used."
                ),
                summary_bn=(
                    f"Judge0-তে {debug_accepted_count}টি ডিবাগিং সমস্যা ঠিক করা হয়েছে, {diagnoses_total}টি ML "
                    f"ত্রুটি বিশ্লেষণ, {revisions_total}টি রিভিশন এবং {hints_total}টি AI হিন্ট ব্যবহৃত হয়েছে।"
                ),
                uncertainty_note=(
                    "Open a Debugging problem in the Problem Bank to generate real debugging evidence."
                    if debug_ev == 0
                    else "Reflects real Judge0 debugging iterations, ML error diagnoses, and hint reliance."
                ),
            ),
            LearningDnaDimensionView(
                dimension="testing",
                label_en="Verification & Edge-Case Testing",
                label_bn="টেস্টিং ও এজ-কেস যাচাই",
                evidence_band=testing_band,
                evidence_count=testing_ev,
                factual_metrics={
                    "public_run_checks": public_runs_count,
                    "full_hidden_submits": hidden_submits_count,
                    "tests_passed_total": total_tests_passed,
                    "tests_executed_total": total_tests_run,
                },
                summary_en=(
                    f"{public_runs_count} public Run checks and {hidden_submits_count} hidden-suite Submits "
                    f"({total_tests_passed}/{total_tests_run} total Judge0 test cases passed)."
                ),
                summary_bn=(
                    f"{public_runs_count}টি পাবলিক Run এবং {hidden_submits_count}টি হিডেন-টেস্ট Submit "
                    f"(মোট {total_tests_passed}/{total_tests_run}টি Judge0 টেস্ট পাস)।"
                ),
                uncertainty_note=(
                    "No public or hidden test suite runs recorded yet."
                    if testing_ev == 0
                    else "Derived from actual Judge0 public Run and full hidden-test Submit ratios."
                ),
            ),
            LearningDnaDimensionView(
                dimension="transfer",
                label_en="Independent Transfer",
                label_bn="স্বাধীন প্রয়োগ (ট্রান্সফার)",
                evidence_band=transfer_band,
                evidence_count=transfer_ev,
                factual_metrics={
                    "verified_independent_transfers": verified_transfers_count,
                    "zero_hint_transfers": zero_hint_transfers_count,
                    "transfer_attempts_total": verifications_total,
                    "skill_nodes_transferred": transferred_nodes,
                },
                summary_en=(
                    f"{verified_transfers_count} unseen Transfer Challenges verified independently on Judge0 "
                    f"({zero_hint_transfers_count} with 0 AI hints); {transferred_nodes} Skill Graph nodes transferred."
                ),
                summary_bn=(
                    f"{verified_transfers_count}টি নতুন ট্রান্সফার চ্যালেঞ্জ স্বাধীনভাবে পাস "
                    f"({zero_hint_transfers_count}টি শূন্য হিন্টে); Skill Graph-এ {transferred_nodes}টি দক্ষতা Transferred।"
                ),
                uncertainty_note=(
                    "Transfer is never inferred from guided solves — pass an unlocked Phase 4 Transfer Challenge with 0 hints."
                    if verified_transfers_count == 0
                    else "Proven by zero-hint unseen Judge0 transfer verification."
                ),
            ),
            LearningDnaDimensionView(
                dimension="retention",
                label_en="Long-Term Retention",
                label_bn="দীর্ঘমেয়াদী দক্ষতা সংরক্ষণ",
                evidence_band=retention_band,
                evidence_count=retention_ev,
                factual_metrics={
                    "retained_verifications_passed": verified_retentions_count,
                    "early_practice_passes": early_retentions_count,
                    "scheduled_checks_total": retention_schedules_total,
                    "skill_nodes_retained": retained_nodes,
                },
                summary_en=(
                    f"{verified_retentions_count} spaced (>=24h) retention checks passed on Judge0, "
                    f"{retention_schedules_total} retention checks tracked, {retained_nodes} Skill Graph nodes retained."
                ),
                summary_bn=(
                    f"২৪ ঘণ্টা পর {verified_retentions_count}টি রিটেনশন যাচাই পাস হয়েছে, "
                    f"{retention_schedules_total}টি রিটেনশন সূচি আছে এবং {retained_nodes}টি দক্ষতা Retained।"
                ),
                uncertainty_note=(
                    "Skills are NEVER marked Retained immediately — complete a scheduled retention check >=24h after initial verification."
                    if verified_retentions_count == 0
                    else "Backed by real delayed Judge0 re-verification >=24h after initial mastery."
                ),
            ),
        ]

        strengths = [d.label_en for d in dimensions if d.evidence_band == "verified"]
        growth_areas = [
            d.label_en for d in dimensions if d.evidence_band in ("unobserved", "emerging")
        ]
        source_counts = {
            "diagnostic_responses": diag_responses_total,
            "lessons_with_progress": lessons_with_progress,
            "judge0_submissions": submissions_total,
            "code_revisions": revisions_total,
            "ml_diagnoses": diagnoses_total,
            "mentor_hints": hints_total,
            "transfer_attempts": verifications_total,
            "retention_attempts": retention_attempts_total,
        }

        computed_dimensions_json = [d.model_dump() for d in dimensions]
        recent = await self._growth_repo.list_dna_snapshots(
            student_id=user.id, limit=6, language_slug=lang
        )
        latest_snap = recent[0] if recent else None
        if (
            latest_snap is not None
            and latest_snap.selected_track_slug == track_status.selected_track_slug
            and dict(latest_snap.source_counts or {}) == source_counts
            and dict(latest_snap.skill_state_summary or {}) == skill_state_summary
            and list(latest_snap.dimensions_json or []) == computed_dimensions_json
        ):
            snap = latest_snap
        else:
            snap = await self._growth_repo.create_dna_snapshot(
                student_id=user.id,
                language_slug=lang,
                selected_track_slug=track_status.selected_track_slug,
                dimensions_json=computed_dimensions_json,
                skill_state_summary=skill_state_summary,
                strengths=strengths,
                growth_areas=growth_areas,
                source_counts=source_counts,
            )
            recent = [snap, *recent[:5]]

        return LearningDnaProfileView(
            snapshot_id=snap.id,
            language_slug=lang,
            computed_at=snap.computed_at,
            selected_track_slug=track_status.selected_track_slug,
            dimensions=dimensions,
            skill_state_summary=skill_state_summary,
            strengths=strengths,
            growth_areas=growth_areas,
            source_counts=source_counts,
            methodology_note_en=(
                "Learning DNA uses deterministic, evidence-gated bands (Unobserved, Emerging, Developing, Verified) "
                "computed from real diagnostics, Judge0 executions, ML debugging revisions, 0-hint transfers, "
                "and >=24h retention checks. Self-reported skill never inflates these bands."
            ),
            methodology_note_bn=(
                "Learning DNA কোনো অনুমানভিত্তিক নম্বর তৈরি করে না; এটি ডায়াগনস্টিক, Judge0 এক্সিকিউশন, "
                "ডিবাগিং রিভিশন, শূন্য-হিন্ট ট্রান্সফার এবং ২৪ ঘণ্টা পরের রিটেনশন প্রমাণের ওপর ভিত্তি করে নির্ণীত।"
            ),
            recent_snapshots=[
                LearningDnaSnapshotSummaryView(
                    id=s.id,
                    selected_track_slug=s.selected_track_slug,
                    computed_at=s.computed_at,
                    strengths=list(s.strengths or []),
                    growth_areas=list(s.growth_areas or []),
                )
                for s in recent
            ],
        )
