"""OnlineCompiler.io cloud code execution client (Judge0-compatible primary provider).

Security, Correctness & Free-Plan Invariants:
- Authenticates via `Authorization: <ONLINECOMPILER_API_KEY>` over verified HTTPS only
  (all environments, `follow_redirects=False` so credentials never leak to redirects).
- Strips the `"key"` field returned by `/api/usage/` immediately; never stores or exposes it.
- Never sends `expected_output` to OnlineCompiler.io so hidden expected answers stay strictly
  inside Think_First's own backend and are verified server-side.
- Verifies exact provider capability before executing: OnlineCompiler.io Free enforces 512 MiB
  (524,288 KB) memory and <= 30s CPU; graded runs requiring stricter sub-512 MiB memory limits
  are rejected with `EXECUTION_LIMITS_UNSUPPORTED_BY_CLOUD` so the router routes them to a
  trusted local Judge0 sandbox rather than faking enforcement.
- Enforces process-wide concurrency caps, per-minute rate limiting, generation-safe circuit
  breaker, fail-closed durable PostgreSQL monthly hard quota ceilings (default 90,000 / 100,000),
  per-attempt retry quota accounting, and single-use refunds on confirmed refusals only.
- Student code verdicts (Accepted, Wrong Answer, Compilation Error, Runtime Error, TLE, MLE)
  NEVER trip the circuit breaker or trigger fallback.
"""

from __future__ import annotations

import asyncio
import contextlib
import json
import math
import re
import threading
import time
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any, Literal, NoReturn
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

# Verified from https://onlinecompiler.io/docs/judge0 and /api/limits/ (Free plan):
# Judge0-compatible endpoint strictly enforces 512 MiB (524,288 KB) and does not enforce
# lower cgroup memory_limit values; max CPU/wall timeout is 30.0 seconds.
ONLINECOMPILER_FREE_ENFORCED_MEMORY_KB = 524_288
ONLINECOMPILER_MAX_CPU_SECONDS = 30.0
ONLINECOMPILER_MIN_CPU_SECONDS = 0.5

_JAVA_COMPILE_ERR_RE = re.compile(
    r"(?:error:\s*compilation failed|Main\.java:\d+:\s*error:)",
    re.IGNORECASE,
)

CloudReadinessState = Literal[
    "not_configured",
    "configured_unverified",
    "healthy",
    "degraded",
    "auth_failed",
    "rate_limited",
    "quota_exhausted",
    "circuit_open",
    "unavailable",
]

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


def _parse_non_negative_float(raw: object) -> float | None:
    if raw is None:
        return None
    if isinstance(raw, bool):
        raise ValueError("boolean is not a valid numeric field")
    if isinstance(raw, (int, float)):
        val = float(raw)
    elif isinstance(raw, str):
        text = raw.strip()
        if not text:
            return None
        val = float(text)
    else:
        raise ValueError(f"unsupported numeric type: {type(raw).__name__}")
    if not math.isfinite(val) or val < 0:
        raise ValueError("numeric field must be finite and non-negative")
    return val


def is_onlinecompiler_configured(settings: Settings) -> bool:
    """Return True only when OnlineCompiler.io is enabled with a valid HTTPS endpoint and key.

    Never raises on malformed URLs (treats invalid config as unconfigured so backups keep working)
    and rejects plaintext HTTP in all environments so API keys never travel unencrypted.
    """
    if not settings.onlinecompiler_enabled:
        return False
    api_key = (settings.onlinecompiler_api_key or "").strip()
    base_url = (settings.onlinecompiler_base_url or "").strip()
    if len(api_key) < 8 or not base_url:
        return False
    try:
        parsed = urlparse(base_url)
        _ = parsed.port  # Validates numeric port if present
    except ValueError:
        return False
    host = (parsed.hostname or "").strip().lower().rstrip(".")
    if not host or parsed.scheme != "https":
        return False
    return not (settings.app_env == "production" and is_loopback_host(host))


