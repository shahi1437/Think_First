"""Durable PostgreSQL-backed cloud execution consumer running inside FastAPI lifespan.

Design & Safety Invariants (CR-10, CR-06, CR-29..32, Phase 5):
- Preserves the non-blocking asynchronous submission contract (`wait_for_completion=False`)
  by draining `public.execution_jobs` rows marked `cloud_eligible` or `direct_fallback_allowed`
  using atomic `FOR UPDATE SKIP LOCKED` claiming, active lease renewal through fallback and
  finalization, lost-lease dispatch abort, and abandoned-job recovery.
- Survives service restarts cleanly: interrupted jobs expire their lease and are automatically
  re-queued on startup via `sweep_expired_and_stale_jobs()`.
- Never registers in `public.execution_workers` so local backup worker telemetry remains
  strictly truthful when the user's PC is offline.
- On cloud outage, quota ceiling, invalid credentials, open circuit, or limit ineligibility,
  tries configured direct Judge0 -> Piston outage-only fallback, or hands the job off to an
  online external Judge0 worker, or fails clearly when no capable provider exists.
"""

from __future__ import annotations

import asyncio
import contextlib
import threading
import time
from uuid import UUID

from app.core.config import Settings
from app.core.database import DatabaseManager, get_db_manager
from app.core.errors import AppError
from app.core.logging import get_logger
from app.integrations.execution.router import ResilientExecutionClient
from app.integrations.judge0.client import HttpJudge0Client, is_judge0_configured
from app.integrations.onlinecompiler.client import (
    HttpOnlineCompilerClient,
    is_onlinecompiler_configured,
)
from app.integrations.piston.client import HttpPistonClient, is_piston_configured
from app.models.execution_queue import ExecutionJob
from app.repositories.execution_queue import ExecutionQueueRepository
from app.schemas.execution_queue import WorkerTestCaseOutcomeInput
from app.services.execution.queue_hub import ExecutionQueueHub, get_execution_queue_hub

logger = get_logger(__name__)

_CLOUD_REGISTRY_LOCK = threading.Lock()
_ACTIVE_CLOUD_CONSUMER: CloudExecutionConsumer | None = None

_CLOUD_HANDOFF_ERROR_CODES = frozenset(
    {
        "EXECUTION_SERVICE_UNAVAILABLE",
        "EXECUTION_RATE_LIMITED",
        "EXECUTION_QUOTA_EXCEEDED",
        "EXECUTION_SERVICE_ERROR",
        "EXECUTION_LIMITS_UNSUPPORTED_BY_CLOUD",
    }
)


