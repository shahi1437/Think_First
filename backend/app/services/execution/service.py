import asyncio
import hashlib
import threading
from typing import Any
from uuid import UUID

from fastapi import status

from app.core.config import Settings
from app.core.database import get_db_manager
from app.core.errors import AppError
from app.integrations.execution.router import ResilientExecutionClient
from app.integrations.judge0.client import (
    HttpJudge0Client,
    Judge0Client,
    is_judge0_configured,
)
from app.integrations.judge0.worker_client import WorkerQueueJudge0Client
from app.integrations.onlinecompiler.client import (
    HttpOnlineCompilerClient,
    _normalize_output,
    can_onlinecompiler_enforce_limits,
    is_onlinecompiler_configured,
)
from app.integrations.piston.client import is_piston_configured
from app.models.problems import CodeRevision, ExecutionResult, Submission, TestCase
from app.repositories.execution_queue import ExecutionQueueRepository
from app.repositories.identity import UserRecord
from app.repositories.problems import ProblemRepository
from app.schemas.common import PaginatedResponse
from app.schemas.problems import (
    CustomRunRequest,
    CustomRunResponse,
    RevisionResponse,
    RevisionSaveRequest,
    SubmissionCreateRequest,
    SubmissionResponse,
    SubmissionSummaryItem,
    TestCaseExecutionView,
    Verdict,
)
from app.services.execution.queue_hub import ExecutionQueueHub, get_execution_queue_hub
from app.services.execution.worker_service import is_worker_queue_mode

_INFLIGHT_LOCK = threading.Lock()
_INFLIGHT_USER_COUNTS: dict[UUID, int] = {}
_INFLIGHT_DEDUP_KEYS: set[tuple[UUID, str]] = set()


def _resolve_effective_provider(providers_used: list[str], *, default: str = "judge0") -> str:
    if "piston" in providers_used:
        return "piston"
    if "onlinecompiler" in providers_used:
        return "onlinecompiler"
    if "judge0" in providers_used:
        return "judge0"
    return default


_VERDICT_PRIORITY: dict[str, int] = {
    "compilation_error": 6,
    "runtime_error": 5,
    "time_limit_exceeded": 4,
    "memory_limit_exceeded": 3,
    "internal_error": 2,
    "wrong_answer": 1,
    "accepted": 0,
}


def _aggregate_verdict(verdicts: list[Verdict]) -> Verdict:
    if not verdicts:
        return "internal_error"
    return max(verdicts, key=lambda v: _VERDICT_PRIORITY.get(v, 0))


def _sanitize_results(
    results: list[ExecutionResult],
    test_map: dict[UUID, TestCase],
    *,
    reveal_hidden: bool = False,
) -> list[TestCaseExecutionView]:
    views: list[TestCaseExecutionView] = []
    ordered = sorted(
        results,
        key=lambda r: test_map[r.test_case_id].ordinal if r.test_case_id in test_map else 9999,
    )
    for res in ordered:
        tc = test_map.get(res.test_case_id)
        ordinal = tc.ordinal if tc else 0
        is_hidden = res.is_hidden or (tc.is_hidden if tc else False)
        if is_hidden and not reveal_hidden:
            views.append(
                TestCaseExecutionView(
                    ordinal=ordinal,
                    name=f"Hidden Test #{ordinal}",
                    is_hidden=True,
                    verdict=res.verdict,
                    input_data=None,
                    expected_output=None,
                    stdout=None,
                    stderr=None,
                    compile_output=res.compile_output,
                    runtime_ms=res.runtime_ms,
                    memory_kb=res.memory_kb,
                )
            )
        else:
            views.append(
                TestCaseExecutionView(
                    ordinal=ordinal,
                    name=tc.name if tc else f"Test #{ordinal}",
                    is_hidden=is_hidden,
                    verdict=res.verdict,
                    input_data=tc.input_data if tc else None,
                    expected_output=tc.expected_output if tc else None,
                    stdout=res.stdout,
                    stderr=res.stderr,
                    compile_output=res.compile_output,
                    runtime_ms=res.runtime_ms,
                    memory_kb=res.memory_kb,
                )
            )
    return views


def _to_submission_response(
    submission: Submission,
    test_map: dict[UUID, TestCase],
    *,
    reveal_hidden: bool = False,
) -> SubmissionResponse:
    return SubmissionResponse(
        id=submission.id,
        problem_id=submission.problem_id,
        problem_version_id=submission.problem_version_id,
        language_slug=submission.language_slug,
        submission_kind=submission.submission_kind,
        source_code=submission.source_code,
        prediction_text=submission.prediction_text,
        explanation_text=submission.explanation_text,
        status=submission.status,
        verdict=submission.verdict,
        passed_tests=submission.passed_tests,
        total_tests=submission.total_tests,
        runtime_ms=submission.runtime_ms,
        memory_kb=submission.memory_kb,
        execution_provider=submission.execution_provider,
        execution_evidence=dict(submission.execution_evidence or {}),
        results=_sanitize_results(list(submission.results), test_map, reveal_hidden=reveal_hidden),
        created_at=submission.created_at,
    )


def _to_revision_response(rev: CodeRevision) -> RevisionResponse:
    return RevisionResponse(
        id=rev.id,
        problem_version_id=rev.problem_version_id,
        language_slug=rev.language_slug,
        source_code=rev.source_code,
        prediction_text=rev.prediction_text,
        explanation_text=rev.explanation_text,
        revision_type=rev.revision_type,
        created_at=rev.created_at,
    )


