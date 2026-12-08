"""Async SQLAlchemy repository for transactional outbound execution queue."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID, uuid4

from fastapi import status
from sqlalchemy import func, or_, select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError
from app.models.execution_queue import CloudExecutionMonthlyUsage, ExecutionJob, ExecutionWorker
from app.models.problems import ExecutionResult, Submission
from app.schemas.execution_queue import WorkerTestCaseOutcomeInput
from app.schemas.problems import Verdict

_VERDICT_PRIORITY: dict[str, int] = {
    "compilation_error": 6,
    "runtime_error": 5,
    "time_limit_exceeded": 4,
    "memory_limit_exceeded": 3,
    "internal_error": 2,
    "wrong_answer": 1,
    "accepted": 0,
}


def _resolve_outcomes_provider(
    outcomes: list[WorkerTestCaseOutcomeInput], *, default: str = "judge0"
) -> str:
    providers = [o.execution_provider for o in outcomes]
    if "piston" in providers:
        return "piston"
    if "onlinecompiler" in providers:
        return "onlinecompiler"
    if "judge0" in providers:
        return "judge0"
    return default


def _aggregate_verdict(verdicts: list[Verdict]) -> Verdict:
    if not verdicts:
        return "internal_error"
    return max(verdicts, key=lambda v: _VERDICT_PRIORITY.get(v, 0))


class ExecutionQueueRepository:
    """Transactional persistence for outbound execution workers and queued jobs."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def upsert_worker_heartbeat(
        self,
        *,
        worker_id: str,
        display_name: str,
        judge0_version: str | None,
        supported_languages: list[str],
        active_job_count: int | None = None,
        last_error: str | None = None,
    ) -> ExecutionWorker:
        now = datetime.now(UTC)
        update_values: dict[str, Any] = {
            "display_name": display_name,
            "status": "online",
            "judge0_version": judge0_version,
            "supported_languages": supported_languages,
            "last_heartbeat_at": now,
            "last_error": last_error,
            "updated_at": now,
        }
        if active_job_count is not None:
            update_values["active_job_count"] = active_job_count

        stmt = (
            pg_insert(ExecutionWorker)
            .values(
                worker_id=worker_id,
                display_name=display_name,
                status="online",
                judge0_version=judge0_version,
                supported_languages=supported_languages,
                active_job_count=active_job_count or 0,
                last_heartbeat_at=now,
                last_error=last_error,
            )
            .on_conflict_do_update(
                index_elements=[ExecutionWorker.worker_id],
                set_=update_values,
            )
            .returning(ExecutionWorker)
        )
        worker = (await self._session.execute(stmt)).scalar_one()
        await self._session.commit()
        return worker

    async def mark_worker_offline(self, *, worker_id: str, reason: str) -> None:
        now = datetime.now(UTC)
        stmt = (
            update(ExecutionWorker)
            .where(ExecutionWorker.worker_id == worker_id)
            .values(
                status="offline",
                active_job_count=0,
                last_error=reason[:500] if reason else None,
                updated_at=now,
            )
        )
        await self._session.execute(stmt)
        await self._session.commit()

    async def get_online_workers_summary(
        self, *, heartbeat_ttl_seconds: int
    ) -> tuple[int, datetime | None, int]:
        now = datetime.now(UTC)
        cutoff = now - timedelta(seconds=heartbeat_ttl_seconds)

        workers_stmt = select(
            func.count(ExecutionWorker.worker_id),
            func.max(ExecutionWorker.last_heartbeat_at),
        ).where(
            ExecutionWorker.status == "online",
            ExecutionWorker.last_heartbeat_at >= cutoff,
        )
        w_row = (await self._session.execute(workers_stmt)).one()
        active_workers = int(w_row[0] or 0)
        last_hb: datetime | None = w_row[1]

        queue_stmt = select(func.count(ExecutionJob.id)).where(
            ExecutionJob.status == "queued",
            ExecutionJob.expires_at > now,
        )
        queue_depth = int((await self._session.execute(queue_stmt)).scalar_one() or 0)
        return active_workers, last_hb, queue_depth

    async def get_worker_last_completed_job_at(self, *, worker_id: str) -> datetime | None:
        stmt = select(func.max(ExecutionJob.completed_at)).where(
            ExecutionJob.claimed_by_worker_id == worker_id,
            ExecutionJob.status == "completed",
        )
        return (await self._session.execute(stmt)).scalar_one_or_none()

    async def count_user_active_jobs(self, *, user_id: UUID) -> int:
        now = datetime.now(UTC)
        stmt = select(func.count(ExecutionJob.id)).where(
            ExecutionJob.requested_by == user_id,
            ExecutionJob.status.in_(("queued", "running")),
            ExecutionJob.expires_at > now,
        )
        return int((await self._session.execute(stmt)).scalar_one() or 0)

    async def find_active_duplicate_submission_id(
        self,
        *,
        user_id: UUID,
        dedup_hash: str,
        window_seconds: int = 60,
    ) -> UUID | None:
        now = datetime.now(UTC)
        since = now - timedelta(seconds=window_seconds)
        stmt = (
            select(ExecutionJob.submission_id)
            .where(
                ExecutionJob.requested_by == user_id,
                ExecutionJob.job_type == "submission",
                ExecutionJob.dedup_hash == dedup_hash,
                ExecutionJob.status.in_(("queued", "running")),
                ExecutionJob.created_at >= since,
                ExecutionJob.expires_at > now,
                ExecutionJob.submission_id.is_not(None),
            )
            .order_by(ExecutionJob.created_at.desc())
            .limit(1)
        )
        return (await self._session.execute(stmt)).scalar_one_or_none()

    async def enqueue_job(
        self,
        *,
        job_type: str,
        submission_id: UUID | None,
        requested_by: UUID | None,
        language_slug: str,
        judge0_language_id: int,
        dedup_hash: str | None,
        payload_json: dict[str, Any],
        ttl_seconds: int,
        max_attempts: int = 2,
    ) -> ExecutionJob:
        now = datetime.now(UTC)
        job = ExecutionJob(
            job_type=job_type,
            submission_id=submission_id,
            requested_by=requested_by,
            language_slug=language_slug,
            judge0_language_id=judge0_language_id,
            dedup_hash=dedup_hash,
            status="queued",
            payload_json=payload_json,
            max_attempts=max_attempts,
            expires_at=now + timedelta(seconds=ttl_seconds),
        )
        self._session.add(job)
        await self._session.commit()
        await self._session.refresh(job)
        return job

    async def sweep_expired_and_stale_jobs(self) -> int:
        """Expire overdue jobs and reclaim stale worker leases atomically."""
        now = datetime.now(UTC)
        changed = 0

        # Aggregate per-worker active_job_count decrements and batch submission requeues
        worker_decrements: dict[str, int] = {}
        requeue_submission_ids: list[UUID] = []

        # 1. Hard-expired queued or running jobs
        expired_stmt = (
            select(ExecutionJob)
            .where(
                ExecutionJob.status.in_(("queued", "running")),
                ExecutionJob.expires_at <= now,
            )
            .with_for_update(skip_locked=True)
            .limit(50)
        )
        expired_jobs = list((await self._session.execute(expired_stmt)).scalars().all())
        for job in expired_jobs:
            was_running = job.status == "running"
            prev_worker_id = job.claimed_by_worker_id
            is_cloud_job = bool((job.payload_json or {}).get("cloud_eligible"))
            is_cloud_timeout = (
                (prev_worker_id is None and is_cloud_job) if was_running else is_cloud_job
            )
            job.status = "timed_out"
            job.completed_at = now
            job.error_code = "EXECUTION_TIMEOUT"
            if is_cloud_timeout:
                job.error_message = (
                    "Execution timed out while running on the cloud execution sandbox."
                    if was_running
                    else (
                        "Execution timed out in the queue waiting for the cloud execution consumer."
                    )
                )
            else:
                job.error_message = (
                    "Execution timed out while running on the local Judge0 runner."
                    if was_running
                    else (
                        "Execution timed out in the queue because the local Judge0 runner "
                        "did not pick it up in time."
                    )
                )
            if was_running and prev_worker_id:
                worker_decrements[prev_worker_id] = worker_decrements.get(prev_worker_id, 0) + 1
            if job.submission_id is not None:
                await self._fail_submission_if_unfinished(
                    submission_id=job.submission_id,
                    verdict="time_limit_exceeded" if was_running else "internal_error",
                    engine_error="execution_worker_timeout",
                    user_message=job.error_message,
                )
            changed += 1

        # 2. Lease-expired running jobs that have not hit hard expiry yet
        stale_stmt = (
            select(ExecutionJob)
            .where(
                ExecutionJob.status == "running",
                ExecutionJob.lease_expires_at.is_not(None),
                ExecutionJob.lease_expires_at <= now,
                ExecutionJob.expires_at > now,
            )
            .with_for_update(skip_locked=True)
            .limit(50)
        )
        stale_jobs = list((await self._session.execute(stale_stmt)).scalars().all())
        for job in stale_jobs:
            prev_worker_id = job.claimed_by_worker_id
            if prev_worker_id:
                worker_decrements[prev_worker_id] = worker_decrements.get(prev_worker_id, 0) + 1
            if job.attempt_count < job.max_attempts:
                job.status = "queued"
                job.claimed_by_worker_id = None
                job.claim_token = None
                job.lease_expires_at = None
                job.error_code = "LEASE_EXPIRED_REQUEUED"
                if job.submission_id is not None:
                    requeue_submission_ids.append(job.submission_id)
            else:
                is_cloud_job = prev_worker_id is None and bool(
                    (job.payload_json or {}).get("cloud_eligible")
                )
                job.status = "failed"
                job.completed_at = now
                job.error_code = (
                    "CLOUD_CONSUMER_INTERRUPTED" if is_cloud_job else "WORKER_DISCONNECTED"
                )
                job.error_message = (
                    "The cloud execution consumer was interrupted before completing execution. "
                    "Please retry your run."
                    if is_cloud_job
                    else "The local Judge0 runner disconnected before completing execution."
                )
                if job.submission_id is not None:
                    await self._fail_submission_if_unfinished(
                        submission_id=job.submission_id,
                        verdict="internal_error",
                        engine_error="worker_disconnected",
                        user_message=job.error_message,
                    )
            changed += 1

        # Flush aggregated worker decrements (1 UPDATE per distinct worker instead of per job)
        for worker_id, decrement_by in worker_decrements.items():
            await self._session.execute(
                update(ExecutionWorker)
                .where(ExecutionWorker.worker_id == worker_id)
                .values(
                    active_job_count=func.greatest(
                        ExecutionWorker.active_job_count - decrement_by, 0
                    ),
                    updated_at=now,
                )
            )

        # Flush batched submission requeues (1 UPDATE instead of N)
        if requeue_submission_ids:
            await self._session.execute(
                update(Submission)
                .where(
                    Submission.id.in_(requeue_submission_ids),
                    Submission.status == "running",
                )
                .values(status="queued", updated_at=now)
            )

        if changed > 0:
            await self._session.commit()
        return changed

    async def _fail_submission_if_unfinished(
        self,
        *,
        submission_id: UUID,
        verdict: Verdict,
        engine_error: str,
        user_message: str,
    ) -> None:
        sub = (
            await self._session.execute(
                select(Submission).where(Submission.id == submission_id).with_for_update()
            )
        ).scalar_one_or_none()
        if sub is None or sub.status in ("completed", "failed"):
            return
        evidence = dict(sub.execution_evidence or {})
        evidence.update(
            {
                "engine_error": engine_error,
                "user_message": user_message,
            }
        )
        sub.status = "failed"
        sub.verdict = verdict
        sub.execution_evidence = evidence
        sub.updated_at = datetime.now(UTC)

    async def claim_next_job(
        self,
        *,
        worker_id: str,
        lease_seconds: int,
    ) -> ExecutionJob | None:
        now = datetime.now(UTC)
        cloud_grace_cutoff = now - timedelta(seconds=6)
        cloud_flag = ExecutionJob.payload_json["cloud_eligible"].astext
        stmt = (
            select(ExecutionJob)
            .where(
                ExecutionJob.status == "queued",
                ExecutionJob.expires_at > now,
                or_(
                    cloud_flag.is_(None),
                    cloud_flag != "true",
                    ExecutionJob.created_at <= cloud_grace_cutoff,
                ),
            )
            .order_by(ExecutionJob.created_at.asc())
            .with_for_update(skip_locked=True)
            .limit(1)
        )
        job = (await self._session.execute(stmt)).scalar_one_or_none()
        if job is None:
            return None

        job.status = "running"
        job.claimed_by_worker_id = worker_id
        job.claim_token = uuid4()
        job.claimed_at = now
        job.lease_expires_at = now + timedelta(seconds=lease_seconds)
        job.attempt_count += 1
        job.updated_at = now

        if job.submission_id is not None:
            await self._session.execute(
                update(Submission)
                .where(
                    Submission.id == job.submission_id,
                    Submission.status == "queued",
                )
                .values(status="running", updated_at=now)
            )

        await self._session.execute(
            update(ExecutionWorker)
            .where(ExecutionWorker.worker_id == worker_id)
            .values(
                active_job_count=ExecutionWorker.active_job_count + 1,
                last_heartbeat_at=now,
                updated_at=now,
            )
        )
        await self._session.commit()
        await self._session.refresh(job)
        return job

    async def renew_job_lease(
        self,
        *,
        job_id: UUID,
        worker_id: str,
        claim_token: UUID,
        lease_seconds: int,
    ) -> tuple[bool, datetime | None]:
        """Extend an active job lease and refresh the worker heartbeat atomically."""
        now = datetime.now(UTC)
        new_lease = now + timedelta(seconds=lease_seconds)
        job_res = await self._session.execute(
            update(ExecutionJob)
            .where(
                ExecutionJob.id == job_id,
                ExecutionJob.status == "running",
                ExecutionJob.claimed_by_worker_id == worker_id,
                ExecutionJob.claim_token == claim_token,
                ExecutionJob.expires_at > now,
            )
            .values(lease_expires_at=new_lease, updated_at=now)
            .returning(ExecutionJob.lease_expires_at)
        )
        updated_lease = job_res.scalar_one_or_none()
        if updated_lease is None:
            await self._session.rollback()
            return False, None

        await self._session.execute(
            update(ExecutionWorker)
            .where(ExecutionWorker.worker_id == worker_id)
            .values(status="online", last_heartbeat_at=now, updated_at=now)
        )
        await self._session.commit()
        return True, updated_lease

    async def complete_job(
        self,
        *,
        job_id: UUID,
        worker_id: str,
        claim_token: UUID,
        outcomes: list[WorkerTestCaseOutcomeInput],
        engine_error: str | None,
        error_code: str | None,
        transport: str = "outbound_local_worker",
    ) -> tuple[ExecutionJob, Verdict | None]:
        now = datetime.now(UTC)
        job = (
            await self._session.execute(
                select(ExecutionJob).where(ExecutionJob.id == job_id).with_for_update()
            )
        ).scalar_one_or_none()
        if job is None:
            raise AppError(
                code="JOB_NOT_FOUND",
                message="Execution job was not found.",
                status_code=status.HTTP_404_NOT_FOUND,
            )
        if (
            job.status != "running"
            or job.claimed_by_worker_id != worker_id
            or job.claim_token != claim_token
        ):
            raise AppError(
                code="JOB_CLAIM_MISMATCH",
                message="Execution job is no longer leased to this worker token.",
                status_code=status.HTTP_409_CONFLICT,
            )

        overall_verdict: Verdict | None = None
        if engine_error:
            job.status = "failed"
            job.error_code = error_code or "EXECUTION_ENGINE_ERROR"
            job.error_message = engine_error[:500]
            job.completed_at = now
            job.result_json = {"engine_error": engine_error[:500]}
            overall_verdict = "internal_error"
            if job.submission_id is not None:
                await self._fail_submission_if_unfinished(
                    submission_id=job.submission_id,
                    verdict="internal_error",
                    engine_error=job.error_code.lower(),
                    user_message=(
                        "The local Judge0 sandbox could not complete this run. "
                        "Please verify Docker Judge0 is healthy and try again."
                    ),
                )
            await self._session.execute(
                update(ExecutionWorker)
                .where(ExecutionWorker.worker_id == worker_id)
                .values(
                    active_job_count=func.greatest(ExecutionWorker.active_job_count - 1, 0),
                    total_jobs_failed=ExecutionWorker.total_jobs_failed + 1,
                    last_error=engine_error[:500],
                    last_heartbeat_at=now,
                    updated_at=now,
                )
            )
            await self._session.commit()
            return job, overall_verdict

        # Reject duplicate resolved test_case_id outcomes BEFORE mutating job state (CR2-23).
        if job.job_type == "submission" and job.submission_id is not None:
            payload_tcs_check = job.payload_json.get("test_cases") or []
            allowed_check: dict[int, UUID | None] = {
                int(ptc.get("ordinal", 0)): (
                    UUID(str(ptc["test_case_id"])) if ptc.get("test_case_id") else None
                )
                for ptc in payload_tcs_check
            }
            seen_tc_ids: set[UUID] = set()
            for out in outcomes:
                resolved_tc_id = allowed_check.get(out.ordinal, out.test_case_id)
                if resolved_tc_id is not None:
                    if resolved_tc_id in seen_tc_ids:
                        raise ValueError(f"DUPLICATE_TEST_CASE_RESULT:{resolved_tc_id}")
                    seen_tc_ids.add(resolved_tc_id)

        serialized_outcomes = [o.model_dump(mode="json") for o in outcomes]
        job.status = "completed"
        job.completed_at = now
        job.result_json = {"outcomes": serialized_outcomes}
        job.error_code = None
        job.error_message = None

        if job.job_type == "submission" and job.submission_id is not None:
            sub = (
                await self._session.execute(
                    select(Submission).where(Submission.id == job.submission_id).with_for_update()
                )
            ).scalar_one_or_none()
            if sub is not None and sub.status not in ("completed", "failed"):
                verdicts: list[Verdict] = []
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

                # Build allowed test_case_id lookup from job payload to prevent spoofed IDs
                payload_tcs = job.payload_json.get("test_cases") or []
                allowed_tc_ids: dict[int, tuple[UUID | None, bool]] = {}
                for ptc in payload_tcs:
                    ord_val = int(ptc.get("ordinal", 0))
                    raw_id = ptc.get("test_case_id")
                    allowed_tc_ids[ord_val] = (
                        UUID(str(raw_id)) if raw_id else None,
                        bool(ptc.get("is_hidden", False)),
                    )

                for out in outcomes:
                    verdicts.append(out.verdict)
                    tc_id, tc_hidden = allowed_tc_ids.get(
                        out.ordinal, (out.test_case_id, out.is_hidden)
                    )
                    if tc_hidden:
                        hidden_total += 1
                        if out.verdict == "accepted":
                            hidden_passed += 1
                    else:
                        public_total += 1
                        if out.verdict == "accepted":
                            public_passed += 1
                        elif first_failing_public_ordinal is None:
                            first_failing_public_ordinal = out.ordinal

                    if out.verdict == "accepted":
                        passed_count += 1
                    if out.runtime_ms is not None:
                        max_runtime_ms = (
                            out.runtime_ms
                            if max_runtime_ms is None
                            else max(max_runtime_ms, out.runtime_ms)
                        )
                    if out.memory_kb is not None:
                        max_memory_kb = (
                            out.memory_kb
                            if max_memory_kb is None
                            else max(max_memory_kb, out.memory_kb)
                        )
                    if not tc_hidden and out.stderr and observed_stderr_snippet is None:
                        observed_stderr_snippet = out.stderr[:500]
                    if not tc_hidden and out.compile_output and observed_compile_snippet is None:
                        observed_compile_snippet = out.compile_output[:500]

                    if tc_id is not None:
                        self._session.add(
                            ExecutionResult(
                                submission_id=sub.id,
                                test_case_id=tc_id,
                                is_hidden=tc_hidden,
                                execution_provider=out.execution_provider,
                                judge0_token=out.token,
                                judge0_status_id=out.status_id,
                                verdict=out.verdict,
                                stdout=out.stdout,
                                stderr=out.stderr,
                                compile_output=out.compile_output,
                                runtime_ms=out.runtime_ms,
                                memory_kb=out.memory_kb,
                            )
                        )

                overall_verdict = _aggregate_verdict(verdicts)
                effective_provider = _resolve_outcomes_provider(outcomes, default="judge0")
                meta = job.payload_json.get("meta") or {}
                evidence: dict[str, Any] = {
                    "mode": meta.get("mode", "coding"),
                    "submission_kind": sub.submission_kind,
                    "language_slug": sub.language_slug,
                    "execution_provider": effective_provider,
                    "execution_transport": transport,
                    "fallback_used": effective_provider == "piston",
                    "overall_verdict": overall_verdict,
                    "public_passed": public_passed,
                    "public_total": public_total,
                    "hidden_passed": hidden_passed,
                    "hidden_total": hidden_total,
                    "first_failing_public_ordinal": first_failing_public_ordinal,
                    "has_compile_error": overall_verdict == "compilation_error",
                    "has_runtime_error": overall_verdict == "runtime_error",
                    "has_prediction": bool(sub.prediction_text and sub.prediction_text.strip()),
                    "has_explanation": bool(sub.explanation_text and sub.explanation_text.strip()),
                    "stderr_preview": observed_stderr_snippet,
                    "compile_output_preview": observed_compile_snippet,
                    "ai_diagnosis_ready_for_phase_4": True,
                }
                sub.status = "completed"
                sub.verdict = overall_verdict
                sub.passed_tests = passed_count
                sub.total_tests = len(outcomes) if outcomes else sub.total_tests
                sub.runtime_ms = max_runtime_ms
                sub.memory_kb = max_memory_kb
                sub.execution_provider = effective_provider
                sub.execution_evidence = evidence
                sub.updated_at = now
        elif outcomes:
            overall_verdict = _aggregate_verdict([o.verdict for o in outcomes])

        await self._session.execute(
            update(ExecutionWorker)
            .where(ExecutionWorker.worker_id == worker_id)
            .values(
                active_job_count=func.greatest(ExecutionWorker.active_job_count - 1, 0),
                total_jobs_completed=ExecutionWorker.total_jobs_completed + 1,
                last_heartbeat_at=now,
                updated_at=now,
            )
        )
        await self._session.commit()
        return job, overall_verdict

    async def release_job(
        self,
        *,
        job_id: UUID,
        worker_id: str,
        claim_token: UUID,
        reason: str,
        requeue: bool,
    ) -> ExecutionJob:
        now = datetime.now(UTC)
        job = (
            await self._session.execute(
                select(ExecutionJob).where(ExecutionJob.id == job_id).with_for_update()
            )
        ).scalar_one_or_none()
        if job is None:
            raise AppError(
                code="JOB_NOT_FOUND",
                message="Execution job was not found.",
                status_code=status.HTTP_404_NOT_FOUND,
            )
        if (
            job.status != "running"
            or job.claimed_by_worker_id != worker_id
            or job.claim_token != claim_token
        ):
            raise AppError(
                code="JOB_CLAIM_MISMATCH",
                message="Execution job is no longer leased to this worker token.",
                status_code=status.HTTP_409_CONFLICT,
            )

        if requeue and job.attempt_count < job.max_attempts and job.expires_at > now:
            job.status = "queued"
            job.claimed_by_worker_id = None
            job.claim_token = None
            job.lease_expires_at = None
            job.error_code = "WORKER_RELEASED_REQUEUED"
            job.error_message = reason[:200]
            if job.submission_id is not None:
                await self._session.execute(
                    update(Submission)
                    .where(Submission.id == job.submission_id, Submission.status == "running")
                    .values(status="queued", updated_at=now)
                )
        else:
            job.status = "failed"
            job.completed_at = now
            job.error_code = "WORKER_STOPPED"
            job.error_message = reason[:200]
            if job.submission_id is not None:
                await self._fail_submission_if_unfinished(
                    submission_id=job.submission_id,
                    verdict="internal_error",
                    engine_error="worker_stopped",
                    user_message="The local Judge0 runner stopped before finishing execution.",
                )

        await self._session.execute(
            update(ExecutionWorker)
            .where(ExecutionWorker.worker_id == worker_id)
            .values(
                active_job_count=func.greatest(ExecutionWorker.active_job_count - 1, 0),
                updated_at=now,
            )
        )
        await self._session.commit()
        return job

    async def get_job_by_id(self, job_id: UUID) -> ExecutionJob | None:
        stmt = (
            select(ExecutionJob)
            .where(ExecutionJob.id == job_id)
            .execution_options(populate_existing=True)
        )
        return (await self._session.execute(stmt)).scalar_one_or_none()

    async def get_job_for_submission(self, submission_id: UUID) -> ExecutionJob | None:
        stmt = (
            select(ExecutionJob)
            .where(ExecutionJob.submission_id == submission_id)
            .order_by(ExecutionJob.created_at.desc())
            .limit(1)
            .execution_options(populate_existing=True)
        )
        return (await self._session.execute(stmt)).scalar_one_or_none()

    async def cancel_submission_job(self, *, submission_id: UUID, user_id: UUID) -> UUID | None:
        now = datetime.now(UTC)
        job = (
            await self._session.execute(
                select(ExecutionJob)
                .where(
                    ExecutionJob.submission_id == submission_id,
                    ExecutionJob.requested_by == user_id,
                    ExecutionJob.status == "queued",
                )
                .with_for_update()
            )
        ).scalar_one_or_none()
        if job is None:
            return None
        cancelled_job_id = job.id
        job.status = "cancelled"
        job.completed_at = now
        job.error_code = "CANCELLED_BY_USER"
        job.error_message = "Execution was cancelled before starting."
        await self._fail_submission_if_unfinished(
            submission_id=submission_id,
            verdict="internal_error",
            engine_error="cancelled_by_user",
            user_message="Execution was cancelled before starting.",
        )
        await self._session.commit()
        return cancelled_job_id

    # --- Monthly Cloud Execution Quota & Durable Telemetry ---

    @staticmethod
    def _current_year_month(now: datetime | None = None) -> str:
        ref = now or datetime.now(UTC)
        return ref.strftime("%Y-%m")

    async def get_cloud_monthly_usage(
        self,
        *,
        provider: str = "onlinecompiler",
        year_month: str | None = None,
    ) -> CloudExecutionMonthlyUsage | None:
        ym = year_month or self._current_year_month()
        stmt = select(CloudExecutionMonthlyUsage).where(
            CloudExecutionMonthlyUsage.year_month == ym,
            CloudExecutionMonthlyUsage.provider == provider,
        )
        return (await self._session.execute(stmt)).scalar_one_or_none()

    async def try_reserve_cloud_quota(
        self,
        *,
        provider: str = "onlinecompiler",
        hard_limit: int = 90000,
        count: int = 1,
        year_month: str | None = None,
    ) -> tuple[bool, int]:
        """Atomically reserve `count` runs against the monthly hard ceiling in PostgreSQL."""
        ym = year_month or self._current_year_month()
        now = datetime.now(UTC)
        ensure_stmt = (
            pg_insert(CloudExecutionMonthlyUsage)
            .values(
                year_month=ym,
                provider=provider,
                runs_used=0,
                quota_limit=hard_limit,
                updated_at=now,
            )
            .on_conflict_do_nothing(
                index_elements=[
                    CloudExecutionMonthlyUsage.year_month,
                    CloudExecutionMonthlyUsage.provider,
                ]
            )
        )
        await self._session.execute(ensure_stmt)

        inc_stmt = (
            update(CloudExecutionMonthlyUsage)
            .where(
                CloudExecutionMonthlyUsage.year_month == ym,
                CloudExecutionMonthlyUsage.provider == provider,
                CloudExecutionMonthlyUsage.runs_used + count <= hard_limit,
            )
            .values(
                runs_used=CloudExecutionMonthlyUsage.runs_used + count,
                quota_limit=hard_limit,
                updated_at=now,
            )
            .returning(CloudExecutionMonthlyUsage.runs_used)
        )
        new_used = (await self._session.execute(inc_stmt)).scalar_one_or_none()
        if new_used is None:
            current_row = await self.get_cloud_monthly_usage(provider=provider, year_month=ym)
            await self._session.commit()
            return False, int(current_row.runs_used if current_row is not None else hard_limit)
        await self._session.commit()
        return True, int(new_used)

    async def release_cloud_quota(
        self,
        *,
        provider: str = "onlinecompiler",
        count: int = 1,
        year_month: str | None = None,
    ) -> None:
        """Release a previously reserved monthly quota unit after a confirmed provider refusal."""
        if count <= 0:
            return
        ym = year_month or self._current_year_month()
        now = datetime.now(UTC)
        stmt = (
            update(CloudExecutionMonthlyUsage)
            .where(
                CloudExecutionMonthlyUsage.year_month == ym,
                CloudExecutionMonthlyUsage.provider == provider,
            )
            .values(
                runs_used=func.greatest(CloudExecutionMonthlyUsage.runs_used - count, 0),
                updated_at=now,
            )
        )
        await self._session.execute(stmt)
        await self._session.commit()

    async def claim_next_cloud_job(
        self,
        *,
        lease_seconds: int,
    ) -> ExecutionJob | None:
        """Atomically claim the oldest cloud-eligible queued job via FOR UPDATE SKIP LOCKED."""
        now = datetime.now(UTC)
        stmt = (
            select(ExecutionJob)
            .where(
                ExecutionJob.status == "queued",
                ExecutionJob.expires_at > now,
                or_(
                    ExecutionJob.payload_json["cloud_eligible"].astext == "true",
                    ExecutionJob.payload_json["direct_fallback_allowed"].astext == "true",
                ),
            )
            .order_by(ExecutionJob.created_at.asc())
            .with_for_update(skip_locked=True)
            .limit(1)
        )
        job = (await self._session.execute(stmt)).scalar_one_or_none()
        if job is None:
            return None

        job.status = "running"
        job.claimed_by_worker_id = None
        job.claim_token = uuid4()
        job.claimed_at = now
        job.lease_expires_at = now + timedelta(seconds=lease_seconds)
        job.attempt_count += 1
        job.updated_at = now

        if job.submission_id is not None:
            await self._session.execute(
                update(Submission)
                .where(
                    Submission.id == job.submission_id,
                    Submission.status == "queued",
                )
                .values(status="running", updated_at=now)
            )
        await self._session.commit()
        await self._session.refresh(job)
        return job

    async def renew_cloud_job_lease(
        self,
        *,
        job_id: UUID,
        claim_token: UUID,
        lease_seconds: int,
    ) -> bool:
        """Extend the lease on a cloud-claimed durable execution job."""
        now = datetime.now(UTC)
        new_lease = now + timedelta(seconds=lease_seconds)
        res = await self._session.execute(
            update(ExecutionJob)
            .where(
                ExecutionJob.id == job_id,
                ExecutionJob.status == "running",
                ExecutionJob.claimed_by_worker_id.is_(None),
                ExecutionJob.claim_token == claim_token,
                ExecutionJob.expires_at > now,
            )
            .values(lease_expires_at=new_lease, updated_at=now)
            .returning(ExecutionJob.id)
        )
        updated = res.scalar_one_or_none()
        if updated is None:
            await self._session.rollback()
            return False
        await self._session.commit()
        return True

    async def complete_cloud_job(
        self,
        *,
        job_id: UUID,
        claim_token: UUID,
        outcomes: list[WorkerTestCaseOutcomeInput],
        engine_error: str | None,
        error_code: str | None,
        transport: str = "cloud_onlinecompiler",
    ) -> tuple[ExecutionJob, Verdict | None]:
        """Atomically persist cloud execution outcomes onto ExecutionJob + Submission."""
        job = (
            await self._session.execute(
                select(ExecutionJob).where(ExecutionJob.id == job_id).with_for_update()
            )
        ).scalar_one_or_none()
        if job is None:
            raise AppError(
                code="JOB_NOT_FOUND",
                message="Execution job was not found.",
                status_code=status.HTTP_404_NOT_FOUND,
            )
        now = datetime.now(UTC)
        if (
            job.status != "running"
            or job.claimed_by_worker_id is not None
            or job.claim_token != claim_token
            or job.expires_at <= now
        ):
            raise AppError(
                code="JOB_CLAIM_MISMATCH",
                message="Execution job has expired or is no longer leased to this cloud token.",
                status_code=status.HTTP_409_CONFLICT,
            )

        overall_verdict: Verdict | None = None
        if engine_error:
            job.status = "failed"
            job.error_code = error_code or "EXECUTION_SERVICE_UNAVAILABLE"
            job.error_message = engine_error[:500]
            job.completed_at = now
            job.result_json = {"engine_error": engine_error[:500]}
            overall_verdict = "internal_error"
            if job.submission_id is not None:
                await self._fail_submission_if_unfinished(
                    submission_id=job.submission_id,
                    verdict="internal_error",
                    engine_error=job.error_code.lower(),
                    user_message=engine_error[:300],
                )
            await self._session.commit()
            return job, overall_verdict

        serialized_outcomes = [o.model_dump(mode="json") for o in outcomes]
        job.status = "completed"
        job.completed_at = now
        job.result_json = {"outcomes": serialized_outcomes}
        job.error_code = None
        job.error_message = None

        if job.job_type == "submission" and job.submission_id is not None:
            sub = (
                await self._session.execute(
                    select(Submission).where(Submission.id == job.submission_id).with_for_update()
                )
            ).scalar_one_or_none()
            if sub is not None and sub.status not in ("completed", "failed"):
                verdicts: list[Verdict] = []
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

                payload_tcs = job.payload_json.get("test_cases") or []
                allowed_tc_ids: dict[int, tuple[UUID | None, bool]] = {}
                for ptc in payload_tcs:
                    ord_val = int(ptc.get("ordinal", 0))
                    raw_id = ptc.get("test_case_id")
                    allowed_tc_ids[ord_val] = (
                        UUID(str(raw_id)) if raw_id else None,
                        bool(ptc.get("is_hidden", False)),
                    )

                for out in outcomes:
                    verdicts.append(out.verdict)
                    tc_id, tc_hidden = allowed_tc_ids.get(
                        out.ordinal, (out.test_case_id, out.is_hidden)
                    )
                    if tc_hidden:
                        hidden_total += 1
                        if out.verdict == "accepted":
                            hidden_passed += 1
                    else:
                        public_total += 1
                        if out.verdict == "accepted":
                            public_passed += 1
                        elif first_failing_public_ordinal is None:
                            first_failing_public_ordinal = out.ordinal

                    if out.verdict == "accepted":
                        passed_count += 1
                    if out.runtime_ms is not None:
                        max_runtime_ms = (
                            out.runtime_ms
                            if max_runtime_ms is None
                            else max(max_runtime_ms, out.runtime_ms)
                        )
                    if out.memory_kb is not None:
                        max_memory_kb = (
                            out.memory_kb
                            if max_memory_kb is None
                            else max(max_memory_kb, out.memory_kb)
                        )
                    if not tc_hidden and out.stderr and observed_stderr_snippet is None:
                        observed_stderr_snippet = out.stderr[:500]
                    if not tc_hidden and out.compile_output and observed_compile_snippet is None:
                        observed_compile_snippet = out.compile_output[:500]

                    if tc_id is not None:
                        self._session.add(
                            ExecutionResult(
                                submission_id=sub.id,
                                test_case_id=tc_id,
                                is_hidden=tc_hidden,
                                execution_provider=out.execution_provider,
                                judge0_token=out.token,
                                judge0_status_id=out.status_id,
                                verdict=out.verdict,
                                stdout=out.stdout,
                                stderr=out.stderr,
                                compile_output=out.compile_output,
                                runtime_ms=out.runtime_ms,
                                memory_kb=out.memory_kb,
                            )
                        )

                overall_verdict = _aggregate_verdict(verdicts)
                effective_provider = _resolve_outcomes_provider(outcomes, default="onlinecompiler")
                meta = job.payload_json.get("meta") or {}
                evidence: dict[str, Any] = {
                    "mode": meta.get("mode", "coding"),
                    "submission_kind": sub.submission_kind,
                    "language_slug": sub.language_slug,
                    "execution_provider": effective_provider,
                    "execution_transport": transport,
                    "fallback_used": effective_provider != "onlinecompiler",
                    "overall_verdict": overall_verdict,
                    "public_passed": public_passed,
                    "public_total": public_total,
                    "hidden_passed": hidden_passed,
                    "hidden_total": hidden_total,
                    "first_failing_public_ordinal": first_failing_public_ordinal,
                    "has_compile_error": overall_verdict == "compilation_error",
                    "has_runtime_error": overall_verdict == "runtime_error",
                    "has_prediction": bool(sub.prediction_text and sub.prediction_text.strip()),
                    "has_explanation": bool(sub.explanation_text and sub.explanation_text.strip()),
                    "stderr_preview": observed_stderr_snippet,
                    "compile_output_preview": observed_compile_snippet,
                    "ai_diagnosis_ready_for_phase_4": True,
                }
                sub.status = "completed"
                sub.verdict = overall_verdict
                sub.passed_tests = passed_count
                sub.total_tests = len(outcomes) if outcomes else sub.total_tests
                sub.runtime_ms = max_runtime_ms
                sub.memory_kb = max_memory_kb
                sub.execution_provider = effective_provider
                sub.execution_evidence = evidence
                sub.updated_at = now
        elif outcomes:
            overall_verdict = _aggregate_verdict([o.verdict for o in outcomes])

        await self._session.commit()
        return job, overall_verdict

    async def handoff_cloud_job_to_backup(
        self,
        *,
        job_id: UUID,
        claim_token: UUID,
        reason: str,
        error_code: str,
        requeue_for_backup: bool,
        cloud_still_eligible: bool = False,
    ) -> ExecutionJob:
        """Requeue a cloud-claimed job for backup workers (or shutdown recovery) or fail clearly."""
        job = (
            await self._session.execute(
                select(ExecutionJob).where(ExecutionJob.id == job_id).with_for_update()
            )
        ).scalar_one_or_none()
        if job is None:
            raise AppError(
                code="JOB_NOT_FOUND",
                message="Execution job was not found.",
                status_code=status.HTTP_404_NOT_FOUND,
            )
        now = datetime.now(UTC)
        if (
            job.status != "running"
            or job.claimed_by_worker_id is not None
            or job.claim_token != claim_token
            or job.expires_at <= now
        ):
            raise AppError(
                code="JOB_CLAIM_MISMATCH",
                message="Execution job has expired or is no longer leased to this cloud token.",
                status_code=status.HTTP_409_CONFLICT,
            )

        if requeue_for_backup and job.attempt_count < job.max_attempts and job.expires_at > now:
            updated_payload = dict(job.payload_json or {})
            updated_payload["cloud_eligible"] = cloud_still_eligible
            if not cloud_still_eligible:
                updated_payload["cloud_fallback_reason"] = error_code[:64]
            job.payload_json = updated_payload
            job.status = "queued"
            job.claimed_by_worker_id = None
            job.claim_token = None
            job.lease_expires_at = None
            job.error_code = error_code[:64]
            job.error_message = reason[:200]
            if job.submission_id is not None:
                await self._session.execute(
                    update(Submission)
                    .where(Submission.id == job.submission_id, Submission.status == "running")
                    .values(status="queued", updated_at=now)
                )
        else:
            job.status = "failed"
            job.completed_at = now
            job.error_code = error_code[:64]
            job.error_message = reason[:500]
            if job.submission_id is not None:
                await self._fail_submission_if_unfinished(
                    submission_id=job.submission_id,
                    verdict="internal_error",
                    engine_error=error_code.lower(),
                    user_message=reason[:300],
                )
        job.updated_at = now
        await self._session.commit()
        return job

    async def record_cloud_success(
        self,
        *,
        provider: str = "onlinecompiler",
        hard_limit: int = 90000,
        year_month: str | None = None,
    ) -> CloudExecutionMonthlyUsage:
        ym = year_month or self._current_year_month()
        now = datetime.now(UTC)
        stmt = (
            pg_insert(CloudExecutionMonthlyUsage)
            .values(
                year_month=ym,
                provider=provider,
                runs_used=0,
                quota_limit=hard_limit,
                last_success_at=now,
                updated_at=now,
            )
            .on_conflict_do_update(
                index_elements=[
                    CloudExecutionMonthlyUsage.year_month,
                    CloudExecutionMonthlyUsage.provider,
                ],
                set_={
                    "quota_limit": hard_limit,
                    "last_success_at": now,
                    "updated_at": now,
                },
            )
            .returning(CloudExecutionMonthlyUsage)
        )
        row = (await self._session.execute(stmt)).scalar_one()
        await self._session.commit()
        return row

    async def record_cloud_error(
        self,
        *,
        provider: str = "onlinecompiler",
        error_code: str,
        error_message: str,
        hard_limit: int = 90000,
        year_month: str | None = None,
    ) -> CloudExecutionMonthlyUsage:
        ym = year_month or self._current_year_month()
        now = datetime.now(UTC)
        safe_code = (error_code or "CLOUD_ERROR")[:64]
        safe_msg = (error_message or "Cloud execution provider error.")[:400]
        stmt = (
            pg_insert(CloudExecutionMonthlyUsage)
            .values(
                year_month=ym,
                provider=provider,
                runs_used=0,
                quota_limit=hard_limit,
                last_error_at=now,
                last_error_code=safe_code,
                last_error_message=safe_msg,
                updated_at=now,
            )
            .on_conflict_do_update(
                index_elements=[
                    CloudExecutionMonthlyUsage.year_month,
                    CloudExecutionMonthlyUsage.provider,
                ],
                set_={
                    "quota_limit": hard_limit,
                    "last_error_at": now,
                    "last_error_code": safe_code,
                    "last_error_message": safe_msg,
                    "updated_at": now,
                },
            )
            .returning(CloudExecutionMonthlyUsage)
        )
        row = (await self._session.execute(stmt)).scalar_one()
        await self._session.commit()
        return row

    async def sync_provider_usage_snapshot(
        self,
        *,
        provider: str = "onlinecompiler",
        month: str,
        submissions: int,
        monthly_limit: int,
        remaining: int,
        resets_at: datetime | None,
        hard_limit: int = 90000,
    ) -> CloudExecutionMonthlyUsage:
        now = datetime.now(UTC)
        stmt = (
            pg_insert(CloudExecutionMonthlyUsage)
            .values(
                year_month=month,
                provider=provider,
                runs_used=0,
                quota_limit=hard_limit,
                provider_reported_submissions=max(0, submissions),
                provider_reported_limit=max(1, monthly_limit),
                provider_reported_remaining=max(0, remaining),
                provider_resets_at=resets_at,
                updated_at=now,
            )
            .on_conflict_do_update(
                index_elements=[
                    CloudExecutionMonthlyUsage.year_month,
                    CloudExecutionMonthlyUsage.provider,
                ],
                set_={
                    "quota_limit": hard_limit,
                    "provider_reported_submissions": max(0, submissions),
                    "provider_reported_limit": max(1, monthly_limit),
                    "provider_reported_remaining": max(0, remaining),
                    "provider_resets_at": resets_at,
                    "updated_at": now,
                },
            )
            .returning(CloudExecutionMonthlyUsage)
        )
        row = (await self._session.execute(stmt)).scalar_one()
        await self._session.commit()
        return row