def can_onlinecompiler_enforce_limits(
    *,
    cpu_time_limit_seconds: float,
    memory_limit_kb: int,
) -> bool:
    """Return True iff OnlineCompiler.io Free genuinely enforces the requested CPU & memory caps.

    OnlineCompiler.io's `/api/judge0/submissions` enforces 512 MiB (524,288 KB) and ignores lower
    `memory_limit` values, and caps timeout at 30 seconds. Graded problems requiring stricter
    sub-512 MiB memory enforcement must route to a capable local Judge0 sandbox.
    """
    if (
        not math.isfinite(cpu_time_limit_seconds)
        or cpu_time_limit_seconds < ONLINECOMPILER_MIN_CPU_SECONDS
        or cpu_time_limit_seconds > ONLINECOMPILER_MAX_CPU_SECONDS
    ):
        return False
    return int(memory_limit_kb) == ONLINECOMPILER_FREE_ENFORCED_MEMORY_KB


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


@dataclass(frozen=True, slots=True)
class CloudReadinessSnapshot:
    """Truthful, bounded authenticated readiness observation for OnlineCompiler.io."""

    state: CloudReadinessState
    ready: bool
    detail: str
    latency_ms: float | None = None
    checked_at: datetime | None = None
    usage: OnlineCompilerUsageSnapshot | None = None