class CloudExecutionConsumer:
    """Bounded durable consumer that executes cloud-eligible `execution_jobs` via OnlineCompiler."""

    def __init__(
        self,
        *,
        settings: Settings,
        db_manager: DatabaseManager | None = None,
        hub: ExecutionQueueHub | None = None,
        cloud_client: HttpOnlineCompilerClient | None = None,
    ) -> None:
        self._settings = settings
        self._db_manager = db_manager
        self._hub = hub or get_execution_queue_hub()
        self._cloud_client = cloud_client
        self._concurrency = max(1, min(settings.onlinecompiler_max_concurrent_requests, 4))
        self._poll_seconds = 2.0
        self._stop_event = asyncio.Event()
        self._task: asyncio.Task[None] | None = None
        self._inflight_tasks: set[asyncio.Task[None]] = set()
        self._semaphore = asyncio.Semaphore(self._concurrency)

    @property
    def is_running(self) -> bool:
        return self._task is not None and not self._task.done()

    def _manager(self) -> DatabaseManager:
        return self._db_manager or get_db_manager()

    def _client(self) -> HttpOnlineCompilerClient:
        if self._cloud_client is not None:
            return self._cloud_client
        return HttpOnlineCompilerClient(self._settings, db_manager=self._manager())

    async def _lease_keeper(
        self,
        *,
        job_id: UUID,
        claim_token: UUID,
        done_event: asyncio.Event,
        lease_lost_event: asyncio.Event,
    ) -> None:
        interval = max(5.0, min(float(self._settings.execution_job_lease_seconds) * 0.4, 15.0))
        while not done_event.is_set():
            try:
                await asyncio.wait_for(done_event.wait(), timeout=interval)
                return
            except TimeoutError:
                pass
            try:
                async with self._manager().session_scope() as session:
                    repo = ExecutionQueueRepository(session)
                    renewed = await repo.renew_cloud_job_lease(
                        job_id=job_id,
                        claim_token=claim_token,
                        lease_seconds=self._settings.execution_job_lease_seconds,
                    )
                    if not renewed:
                        lease_lost_event.set()
                        logger.warning("cloud_consumer_lease_lost", job_id=str(job_id))
                        return
            except Exception as exc:
                logger.warning(
                    "cloud_consumer_lease_renew_failed",
                    job_id=str(job_id),
                    error_type=type(exc).__name__,
                )

    async def _run_direct_fallback(
        self,
        *,
        job: ExecutionJob,
        source_code: str,
        cpu_limit: float,
        mem_limit: int,
        test_cases: list[dict[str, object]],
        lease_lost_event: asyncio.Event,
    ) -> tuple[list[WorkerTestCaseOutcomeInput] | None, str]:
        """Try configured direct Judge0 -> Piston via outage-only ResilientExecutionClient."""
        has_j0 = is_judge0_configured(self._settings)
        has_piston = is_piston_configured(self._settings)
        if not has_j0 and not has_piston:
            return None, "direct_fallback"

        primary = HttpJudge0Client(self._settings)
        fallback = HttpPistonClient(self._settings) if has_piston else None
        router = ResilientExecutionClient(
            cloud=None,
            primary=primary,
            fallback=fallback,
            settings=self._settings,
            lease_lost_event=lease_lost_event,
        )

        outcomes: list[WorkerTestCaseOutcomeInput] = []
        used_piston = False
        try:
            for tc in test_cases:
                if lease_lost_event.is_set():
                    return None, "lease_lost"
                res = await router.execute_test_case(
                    source_code=source_code,
                    judge0_language_id=job.judge0_language_id,
                    stdin=str(tc.get("stdin", "")),
                    expected_output=str(tc.get("expected_output", "")),
                    cpu_time_limit_seconds=cpu_limit,
                    memory_limit_kb=mem_limit,
                    language_slug=job.language_slug,
                )
                if res.execution_provider == "piston":
                    used_piston = True
                raw_tc_id = tc.get("test_case_id")
                outcomes.append(
                    WorkerTestCaseOutcomeInput(
                        test_case_id=UUID(str(raw_tc_id)) if raw_tc_id else None,
                        ordinal=int(str(tc.get("ordinal", 1))),
                        is_hidden=bool(tc.get("is_hidden", False)),
                        token=res.token,
                        status_id=res.status_id,
                        status_description=res.status_description,
                        verdict=res.verdict,
                        stdout=res.stdout[:131072] if res.stdout is not None else None,
                        stderr=res.stderr[:131072] if res.stderr is not None else None,
                        compile_output=(
                            res.compile_output[:131072] if res.compile_output is not None else None
                        ),
                        runtime_ms=res.runtime_ms,
                        memory_kb=res.memory_kb,
                        execution_provider=res.execution_provider,
                    )
                )
                if res.verdict == "compilation_error":
                    for rem in test_cases[len(outcomes) :]:
                        rem_raw_id = rem.get("test_case_id")
                        outcomes.append(
                            WorkerTestCaseOutcomeInput(
                                test_case_id=UUID(str(rem_raw_id)) if rem_raw_id else None,
                                ordinal=int(str(rem.get("ordinal", 1))),
                                is_hidden=bool(rem.get("is_hidden", False)),
                                token=res.token,
                                status_id=res.status_id,
                                status_description=res.status_description,
                                verdict="compilation_error",
                                stdout=None,
                                stderr=None,
                                compile_output=(
                                    res.compile_output[:131072]
                                    if res.compile_output is not None
                                    else None
                                ),
                                runtime_ms=None,
                                memory_kb=None,
                                execution_provider=res.execution_provider,
                            )
                        )
                    break
            return outcomes, ("piston_fallback" if used_piston else "direct_judge0_fallback")
        except Exception:
            return None, "direct_fallback"

    async def execute_claimed_job(self, job: ExecutionJob) -> None:
        """Run all test cases for a claimed job while keeping the lease active until persisted."""
        assert job.claim_token is not None
        job_id = job.id
        claim_token = job.claim_token
        payload = job.payload_json or {}
        source_code = str(payload.get("source_code", ""))
        cpu_limit = float(payload.get("cpu_time_limit_seconds", 2.0))
        mem_limit = int(payload.get("memory_limit_kb", 524_288))
        test_cases = list(payload.get("test_cases") or [])
        run_cloud_first = bool(payload.get("cloud_eligible", True))

        done_event = asyncio.Event()
        lease_lost_event = asyncio.Event()
        keeper_task = asyncio.create_task(
            self._lease_keeper(
                job_id=job_id,
                claim_token=claim_token,
                done_event=done_event,
                lease_lost_event=lease_lost_event,
            )
        )

        cloud_client = self._client()
        outcomes: list[WorkerTestCaseOutcomeInput] = []
        engine_error: str | None = None
        error_code: str | None = None
        transport = "cloud_onlinecompiler"

        try:
            if run_cloud_first:
                try:
                    for tc in test_cases:
                        if lease_lost_event.is_set():
                            logger.warning(
                                "cloud_consumer_aborted_dispatch_lease_lost",
                                job_id=str(job_id),
                            )
                            return
                        res = await cloud_client.execute_test_case(
                            source_code=source_code,
                            judge0_language_id=job.judge0_language_id,
                            stdin=str(tc.get("stdin", "")),
                            expected_output=str(tc.get("expected_output", "")),
                            cpu_time_limit_seconds=cpu_limit,
                            memory_limit_kb=mem_limit,
                        )
                        raw_tc_id = tc.get("test_case_id")
                        parsed_tc_id = UUID(str(raw_tc_id)) if raw_tc_id else None
                        outcomes.append(
                            WorkerTestCaseOutcomeInput(
                                test_case_id=parsed_tc_id,
                                ordinal=int(tc.get("ordinal", 1)),
                                is_hidden=bool(tc.get("is_hidden", False)),
                                token=res.token,
                                status_id=res.status_id,
                                status_description=res.status_description,
                                verdict=res.verdict,
                                stdout=res.stdout[:131072] if res.stdout is not None else None,
                                stderr=res.stderr[:131072] if res.stderr is not None else None,
                                compile_output=(
                                    res.compile_output[:131072]
                                    if res.compile_output is not None
                                    else None
                                ),
                                runtime_ms=res.runtime_ms,
                                memory_kb=res.memory_kb,
                                execution_provider="onlinecompiler",
                            )
                        )
                        # Fast-fail remaining test cases on compilation error (saves cloud quota!).
                        if res.verdict == "compilation_error":
                            for rem in test_cases[len(outcomes) :]:
                                rem_raw_id = rem.get("test_case_id")
                                outcomes.append(
                                    WorkerTestCaseOutcomeInput(
                                        test_case_id=(
                                            UUID(str(rem_raw_id)) if rem_raw_id else None
                                        ),
                                        ordinal=int(rem.get("ordinal", 1)),
                                        is_hidden=bool(rem.get("is_hidden", False)),
                                        token=res.token,
                                        status_id=res.status_id,
                                        status_description=res.status_description,
                                        verdict="compilation_error",
                                        stdout=None,
                                        stderr=None,
                                        compile_output=(
                                            res.compile_output[:131072]
                                            if res.compile_output is not None
                                            else None
                                        ),
                                        runtime_ms=None,
                                        memory_kb=None,
                                        execution_provider="onlinecompiler",
                                    )
                                )
                            break
                except asyncio.CancelledError:
                    with contextlib.suppress(Exception):
                        async with self._manager().session_scope() as session:
                            repo = ExecutionQueueRepository(session)
                            await repo.handoff_cloud_job_to_backup(
                                job_id=job_id,
                                claim_token=claim_token,
                                reason="cloud_consumer_shutdown",
                                error_code="CLOUD_CONSUMER_SHUTDOWN",
                                requeue_for_backup=True,
                                cloud_still_eligible=True,
                            )
                            self._hub.notify_new_job()
                    raise
                except AppError as exc:
                    engine_error = exc.message
                    error_code = exc.code
                    logger.warning(
                        "cloud_consumer_provider_error",
                        job_id=str(job_id),
                        code=exc.code,
                        status_code=exc.status_code,
                    )
                except Exception as exc:
                    engine_error = f"Cloud sandbox execution failed ({type(exc).__name__})."
                    error_code = "EXECUTION_SERVICE_UNAVAILABLE"
                    logger.error(
                        "cloud_consumer_unexpected_error",
                        job_id=str(job_id),
                        error_type=type(exc).__name__,
                    )
            else:
                engine_error = "Job routed directly to configured fallback provider."
                error_code = "EXECUTION_SERVICE_UNAVAILABLE"

            if lease_lost_event.is_set():
                return

            # If cloud failed (or job was queued directly for direct fallback), try Judge0->Piston
            # while lease_keeper stays active through fallback & terminal persistence (CR-30/31).
            if engine_error and (error_code or "") in _CLOUD_HANDOFF_ERROR_CODES:
                try:
                    fallback_outcomes, fb_transport = await self._run_direct_fallback(
                        job=job,
                        source_code=source_code,
                        cpu_limit=cpu_limit,
                        mem_limit=mem_limit,
                        test_cases=test_cases,
                        lease_lost_event=lease_lost_event,
                    )
                except asyncio.CancelledError:
                    with contextlib.suppress(Exception):
                        async with self._manager().session_scope() as session:
                            repo = ExecutionQueueRepository(session)
                            await repo.handoff_cloud_job_to_backup(
                                job_id=job_id,
                                claim_token=claim_token,
                                reason="cloud_consumer_shutdown",
                                error_code="CLOUD_CONSUMER_SHUTDOWN",
                                requeue_for_backup=True,
                                cloud_still_eligible=True,
                            )
                            self._hub.notify_new_job()
                    raise
                if lease_lost_event.is_set():
                    return
                if fallback_outcomes is not None:
                    outcomes = fallback_outcomes
                    transport = fb_transport
                    engine_error = None
                    error_code = None
                else:
                    try:
                        async with self._manager().session_scope() as session:
                            repo = ExecutionQueueRepository(session)
                            active_workers, _, _ = await repo.get_online_workers_summary(
                                heartbeat_ttl_seconds=self._settings.execution_worker_heartbeat_ttl_seconds
                            )
                            requeue_backup = active_workers > 0
                            updated_job = await repo.handoff_cloud_job_to_backup(
                                job_id=job_id,
                                claim_token=claim_token,
                                reason=engine_error,
                                error_code=error_code or "EXECUTION_SERVICE_UNAVAILABLE",
                                requeue_for_backup=requeue_backup,
                                cloud_still_eligible=False,
                            )
                            if updated_job.status == "queued":
                                self._hub.notify_new_job()
                            else:
                                self._hub.notify_job_done(updated_job.id)
                            return
                    except AppError as handoff_exc:
                        if handoff_exc.status_code == 409:
                            return
                        logger.error(
                            "cloud_consumer_handoff_failed",
                            job_id=str(job_id),
                            code=handoff_exc.code,
                        )
                        return

            try:
                async with self._manager().session_scope() as session:
                    repo = ExecutionQueueRepository(session)
                    completed_job, overall_verdict = await repo.complete_cloud_job(
                        job_id=job_id,
                        claim_token=claim_token,
                        outcomes=outcomes,
                        engine_error=engine_error,
                        error_code=error_code,
                        transport=transport,
                    )
                    self._hub.notify_job_done(completed_job.id)
                    logger.info(
                        "cloud_consumer_job_completed",
                        job_id=str(completed_job.id),
                        status=completed_job.status,
                        verdict=overall_verdict,
                        transport=transport,
                    )
            except AppError as exc:
                if exc.status_code == 409:
                    logger.warning("cloud_consumer_claim_expired", job_id=str(job_id))
                    return
                logger.error("cloud_consumer_complete_failed", job_id=str(job_id), code=exc.code)
        finally:
            done_event.set()
            keeper_task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await keeper_task

    async def _run_job_with_release(self, job: ExecutionJob) -> None:
        try:
            await self.execute_claimed_job(job)
        finally:
            self._semaphore.release()

    async def process_one_cycle(self) -> bool:
        """Sweep stale jobs and claim one cloud-eligible queued job if available."""
        await self._semaphore.acquire()
        if self._stop_event.is_set():
            self._semaphore.release()
            return False
        try:
            async with self._manager().session_scope() as session:
                repo = ExecutionQueueRepository(session)
                await repo.sweep_expired_and_stale_jobs()
                job = await repo.claim_next_cloud_job(
                    lease_seconds=self._settings.execution_job_lease_seconds,
                )
        except BaseException:
            self._semaphore.release()
            raise

        if job is None:
            self._semaphore.release()
            return False

        task = asyncio.create_task(self._run_job_with_release(job), name=f"cloud-job-{job.id}")
        self._inflight_tasks.add(task)
        task.add_done_callback(self._inflight_tasks.discard)
        return True

    async def _wait_for_wakeup_or_stop(self, timeout_seconds: float) -> None:
        stop_wait = asyncio.create_task(self._stop_event.wait())
        job_wait = asyncio.create_task(self._hub.wait_for_new_job(timeout_seconds))
        try:
            _, pending = await asyncio.wait(
                {stop_wait, job_wait},
                return_when=asyncio.FIRST_COMPLETED,
            )
            for p in pending:
                p.cancel()
                with contextlib.suppress(asyncio.CancelledError):
                    await p
        except asyncio.CancelledError:
            stop_wait.cancel()
            job_wait.cancel()
            raise

    async def _run_loop(self) -> None:
        error_backoff = 2.0
        last_log_mono = 0.0
        try:
            logger.info("cloud_execution_consumer_started", concurrency=self._concurrency)
            while not self._stop_event.is_set():
                try:
                    processed = await self.process_one_cycle()
                    error_backoff = 2.0
                    if processed:
                        continue
                    await self._wait_for_wakeup_or_stop(self._poll_seconds)
                except asyncio.CancelledError:
                    raise
                except Exception as exc:
                    now_mono = time.monotonic()
                    if now_mono - last_log_mono >= 15.0:
                        logger.warning(
                            "cloud_execution_consumer_cycle_error",
                            error_type=type(exc).__name__,
                            backoff_seconds=error_backoff,
                        )
                        last_log_mono = now_mono
                    await self._wait_for_wakeup_or_stop(error_backoff)
                    error_backoff = min(error_backoff * 1.5, 20.0)
        finally:
            if self._inflight_tasks:
                await asyncio.gather(*list(self._inflight_tasks), return_exceptions=True)
            logger.info("cloud_execution_consumer_stopped")

    def start(self) -> None:
        if self.is_running:
            return
        self._stop_event.clear()
        self._task = asyncio.create_task(self._run_loop(), name="cloud-execution-consumer")

    async def stop(self) -> None:
        self._stop_event.set()
        self._hub.notify_new_job()
        task = self._task
        if task is None:
            return
        try:
            await asyncio.wait_for(asyncio.shield(task), timeout=10.0)
        except TimeoutError:
            for inflight in list(self._inflight_tasks):
                inflight.cancel()
            task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await task
        except asyncio.CancelledError:
            pass
        finally:
            self._task = None


