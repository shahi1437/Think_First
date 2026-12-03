"""OnlineCompiler.io cloud code execution client (Judge0-compatible primary provider).

Security & Free-Plan Invariants:
- Authenticates via `Authorization: <ONLINECOMPILER_API_KEY>` (never logged or returned).
- Strips the `"key"` field returned by `/api/usage/` immediately; never stores or exposes it.
- Never sends `expected_output` to OnlineCompiler.io so hidden expected answers stay strictly
  inside Think_First's own backend and are verified server-side.
- Enforces process-wide concurrency caps, per-minute rate limiting, circuit breaker, bounded
  transient retries, and durable PostgreSQL monthly hard quota ceilings (default 90,000 / 100,000).
- Student code verdicts (Accepted, Wrong Answer, Compilation Error, Runtime Error, TLE, MLE)
  NEVER trip the circuit breaker or trigger fallback.
"""

from __future__ import annotations

import asyncio
import contextlib
import threading
import time
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any, Literal
from urllib.parse import urlparse

import httpx
from fastapi import status

from app.core.config import Settings, is_loopback_host
from app.core.database import DatabaseManager
from app.core.errors import AppError
from app.core.logging import get_logger
from app.core.rate_limit import InMemorySlidingWindowRateLimiter
from app.integrations.judge0.client import (
    Judge0ExecutionOutcome,
    Judge0Language,
    Verdict,
    _b64_decode,
    _b64_encode,
    _cap_output,
    map_judge0_status_to_verdict,
)
from app.repositories.execution_queue import ExecutionQueueRepository

logger = get_logger(__name__)

_DEFAULT_CLOUD_LANGUAGES: tuple[Judge0Language, ...] = (
    Judge0Language(id=50, name="C (GCC 15)"),
    Judge0Language(id=54, name="C++ (GCC 15)"),
    Judge0Language(id=62, name="Java (OpenJDK 25)"),
    Judge0Language(id=63, name="JavaScript (Node.js 24)"),
    Judge0Language(id=71, name="Python (3.14)"),
)


def _normalize_output(text: str | None) -> str:
    """Canonical Judge0/Piston output normalization (line-ending & trailing-space tolerant)."""
    if text is None:
        return ""
    lines = [line.rstrip() for line in text.replace("\r\n", "\n").split("\n")]
    while lines and lines[-1] == "":
        lines.pop()
    return "\n".join(lines)


def _parse_iso_datetime(raw: object) -> datetime | None:
    if not isinstance(raw, str) or not raw.strip():
        return None
    text = raw.strip()
    if text.endswith("Z"):
        text = text[:-1] + "+00:00"
    try:
        parsed = datetime.fromisoformat(text)
    except ValueError:
        return None
    if parsed.tzinfo is None:
        return parsed.replace(tzinfo=UTC)
    return parsed


def is_onlinecompiler_configured(settings: Settings) -> bool:
    """Return True when OnlineCompiler.io cloud execution is safely configured."""
    if not settings.onlinecompiler_enabled:
        return False
    api_key = (settings.onlinecompiler_api_key or "").strip()
    base_url = (settings.onlinecompiler_base_url or "").strip()
    if len(api_key) < 8 or not base_url:
        return False
    parsed = urlparse(base_url)
    host = (parsed.hostname or "").strip().lower().rstrip(".")
    if not host or parsed.scheme not in {"http", "https"}:
        return False
    return not (
        settings.app_env == "production" and (parsed.scheme != "https" or is_loopback_host(host))
    )


@dataclass(frozen=True, slots=True)
class OnlineCompilerUsageSnapshot:
    """Non-secret usage & free-plan quota snapshot from GET /api/usage/."""

    month: str
    submissions: int
    monthly_limit: int
    remaining: int
    resets_at: datetime | None
    submissions_per_minute: int | None = None
    running_submissions: int | None = None
    max_memory_mb: int | None = None


@dataclass(frozen=True, slots=True)
class OnlineCompilerCircuitStatus:
    state: Literal["closed", "open", "half_open"]
    consecutive_failures: int
    cooldown_remaining_seconds: float
    last_success_at: datetime | None
    last_error_at: datetime | None
    last_error_code: str | None
    last_error_message: str | None