class OnlineCompilerRuntimeGuard:
    """Process-wide generation-safe circuit breaker, concurrency gate, rate & readiness cache."""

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

        self._generation = 0
        self._consecutive_failures = 0
        self._opened_until_mono: float = 0.0
        self._last_success_at: datetime | None = None
        self._last_error_at: datetime | None = None
        self._last_error_code: str | None = None
        self._last_error_message: str | None = None

        self._cached_readiness: CloudReadinessSnapshot | None = None
        self._cached_readiness_until_mono: float = 0.0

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

    def ensure_circuit_allows(self) -> int:
        """Check circuit state atomically and return the active breaker generation token."""
        now_mono = time.monotonic()
        with self._lock:
            if self._opened_until_mono > now_mono:
                remaining = round(self._opened_until_mono - now_mono, 1)
                raise AppError(
                    code="EXECUTION_SERVICE_UNAVAILABLE",
                    message=(
                        "Cloud execution circuit breaker is temporarily open after repeated "
                        f"upstream errors (retry in {int(max(1.0, remaining))}s)."
                    ),
                    status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                )
            return self._generation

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

    def record_success(self, *, generation: int | None = None) -> None:
        """Record a successful upstream response without letting stale attempts close a new trip."""
        now = datetime.now(UTC)
        with self._lock:
            self._last_success_at = now
            if generation is None or generation == self._generation:
                self._consecutive_failures = 0
                self._opened_until_mono = 0.0

    def record_failure(self, *, error_code: str, error_message: str) -> None:
        now_mono = time.monotonic()
        with self._lock:
            was_half_open = self._opened_until_mono > 0.0 and self._opened_until_mono <= now_mono
            self._consecutive_failures += 1
            self._last_error_at = datetime.now(UTC)
            self._last_error_code = error_code[:64]
            self._last_error_message = error_message[:400]
            if was_half_open or self._consecutive_failures >= self._failure_threshold:
                self._generation += 1
                self._opened_until_mono = now_mono + self._cooldown_seconds
            # Invalidate stale healthy readiness cache on real upstream errors
            if self._cached_readiness is not None and self._cached_readiness.ready:
                self._cached_readiness_until_mono = 0.0

    def current_generation(self) -> int:
        with self._lock:
            return self._generation

    def get_cached_readiness(self) -> CloudReadinessSnapshot | None:
        now_mono = time.monotonic()
        with self._lock:
            if self._cached_readiness is not None and self._cached_readiness_until_mono > now_mono:
                return self._cached_readiness
            return None

    def set_cached_readiness(
        self,
        snapshot: CloudReadinessSnapshot,
        *,
        ttl_seconds: float,
        expected_generation: int | None = None,
    ) -> bool:
        with self._lock:
            if expected_generation is not None and expected_generation != self._generation:
                return False
            self._cached_readiness = snapshot
            self._cached_readiness_until_mono = time.monotonic() + max(1.0, ttl_seconds)
            return True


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

    def _parse_usage_payload(self, raw: object) -> OnlineCompilerUsageSnapshot | None:
        if not isinstance(raw, dict):
            return None
        # Explicitly whitelist ONLY non-secret operational fields; NEVER read/log raw key secret.
        # Require explicit submissions & monthly_limit so empty {} never masquerades as healthy.
        try:
            raw_sub = raw.get("submissions")
            raw_lim = raw.get("monthly_limit")
            if (
                raw_sub is None
                or raw_lim is None
                or isinstance(raw_sub, bool)
                or isinstance(raw_lim, bool)
            ):
                return None
            month = str(raw.get("month") or datetime.now(UTC).strftime("%Y-%m"))
            submissions = int(raw_sub)
            monthly_limit = int(raw_lim)
            raw_rem = raw.get("remaining")
            if isinstance(raw_rem, bool):
                return None
            remaining = int(raw_rem) if raw_rem is not None else max(0, monthly_limit - submissions)
            # Check optional per-key numeric quota object (`key.remaining`) without ever
            # reading, logging, or exposing any raw key string/credential field.
            # OnlineCompiler.io returns `key.remaining = null` when the key has no separate
            # per-key cap and inherits the account-level monthly quota.
            raw_key_obj = raw.get("key")
            if isinstance(raw_key_obj, dict) and "remaining" in raw_key_obj:
                raw_key_rem = raw_key_obj["remaining"]
                if raw_key_rem is not None:
                    if type(raw_key_rem) is not int or raw_key_rem < 0:
                        return None
                    remaining = min(remaining, raw_key_rem)
            if submissions < 0 or monthly_limit <= 0 or remaining < 0:
                return None
            resets_at = _parse_iso_datetime(raw.get("resets_at"))
            raw_rpm = raw.get("submissions_per_minute")
            raw_running = raw.get("running_submissions")
            raw_mem = raw.get("max_memory_mb")
            rpm = (
                int(raw_rpm)
                if raw_rpm is not None and not isinstance(raw_rpm, bool) and int(raw_rpm) > 0
                else None
            )
            running = (
                int(raw_running)
                if raw_running is not None
                and not isinstance(raw_running, bool)
                and int(raw_running) > 0
                else None
            )
            max_mem = (
                int(raw_mem)
                if raw_mem is not None and not isinstance(raw_mem, bool) and int(raw_mem) > 0
                else None
            )
        except (TypeError, ValueError):
            return None

        return OnlineCompilerUsageSnapshot(
            month=month,
            submissions=submissions,
            monthly_limit=monthly_limit,
            remaining=remaining,
            resets_at=resets_at,
            submissions_per_minute=rpm,
            running_submissions=running,
            max_memory_mb=max_mem,
        )

    async def list_languages(self) -> list[Judge0Language]:
        if not is_onlinecompiler_configured(self._settings):
            return list(_DEFAULT_CLOUD_LANGUAGES)
        try:
            async with httpx.AsyncClient(
                timeout=min(self._timeout, 8.0),
                follow_redirects=False,
            ) as client:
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
        """Fast non-throwing unauthenticated health probe against GET /api/health/."""
        start = time.perf_counter()
        if not is_onlinecompiler_configured(self._settings):
            return False, 0.0, "OnlineCompiler.io cloud API key is not configured."
        circuit = self._guard.circuit_status()
        try:
            async with httpx.AsyncClient(timeout=4.0, follow_redirects=False) as client:
                resp = await client.get(
                    f"{self._base_url}/api/health/",
                    headers={"Accept": "application/json"},
                )
            lat = round((time.perf_counter() - start) * 1000, 2)
            if resp.status_code == 200:
                payload = resp.json()
                sandbox_ok = (
                    isinstance(payload, dict) and str(payload.get("status", "")).lower() == "ok"
                )
                if sandbox_ok and circuit.state != "open":
                    return True, lat, "OnlineCompiler.io cloud sandbox healthy."
                if circuit.state == "open":
                    return (
                        False,
                        lat,
                        "OnlineCompiler.io health endpoint reachable, but local circuit breaker "
                        f"is open ({circuit.cooldown_remaining_seconds}s cooldown remaining).",
                    )
                status_str = payload.get("status") if isinstance(payload, dict) else "invalid"
                return False, lat, f"OnlineCompiler.io reported status={status_str}."
            return False, lat, f"OnlineCompiler.io health check returned HTTP {resp.status_code}."
        except Exception as exc:
            lat = round((time.perf_counter() - start) * 1000, 2)
            return False, lat, f"OnlineCompiler.io health probe failed ({type(exc).__name__})."

    async def fetch_usage(self) -> OnlineCompilerUsageSnapshot | None:
        """Fetch live free-plan monthly usage from GET /api/usage/ (strictly strips API key)."""
        if not is_onlinecompiler_configured(self._settings):
            return None
        try:
            async with httpx.AsyncClient(timeout=5.0, follow_redirects=False) as client:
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
            snap = self._parse_usage_payload(resp.json())
            if snap is None:
                return None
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

    async def verify_readiness(
        self,
        *,
        force_probe: bool = False,
        local_monthly_used: int | None = None,
    ) -> CloudReadinessSnapshot:
        """Verify real authenticated cloud readiness (bounded, cached, 0 execution quota cost).

        Uses `GET /api/usage/` with the configured API key (and `follow_redirects=False`) so
        expired/invalid credentials, exhausted quotas, rate limits, open circuits, and network
        outages are distinguished honestly instead of inferring readiness from static config.
        """
        now = datetime.now(UTC)
        if not is_onlinecompiler_configured(self._settings):
            return CloudReadinessSnapshot(
                state="not_configured",
                ready=False,
                detail="OnlineCompiler.io cloud API key or verified HTTPS base URL is not set.",
                checked_at=now,
            )

        hard_limit = self._settings.onlinecompiler_monthly_hard_quota_limit
        if local_monthly_used is not None and local_monthly_used >= hard_limit:
            snap = CloudReadinessSnapshot(
                state="quota_exhausted",
                ready=False,
                detail=(
                    f"Monthly cloud hard quota ceiling reached ({local_monthly_used}/{hard_limit})."
                ),
                checked_at=now,
            )
            self._guard.set_cached_readiness(snap, ttl_seconds=15.0)
            return snap

        circuit = self._guard.circuit_status()
        if circuit.state == "open":
            return CloudReadinessSnapshot(
                state="circuit_open",
                ready=False,
                detail=(
                    "Cloud execution circuit breaker is open "
                    f"({circuit.cooldown_remaining_seconds}s cooldown remaining)."
                ),
                checked_at=now,
            )

        if not force_probe:
            cached = self._guard.get_cached_readiness()
            if cached is not None:
                return cached

        probe_generation = self._guard.current_generation()
        start = time.perf_counter()
        try:
            async with httpx.AsyncClient(timeout=3.5, follow_redirects=False) as client:
                resp, health_resp = await asyncio.gather(
                    client.get(
                        f"{self._base_url}/api/usage/",
                        headers={
                            "Authorization": (self._settings.onlinecompiler_api_key or "").strip(),
                            "Accept": "application/json",
                        },
                    ),
                    client.get(
                        f"{self._base_url}/api/health/",
                        headers={"Accept": "application/json"},
                    ),
                )
            lat = round((time.perf_counter() - start) * 1000, 2)
        except (
            httpx.ConnectError,
            httpx.TimeoutException,
            httpx.NetworkError,
            httpx.RemoteProtocolError,
        ) as exc:
            lat = round((time.perf_counter() - start) * 1000, 2)
            snap = CloudReadinessSnapshot(
                state="unavailable",
                ready=False,
                detail=f"OnlineCompiler.io readiness probe unreachable ({type(exc).__name__}).",
                latency_ms=lat,
                checked_at=now,
            )
            self._guard.set_cached_readiness(
                snap, ttl_seconds=15.0, expected_generation=probe_generation
            )
            return snap
        except Exception as exc:
            lat = round((time.perf_counter() - start) * 1000, 2)
            snap = CloudReadinessSnapshot(
                state="degraded",
                ready=False,
                detail=f"OnlineCompiler.io readiness probe failed ({type(exc).__name__}).",
                latency_ms=lat,
                checked_at=now,
            )
            self._guard.set_cached_readiness(
                snap, ttl_seconds=15.0, expected_generation=probe_generation
            )
            return snap

        if resp.status_code in (401, 403):
            snap = CloudReadinessSnapshot(
                state="auth_failed",
                ready=False,
                detail=(
                    f"OnlineCompiler.io rejected configured credentials (HTTP {resp.status_code})."
                ),
                latency_ms=lat,
                checked_at=now,
            )
            self._guard.set_cached_readiness(
                snap, ttl_seconds=15.0, expected_generation=probe_generation
            )
            return snap

        if resp.status_code == status.HTTP_429_TOO_MANY_REQUESTS:
            snap = CloudReadinessSnapshot(
                state="rate_limited",
                ready=False,
                detail="OnlineCompiler.io readiness probe returned HTTP 429 rate limit.",
                latency_ms=lat,
                checked_at=now,
            )
            self._guard.set_cached_readiness(
                snap, ttl_seconds=15.0, expected_generation=probe_generation
            )
            return snap

        if resp.status_code != 200:
            snap = CloudReadinessSnapshot(
                state="degraded",
                ready=False,
                detail=(
                    f"OnlineCompiler.io authenticated usage probe returned HTTP {resp.status_code}."
                ),
                latency_ms=lat,
                checked_at=now,
            )
            self._guard.set_cached_readiness(
                snap, ttl_seconds=15.0, expected_generation=probe_generation
            )
            return snap

        try:
            usage_snap = self._parse_usage_payload(resp.json())
        except ValueError:
            usage_snap = None

        if usage_snap is None:
            snap = CloudReadinessSnapshot(
                state="degraded",
                ready=False,
                detail="OnlineCompiler.io authenticated usage probe returned malformed JSON.",
                latency_ms=lat,
                checked_at=now,
            )
            self._guard.set_cached_readiness(
                snap, ttl_seconds=15.0, expected_generation=probe_generation
            )
            return snap

        # Require sandbox /api/health/ to also report healthy before admitting cloud-only runs
        sandbox_healthy = False
        health_detail = f"HTTP {health_resp.status_code}"
        if health_resp.status_code == 200:
            try:
                hc_json = health_resp.json()
                if isinstance(hc_json, dict) and str(hc_json.get("status", "")).lower() == "ok":
                    sandbox_healthy = True
                else:
                    hc_val = hc_json.get("status") if isinstance(hc_json, dict) else "invalid"
                    health_detail = f"status={hc_val}"
            except ValueError:
                health_detail = "malformed JSON"

        if self._db_manager is not None:
            with contextlib.suppress(Exception):
                async with self._db_manager.session_scope() as db_sess:
                    q_repo = ExecutionQueueRepository(db_sess)
                    await q_repo.sync_provider_usage_snapshot(
                        provider="onlinecompiler",
                        month=usage_snap.month,
                        submissions=usage_snap.submissions,
                        monthly_limit=usage_snap.monthly_limit,
                        remaining=usage_snap.remaining,
                        resets_at=usage_snap.resets_at,
                        hard_limit=hard_limit,
                    )

        if not sandbox_healthy:
            snap = CloudReadinessSnapshot(
                state="degraded",
                ready=False,
                detail=f"OnlineCompiler.io sandbox health check degraded ({health_detail}).",
                latency_ms=lat,
                checked_at=now,
                usage=usage_snap,
            )
            self._guard.set_cached_readiness(
                snap, ttl_seconds=15.0, expected_generation=probe_generation
            )
            return snap

        if usage_snap.remaining <= 0 or usage_snap.submissions >= hard_limit:
            snap = CloudReadinessSnapshot(
                state="quota_exhausted",
                ready=False,
                detail=(
                    "OnlineCompiler.io free monthly ceiling reached "
                    f"({usage_snap.submissions:,}/{hard_limit:,}, "
                    f"remaining={usage_snap.remaining:,})."
                ),
                latency_ms=lat,
                checked_at=now,
                usage=usage_snap,
            )
            self._guard.set_cached_readiness(
                snap, ttl_seconds=15.0, expected_generation=probe_generation
            )
            return snap

        snap = CloudReadinessSnapshot(
            state="healthy",
            ready=True,
            detail=(
                f"OnlineCompiler.io cloud authenticated and healthy. Free quota remaining: "
                f"{usage_snap.remaining:,}/{usage_snap.monthly_limit:,} ({usage_snap.month})."
            ),
            latency_ms=lat,
            checked_at=now,
            usage=usage_snap,
        )
        if not self._guard.set_cached_readiness(
            snap, ttl_seconds=60.0, expected_generation=probe_generation
        ):
            return CloudReadinessSnapshot(
                state="degraded",
                ready=False,
                detail="Cloud execution availability changed during the readiness probe.",
                latency_ms=lat,
                checked_at=now,
            )
        return snap

    async def _reserve_monthly_quota(self) -> str | None:
        """Reserve 1 monthly cloud execution slot atomically in PostgreSQL (fail-closed)."""
        if self._db_manager is None:
            return None
        hard_limit = self._settings.onlinecompiler_monthly_hard_quota_limit
        ym = datetime.now(UTC).strftime("%Y-%m")
        try:
            async with self._db_manager.session_scope() as db_sess:
                q_repo = ExecutionQueueRepository(db_sess)
                allowed, used = await q_repo.try_reserve_cloud_quota(
                    provider="onlinecompiler",
                    hard_limit=hard_limit,
                    count=1,
                    year_month=ym,
                )
        except Exception as exc:
            # Fail closed: database failure MUST NOT bypass the monthly hard ceiling.
            err_msg = f"Cloud monthly quota reservation failed ({type(exc).__name__})."
            logger.error("onlinecompiler_quota_reservation_failed", error_type=type(exc).__name__)
            self._guard.record_failure(
                error_code="EXECUTION_SERVICE_UNAVAILABLE",
                error_message=err_msg,
            )
            raise AppError(
                code="EXECUTION_SERVICE_UNAVAILABLE",
                message="Cloud execution quota tracking is temporarily unavailable.",
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            ) from exc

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
        return ym

    async def _release_monthly_quota(self, year_month: str | None) -> None:
        """Refund 1 slot ONLY when the upstream provider definitively refused to run the job."""
        if self._db_manager is None or not year_month:
            return
        with contextlib.suppress(Exception):
            async with self._db_manager.session_scope() as db_sess:
                q_repo = ExecutionQueueRepository(db_sess)
                await q_repo.release_cloud_quota(
                    provider="onlinecompiler",
                    count=1,
                    year_month=year_month,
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

    async def _fail_invalid_response(self, err_msg: str) -> NoReturn:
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
        enforce_memory_limit: bool = True,
    ) -> Judge0ExecutionOutcome:
        if not is_onlinecompiler_configured(self._settings):
            raise AppError(
                code="EXECUTION_SERVICE_UNAVAILABLE",
                message="OnlineCompiler.io cloud execution is not configured.",
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        if enforce_memory_limit and not can_onlinecompiler_enforce_limits(
            cpu_time_limit_seconds=cpu_time_limit_seconds,
            memory_limit_kb=memory_limit_kb,
        ):
            raise AppError(
                code="EXECUTION_LIMITS_UNSUPPORTED_BY_CLOUD",
                message=(
                    "OnlineCompiler.io free sandbox enforces 512 MiB memory and <=30s CPU; "
                    f"requested limits ({memory_limit_kb} KB, {cpu_time_limit_seconds}s) "
                    "require a local Judge0 sandbox."
                ),
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        headers = self._auth_headers()
        bounded_cpu = max(
            ONLINECOMPILER_MIN_CPU_SECONDS,
            min(float(cpu_time_limit_seconds), ONLINECOMPILER_MAX_CPU_SECONDS),
        )
        # Security: intentionally omit expected_output so hidden test answers NEVER leave
        # Think_First; normalized output verification happens locally in our backend below.
        payload: dict[str, Any] = {
            "source_code": _b64_encode(source_code),
            "language_id": int(judge0_language_id),
            "stdin": _b64_encode(stdin),
            "cpu_time_limit": bounded_cpu,
            "memory_limit": ONLINECOMPILER_FREE_ENFORCED_MEMORY_KB,
        }

        sem = self._guard.get_semaphore()
        last_exc: Exception | None = None
        response_data: dict[str, Any] | None = None
        dispatch_generation: int | None = None

        async with (
            sem,
            httpx.AsyncClient(timeout=self._timeout, follow_redirects=False) as client,
        ):
            for attempt in range(self._max_retries + 1):
                # Re-check breaker AFTER acquiring semaphore and before EVERY attempt/retry.
                dispatch_generation = self._guard.ensure_circuit_allows()
                self._guard.acquire_rate_limit_slot(
                    rpm_limit=self._settings.onlinecompiler_requests_per_minute_limit
                )
                reserved_ym = await self._reserve_monthly_quota()
                refund_consumed = False

                async def _refund_once(ym: str | None = reserved_ym) -> None:
                    nonlocal refund_consumed
                    if ym and not refund_consumed:
                        refund_consumed = True
                        await self._release_monthly_quota(ym)

                try:
                    resp = await client.post(
                        f"{self._base_url}/api/judge0/submissions",
                        params={"base64_encoded": "true", "wait": "true"},
                        headers=headers,
                        json=payload,
                    )
                except httpx.ConnectError as exc:
                    # TCP handshake failed before submission could start: safe single refund.
                    await _refund_once()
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
                except (
                    httpx.TimeoutException,
                    httpx.NetworkError,
                    httpx.RemoteProtocolError,
                ) as exc:
                    # Uncertain whether provider already started & counted the run:
                    # NEVER refund and NEVER blindly retry a duplicate billable/countable POST.
                    err_msg = f"Cloud execution timed out or dropped ({type(exc).__name__})."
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
                        message="Cloud code execution timed out before returning a verdict.",
                        status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                    ) from exc

                if resp.status_code == status.HTTP_429_TOO_MANY_REQUESTS:
                    # Confirmed refusal before execution (per docs: refused requests not counted).
                    await _refund_once()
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
                    await _refund_once()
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

                if 300 <= resp.status_code < 400:
                    await _refund_once()
                    await self._fail_invalid_response(
                        "OnlineCompiler.io attempted an unauthorized redirect "
                        f"(HTTP {resp.status_code})."
                    )

                if resp.status_code == 503:
                    # Confirmed queue refusal before sandbox run (per docs: 503 not counted).
                    # HTTP 502 may follow an accepted upstream run, so it stays in >=500 below.
                    await _refund_once()
                    if attempt < self._max_retries:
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

                if resp.status_code >= 500:
                    # 500/504 execution state uncertain: keep reservation, do not blind-retry.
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

                if resp.status_code == 422:
                    await _refund_once()
                    detail_text = ""
                    with contextlib.suppress(Exception):
                        err_body = resp.json()
                        detail_text = json.dumps(err_body)
                    if "language" in detail_text.lower():
                        raise AppError(
                            code="UNSUPPORTED_LANGUAGE",
                            message=(
                                "Cloud execution provider does not support "
                                f"language_id={judge0_language_id}."
                            ),
                            status_code=status.HTTP_400_BAD_REQUEST,
                        )
                    await self._fail_invalid_response(
                        "OnlineCompiler.io rejected submission payload (HTTP 422)."
                    )

                if resp.status_code not in (200, 201):
                    if 400 <= resp.status_code < 500:
                        await _refund_once()
                    await self._fail_invalid_response(
                        f"OnlineCompiler.io returned unexpected HTTP {resp.status_code}."
                    )

                try:
                    parsed_json = resp.json()
                except ValueError:
                    await self._fail_invalid_response("OnlineCompiler.io returned malformed JSON.")

                if not isinstance(parsed_json, dict):
                    await self._fail_invalid_response(
                        "OnlineCompiler.io returned non-object JSON payload."
                    )

                response_data = parsed_json
                break

        if response_data is None:
            raise AppError(
                code="EXECUTION_SERVICE_UNAVAILABLE",
                message="Cloud execution service did not return a valid result.",
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            ) from last_exc

        # Strict response schema validation (CR-09)
        status_obj = response_data.get("status")
        if not isinstance(status_obj, dict):
            await self._fail_invalid_response("OnlineCompiler.io response missing status object.")
        assert isinstance(status_obj, dict)

        raw_status_id = status_obj.get("id")
        if isinstance(raw_status_id, bool) or not isinstance(raw_status_id, int):
            await self._fail_invalid_response(
                "OnlineCompiler.io response contained invalid or null status.id."
            )
        assert isinstance(raw_status_id, int)
        if raw_status_id < 1 or raw_status_id > 14:
            await self._fail_invalid_response(
                f"OnlineCompiler.io response contained unexpected status.id={raw_status_id}."
            )
        status_id = raw_status_id
        status_desc = str(status_obj.get("description") or "Unknown Status")

        for field_name in ("stdout", "stderr", "compile_output", "message"):
            raw_field = response_data.get(field_name)
            if raw_field is not None and not isinstance(raw_field, str):
                await self._fail_invalid_response(
                    f"OnlineCompiler.io response contained non-string {field_name}."
                )

        try:
            parsed_time = _parse_non_negative_float(response_data.get("time"))
            parsed_mem = _parse_non_negative_float(response_data.get("memory"))
            runtime_ms: int | None = None
            if parsed_time is not None:
                scaled_ms = parsed_time * 1000.0
                if not math.isfinite(scaled_ms) or scaled_ms > 3_600_000.0:
                    raise ValueError("runtime_ms out of safe bounds")
                runtime_ms = max(0, round(scaled_ms))
            memory_kb: int | None = None
            if parsed_mem is not None:
                if not math.isfinite(parsed_mem) or parsed_mem > 100_000_000.0:
                    raise ValueError("memory_kb out of safe bounds")
                memory_kb = max(0, round(parsed_mem))
        except (ValueError, OverflowError):
            await self._fail_invalid_response(
                "OnlineCompiler.io response contained invalid numeric time/memory fields."
            )

        token = str(response_data.get("token") or "onlinecompiler-cloud")
        decoded_stdout = _b64_decode(response_data.get("stdout"))
        stdout = _cap_output(decoded_stdout)
        stderr = _cap_output(_b64_decode(response_data.get("stderr")))
        compile_output = _cap_output(_b64_decode(response_data.get("compile_output")))
        sandbox_message = _cap_output(_b64_decode(response_data.get("message")))

        if status_id in (1, 2):
            await self._fail_invalid_response(
                f"OnlineCompiler.io synchronous run returned incomplete status_id={status_id}."
            )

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

        # Provider succeeded — record health for the active generation regardless of student code!
        self._guard.record_success(generation=dispatch_generation)
        await self._persist_cloud_outcome(ok=True)

        raw_exit_code = response_data.get("exit_code")
        exit_code = (
            raw_exit_code
            if isinstance(raw_exit_code, int) and not isinstance(raw_exit_code, bool)
            else None
        )
        raw_exit_signal = response_data.get("exit_signal")
        exit_signal = (
            raw_exit_signal
            if isinstance(raw_exit_signal, int) and not isinstance(raw_exit_signal, bool)
            else None
        )

        verdict: Verdict
        if status_id == 3:
            if compare_expected:
                if _normalize_output(decoded_stdout) == _normalize_output(expected_output):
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
        elif (
            judge0_language_id == 62
            and status_id == 11
            and stderr
            and _JAVA_COMPILE_ERR_RE.search(stderr)
        ):
            # OnlineCompiler launches Java single-file source (`java Main.java`), reporting
            # Java compilation errors as NZEC (11) with compiler diagnostics in stderr.
            verdict = "compilation_error"
            final_status_id = 6
            final_desc = "Compilation Error"
            if not compile_output:
                compile_output = stderr
        elif (
            status_id == 12
            and sandbox_message
            and "caught fatal signal 9" in sandbox_message.lower()
            and (
                (
                    memory_kb is not None
                    and memory_kb >= int(ONLINECOMPILER_FREE_ENFORCED_MEMORY_KB * 0.95)
                )
                or (
                    (memory_kb is None or memory_kb == 0)
                    and stderr is not None
                    and stderr.startswith("Memory limit exceeded: the run went over the sandbox's")
                )
            )
        ):
            # OnlineCompiler.io cgroup OOM kills report status 12 + "Caught fatal signal 9"
            # with either peak memory near 512 MiB or memory=0 and sandbox OOM stderr.
            verdict = "memory_limit_exceeded"
            final_status_id = 12
            final_desc = "Memory Limit Exceeded"
        else:
            verdict = map_judge0_status_to_verdict(
                status_id,
                stderr,
                memory_kb=memory_kb,
                memory_limit_kb=ONLINECOMPILER_FREE_ENFORCED_MEMORY_KB,
                exit_code=exit_code,
                exit_signal=exit_signal,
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
