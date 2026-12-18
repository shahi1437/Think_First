"""Admin-only Phase 8 Overview, Audit Log & Phase 9 Operations Health routes."""

import asyncio
import os
import time
from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, select

from app.api.v1.deps import (
    get_admin_overview_service,
    get_ml_classifier_service,
    require_roles,
)
from app.core.config import Settings, get_settings
from app.core.database import DatabaseManager, get_db_manager
from app.core.errors import AppError
from app.core.http_client import shared_http_client
from app.core.ttl_cache import ops_health_cache
from app.integrations.judge0.client import build_judge0_auth_headers, is_judge0_configured
from app.integrations.onlinecompiler.client import (
    CloudReadinessSnapshot,
    CloudReadinessState,
    HttpOnlineCompilerClient,
    OnlineCompilerUsageSnapshot,
    get_onlinecompiler_guard,
    is_onlinecompiler_configured,
)
from app.integrations.piston.client import is_piston_configured
from app.models.mentor import ErrorDiagnosis
from app.models.notifications import UserNotification
from app.models.problems import Submission
from app.repositories.execution_queue import ExecutionQueueRepository
from app.repositories.identity import UserRecord
from app.schemas.admin import (
    AdminAuditLogItem,
    AdminCloudExecutionTelemetry,
    AdminDashboardOverview,
    AdminExecutionFailureStats,
    AdminOperationsHealthResponse,
    AdminUserActivityOverview,
    OperationalCheckStatus,
)
from app.schemas.common import PaginatedResponse
from app.services.admin.overview_service import AdminOverviewService
from app.services.execution.worker_service import is_worker_queue_mode

admin_overview_router = APIRouter(prefix="/admin", tags=["Admin Dashboard & Audit"])


@admin_overview_router.get("/overview", response_model=AdminDashboardOverview)
async def get_admin_overview(
    _admin: UserRecord = Depends(require_roles("admin")),
    service: AdminOverviewService = Depends(get_admin_overview_service),
) -> AdminDashboardOverview:
    """Return real DB metrics, review queue, curriculum coverage, and audit trail."""
    return await service.get_overview()