def start_cloud_consumer_if_configured(
    *,
    settings: Settings,
    db_manager: DatabaseManager | None = None,
    hub: ExecutionQueueHub | None = None,
) -> CloudExecutionConsumer | None:
    """Start at most one durable cloud job consumer when OnlineCompiler is configured."""
    global _ACTIVE_CLOUD_CONSUMER
    if not is_onlinecompiler_configured(settings):
        return None
    with _CLOUD_REGISTRY_LOCK:
        if _ACTIVE_CLOUD_CONSUMER is not None and _ACTIVE_CLOUD_CONSUMER.is_running:
            return _ACTIVE_CLOUD_CONSUMER
        consumer = CloudExecutionConsumer(settings=settings, db_manager=db_manager, hub=hub)
        consumer.start()
        _ACTIVE_CLOUD_CONSUMER = consumer
        return consumer


async def stop_cloud_consumer(consumer: CloudExecutionConsumer | None = None) -> None:
    """Stop the active cloud execution consumer gracefully."""
    global _ACTIVE_CLOUD_CONSUMER
    with _CLOUD_REGISTRY_LOCK:
        target = consumer or _ACTIVE_CLOUD_CONSUMER
        if target is _ACTIVE_CLOUD_CONSUMER:
            _ACTIVE_CLOUD_CONSUMER = None
    if target is not None:
        await target.stop()


def get_active_cloud_consumer() -> CloudExecutionConsumer | None:
    with _CLOUD_REGISTRY_LOCK:
        return _ACTIVE_CLOUD_CONSUMER
