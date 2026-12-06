"""Service orchestrating outbound execution worker availability, claiming, and result ingestion."""

from __future__ import annotations

from datetime import UTC, datetime
from uuid import UUID

from fastapi import status

from app.core.config import Settings
from app.core.database import get_db_manager
from app.core.errors import AppError
from app.integrations.judge0.client import is_judge0_configured
from app.integrations.onlinecompiler.client import (
    CloudReadinessState,
    HttpOnlineCompilerClient,
    is_onlinecompiler_configured,
)
from app.integrations.piston.client import is_piston_configured
from app.repositories.execution_queue import ExecutionQueueRepository
from app.schemas.execution_queue import (
    ExecutionAvailabilityResponse,
    WorkerClaimedJobResponse,
    WorkerClaimRequest,
    WorkerClaimResponse,
    WorkerHeartbeatRequest,
    WorkerHeartbeatResponse,
    WorkerJobReleaseRequest,
    WorkerJobRenewRequest,
    WorkerJobRenewResponse,
    WorkerJobResultRequest,
    WorkerJobResultResponse,
    WorkerJobTestCasePayload,
    WorkerOfflineRequest,
)
from app.services.execution.queue_hub import ExecutionQueueHub, get_execution_queue_hub


def is_worker_queue_mode(settings: Settings) -> bool:
    return (settings.judge0_auth_mode or "auto").strip().lower() == "worker_queue"