class ExecutionService:
    """Orchestrates quota-checked, server-controlled Judge0 code execution."""

    def __init__(
        self,
        repository: ProblemRepository,
        judge0: Judge0Client,
        settings: Settings,
        *,
        queue_repository: ExecutionQueueRepository | None = None,
        queue_hub: ExecutionQueueHub | None = None,
    ) -> None:
        self._repo = repository
        self._judge0 = judge0
        self._settings = settings
        self._queue_repo = queue_repository
        self._queue_hub = queue_hub or get_execution_queue_hub()

    async def enforce_execution_admission(
        self, *, user: UserRecord, source_code: str, check_db_quota: bool = True
    ) -> None:
        """Shared admission guard across submissions, lessons, and coding diagnostics (CR-09)."""
        if self._settings.execution_allowed_emails:
            allowed_emails = {e.lower() for e in self._settings.execution_allowed_emails}
            if user.email.lower() not in allowed_emails and "admin" not in user.roles:
                raise AppError(
                    code="EXECUTION_RESTRICTED",
                    message=(
                        "Live code execution is currently restricted to approved accounts "
                        "while running on the host PC sandbox."
                    ),
                    status_code=status.HTTP_403_FORBIDDEN,
                )

        code_bytes = len(source_code.encode("utf-8"))
        if code_bytes > self._settings.max_source_code_bytes:
            raise AppError(
                code="SOURCE_CODE_TOO_LARGE",
                message=(
                    f"Source code exceeds the {self._settings.max_source_code_bytes}-byte limit."
                ),
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        if check_db_quota:
            per_minute, per_day = await self._repo.get_quota_counts(user.id)
            if per_minute >= self._settings.execution_rate_limit_per_minute:
                raise AppError(
                    code="RATE_LIMIT_EXCEEDED",
                    message="Too many code execution requests. Please wait a moment and try again.",
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                )
            if per_day >= self._settings.execution_daily_quota:
                raise AppError(
                    code="DAILY_QUOTA_EXCEEDED",
                    message="Daily code execution quota reached.",
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                )

    async def execute_submission(
        self,
        *,
        user: UserRecord,
        payload: SubmissionCreateRequest,
        wait_for_completion: bool = True,
        pinned_version_id: UUID | None = None,
    ) -> SubmissionResponse:
        await self.enforce_execution_admission(
            user=user, source_code=payload.source_code, check_db_quota=True
        )

        # 3. Validate published problem (or pinned assignment version) & language (CR-19, CR2-05)
        found: tuple[Any, Any] | None = None
        if pinned_version_id is not None:
            get_pinned = getattr(self._repo, "get_problem_version_for_execution", None)
            if get_pinned is not None:
                found = await get_pinned(
                    problem_id=payload.problem_id,
                    problem_version_id=pinned_version_id,
                )
            else:
                candidate = await self._repo.get_published_problem(payload.problem_id)
                if candidate is not None and candidate[1].id == pinned_version_id:
                    found = candidate
            if found is None:
                raise AppError(
                    code="PROBLEM_VERSION_NOT_FOUND",
                    message="Pinned assignment problem version could not be found.",
                    status_code=status.HTTP_404_NOT_FOUND,
                )
        else:
            found = await self._repo.get_published_problem(payload.problem_id)
        if found is None:
            raise AppError(
                code="PROBLEM_NOT_FOUND",
                message="Published problem not found.",
                status_code=status.HTTP_404_NOT_FOUND,
            )
        problem, version = found

        language = await self._repo.get_language_by_slug(payload.language_slug)
        if language is None or not language.is_enabled:
            raise AppError(
                code="UNSUPPORTED_LANGUAGE",
                message=f"Language '{payload.language_slug}' is not enabled.",
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        supported_slugs = {v.language_slug for v in version.variants}
        if payload.language_slug not in supported_slugs:
            raise AppError(
                code="LANGUAGE_NOT_SUPPORTED_FOR_PROBLEM",
                message=(f"Language '{payload.language_slug}' is not available for this problem."),
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        # 4. Select authorized test group: run -> public only; submit -> public + hidden
        sorted_tests = sorted(version.test_cases, key=lambda tc: tc.ordinal)
        selected_tests = (
            [tc for tc in sorted_tests if not tc.is_hidden]
            if payload.submission_kind == "run"
            else sorted_tests
        )
        if not selected_tests:
            raise AppError(
                code="NO_TESTS_CONFIGURED",
                message="No executable test cases configured for this problem.",
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )

        # 4a. Cloud capability check (CR-06) + durable non-blocking queue contract (CR-10).
        # OnlineCompiler.io enforces 512 MiB and <=30s CPU; stricter memory limits must route
        # to a trusted local Judge0 sandbox rather than faking enforcement.
        cloud_configured = is_onlinecompiler_configured(self._settings)
        cloud_limits_ok = (
            can_onlinecompiler_enforce_limits(
                cpu_time_limit_seconds=getattr(version, "time_limit_ms", 2000) / 1000.0,
                memory_limit_kb=getattr(version, "memory_limit_kb", 524_288),
            )
            if cloud_configured
            else False
        )
        cloud_eligible = (
            cloud_configured
            and cloud_limits_ok
            and not isinstance(self._judge0, WorkerQueueJudge0Client)
        )

        # Preserve asynchronous submission contract (CR-10): when wait_for_completion=False
        # and durable queue persistence is available, enqueue immediately without blocking.
        # In worker_queue mode, also use the durable queue when cloud is not eligible.
        use_durable_queue = self._queue_repo is not None and (
            (not wait_for_completion and (is_worker_queue_mode(self._settings) or cloud_eligible))
            or (is_worker_queue_mode(self._settings) and not cloud_eligible)
        )
        if use_durable_queue:
            assert self._queue_repo is not None
            return await self._execute_via_worker_queue(
                user=user,
                payload=payload,
                problem_id=problem.id,
                version=version,
                language_slug=language.slug,
                judge0_language_id=language.judge0_language_id,
                sorted_tests=sorted_tests,
                selected_tests=selected_tests,
                wait_for_completion=wait_for_completion,
                cloud_eligible=cloud_eligible,
                cloud_configured=cloud_configured,
                cloud_limits_ok=cloud_limits_ok,
            )

        if is_worker_queue_mode(self._settings) and not cloud_eligible:
            raise AppError(
                code="EXECUTION_SERVICE_UNAVAILABLE",
                message="Execution queue repository is not initialized.",
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        use_cloud_primary = cloud_eligible

        # 4b. Fail clearly before creating a submission row if execution engine(s) are disabled
        if (
            isinstance(self._judge0, HttpJudge0Client)
            and not is_judge0_configured(self._settings)
            and not use_cloud_primary
        ):
            raise AppError(
                code="EXECUTION_SERVICE_UNAVAILABLE",
                message=(
                    "Live code execution is temporarily unavailable while the remote sandbox is "
                    "offline. Your draft can still be saved as a revision while you read lessons "
                    "and complete MCQ diagnostics."
                ),
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        if (
            isinstance(self._judge0, ResilientExecutionClient)
            and not use_cloud_primary
            and not is_judge0_configured(self._settings)
            and not is_piston_configured(self._settings)
        ):
            raise AppError(
                code="EXECUTION_SERVICE_UNAVAILABLE",
                message=(
                    "Live code execution is temporarily unavailable while the remote sandbox is "
                    "offline. Your draft can still be saved as a revision while you read lessons "
                    "and complete MCQ diagnostics."
                ),
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        # 4c. Per-user concurrency & duplicate-click protection for direct/cloud execution
        dedup_raw = (
            f"{problem.id}:{version.id}:{language.slug}:{payload.submission_kind}:"
            f"{payload.source_code}"
        )
        dedup_hash = hashlib.sha256(dedup_raw.encode("utf-8")).hexdigest()
        dedup_key = (user.id, dedup_hash)
        max_concurrent = max(1, self._settings.execution_max_concurrent_jobs_per_user)
        with _INFLIGHT_LOCK:
            if dedup_key in _INFLIGHT_DEDUP_KEYS:
                raise AppError(
                    code="CONCURRENT_EXECUTION_LIMIT",
                    message=(
                        "This exact code run is already in progress. Please wait a moment for "
                        "results to finish."
                    ),
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                )
            active_for_user = _INFLIGHT_USER_COUNTS.get(user.id, 0)
            if active_for_user >= max_concurrent:
                raise AppError(
                    code="CONCURRENT_EXECUTION_LIMIT",
                    message=(
                        "You already have code executions running. Please wait a moment for your "
                        "current run to finish."
                    ),
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                )
            _INFLIGHT_USER_COUNTS[user.id] = active_for_user + 1
            _INFLIGHT_DEDUP_KEYS.add(dedup_key)

        try:
            # 5. Persist submission + revision snapshot
            submission = await self._repo.create_submission(
                student_id=user.id,
                problem_id=problem.id,
                problem_version_id=version.id,
                language_slug=language.slug,
                submission_kind=payload.submission_kind,
                source_code=payload.source_code,
                prediction_text=payload.prediction_text,
                explanation_text=payload.explanation_text,
                total_tests=len(selected_tests),
            )
            await self._repo.save_revision(
                student_id=user.id,
                problem_version_id=version.id,
                language_slug=language.slug,
                source_code=payload.source_code,
                prediction_text=payload.prediction_text,
                explanation_text=payload.explanation_text,
                revision_type=payload.submission_kind,
            )

            # 6. Execute each test case inside isolated sandbox
            #    Priority: OnlineCompiler.io Cloud -> Judge0 CE -> Piston fallback
            execution_rows: list[ExecutionResult] = []
            verdicts: list[Verdict] = []
            providers_used: list[str] = []
            passed_count = 0
            public_passed = 0
            public_total = 0
            hidden_passed = 0
            hidden_total = 0
            max_runtime_ms: int | None = None
            max_memory_kb: int | None = None
            first_failing_public_ordinal: int | None = None
            observed_stderr_snippet: str | None = None
            observed_compile_snippet: str | None = None

            try:
                for idx, tc in enumerate(selected_tests):
                    outcome = await self._judge0.execute_test_case(
                        source_code=payload.source_code,
                        judge0_language_id=language.judge0_language_id,
                        stdin=tc.input_data,
                        expected_output=tc.expected_output,
                        cpu_time_limit_seconds=version.time_limit_ms / 1000.0,
                        memory_limit_kb=version.memory_limit_kb,
                    )
                    verdicts.append(outcome.verdict)
                    provider_name = outcome.execution_provider
                    providers_used.append(provider_name)

                    if tc.is_hidden:
                        hidden_total += 1
                        if outcome.verdict == "accepted":
                            hidden_passed += 1
                    else:
                        public_total += 1
                        if outcome.verdict == "accepted":
                            public_passed += 1
                        elif first_failing_public_ordinal is None:
                            first_failing_public_ordinal = tc.ordinal

                    if outcome.verdict == "accepted":
                        passed_count += 1

                    if outcome.runtime_ms is not None:
                        max_runtime_ms = (
                            outcome.runtime_ms
                            if max_runtime_ms is None
                            else max(max_runtime_ms, outcome.runtime_ms)
                        )
                    if outcome.memory_kb is not None:
                        max_memory_kb = (
                            outcome.memory_kb
                            if max_memory_kb is None
                            else max(max_memory_kb, outcome.memory_kb)
                        )
                    if not tc.is_hidden and outcome.stderr and observed_stderr_snippet is None:
                        observed_stderr_snippet = outcome.stderr[:500]
                    if (
                        not tc.is_hidden
                        and outcome.compile_output
                        and observed_compile_snippet is None
                    ):
                        observed_compile_snippet = outcome.compile_output[:500]

                    execution_rows.append(
                        ExecutionResult(
                            submission_id=submission.id,
                            test_case_id=tc.id,
                            is_hidden=tc.is_hidden,
                            execution_provider=provider_name,
                            judge0_token=outcome.token,
                            judge0_status_id=outcome.status_id,
                            verdict=outcome.verdict,
                            stdout=outcome.stdout,
                            stderr=outcome.stderr,
                            compile_output=outcome.compile_output,
                            runtime_ms=outcome.runtime_ms,
                            memory_kb=outcome.memory_kb,
                        )
                    )
                    # Fast-fail on compilation_error to avoid N-1 redundant sandbox calls (CR-25)
                    if outcome.verdict == "compilation_error":
                        for rem_tc in selected_tests[idx + 1 :]:
                            verdicts.append("compilation_error")
                            providers_used.append(provider_name)
                            if rem_tc.is_hidden:
                                hidden_total += 1
                            else:
                                public_total += 1
                                if first_failing_public_ordinal is None:
                                    first_failing_public_ordinal = rem_tc.ordinal
                            execution_rows.append(
                                ExecutionResult(
                                    submission_id=submission.id,
                                    test_case_id=rem_tc.id,
                                    is_hidden=rem_tc.is_hidden,
                                    execution_provider=provider_name,
                                    judge0_token=outcome.token,
                                    judge0_status_id=outcome.status_id,
                                    verdict="compilation_error",
                                    stdout=None,
                                    stderr=None,
                                    compile_output=outcome.compile_output,
                                    runtime_ms=None,
                                    memory_kb=None,
                                )
                            )
                        break
            except AppError as exc:
                await self._repo.finalize_submission(
                    submission=submission,
                    status_value="failed",
                    verdict="internal_error",
                    passed_tests=passed_count,
                    total_tests=len(selected_tests),
                    runtime_ms=max_runtime_ms,
                    memory_kb=max_memory_kb,
                    execution_provider=_resolve_effective_provider(
                        providers_used,
                        default="onlinecompiler" if use_cloud_primary else "judge0",
                    ),
                    execution_evidence={
                        "engine_error": exc.code.lower(),
                        "user_message": exc.message,
                    },
                    results=execution_rows,
                )
                raise

            overall_verdict = _aggregate_verdict(verdicts)
            effective_provider = _resolve_effective_provider(
                providers_used,
                default="onlinecompiler" if use_cloud_primary else "judge0",
            )
            fallback_used = (
                effective_provider != "onlinecompiler"
                if use_cloud_primary
                else effective_provider == "piston"
            )
            transport = (
                "cloud_onlinecompiler"
                if effective_provider == "onlinecompiler"
                else ("outbound_local_worker" if is_worker_queue_mode(self._settings) else "direct")
            )
            # Structured objective execution evidence for ML Diagnosis & Socratic Mentor
            evidence: dict[str, Any] = {
                "mode": version.mode,
                "submission_kind": payload.submission_kind,
                "language_slug": language.slug,
                "execution_provider": effective_provider,
                "execution_transport": transport,
                "fallback_used": fallback_used,
                "overall_verdict": overall_verdict,
                "public_passed": public_passed,
                "public_total": public_total,
                "hidden_passed": hidden_passed,
                "hidden_total": hidden_total,
                "first_failing_public_ordinal": first_failing_public_ordinal,
                "has_compile_error": overall_verdict == "compilation_error",
                "has_runtime_error": overall_verdict == "runtime_error",
                "has_prediction": bool(payload.prediction_text and payload.prediction_text.strip()),
                "has_explanation": bool(
                    payload.explanation_text and payload.explanation_text.strip()
                ),
                "stderr_preview": observed_stderr_snippet,
                "compile_output_preview": observed_compile_snippet,
                "ai_diagnosis_ready_for_phase_4": True,
            }

            finalized = await self._repo.finalize_submission(
                submission=submission,
                status_value="completed",
                verdict=overall_verdict,
                passed_tests=passed_count,
                total_tests=len(selected_tests),
                runtime_ms=max_runtime_ms,
                memory_kb=max_memory_kb,
                execution_provider=effective_provider,
                execution_evidence=evidence,
                results=execution_rows,
            )
            test_map = {tc.id: tc for tc in sorted_tests}
            return _to_submission_response(finalized, test_map, reveal_hidden=False)
        finally:
            with _INFLIGHT_LOCK:
                _INFLIGHT_DEDUP_KEYS.discard(dedup_key)
                remaining = _INFLIGHT_USER_COUNTS.get(user.id, 1) - 1
                if remaining <= 0:
                    _INFLIGHT_USER_COUNTS.pop(user.id, None)
                else:
                    _INFLIGHT_USER_COUNTS[user.id] = remaining

    async def execute_custom_run(
        self,
        *,
        user: UserRecord,
        payload: CustomRunRequest,
    ) -> CustomRunResponse:
        """Execute student code against custom stdin + optional expected output.

        Enforces atomic per-user execution quota reservation (CR-12) and the shared
        per-user concurrency cap across both direct runs and queued submissions (CR-11).
        """
        await self.enforce_execution_admission(
            user=user, source_code=payload.source_code, check_db_quota=False
        )
        found = await self._repo.get_published_problem(payload.problem_id)
        if found is None:
            raise AppError(
                code="PROBLEM_NOT_FOUND",
                message="Published problem not found.",
                status_code=status.HTTP_404_NOT_FOUND,
            )
        problem, version = found

        language = await self._repo.get_language_by_slug(payload.language_slug)
        if language is None or not language.is_enabled:
            raise AppError(
                code="UNSUPPORTED_LANGUAGE",
                message=f"Language '{payload.language_slug}' is not enabled.",
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        supported_slugs = {v.language_slug for v in version.variants}
        if payload.language_slug not in supported_slugs:
            raise AppError(
                code="LANGUAGE_NOT_SUPPORTED_FOR_PROBLEM",
                message=f"Language '{payload.language_slug}' is not available for this problem.",
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        # Enforce shared per-user concurrency cap before quota & provider dispatch (CR-11).
        max_concurrent = max(1, self._settings.execution_max_concurrent_jobs_per_user)
        queued_active = 0
        if self._queue_repo is not None:
            count_active = getattr(self._queue_repo, "count_user_active_jobs", None)
            if callable(count_active):
                queued_active = int(await count_active(user_id=user.id))

        with _INFLIGHT_LOCK:
            inflight_for_user = _INFLIGHT_USER_COUNTS.get(user.id, 0)
            if inflight_for_user + queued_active >= max_concurrent:
                raise AppError(
                    code="CONCURRENT_EXECUTION_LIMIT",
                    message=(
                        "You already have a code execution running. Please wait a moment for "
                        "your current run to finish."
                    ),
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                )
            _INFLIGHT_USER_COUNTS[user.id] = inflight_for_user + 1

        try:
            # Atomic per-user quota reservation under PG advisory lock (CR-12).
            reserve_quota = getattr(self._repo, "reserve_execution_quota", None)
            if callable(reserve_quota):
                try:
                    await reserve_quota(
                        student_id=user.id,
                        per_minute_limit=self._settings.execution_rate_limit_per_minute,
                        daily_limit=self._settings.execution_daily_quota,
                        event_type="submission.custom_run",
                        metadata={
                            "problem_id": str(problem.id),
                            "language_slug": language.slug,
                        },
                    )
                except ValueError as exc:
                    if str(exc) == "RATE_LIMIT_EXCEEDED":
                        raise AppError(
                            code="RATE_LIMIT_EXCEEDED",
                            message=(
                                "Too many code execution requests. "
                                "Please wait a moment and try again."
                            ),
                            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                        ) from exc
                    if str(exc) == "DAILY_QUOTA_EXCEEDED":
                        raise AppError(
                            code="DAILY_QUOTA_EXCEEDED",
                            message="Daily code execution quota reached.",
                            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                        ) from exc
                    raise
            else:
                per_minute, per_day = await self._repo.get_quota_counts(user.id)
                if per_minute >= self._settings.execution_rate_limit_per_minute:
                    raise AppError(
                        code="RATE_LIMIT_EXCEEDED",
                        message=(
                            "Too many code execution requests. Please wait a moment and try again."
                        ),
                        status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    )
                if per_day >= self._settings.execution_daily_quota:
                    raise AppError(
                        code="DAILY_QUOTA_EXCEEDED",
                        message="Daily code execution quota reached.",
                        status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    )

            expected = payload.expected_output
            outcome = await self._judge0.execute_test_case(
                source_code=payload.source_code,
                judge0_language_id=language.judge0_language_id,
                stdin=payload.custom_input,
                expected_output=expected if expected is not None else "",
                cpu_time_limit_seconds=version.time_limit_ms / 1000.0,
                memory_limit_kb=version.memory_limit_kb,
            )

            matched: bool | None = None
            verdict: Verdict = outcome.verdict
            if expected is None:
                if verdict == "wrong_answer":
                    verdict = "accepted"
            elif verdict in ("accepted", "wrong_answer"):
                matched = _normalize_output(outcome.stdout) == _normalize_output(expected)
                verdict = "accepted" if matched else "wrong_answer"
            else:
                matched = False

            return CustomRunResponse(
                problem_id=problem.id,
                language_slug=language.slug,
                verdict=verdict,
                input_data=payload.custom_input,
                expected_output=expected,
                matched_expected=matched,
                stdout=outcome.stdout,
                stderr=outcome.stderr,
                compile_output=outcome.compile_output,
                runtime_ms=outcome.runtime_ms,
                memory_kb=outcome.memory_kb,
                execution_provider=outcome.execution_provider,
            )
        finally:
            with _INFLIGHT_LOCK:
                remaining = _INFLIGHT_USER_COUNTS.get(user.id, 1) - 1
                if remaining <= 0:
                    _INFLIGHT_USER_COUNTS.pop(user.id, None)
                else:
                    _INFLIGHT_USER_COUNTS[user.id] = remaining

    async def _execute_via_worker_queue(
        self,
        *,
        user: UserRecord,
        payload: SubmissionCreateRequest,
        problem_id: UUID,
        version: Any,
        language_slug: str,
        judge0_language_id: int,
        sorted_tests: list[TestCase],
        selected_tests: list[TestCase],
        wait_for_completion: bool,
        cloud_eligible: bool = False,
        cloud_configured: bool = False,
        cloud_limits_ok: bool = True,
    ) -> SubmissionResponse:
        assert self._queue_repo is not None
        await self._queue_repo.sweep_expired_and_stale_jobs()

        # 1. Verify truthful availability (cloud readiness OR online local Judge0 worker)
        active_workers, _, queue_depth = await self._queue_repo.get_online_workers_summary(
            heartbeat_ttl_seconds=self._settings.execution_worker_heartbeat_ttl_seconds
        )
        cloud_ready = False
        cloud_readiness_detail = ""
        cloud_readiness_state = "not_configured"
        if cloud_eligible:
            local_used: int | None = None
            lookup_u = getattr(self._queue_repo, "get_cloud_monthly_usage", None)
            if callable(lookup_u):
                try:
                    u_row = await lookup_u(provider="onlinecompiler")
                    if u_row is not None:
                        local_used = int(getattr(u_row, "runs_used", 0))
                except Exception:
                    local_used = None
            oc_db_manager = get_db_manager() if self._settings.app_env != "test" else None
            readiness = await HttpOnlineCompilerClient(
                self._settings, db_manager=oc_db_manager
            ).verify_readiness(local_monthly_used=local_used)
            cloud_ready = readiness.ready
            cloud_readiness_state = readiness.state
            cloud_readiness_detail = readiness.detail

        has_direct_backup = (is_piston_configured(self._settings) and active_workers > 0) or (
            not is_worker_queue_mode(self._settings) and is_judge0_configured(self._settings)
        )
        if not cloud_ready and active_workers <= 0 and not has_direct_backup:
            if cloud_configured and not cloud_limits_ok:
                raise AppError(
                    code="EXECUTION_LIMITS_UNSUPPORTED_BY_CLOUD",
                    message=(
                        f"This problem requires strict {version.memory_limit_kb // 1024} MiB "
                        "memory limit enforcement that OnlineCompiler.io free tier does not "
                        "enforce, and no local Judge0 worker is currently online. Start "
                        "ThinkFirst Code Runner on the host PC to grade this problem."
                    ),
                    status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                )
            if cloud_eligible and cloud_readiness_state == "quota_exhausted":
                raise AppError(
                    code="EXECUTION_QUOTA_EXCEEDED",
                    message=(
                        "Monthly free cloud execution ceiling has been reached and no local "
                        "backup worker is online."
                    ),
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                )
            if cloud_eligible and cloud_readiness_state == "rate_limited":
                raise AppError(
                    code="EXECUTION_RATE_LIMITED",
                    message=(
                        "Cloud execution provider is temporarily rate-limited and no local "
                        "backup worker is online. Please retry shortly."
                    ),
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                )
            raise AppError(
                code="EXECUTION_SERVICE_UNAVAILABLE",
                message=(
                    "Code execution is currently unavailable "
                    f"(cloud status: {cloud_readiness_state}"
                    f"{f' - {cloud_readiness_detail}' if cloud_readiness_detail else ''}; "
                    "no backup worker online). Your draft can still be saved as a revision."
                    if cloud_configured
                    else (
                        "Code execution is currently unavailable because the local Judge0 runner "
                        "is offline. Start ThinkFirst Code Runner on the host PC and try again. "
                        "Your draft can still be saved as a revision."
                    )
                ),
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        test_map = {tc.id: tc for tc in sorted_tests}
        # Include version.id in deduplication key so pinned V1 assignment runs never
        # collide with in-flight V2 problem-bank submissions (CR2-05).
        dedup_raw = (
            f"{problem_id}:{version.id}:{language_slug}:{payload.submission_kind}:"
            f"{payload.source_code}"
        )
        dedup_hash = hashlib.sha256(dedup_raw.encode("utf-8")).hexdigest()

        # 2. Prevent duplicate execution from accidental double-clicks on identical in-flight code
        existing_sub_id = await self._queue_repo.find_active_duplicate_submission_id(
            user_id=user.id,
            dedup_hash=dedup_hash,
            window_seconds=60,
        )
        if existing_sub_id is not None:
            existing_sub = await self._repo.get_submission_by_id(existing_sub_id)
            if existing_sub is not None:
                if not wait_for_completion:
                    return _to_submission_response(existing_sub, test_map, reveal_hidden=False)
                existing_job = await self._queue_repo.get_job_for_submission(existing_sub.id)
                if existing_job is not None:
                    return await self._await_queued_submission(
                        job_id=existing_job.id,
                        submission_id=existing_sub.id,
                        test_map=test_map,
                    )

        # 3. Enforce shared per-user concurrent active job limit & global queue depth cap
        user_active = await self._queue_repo.count_user_active_jobs(user_id=user.id)
        with _INFLIGHT_LOCK:
            inflight_direct = _INFLIGHT_USER_COUNTS.get(user.id, 0)
            if (
                user_active + inflight_direct
                >= self._settings.execution_max_concurrent_jobs_per_user
            ):
                raise AppError(
                    code="CONCURRENT_EXECUTION_LIMIT",
                    message=(
                        "You already have code running in the queue. Please wait a moment for your "
                        "current run to finish."
                    ),
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                )
            _INFLIGHT_USER_COUNTS[user.id] = inflight_direct + 1
        if queue_depth >= self._settings.execution_max_queue_depth:
            raise AppError(
                code="EXECUTION_QUEUE_FULL",
                message="The execution queue is busy right now. Please try again in a few seconds.",
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            )

        # 4. Persist queued submission + revision snapshot + transactional execution job
        try:
            submission = await self._repo.create_submission(
                student_id=user.id,
                problem_id=problem_id,
                problem_version_id=version.id,
                language_slug=language_slug,
                submission_kind=payload.submission_kind,
                source_code=payload.source_code,
                prediction_text=payload.prediction_text,
                explanation_text=payload.explanation_text,
                total_tests=len(selected_tests),
                initial_status="queued",
            )
            await self._repo.save_revision(
                student_id=user.id,
                problem_version_id=version.id,
                language_slug=language_slug,
                source_code=payload.source_code,
                prediction_text=payload.prediction_text,
                explanation_text=payload.explanation_text,
                revision_type=payload.submission_kind,
            )

            job = await self._queue_repo.enqueue_job(
                job_type="submission",
                submission_id=submission.id,
                requested_by=user.id,
                language_slug=language_slug,
                judge0_language_id=judge0_language_id,
                dedup_hash=dedup_hash,
                payload_json={
                    "cloud_eligible": bool(cloud_eligible and cloud_ready),
                    "direct_fallback_allowed": bool(
                        has_direct_backup and not (cloud_eligible and cloud_ready)
                    ),
                    "source_code": payload.source_code,
                    "cpu_time_limit_seconds": version.time_limit_ms / 1000.0,
                    "memory_limit_kb": version.memory_limit_kb,
                    "meta": {"mode": version.mode},
                    "test_cases": [
                        {
                            "test_case_id": str(tc.id),
                            "ordinal": tc.ordinal,
                            "stdin": tc.input_data,
                            "expected_output": tc.expected_output,
                            "is_hidden": tc.is_hidden,
                        }
                        for tc in selected_tests
                    ],
                },
                ttl_seconds=self._settings.execution_job_ttl_seconds,
                max_attempts=2,
            )
        except Exception:
            with _INFLIGHT_LOCK:
                remaining = _INFLIGHT_USER_COUNTS.get(user.id, 1) - 1
                if remaining <= 0:
                    _INFLIGHT_USER_COUNTS.pop(user.id, None)
                else:
                    _INFLIGHT_USER_COUNTS[user.id] = remaining
            raise

        with _INFLIGHT_LOCK:
            remaining = _INFLIGHT_USER_COUNTS.get(user.id, 1) - 1
            if remaining <= 0:
                _INFLIGHT_USER_COUNTS.pop(user.id, None)
            else:
                _INFLIGHT_USER_COUNTS[user.id] = remaining
        self._queue_hub.notify_new_job()

        if wait_for_completion:
            return await self._await_queued_submission(
                job_id=job.id,
                submission_id=submission.id,
                test_map=test_map,
                cloud_eligible=bool(cloud_eligible and cloud_ready),
            )

        loaded = await self._repo.get_submission_by_id(submission.id)
        return _to_submission_response(loaded or submission, test_map, reveal_hidden=False)

    async def _await_queued_submission(
        self,
        *,
        job_id: UUID,
        submission_id: UUID,
        test_map: dict[UUID, TestCase],
        cloud_eligible: bool = False,
    ) -> SubmissionResponse:
        assert self._queue_repo is not None
        # Snapshot lightweight test-case metadata BEFORE expire_all()/rollback() so expired
        # ORM TestCase instances never trigger MissingGreenlet during _sanitize_results (CR2-04).
        from types import SimpleNamespace

        detached_test_map: dict[UUID, Any] = {
            tc_id: SimpleNamespace(
                id=tc_id,
                ordinal=tc.ordinal,
                name=tc.name,
                is_hidden=tc.is_hidden,
                input_data=tc.input_data,
                expected_output=tc.expected_output,
            )
            for tc_id, tc in test_map.items()
        }
        deadline = (
            asyncio.get_running_loop().time() + self._settings.execution_sync_wait_timeout_seconds
        )
        session = getattr(self._repo, "_session", None)
        while True:
            # Expire SQLAlchemy identity map & check DB BEFORE sleeping to avoid lost-wakeup
            # stalls and stale status='queued' caching (CR-23, CR-51).
            if session is not None and hasattr(session, "expire_all"):
                session.expire_all()
            await self._queue_repo.sweep_expired_and_stale_jobs()
            sub = await self._repo.get_submission_by_id(submission_id)
            if sub is not None and sub.status in ("completed", "failed"):
                return _to_submission_response(sub, detached_test_map, reveal_hidden=False)
            if session is not None and hasattr(session, "rollback"):
                await session.rollback()

            remaining = deadline - asyncio.get_running_loop().time()
            if remaining <= 0:
                break
            await self._queue_hub.wait_for_job_done(job_id, max(0.05, min(1.5, remaining)))

        raise AppError(
            code="EXECUTION_TIMEOUT",
            message=(
                "Code execution timed out while waiting for the cloud execution sandbox. "
                "Please retry shortly."
                if cloud_eligible
                else (
                    "Code execution timed out waiting for the local Judge0 runner. "
                    "Please verify ThinkFirst Code Runner is online and try again."
                )
            ),
            status_code=status.HTTP_504_GATEWAY_TIMEOUT,
        )

    async def get_submission(self, *, user: UserRecord, submission_id: UUID) -> SubmissionResponse:
        submission = await self._repo.get_submission_by_id(submission_id)
        if submission is None:
            raise AppError(
                code="SUBMISSION_NOT_FOUND",
                message="Submission not found.",
                status_code=status.HTTP_404_NOT_FOUND,
            )
        is_admin = "admin" in user.roles
        if submission.student_id != user.id and not is_admin:
            raise AppError(
                code="FORBIDDEN",
                message="You do not have permission to view this submission.",
                status_code=status.HTTP_403_FORBIDDEN,
            )
        if submission.status in ("queued", "running") and self._queue_repo is not None:
            changed = await self._queue_repo.sweep_expired_and_stale_jobs()
            if changed > 0:
                reloaded = await self._repo.get_submission_by_id(submission_id)
                if reloaded is not None:
                    submission = reloaded
        test_map = await self._repo.get_test_cases_map(submission.problem_version_id)
        return _to_submission_response(submission, test_map, reveal_hidden=is_admin)

    async def cancel_submission(
        self, *, user: UserRecord, submission_id: UUID
    ) -> SubmissionResponse:
        submission = await self._repo.get_submission_by_id(submission_id)
        if submission is None:
            raise AppError(
                code="SUBMISSION_NOT_FOUND",
                message="Submission not found.",
                status_code=status.HTTP_404_NOT_FOUND,
            )
        if submission.student_id != user.id and "admin" not in user.roles:
            raise AppError(
                code="FORBIDDEN",
                message="You do not have permission to cancel this submission.",
                status_code=status.HTTP_403_FORBIDDEN,
            )
        if self._queue_repo is not None and submission.status == "queued":
            cancelled = await self._queue_repo.cancel_submission_job(
                submission_id=submission.id,
                user_id=submission.student_id,
            )
            if not cancelled:
                raise AppError(
                    code="SUBMISSION_ALREADY_RUNNING",
                    message=(
                        "Submission was already claimed or finished and can no longer be cancelled."
                    ),
                    status_code=status.HTTP_409_CONFLICT,
                )
            if isinstance(cancelled, UUID):
                self._queue_hub.notify_job_done(cancelled)
            reloaded = await self._repo.get_submission_by_id(submission_id)
            if reloaded is not None:
                submission = reloaded
        test_map = await self._repo.get_test_cases_map(submission.problem_version_id)
        return _to_submission_response(submission, test_map, reveal_hidden=False)

    async def list_my_submissions(
        self,
        *,
        user: UserRecord,
        problem_id: UUID | None = None,
        limit: int = 25,
        offset: int = 0,
    ) -> PaginatedResponse[SubmissionSummaryItem]:
        rows, total = await self._repo.list_student_submissions(
            student_id=user.id,
            problem_id=problem_id,
            limit=limit,
            offset=offset,
        )
        items = [
            SubmissionSummaryItem(
                id=s.id,
                problem_id=s.problem_id,
                problem_version_id=s.problem_version_id,
                language_slug=s.language_slug,
                submission_kind=s.submission_kind,
                status=s.status,
                verdict=s.verdict,
                passed_tests=s.passed_tests,
                total_tests=s.total_tests,
                runtime_ms=s.runtime_ms,
                memory_kb=s.memory_kb,
                execution_provider=s.execution_provider,
                created_at=s.created_at,
            )
            for s in rows
        ]
        return PaginatedResponse(items=items, total=total, limit=limit, offset=offset)

    async def save_revision(
        self,
        *,
        user: UserRecord,
        payload: RevisionSaveRequest,
    ) -> RevisionResponse:
        if len(payload.source_code.encode("utf-8")) > self._settings.max_source_code_bytes:
            raise AppError(
                code="SOURCE_CODE_TOO_LARGE",
                message="Revision source code exceeds size limit.",
                status_code=status.HTTP_400_BAD_REQUEST,
            )
        language = await self._repo.get_language_by_slug(payload.language_slug)
        if language is None:
            raise AppError(
                code="UNSUPPORTED_LANGUAGE",
                message=f"Language '{payload.language_slug}' is not registered.",
                status_code=status.HTTP_400_BAD_REQUEST,
            )
        # Validate problem_version_id exists and is published, or is an archived version
        # pinned by an active assignment in one of the student's enrolled courses (CR-40, CR3-08).
        get_ver = getattr(self._repo, "get_problem_version_by_id", None)
        if get_ver is not None:
            ver = await get_ver(payload.problem_version_id)
            authorized_archived = False
            if ver is not None and ver.status == "archived" and "admin" not in user.roles:
                session = getattr(self._repo, "_session", None)
                if session is not None:
                    from sqlalchemy import select

                    from app.models.classroom import (
                        Assignment,
                        AssignmentProblemLink,
                        CourseMembership,
                    )

                    auth_stmt = (
                        select(AssignmentProblemLink.id)
                        .join(Assignment, Assignment.id == AssignmentProblemLink.assignment_id)
                        .join(CourseMembership, CourseMembership.course_id == Assignment.course_id)
                        .where(
                            AssignmentProblemLink.problem_version_id == payload.problem_version_id,
                            CourseMembership.student_id == user.id,
                            CourseMembership.status == "active",
                        )
                        .limit(1)
                    )
                    authorized_archived = (
                        await session.execute(auth_stmt)
                    ).scalar_one_or_none() is not None
            if ver is None or (
                ver.status != "published" and not authorized_archived and "admin" not in user.roles
            ):
                raise AppError(
                    code="PROBLEM_VERSION_NOT_FOUND",
                    message="Published problem version not found.",
                    status_code=status.HTTP_404_NOT_FOUND,
                )
        rev = await self._repo.save_revision(
            student_id=user.id,
            problem_version_id=payload.problem_version_id,
            language_slug=payload.language_slug,
            source_code=payload.source_code,
            prediction_text=payload.prediction_text,
            explanation_text=payload.explanation_text,
            revision_type=payload.revision_type,
        )
        return _to_revision_response(rev)

    async def list_revisions(
        self,
        *,
        user: UserRecord,
        problem_version_id: UUID,
        limit: int = 20,
    ) -> list[RevisionResponse]:
        revisions = await self._repo.list_revisions(
            student_id=user.id,
            problem_version_id=problem_version_id,
            limit=limit,
        )
        return [_to_revision_response(rev) for rev in revisions]