class OnlineCompilerRuntimeGuard:
    """Process-wide circuit breaker, concurrency gate, and global per-minute limiter."""

    def __init__(
        self,
        *,
        max_concurrent: int = 4,
        requests_per_minute: int = 50,
        failure_threshold: int = 5,
        cooldown_seconds: float = 60.0,
    ) -> None:
        self._lock = threading.Lock()
        self._max_concurrent = max(1, max_concurrent)
        self._requests_per_minute = max(1, requests_per_minute)
        self._failure_threshold = max(2, failure_threshold)
        self._cooldown_seconds = max(5.0, cooldown_seconds)
        self._limiter = InMemorySlidingWindowRateLimiter(window_seconds=60.0)
        self._semaphores: dict[int, asyncio.Semaphore] = {}

        self._consecutive_failures = 0
        self._opened_until_mono: float = 0.0
        self._last_success_at: datetime | None = None
        self._last_error_at: datetime | None = None
        self._last_error_code: str | None = None
        self._last_error_message: str | None = None

    def get_semaphore(self) -> asyncio.Semaphore:
        loop_id = id(asyncio.get_running_loop())
        with self._lock:
            sem = self._semaphores.get(loop_id)
            if sem is None:
                sem = asyncio.Semaphore(self._max_concurrent)
                self._semaphores[loop_id] = sem
            return sem

    def circuit_status(self) -> OnlineCompilerCircuitStatus:
        now_mono = time.monotonic()
        with self._lock:
            if self._opened_until_mono > now_mono:
                state: Literal["closed", "open", "half_open"] = "open"
                remaining = round(self._opened_until_mono - now_mono, 1)
            elif self._opened_until_mono > 0.0:
                state = "half_open"
                remaining = 0.0
            else:
                state = "closed"
                remaining = 0.0
            return OnlineCompilerCircuitStatus(
                state=state,
                consecutive_failures=self._consecutive_failures,
                cooldown_remaining_seconds=remaining,
                last_success_at=self._last_success_at,
                last_error_at=self._last_error_at,
                last_error_code=self._last_error_code,
                last_error_message=self._last_error_message,
            )

    def ensure_circuit_allows(self) -> None:
        st = self.circuit_status()
        if st.state == "open":
            raise AppError(
                code="EXECUTION_SERVICE_UNAVAILABLE",
                message=(
                    "Cloud execution circuit breaker is temporarily open after repeated upstream "
                    f"errors (retry in {int(max(1.0, st.cooldown_remaining_seconds))}s)."
                ),
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

    def acquire_rate_limit_slot(self, *, rpm_limit: int | None = None) -> None:
        effective_limit = max(1, rpm_limit or self._requests_per_minute)
        decision = self._limiter.check("onlinecompiler:global", limit=effective_limit)
        if not decision.allowed:
            raise AppError(
                code="EXECUTION_RATE_LIMITED",
                message=(
                    "Cloud execution rate limit reached. Please retry in "
                    f"{decision.retry_after_seconds}s."
                ),
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            )

    def record_success(self) -> None:
        with self._lock:
            self._consecutive_failures = 0
            self._opened_until_mono = 0.0
            self._last_success_at = datetime.now(UTC)

    def record_failure(self, *, error_code: str, error_message: str) -> None:
        now_mono = time.monotonic()
        with self._lock:
            self._consecutive_failures += 1
            self._last_error_at = datetime.now(UTC)
            self._last_error_code = error_code[:64]
            self._last_error_message = error_message[:400]
            if self._consecutive_failures >= self._failure_threshold:
                self._opened_until_mono = now_mono + self._cooldown_seconds


_GUARDS_LOCK = threading.Lock()
_GUARDS_BY_URL: dict[str, OnlineCompilerRuntimeGuard] = {}


def get_onlinecompiler_guard(settings: Settings) -> OnlineCompilerRuntimeGuard:
    key = (settings.onlinecompiler_base_url or "https://api.onlinecompiler.io").strip().rstrip("/")
    with _GUARDS_LOCK:
        guard = _GUARDS_BY_URL.get(key)
        if guard is None:
            guard = OnlineCompilerRuntimeGuard(
                max_concurrent=settings.onlinecompiler_max_concurrent_requests,
                requests_per_minute=settings.onlinecompiler_requests_per_minute_limit,
                failure_threshold=settings.onlinecompiler_circuit_breaker_threshold,
                cooldown_seconds=settings.onlinecompiler_circuit_breaker_cooldown_seconds,
            )
            _GUARDS_BY_URL[key] = guard
        return guard


def reset_onlinecompiler_guards() -> None:
    """Reset process-wide OnlineCompiler guards (used strictly by unit tests)."""
    with _GUARDS_LOCK:
        _GUARDS_BY_URL.clear()


class HttpOnlineCompilerClient:
    """Async Judge0-compatible cloud client for OnlineCompiler.io."""

    def __init__(
        self,
        settings: Settings,
        *,
        db_manager: DatabaseManager | None = None,
    ) -> None:
        self._settings = settings
        self._db_manager = db_manager
        self._base_url = (settings.onlinecompiler_base_url or "").strip().rstrip("/")
        self._timeout = max(settings.onlinecompiler_http_timeout_seconds, 3.0)
        self._max_retries = max(0, min(settings.onlinecompiler_max_retries, 3))
        self._guard = get_onlinecompiler_guard(settings)

    def _auth_headers(self) -> dict[str, str]:
        api_key = (self._settings.onlinecompiler_api_key or "").strip()
        if not api_key:
            raise AppError(
                code="EXECUTION_SERVICE_UNAVAILABLE",
                message="OnlineCompiler.io API key is not configured.",
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        return {
            "Authorization": api_key,
            "Accept": "application/json",
            "Content-Type": "application/json",
        }

    async def list_languages(self) -> list[Judge0Language]:
        if not is_onlinecompiler_configured(self._settings):
            return list(_DEFAULT_CLOUD_LANGUAGES)
        try:
            async with httpx.AsyncClient(timeout=min(self._timeout, 8.0)) as client:
                resp = await client.get(
                    f"{self._base_url}/api/judge0/languages",
                    headers={
                        "Authorization": (self._settings.onlinecompiler_api_key or "").strip()
                    },
                )
                resp.raise_for_status()
                items = resp.json()
                if isinstance(items, list):
                    return [
                        Judge0Language(id=int(item["id"]), name=str(item["name"]))
                        for item in items
                        if isinstance(item, dict) and "id" in item and "name" in item
                    ]
        except Exception as exc:
            logger.warning("onlinecompiler_list_languages_failed", error_type=type(exc).__name__)
        return list(_DEFAULT_CLOUD_LANGUAGES)

    async def check_health(self) -> tuple[bool, float, str]:
        """Fast non-throwing health probe against GET /api/health/."""
        start = time.perf_counter()
        if not is_onlinecompiler_configured(self._settings):
            return False, 0.0, "OnlineCompiler.io cloud API key is not configured."
        circuit = self._guard.circuit_status()
        try:
            async with httpx.AsyncClient(timeout=4.0) as client:
                resp = await client.get(
                    f"{self._base_url}/api/health/",
                    headers={"Accept": "application/json"},
                )
            lat = round((time.perf_counter() - start) * 1000, 2)
            if resp.status_code == 200:
                payload = resp.json()
                sandbox_ok = str(payload.get("status", "")).lower() == "ok"
                if sandbox_ok and circuit.state != "open":
                    return True, lat, "OnlineCompiler.io cloud sandbox healthy."
                if circuit.state == "open":
                    return (
                        False,
                        lat,
                        "OnlineCompiler.io health endpoint reachable, but local circuit breaker "
                        f"is open ({circuit.cooldown_remaining_seconds}s cooldown remaining).",
                    )
                return False, lat, f"OnlineCompiler.io reported status={payload.get('status')}."
            return False, lat, f"OnlineCompiler.io health check returned HTTP {resp.status_code}."
        except Exception as exc:
            lat = round((time.perf_counter() - start) * 1000, 2)
            return False, lat, f"OnlineCompiler.io health probe failed ({type(exc).__name__})."

    async def fetch_usage(self) -> OnlineCompilerUsageSnapshot | None:
        """Fetch live free-plan monthly usage from GET /api/usage/ (strictly strips API key)."""
        if not is_onlinecompiler_configured(self._settings):
            return None
        try:
            async with httpx.AsyncClient(timeout=5.0) as client:
                resp = await client.get(
                    f"{self._base_url}/api/usage/",
                    headers={
                        "Authorization": (self._settings.onlinecompiler_api_key or "").strip(),
                        "Accept": "application/json",
                    },
                )
            if resp.status_code != 200:
                logger.warning("onlinecompiler_usage_probe_http_error", status=resp.status_code)
                return None
            raw = resp.json()
            if not isinstance(raw, dict):
                return None
            # Explicitly whitelist ONLY non-secret operational fields; NEVER read or log raw["key"].
            month = str(raw.get("month") or datetime.now(UTC).strftime("%Y-%m"))
            submissions = int(raw.get("submissions", 0))
            monthly_limit = int(raw.get("monthly_limit", 100000))
            remaining = int(raw.get("remaining", max(0, monthly_limit - submissions)))
            resets_at = _parse_iso_datetime(raw.get("resets_at"))
            rpm = int(raw["submissions_per_minute"]) if raw.get("submissions_per_minute") else None
            running = int(raw["running_submissions"]) if raw.get("running_submissions") else None
            max_mem = int(raw["max_memory_mb"]) if raw.get("max_memory_mb") else None
            snap = OnlineCompilerUsageSnapshot(
                month=month,
                submissions=submissions,
                monthly_limit=monthly_limit,
                remaining=remaining,
                resets_at=resets_at,
                submissions_per_minute=rpm,
                running_submissions=running,
                max_memory_mb=max_mem,
            )
            if self._db_manager is not None:
                with contextlib.suppress(Exception):
                    async with self._db_manager.session_scope() as db_sess:
                        q_repo = ExecutionQueueRepository(db_sess)
                        await q_repo.sync_provider_usage_snapshot(
                            provider="onlinecompiler",
                            month=snap.month,
                            submissions=snap.submissions,
                            monthly_limit=snap.monthly_limit,
                            remaining=snap.remaining,
                            resets_at=snap.resets_at,
                            hard_limit=self._settings.onlinecompiler_monthly_hard_quota_limit,
                        )
            return snap
        except Exception as exc:
            logger.warning("onlinecompiler_usage_probe_failed", error_type=type(exc).__name__)
            return None

    async def _reserve_monthly_quota(self) -> None:
        if self._db_manager is None:
            return
        hard_limit = self._settings.onlinecompiler_monthly_hard_quota_limit
        try:
            async with self._db_manager.session_scope() as db_sess:
                q_repo = ExecutionQueueRepository(db_sess)
                allowed, used = await q_repo.try_reserve_cloud_quota(
                    provider="onlinecompiler",
                    hard_limit=hard_limit,
                    count=1,
                )
        except Exception as exc:
            # Never fail closed on missing optional telemetry table in isolated unit tests,
            # while logging clearly for production visibility.
            logger.warning("onlinecompiler_quota_db_check_skipped", error_type=type(exc).__name__)
            return

        if not allowed:
            self._guard.record_failure(
                error_code="EXECUTION_QUOTA_EXCEEDED",
                error_message=f"Monthly cloud hard quota ceiling reached ({used}/{hard_limit}).",
            )
            raise AppError(
                code="EXECUTION_QUOTA_EXCEEDED",
                message=(
                    "Monthly free cloud execution ceiling has been reached. "
                    "Contact the administrator or use an available local backup worker."
                ),
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            )

    async def _persist_cloud_outcome(
        self,
        *,
        ok: bool,
        error_code: str | None = None,
        error_message: str | None = None,
    ) -> None:
        if self._db_manager is None:
            return
        with contextlib.suppress(Exception):
            async with self._db_manager.session_scope() as db_sess:
                q_repo = ExecutionQueueRepository(db_sess)
                if ok:
                    await q_repo.record_cloud_success(
                        provider="onlinecompiler",
                        hard_limit=self._settings.onlinecompiler_monthly_hard_quota_limit,
                    )
                else:
                    await q_repo.record_cloud_error(
                        provider="onlinecompiler",
                        error_code=error_code or "CLOUD_EXECUTION_ERROR",
                        error_message=error_message or "Cloud provider failure.",
                        hard_limit=self._settings.onlinecompiler_monthly_hard_quota_limit,
                    )

    async def execute_test_case(
        self,
        *,
        source_code: str,
        judge0_language_id: int,
        stdin: str,
        expected_output: str,
        cpu_time_limit_seconds: float,
        memory_limit_kb: int,
        compare_expected: bool = True,
    ) -> Judge0ExecutionOutcome:
        if not is_onlinecompiler_configured(self._settings):
            raise AppError(
                code="EXECUTION_SERVICE_UNAVAILABLE",
                message="OnlineCompiler.io cloud execution is not configured.",
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        self._guard.ensure_circuit_allows()
        self._guard.acquire_rate_limit_slot(
            rpm_limit=self._settings.onlinecompiler_requests_per_minute_limit
        )
        await self._reserve_monthly_quota()

        headers = self._auth_headers()
        # Bound limits cleanly within verified free-tier limits (max 30s timeout, 512 MB RAM).
        bounded_cpu = max(0.5, min(float(cpu_time_limit_seconds), 15.0))
        bounded_mem = max(131072, min(int(memory_limit_kb), 524288))
        # Security: intentionally omit expected_output so hidden test answers NEVER leave
        # Think_First; normalized output verification happens locally in our backend below.
        payload: dict[str, Any] = {
            "source_code": _b64_encode(source_code),
            "language_id": int(judge0_language_id),
            "stdin": _b64_encode(stdin),
            "cpu_time_limit": bounded_cpu,
            "memory_limit": bounded_mem,
        }

        sem = self._guard.get_semaphore()
        last_exc: Exception | None = None
        response_data: dict[str, Any] | None = None

        async with sem, httpx.AsyncClient(timeout=self._timeout) as client:
            for attempt in range(self._max_retries + 1):
                try:
                    resp = await client.post(
                        f"{self._base_url}/api/judge0/submissions",
                        params={"base64_encoded": "true", "wait": "true"},
                        headers=headers,
                        json=payload,
                    )
                except (httpx.ConnectError, httpx.TimeoutException, httpx.NetworkError) as exc:
                    last_exc = exc
                    if attempt < self._max_retries:
                        await asyncio.sleep(0.4 * (attempt + 1))
                        continue
                    err_msg = f"Cloud execution endpoint unreachable ({type(exc).__name__})."
                    self._guard.record_failure(
                        error_code="EXECUTION_SERVICE_UNAVAILABLE",
                        error_message=err_msg,
                    )
                    await self._persist_cloud_outcome(
                        ok=False,
                        error_code="EXECUTION_SERVICE_UNAVAILABLE",
                        error_message=err_msg,
                    )
                    raise AppError(
                        code="EXECUTION_SERVICE_UNAVAILABLE",
                        message="Cloud code execution service is temporarily unreachable.",
                        status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                    ) from exc

                if resp.status_code == status.HTTP_429_TOO_MANY_REQUESTS:
                    err_msg = "OnlineCompiler.io rate limit or free monthly quota reached."
                    self._guard.record_failure(
                        error_code="EXECUTION_RATE_LIMITED",
                        error_message=err_msg,
                    )
                    await self._persist_cloud_outcome(
                        ok=False,
                        error_code="EXECUTION_RATE_LIMITED",
                        error_message=err_msg,
                    )
                    raise AppError(
                        code="EXECUTION_RATE_LIMITED",
                        message=err_msg,
                        status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    )

                if resp.status_code in (401, 403):
                    err_msg = f"OnlineCompiler.io authentication failed (HTTP {resp.status_code})."
                    self._guard.record_failure(
                        error_code="EXECUTION_AUTH_FAILED",
                        error_message=err_msg,
                    )
                    await self._persist_cloud_outcome(
                        ok=False,
                        error_code="EXECUTION_AUTH_FAILED",
                        error_message=err_msg,
                    )
                    raise AppError(
                        code="EXECUTION_SERVICE_UNAVAILABLE",
                        message="Cloud execution provider rejected credentials.",
                        status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                    )

                if resp.status_code >= 500:
                    if attempt < self._max_retries and resp.status_code in (502, 503, 504):
                        await asyncio.sleep(0.5 * (attempt + 1))
                        continue
                    err_msg = f"OnlineCompiler.io returned HTTP {resp.status_code}."
                    self._guard.record_failure(
                        error_code="EXECUTION_SERVICE_ERROR",
                        error_message=err_msg,
                    )
                    await self._persist_cloud_outcome(
                        ok=False,
                        error_code="EXECUTION_SERVICE_ERROR",
                        error_message=err_msg,
                    )
                    raise AppError(
                        code="EXECUTION_SERVICE_ERROR",
                        message="Cloud execution service returned an upstream error.",
                        status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                    )

                if resp.status_code not in (200, 201):
                    err_msg = f"OnlineCompiler.io returned unexpected HTTP {resp.status_code}."
                    self._guard.record_failure(
                        error_code="EXECUTION_SERVICE_ERROR",
                        error_message=err_msg,
                    )
                    await self._persist_cloud_outcome(
                        ok=False,
                        error_code="EXECUTION_SERVICE_ERROR",
                        error_message=err_msg,
                    )
                    raise AppError(
                        code="EXECUTION_SERVICE_ERROR",
                        message=err_msg,
                        status_code=status.HTTP_502_BAD_GATEWAY,
                    )

                try:
                    parsed_json = resp.json()
                except ValueError as exc:
                    err_msg = "OnlineCompiler.io returned malformed JSON."
                    self._guard.record_failure(
                        error_code="EXECUTION_SERVICE_ERROR",
                        error_message=err_msg,
                    )
                    await self._persist_cloud_outcome(
                        ok=False,
                        error_code="EXECUTION_SERVICE_ERROR",
                        error_message=err_msg,
                    )
                    raise AppError(
                        code="EXECUTION_SERVICE_ERROR",
                        message=err_msg,
                        status_code=status.HTTP_502_BAD_GATEWAY,
                    ) from exc

                if isinstance(parsed_json, dict):
                    response_data = parsed_json
                    break

        if response_data is None:
            raise AppError(
                code="EXECUTION_SERVICE_UNAVAILABLE",
                message="Cloud execution service did not return a valid result.",
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            ) from last_exc

        status_obj = response_data.get("status")
        status_id = int(status_obj.get("id", 13)) if isinstance(status_obj, dict) else 13
        status_desc = (
            str(status_obj.get("description", "Internal Error"))
            if isinstance(status_obj, dict)
            else "Internal Error"
        )
        token = str(response_data.get("token") or "onlinecompiler-cloud")
        stdout = _cap_output(_b64_decode(response_data.get("stdout")))
        stderr = _cap_output(_b64_decode(response_data.get("stderr")))
        compile_output = _cap_output(_b64_decode(response_data.get("compile_output")))

        raw_time = response_data.get("time")
        runtime_ms: int | None = None
        if raw_time is not None:
            with contextlib.suppress(TypeError, ValueError):
                runtime_ms = max(0, round(float(raw_time) * 1000))

        raw_mem = response_data.get("memory")
        memory_kb: int | None = None
        if raw_mem is not None:
            with contextlib.suppress(TypeError, ValueError):
                memory_kb = max(0, round(float(raw_mem)))

        if status_id == 13:
            err_msg = f"Cloud sandbox internal error ({status_desc})."
            self._guard.record_failure(
                error_code="EXECUTION_SERVICE_UNAVAILABLE",
                error_message=err_msg,
            )
            await self._persist_cloud_outcome(
                ok=False,
                error_code="EXECUTION_SERVICE_UNAVAILABLE",
                error_message=err_msg,
            )
            raise AppError(
                code="EXECUTION_SERVICE_UNAVAILABLE",
                message=err_msg,
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        # Provider succeeded — record health regardless of student code correctness!
        self._guard.record_success()
        await self._persist_cloud_outcome(ok=True)

        verdict: Verdict
        if status_id == 3:
            if compare_expected:
                if _normalize_output(stdout) == _normalize_output(expected_output):
                    verdict = "accepted"
                    final_status_id = 3
                    final_desc = "Accepted"
                else:
                    verdict = "wrong_answer"
                    final_status_id = 4
                    final_desc = "Wrong Answer"
            else:
                verdict = "accepted"
                final_status_id = 3
                final_desc = "Accepted"
        else:
            verdict = map_judge0_status_to_verdict(
                status_id,
                stderr,
                memory_kb=memory_kb,
                memory_limit_kb=bounded_mem,
                exit_code=response_data.get("exit_code"),
                exit_signal=response_data.get("exit_signal"),
            )
            final_status_id = status_id
            final_desc = status_desc

        return Judge0ExecutionOutcome(
            token=token,
            status_id=final_status_id,
            status_description=final_desc,
            verdict=verdict,
            stdout=stdout,
            stderr=stderr,
            compile_output=compile_output,
            runtime_ms=runtime_ms,
            memory_kb=memory_kb,
            execution_provider="onlinecompiler",
        )