@admin_overview_router.get("/operations/health", response_model=AdminOperationsHealthResponse)
async def get_admin_operations_health(
    refresh: bool = Query(default=False),
    _admin: UserRecord = Depends(require_roles("admin")),
    settings: Settings = Depends(get_settings),
    db_manager: DatabaseManager = Depends(get_db_manager),
) -> AdminOperationsHealthResponse:
    """Measure live PostgreSQL, ML artifact, Judge0 CE, and LLM readiness without leaking keys."""
    is_pytest = bool(os.environ.get("PYTEST_CURRENT_TEST"))
    cache_key = (
        f"admin:ops_health:{settings.app_env}:{settings.judge0_base_url}:"
        f"{bool(settings.judge0_rapidapi_key)}:{settings.onlinecompiler_base_url}:"
        f"{bool(settings.onlinecompiler_api_key)}"
    )
    if not refresh and settings.app_env != "test" and not is_pytest:
        cached_health = ops_health_cache.get(cache_key)
        if cached_health is not None:
            return cached_health  # type: ignore[no-any-return]
    checks: list[OperationalCheckStatus] = []

    async def _probe_db() -> tuple[bool, OperationalCheckStatus]:
        db_start = time.perf_counter()
        ok = await db_manager.check_health()
        lat = round((time.perf_counter() - db_start) * 1000, 2)
        return ok, OperationalCheckStatus(
            name="postgresql",
            status="ok" if ok else "unavailable",
            latency_ms=lat,
            detail="Primary PostgreSQL + pgvector connection healthy."
            if ok
            else "Database connectivity check failed.",
        )

    async def _probe_worker_summary() -> tuple[int, int, float | None, str | None]:
        if not is_worker_queue_mode(settings):
            return 0, 0, None, None
        w_start = time.perf_counter()
        try:
            async with db_manager.session_scope() as db_sess:
                q_repo = ExecutionQueueRepository(db_sess)
                active_w, _, q_depth = await q_repo.get_online_workers_summary(
                    heartbeat_ttl_seconds=settings.execution_worker_heartbeat_ttl_seconds
                )
                return active_w, q_depth, round((time.perf_counter() - w_start) * 1000, 2), None
        except Exception as exc:
            return 0, 0, round((time.perf_counter() - w_start) * 1000, 2), type(exc).__name__

    worker_summary_task = asyncio.create_task(_probe_worker_summary())

    async def _probe_judge0() -> tuple[bool, OperationalCheckStatus]:
        ok = False
        lat: float | None = None
        detail = "Judge0 endpoint unreachable."
        j_start = time.perf_counter()
        if is_worker_queue_mode(settings):
            active_workers, q_depth, w_lat, w_err = await worker_summary_task
            lat = w_lat
            if w_err is not None:
                detail = f"Worker queue health check failed ({w_err})."
            else:
                ok = active_workers > 0
                detail = (
                    f"Execution queue worker online (workers={active_workers}, queue={q_depth})."
                    if ok
                    else f"Execution queue worker offline (queue={q_depth})."
                )
        elif not is_judge0_configured(settings):
            lat = 0.0
            detail = "Judge0 CE is disabled or not configured yet (code execution unavailable)."
        else:
            try:
                headers = build_judge0_auth_headers(settings) or None
                async with shared_http_client(timeout=1.5) as client:
                    resp = await client.get(
                        f"{settings.judge0_base_url.rstrip('/')}/about",
                        headers=headers,
                        timeout=1.5,
                    )
                    lat = round((time.perf_counter() - j_start) * 1000, 2)
                    if resp.status_code == 200:
                        ok = True
                        version = resp.json().get("version", "unknown")
                        detail = f"Judge0 CE online (version={version})."
                    else:
                        detail = f"Judge0 CE returned HTTP {resp.status_code}."
            except AppError as exc:
                lat = round((time.perf_counter() - j_start) * 1000, 2)
                detail = exc.message
            except Exception as exc:
                lat = round((time.perf_counter() - j_start) * 1000, 2)
                detail = f"Judge0 check failed ({type(exc).__name__})."
        return ok, OperationalCheckStatus(
            name="judge0",
            status="ok" if ok else "unavailable",
            latency_ms=lat,
            detail=detail,
        )

    async def _probe_piston() -> tuple[bool, OperationalCheckStatus]:
        ok = False
        lat: float | None = None
        detail = "Piston fallback disabled."
        p_start = time.perf_counter()
        if is_worker_queue_mode(settings) and not is_piston_configured(settings):
            active_workers, _, w_lat, w_err = await worker_summary_task
            lat = w_lat
            if w_err is not None:
                detail = f"Worker-managed Piston check failed ({w_err})."
            else:
                ok = active_workers > 0
                detail = (
                    f"Managed by online outbound execution worker "
                    f"(workers={active_workers}; local Piston failover active if Judge0 fails)."
                    if ok
                    else "Managed by outbound execution worker (currently offline)."
                )
            return ok, OperationalCheckStatus(
                name="piston_fallback",
                status="ok" if ok else "unavailable",
                latency_ms=lat,
                detail=detail,
            )
        if not is_piston_configured(settings):
            lat = 0.0
        else:
            try:
                async with shared_http_client(timeout=1.2) as client:
                    p_resp = await client.get(
                        f"{settings.piston_base_url.rstrip('/')}/api/v2/runtimes",
                        timeout=1.2,
                    )
                    lat = round((time.perf_counter() - p_start) * 1000, 2)
                    if p_resp.status_code == 200:
                        runtimes = p_resp.json()
                        rt_count = len(runtimes) if isinstance(runtimes, list) else 0
                        ok = rt_count > 0
                        detail = (
                            f"Self-hosted Piston online ({rt_count} runtime(s) installed)."
                            if ok
                            else "Piston online but no language runtimes installed yet."
                        )
                    else:
                        detail = f"Piston returned HTTP {p_resp.status_code}."
            except Exception as exc:
                lat = round((time.perf_counter() - p_start) * 1000, 2)
                detail = f"Piston check failed ({type(exc).__name__})."
        piston_status = (
            "ok" if ok else ("degraded" if is_piston_configured(settings) else "unavailable")
        )
        return ok, OperationalCheckStatus(
            name="piston_fallback",
            status=piston_status,
            latency_ms=lat,
            detail=detail,
        )

    async def _probe_onlinecompiler() -> tuple[
        bool,
        OperationalCheckStatus,
        OnlineCompilerUsageSnapshot | None,
        CloudReadinessSnapshot,
    ]:
        configured = is_onlinecompiler_configured(settings)
        if not configured:
            unconfigured = CloudReadinessSnapshot(
                state="not_configured",
                ready=False,
                detail="OnlineCompiler.io cloud API key or verified HTTPS URL is not configured.",
                checked_at=datetime.now(UTC),
            )
            return (
                False,
                OperationalCheckStatus(
                    name="onlinecompiler_cloud",
                    status="unavailable",
                    latency_ms=0.0,
                    detail=unconfigured.detail,
                ),
                None,
                unconfigured,
            )
        oc_client = HttpOnlineCompilerClient(settings, db_manager=db_manager)
        (hc_ok, hc_lat, hc_detail), readiness = await asyncio.gather(
            oc_client.check_health(),
            oc_client.verify_readiness(force_probe=(refresh or settings.app_env == "test")),
        )
        usage_snap = readiness.usage
        effective_lat = readiness.latency_ms if readiness.latency_ms is not None else hc_lat
        if readiness.ready and hc_ok:
            return (
                True,
                OperationalCheckStatus(
                    name="onlinecompiler_cloud",
                    status="ok",
                    latency_ms=effective_lat,
                    detail=readiness.detail,
                ),
                usage_snap,
                readiness,
            )
        if readiness.ready and not hc_ok:
            degraded_snap = CloudReadinessSnapshot(
                state="degraded",
                ready=False,
                detail=hc_detail,
                latency_ms=effective_lat,
                checked_at=readiness.checked_at,
                usage=usage_snap,
            )
            return (
                False,
                OperationalCheckStatus(
                    name="onlinecompiler_cloud",
                    status="degraded",
                    latency_ms=effective_lat,
                    detail=hc_detail,
                ),
                usage_snap,
                degraded_snap,
            )
        # Authenticated readiness failed (auth/rate/quota/circuit/unavailable)
        return (
            False,
            OperationalCheckStatus(
                name="onlinecompiler_cloud",
                status="unavailable" if readiness.state == "unavailable" else "degraded",
                latency_ms=effective_lat,
                detail=readiness.detail,
            ),
            usage_snap,
            readiness,
        )

    (
        (db_ok, db_check),
        (cloud_ok, cloud_check, cloud_usage_snap, cloud_readiness_snap),
        (judge0_ok, judge0_check),
        (piston_ok, piston_check),
        (active_workers_count, queue_depth_count, _, _),
        ml_status,
    ) = await asyncio.gather(
        _probe_db(),
        _probe_onlinecompiler(),
        _probe_judge0(),
        _probe_piston(),
        worker_summary_task,
        asyncio.to_thread(get_ml_classifier_service(settings).get_status_summary),
    )

    ml_check = OperationalCheckStatus(
        name="ml_classifier",
        status="ok" if ml_status["loaded"] else "degraded",
        latency_ms=None,
        detail=(
            f"version={ml_status['model_version']} artifact_exists={ml_status['artifact_exists']}"
        ),
    )
    checks.extend([db_check, cloud_check, ml_check, judge0_check, piston_check])

    has_live_llm = (
        settings.llm_provider != "none"
        and bool(settings.llm_model.strip())
        and (
            settings.llm_provider == "ollama"
            or bool(settings.llm_api_key and settings.llm_api_key.strip())
        )
    )
    llm_mode = "live_llm" if has_live_llm else "deterministic_fallback"
    llm_model_label = settings.llm_model.strip() or "none"
    checks.append(
        OperationalCheckStatus(
            name="socratic_llm",
            status="ok" if has_live_llm else "degraded",
            latency_ms=None,
            detail=f"provider={settings.llm_provider} mode={llm_mode}",
        )
    )

    # Aggregate execution failure telemetry & anonymized user activity (zero PII / secrets)
    exec_stats: AdminExecutionFailureStats | None = None
    activity_overview: AdminUserActivityOverview | None = None
    if db_ok:
        try:
            now_utc = datetime.now(UTC)
            since_7d = now_utc - timedelta(days=7)
            since_24h = now_utc - timedelta(hours=24)
            async with db_manager.session_scope() as db_sess:
                verdict_rows = (
                    await db_sess.execute(
                        select(Submission.verdict, func.count(Submission.id))
                        .where(
                            Submission.created_at >= since_7d,
                            Submission.verdict != "pending",
                        )
                        .group_by(Submission.verdict)
                    )
                ).all()
                verdict_counts = {str(v): int(c) for v, c in verdict_rows}
                total_exec = sum(verdict_counts.values())
                acc_exec = verdict_counts.get("accepted", 0)
                failed_exec = max(0, total_exec - acc_exec)
                fail_rate = round((failed_exec / total_exec) * 100.0, 1) if total_exec > 0 else None

                lang_fail_rows = (
                    await db_sess.execute(
                        select(Submission.language_slug, func.count(Submission.id))
                        .where(
                            Submission.created_at >= since_7d,
                            Submission.verdict.notin_(["accepted", "pending"]),
                        )
                        .group_by(Submission.language_slug)
                    )
                ).all()
                failures_by_lang = {str(lg): int(c) for lg, c in lang_fail_rows}
                exec_stats = AdminExecutionFailureStats(
                    window_days=7,
                    total_executions=total_exec,
                    accepted_executions=acc_exec,
                    failed_executions=failed_exec,
                    failure_rate_pct=fail_rate,
                    verdict_counts=verdict_counts,
                    failures_by_language=failures_by_lang,
                )

                active_24h = int(
                    (
                        await db_sess.execute(
                            select(func.count(func.distinct(Submission.student_id))).where(
                                Submission.created_at >= since_24h
                            )
                        )
                    ).scalar_one()
                    or 0
                )
                active_7d = int(
                    (
                        await db_sess.execute(
                            select(func.count(func.distinct(Submission.student_id))).where(
                                Submission.created_at >= since_7d
                            )
                        )
                    ).scalar_one()
                    or 0
                )
                subs_24h = int(
                    (
                        await db_sess.execute(
                            select(func.count(Submission.id)).where(
                                Submission.created_at >= since_24h
                            )
                        )
                    ).scalar_one()
                    or 0
                )
                diags_24h = int(
                    (
                        await db_sess.execute(
                            select(func.count(ErrorDiagnosis.id)).where(
                                ErrorDiagnosis.created_at >= since_24h
                            )
                        )
                    ).scalar_one()
                    or 0
                )
                notifs_total = int(
                    (await db_sess.execute(select(func.count(UserNotification.id)))).scalar_one()
                    or 0
                )
                activity_overview = AdminUserActivityOverview(
                    active_learners_24h=active_24h,
                    active_learners_7d=active_7d,
                    submissions_24h=subs_24h,
                    diagnoses_24h=diags_24h,
                    notifications_total=notifs_total,
                )
        except Exception:
            # Never fail health probe if aggregate telemetry query is unavailable in mock tests
            exec_stats = None
            activity_overview = None

    # Build truthful PC-independent cloud + local backup telemetry (never fabricated)
    guard_status = get_onlinecompiler_guard(settings).circuit_status()
    local_runs_used = 0
    db_last_success = guard_status.last_success_at
    db_last_error_at = guard_status.last_error_at
    db_last_error_code = guard_status.last_error_code
    db_last_error_msg = guard_status.last_error_message
    db_provider_used = cloud_usage_snap.submissions if cloud_usage_snap else None
    db_provider_limit = cloud_usage_snap.monthly_limit if cloud_usage_snap else None
    db_provider_remaining = cloud_usage_snap.remaining if cloud_usage_snap else None
    db_provider_resets = cloud_usage_snap.resets_at if cloud_usage_snap else None
    current_month = (
        cloud_usage_snap.month if cloud_usage_snap else datetime.now(UTC).strftime("%Y-%m")
    )
    if db_ok:
        try:
            async with db_manager.session_scope() as db_sess:
                q_repo = ExecutionQueueRepository(db_sess)
                usage_row = await q_repo.get_cloud_monthly_usage(
                    provider="onlinecompiler", year_month=current_month
                )
                if usage_row is not None:
                    local_runs_used = int(usage_row.runs_used)
                    if usage_row.last_success_at is not None and (
                        db_last_success is None or usage_row.last_success_at > db_last_success
                    ):
                        db_last_success = usage_row.last_success_at
                    if usage_row.last_error_at is not None and (
                        db_last_error_at is None or usage_row.last_error_at > db_last_error_at
                    ):
                        db_last_error_at = usage_row.last_error_at
                        db_last_error_code = usage_row.last_error_code
                        db_last_error_msg = usage_row.last_error_message
                    if db_provider_used is None:
                        db_provider_used = usage_row.provider_reported_submissions
                    if db_provider_limit is None:
                        db_provider_limit = usage_row.provider_reported_limit
                    if db_provider_remaining is None:
                        db_provider_remaining = usage_row.provider_reported_remaining
                    if db_provider_resets is None:
                        db_provider_resets = usage_row.provider_resets_at
        except Exception:
            pass

    effective_readiness_state: CloudReadinessState = cloud_readiness_snap.state
    if local_runs_used >= settings.onlinecompiler_monthly_hard_quota_limit:
        cloud_ok = False
        effective_readiness_state = "quota_exhausted"
        cloud_check = OperationalCheckStatus(
            name="onlinecompiler_cloud",
            status="degraded",
            latency_ms=cloud_check.latency_ms,
            detail=(
                f"Local monthly hard quota ceiling reached "
                f"({local_runs_used:,}/{settings.onlinecompiler_monthly_hard_quota_limit:,})."
            ),
        )
        checks = [cloud_check if c.name == "onlinecompiler_cloud" else c for c in checks]

    active_provider: str
    if cloud_ok:
        active_provider = "onlinecompiler"
    elif judge0_ok:
        active_provider = "judge0"
    elif piston_ok:
        active_provider = "piston"
    else:
        active_provider = "unavailable"

    cloud_telemetry = AdminCloudExecutionTelemetry(
        cloud_api_configured=is_onlinecompiler_configured(settings),
        cloud_api_status=cloud_check.status,
        cloud_readiness_state=effective_readiness_state,
        cloud_api_latency_ms=cloud_check.latency_ms,
        cloud_api_detail=cloud_check.detail,
        last_verified_health_at=cloud_readiness_snap.checked_at,
        active_provider=(
            "onlinecompiler"
            if active_provider == "onlinecompiler"
            else (
                "judge0"
                if active_provider == "judge0"
                else ("piston" if active_provider == "piston" else "unavailable")
            )
        ),
        pc_independent=cloud_ok,
        local_judge0_status=judge0_check.status,
        local_piston_status=piston_check.status,
        external_worker_status="online" if active_workers_count > 0 else "offline",
        external_worker_count=active_workers_count,
        execution_queue_depth=queue_depth_count,
        month=current_month,
        local_monthly_runs_used=local_runs_used,
        hard_quota_ceiling=settings.onlinecompiler_monthly_hard_quota_limit,
        provider_monthly_used=db_provider_used,
        provider_monthly_limit=db_provider_limit,
        provider_monthly_remaining=db_provider_remaining,
        provider_resets_at=db_provider_resets,
        circuit_breaker_state=guard_status.state,
        last_cloud_success_at=db_last_success,
        last_cloud_error_at=db_last_error_at,
        last_cloud_error_code=db_last_error_code,
        last_cloud_error_message=db_last_error_msg,
    )

    execution_available = cloud_ok or judge0_ok or piston_ok
    overall_ok = db_ok and execution_available
    response_payload = AdminOperationsHealthResponse(
        overall_status="ok" if overall_ok else "degraded",
        environment=settings.app_env,
        rate_limit_enabled=settings.rate_limit_enabled,
        llm_provider_mode=llm_mode,
        llm_provider=settings.llm_provider,
        llm_model=llm_model_label,
        checks=checks,
        execution_stats=exec_stats,
        activity_overview=activity_overview,
        cloud_execution=cloud_telemetry,
    )
    if settings.app_env != "test" and not is_pytest:
        ops_health_cache.set(cache_key, response_payload, ttl_seconds=30.0)
    return response_payload


@admin_overview_router.get("/audit-logs", response_model=PaginatedResponse[AdminAuditLogItem])
async def list_admin_audit_logs(
    action_prefix: str | None = Query(default=None, max_length=64),
    target_type: str | None = Query(default=None, max_length=64),
    limit: int = Query(default=40, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    _admin: UserRecord = Depends(require_roles("admin")),
    service: AdminOverviewService = Depends(get_admin_overview_service),
) -> PaginatedResponse[AdminAuditLogItem]:
    """List immutable admin/content audit events with actor resolution."""
    return await service.list_audit_logs(
        action_prefix=action_prefix,
        target_type=target_type,
        limit=limit,
        offset=offset,
    )