class ExecutionWorkerService:
    """Handles outbound worker heartbeats, transactional claiming, and execution observability."""

    def __init__(
        self,
        *,
        repo: ExecutionQueueRepository,
        settings: Settings,
        hub: ExecutionQueueHub | None = None,
    ) -> None:
        self._repo = repo
        self._settings = settings
        self._hub = hub or get_execution_queue_hub()

    async def get_availability(self) -> ExecutionAvailabilityResponse:
        cloud_configured = is_onlinecompiler_configured(self._settings)
        cloud_ready = False
        cloud_state: CloudReadinessState = "not_configured"
        cloud_detail = ""
        cloud_quota_remaining: int | None = None
        cloud_monthly_limit: int | None = None
        if cloud_configured:
            local_used: int | None = None
            lookup_usage = getattr(self._repo, "get_cloud_monthly_usage", None)
            if callable(lookup_usage):
                try:
                    usage_row = await lookup_usage(provider="onlinecompiler")
                    if usage_row is not None:
                        local_used = int(getattr(usage_row, "runs_used", 0))
                except Exception:
                    local_used = None
            oc_db_manager = get_db_manager() if self._settings.app_env != "test" else None
            oc_client = HttpOnlineCompilerClient(self._settings, db_manager=oc_db_manager)
            readiness = await oc_client.verify_readiness(local_monthly_used=local_used)
            cloud_ready = readiness.ready
            cloud_state = readiness.state
            cloud_detail = readiness.detail
            if readiness.usage is not None:
                cloud_quota_remaining = readiness.usage.remaining
                cloud_monthly_limit = readiness.usage.monthly_limit

        active_workers = 0
        last_hb: datetime | None = None
        queue_depth = 0
        if is_worker_queue_mode(self._settings):
            await self._repo.sweep_expired_and_stale_jobs()
            active_workers, last_hb, queue_depth = await self._repo.get_online_workers_summary(
                heartbeat_ttl_seconds=self._settings.execution_worker_heartbeat_ttl_seconds
            )

        if cloud_ready:
            return ExecutionAvailabilityResponse(
                mode="cloud_onlinecompiler",
                available=True,
                worker_online=active_workers > 0,
                active_workers=active_workers,
                queue_depth=queue_depth,
                last_heartbeat_at=last_hb,
                primary_provider="onlinecompiler",
                cloud_available=True,
                cloud_readiness_state=cloud_state,
                cloud_quota_remaining=cloud_quota_remaining,
                cloud_monthly_limit=cloud_monthly_limit,
                pc_independent=True,
                message=(
                    "Cloud code execution (OnlineCompiler.io) is verified healthy and ready for "
                    "Python, JavaScript, C, C++, and Java."
                ),
            )

        if is_worker_queue_mode(self._settings):
            online = active_workers > 0
            return ExecutionAvailabilityResponse(
                mode="worker_queue",
                available=online,
                worker_online=online,
                active_workers=active_workers,
                queue_depth=queue_depth,
                last_heartbeat_at=last_hb,
                primary_provider="judge0" if online else "none",
                cloud_available=False,
                cloud_readiness_state=cloud_state,
                cloud_quota_remaining=cloud_quota_remaining,
                cloud_monthly_limit=cloud_monthly_limit,
                pc_independent=False,
                message=(
                    "Local backup execution worker is online and ready for Python, JavaScript, "
                    "C, C++, and Java."
                    if online
                    else (
                        f"Code execution is unavailable: cloud status is {cloud_state} "
                        f"({cloud_detail or 'unverified'}) and no backup worker is online."
                        if cloud_configured
                        else (
                            "Code execution is currently unavailable because no execution worker "
                            "is online. Retry shortly or start ThinkFirst Code Runner on the "
                            "host PC."
                        )
                    )
                ),
            )

        if is_judge0_configured(self._settings) or is_piston_configured(self._settings):
            return ExecutionAvailabilityResponse(
                mode="direct_judge0",
                available=True,
                worker_online=True,
                active_workers=1,
                queue_depth=0,
                last_heartbeat_at=datetime.now(UTC),
                primary_provider="judge0" if is_judge0_configured(self._settings) else "piston",
                cloud_available=False,
                cloud_readiness_state=cloud_state,
                cloud_quota_remaining=cloud_quota_remaining,
                cloud_monthly_limit=cloud_monthly_limit,
                pc_independent=False,
                message="Direct Judge0 sandbox execution is configured.",
            )

        return ExecutionAvailabilityResponse(
            mode="disabled",
            available=False,
            worker_online=False,
            active_workers=0,
            queue_depth=0,
            last_heartbeat_at=None,
            primary_provider="none",
            cloud_available=False,
            cloud_readiness_state=cloud_state,
            cloud_quota_remaining=cloud_quota_remaining,
            cloud_monthly_limit=cloud_monthly_limit,
            pc_independent=False,
            message=(
                "Live code execution is temporarily unavailable while the sandbox is offline. "
                "You can still read lessons, save revisions, and complete diagnostics."
            ),
        )

    async def heartbeat(
        self, *, worker_id: str, payload: WorkerHeartbeatRequest
    ) -> WorkerHeartbeatResponse:
        await self._repo.sweep_expired_and_stale_jobs()
        worker = await self._repo.upsert_worker_heartbeat(
            worker_id=worker_id,
            display_name=payload.display_name,
            judge0_version=payload.judge0_version,
            supported_languages=payload.supported_languages,
            active_job_count=payload.active_job_count,
            last_error=payload.last_error,
        )
        _, _, queue_depth = await self._repo.get_online_workers_summary(
            heartbeat_ttl_seconds=self._settings.execution_worker_heartbeat_ttl_seconds
        )
        last_completed_at: datetime | None = None
        lookup_completed = getattr(self._repo, "get_worker_last_completed_job_at", None)
        if callable(lookup_completed):
            candidate = await lookup_completed(worker_id=worker.worker_id)
            if isinstance(candidate, datetime):
                last_completed_at = candidate
        cloud_state: CloudReadinessState = "not_configured"
        cloud_quota_remaining: int | None = None
        cloud_monthly_limit: int | None = None
        cloud_ready = False
        if is_onlinecompiler_configured(self._settings):
            local_used_hb: int | None = None
            lookup_u = getattr(self._repo, "get_cloud_monthly_usage", None)
            if callable(lookup_u):
                try:
                    u_row = await lookup_u(provider="onlinecompiler")
                    if u_row is not None:
                        local_used_hb = int(getattr(u_row, "runs_used", 0))
                except Exception:
                    local_used_hb = None
            oc_db_manager = get_db_manager() if self._settings.app_env != "test" else None
            readiness_hb = await HttpOnlineCompilerClient(
                self._settings, db_manager=oc_db_manager
            ).verify_readiness(local_monthly_used=local_used_hb)
            cloud_state = readiness_hb.state
            cloud_ready = readiness_hb.ready
            if readiness_hb.usage is not None:
                cloud_quota_remaining = readiness_hb.usage.remaining
                cloud_monthly_limit = readiness_hb.usage.monthly_limit
        return WorkerHeartbeatResponse(
            worker_id=worker.worker_id,
            status="online",
            queue_depth=queue_depth,
            server_time=datetime.now(UTC),
            last_completed_job_at=last_completed_at,
            cloud_readiness_state=cloud_state,
            cloud_quota_remaining=cloud_quota_remaining,
            cloud_monthly_limit=cloud_monthly_limit,
            pc_independent=cloud_ready,
        )

    async def claim_job(
        self, *, worker_id: str, payload: WorkerClaimRequest
    ) -> WorkerClaimResponse:
        await self._repo.sweep_expired_and_stale_jobs()
        await self._repo.upsert_worker_heartbeat(
            worker_id=worker_id,
            display_name=payload.display_name,
            judge0_version=payload.judge0_version,
            supported_languages=payload.supported_languages,
        )

        job = await self._repo.claim_next_job(
            worker_id=worker_id,
            lease_seconds=self._settings.execution_job_lease_seconds,
        )
        if job is None and payload.wait_seconds > 0:
            # Release DB transaction before long-polling wait so no idle-in-transaction
            # connection is held open during wait_for_new_job (CR-23).
            session = getattr(self._repo, "_session", None)
            if session is not None and hasattr(session, "rollback"):
                await session.rollback()
            woken = await self._hub.wait_for_new_job(float(payload.wait_seconds))
            if woken:
                job = await self._repo.claim_next_job(
                    worker_id=worker_id,
                    lease_seconds=self._settings.execution_job_lease_seconds,
                )

        if job is None:
            return WorkerClaimResponse(job=None, poll_after_seconds=2.0)

        assert job.claim_token is not None
        raw_tcs = job.payload_json.get("test_cases") or []
        tcs = [WorkerJobTestCasePayload.model_validate(item) for item in raw_tcs]
        return WorkerClaimResponse(
            job=WorkerClaimedJobResponse(
                job_id=job.id,
                job_type=job.job_type,
                submission_id=job.submission_id,
                claim_token=job.claim_token,
                language_slug=job.language_slug,
                judge0_language_id=job.judge0_language_id,
                source_code=str(job.payload_json.get("source_code", "")),
                cpu_time_limit_seconds=float(job.payload_json.get("cpu_time_limit_seconds", 2.0)),
                memory_limit_kb=int(job.payload_json.get("memory_limit_kb", 131072)),
                test_cases=tcs,
                expires_at=job.expires_at,
            ),
            poll_after_seconds=0.2,
        )

    async def submit_result(
        self, *, worker_id: str, job_id: UUID, payload: WorkerJobResultRequest
    ) -> WorkerJobResultResponse:
        try:
            job, overall_verdict = await self._repo.complete_job(
                job_id=job_id,
                worker_id=worker_id,
                claim_token=payload.claim_token,
                outcomes=payload.outcomes,
                engine_error=payload.engine_error,
                error_code=payload.error_code,
            )
        except ValueError as exc:
            if str(exc).startswith("DUPLICATE_TEST_CASE_RESULT:"):
                raise AppError(
                    code="DUPLICATE_TEST_CASE_RESULT",
                    message="Worker job result contains duplicate outcomes for the same test case.",
                    status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                ) from exc
            raise
        self._hub.notify_job_done(job.id)
        return WorkerJobResultResponse(
            job_id=job.id,
            status=job.status,
            submission_id=job.submission_id,
            verdict=overall_verdict,
        )

    async def release_job(
        self, *, worker_id: str, job_id: UUID, payload: WorkerJobReleaseRequest
    ) -> WorkerJobResultResponse:
        job = await self._repo.release_job(
            job_id=job_id,
            worker_id=worker_id,
            claim_token=payload.claim_token,
            reason=payload.reason,
            requeue=payload.requeue,
        )
        if job.status == "queued":
            self._hub.notify_new_job()
        else:
            self._hub.notify_job_done(job.id)
        return WorkerJobResultResponse(
            job_id=job.id,
            status=job.status,
            submission_id=job.submission_id,
            verdict=None,
        )

    async def renew_job_lease(
        self, *, worker_id: str, job_id: UUID, payload: WorkerJobRenewRequest
    ) -> WorkerJobRenewResponse:
        renewed, lease_expires_at = await self._repo.renew_job_lease(
            job_id=job_id,
            worker_id=worker_id,
            claim_token=payload.claim_token,
            lease_seconds=self._settings.execution_job_lease_seconds,
        )
        return WorkerJobRenewResponse(
            job_id=job_id,
            renewed=renewed,
            lease_expires_at=lease_expires_at,
        )

    async def mark_offline(self, *, worker_id: str, payload: WorkerOfflineRequest) -> None:
        await self._repo.mark_worker_offline(worker_id=worker_id, reason=payload.reason)
