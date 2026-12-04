"""Resilient execution provider router:
Priority 1: OnlineCompiler.io Cloud API (PC-independent primary when configured)
Priority 2: Judge0 CE (worker_queue outbound runner OR direct HTTP Judge0)
Priority 3: Self-hosted Piston (optional isolated fallback)

Strict Fallback Contract:
- Student code verdicts (accepted, wrong_answer, compilation_error, runtime_error,
  time_limit_exceeded, memory_limit_exceeded) NEVER trigger fallback to another provider.
- ONLY provider/infrastructure failures (unreachable, timeout, HTTP 5xx, HTTP 429 rate-limit,
  monthly quota ceiling, circuit breaker open, status_id=13 VM error, or disabled provider)
  trigger failover to the next available provider.
- If ALL available providers fail, a clear 429/503 AppError is raised without faking success.
"""

from __future__ import annotations

import httpx
from fastapi import status

from app.core.config import Settings
from app.core.errors import AppError
from app.core.logging import get_logger
from app.integrations.judge0.client import (
    HttpJudge0Client,
    Judge0Client,
    Judge0ExecutionOutcome,
    Judge0Language,
    is_judge0_configured,
)
from app.integrations.onlinecompiler.client import is_onlinecompiler_configured
from app.integrations.piston.client import (
    JUDGE0_ID_TO_SLUG,
    PistonClient,
    is_piston_configured,
)

logger = get_logger(__name__)

_FALLBACK_TRIGGER_ERROR_CODES = frozenset(
    {
        "EXECUTION_SERVICE_UNAVAILABLE",
        "EXECUTION_RATE_LIMITED",
        "EXECUTION_QUOTA_EXCEEDED",
        "EXECUTION_SERVICE_ERROR",
        "EXECUTION_LIMITS_UNSUPPORTED_BY_CLOUD",
    }
)


def _is_provider_outage(exc: Exception) -> bool:
    if isinstance(exc, AppError):
        return exc.code in _FALLBACK_TRIGGER_ERROR_CODES or exc.status_code in (
            status.HTTP_429_TOO_MANY_REQUESTS,
            status.HTTP_502_BAD_GATEWAY,
            status.HTTP_503_SERVICE_UNAVAILABLE,
            status.HTTP_504_GATEWAY_TIMEOUT,
        )
    if isinstance(exc, (httpx.ConnectError, httpx.TimeoutException, httpx.RemoteProtocolError)):
        return True
    if isinstance(exc, httpx.HTTPStatusError):
        return exc.response.status_code >= 500 or exc.response.status_code == 429
    return False


def _is_vm_initialization_failure(outcome: Judge0ExecutionOutcome) -> bool:
    combined = "\n".join(
        value
        for value in (
            outcome.stderr,
            outcome.compile_output,
            outcome.status_description,
        )
        if value
    ).lower()
    return (
        "fatal process oom" in combined
        and ("coderange setup" in combined or "jvm" in combined or "v8" in combined)
    ) or (
        "failed to initialize" in combined
        and ("language runtime" in combined or "jvm" in combined or "v8" in combined)
    )


class ResilientExecutionClient:
    """Implements Judge0Client protocol with strict infrastructure-only 3-tier failover."""

    def __init__(
        self,
        *,
        primary: Judge0Client,
        fallback: PistonClient | None,
        settings: Settings,
        cloud: Judge0Client | None = None,
    ) -> None:
        self._cloud = cloud
        self._primary = primary
        self._fallback = fallback
        self._settings = settings

    async def list_languages(self) -> list[Judge0Language]:
        if self._cloud is not None and is_onlinecompiler_configured(self._settings):
            return await self._cloud.list_languages()
        return await self._primary.list_languages()

    async def execute_test_case(
        self,
        *,
        source_code: str,
        judge0_language_id: int,
        stdin: str,
        expected_output: str,
        cpu_time_limit_seconds: float,
        memory_limit_kb: int,
        language_slug: str | None = None,
    ) -> Judge0ExecutionOutcome:
        resolved_slug = language_slug or JUDGE0_ID_TO_SLUG.get(judge0_language_id)
        cloud_exc: Exception | None = None

        # Priority 1: OnlineCompiler.io Cloud API (PC-independent when configured)
        if self._cloud is not None and is_onlinecompiler_configured(self._settings):
            try:
                cloud_outcome = await self._cloud.execute_test_case(
                    source_code=source_code,
                    judge0_language_id=judge0_language_id,
                    stdin=stdin,
                    expected_output=expected_output,
                    cpu_time_limit_seconds=cpu_time_limit_seconds,
                    memory_limit_kb=memory_limit_kb,
                )
                # Base cloud failover strictly on infrastructure status (13 / internal_error);
                # never inspect student stderr/compile_output text to trigger failover (CR-17).
                if cloud_outcome.status_id == 13 or cloud_outcome.verdict == "internal_error":
                    raise AppError(
                        code="EXECUTION_SERVICE_UNAVAILABLE",
                        message=(
                            "Cloud sandbox runtime failed to initialize "
                            f"(status_id={cloud_outcome.status_id})."
                        ),
                        status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                    )
                if _is_vm_initialization_failure(cloud_outcome):
                    raise AppError(
                        code="EXECUTION_SERVICE_UNAVAILABLE",
                        message="Cloud sandbox language runtime failed to initialize.",
                        status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                    )
                # NEVER trigger fallback on normal student code verdicts.
                return cloud_outcome
            except Exception as exc:
                if not _is_provider_outage(exc):
                    raise
                cloud_exc = exc
                logger.warning(
                    "execution_cloud_fallback_triggered",
                    primary_provider="onlinecompiler",
                    fallback_provider="judge0",
                    language_slug=resolved_slug,
                    primary_error_code=getattr(exc, "code", type(exc).__name__),
                )

        # Priority 2: Judge0 CE (outbound local worker queue OR direct HTTP Judge0)
        primary_exc: Exception | None = None
        can_try_primary = not (
            isinstance(self._primary, HttpJudge0Client) and not is_judge0_configured(self._settings)
        )
        if can_try_primary:
            try:
                outcome = await self._primary.execute_test_case(
                    source_code=source_code,
                    judge0_language_id=judge0_language_id,
                    stdin=stdin,
                    expected_output=expected_output,
                    cpu_time_limit_seconds=cpu_time_limit_seconds,
                    memory_limit_kb=memory_limit_kb,
                )
                if outcome.status_id == 13 or outcome.verdict == "internal_error":
                    raise AppError(
                        code="EXECUTION_SERVICE_UNAVAILABLE",
                        message=(
                            "Primary sandbox runtime failed to initialize the language VM "
                            f"(status_id={outcome.status_id})."
                        ),
                        status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                    )
                if _is_vm_initialization_failure(outcome):
                    raise AppError(
                        code="EXECUTION_SERVICE_UNAVAILABLE",
                        message="Primary sandbox language runtime failed to initialize.",
                        status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                    )
                # NEVER trigger fallback on normal student execution verdicts.
                return outcome
            except Exception as exc:
                if not _is_provider_outage(exc):
                    raise
                primary_exc = exc

        # Priority 3: Self-hosted Piston (optional isolated fallback)
        can_fallback = (
            self._fallback is not None
            and is_piston_configured(self._settings)
            and resolved_slug is not None
        )
        if not can_fallback:
            root_exc = cloud_exc if (cloud_exc is not None and primary_exc is None) else primary_exc
            if isinstance(cloud_exc, AppError) and cloud_exc.status_code == 429:
                # Preserve clear 429 quota/rate-limit reason when backup worker is offline.
                root_exc = cloud_exc
            logger.error(
                "execution_primary_failed_no_fallback",
                language_slug=resolved_slug,
                judge0_language_id=judge0_language_id,
                error_type=type(root_exc).__name__ if root_exc else "Unavailable",
            )
            if isinstance(root_exc, AppError):
                raise root_exc
            raise AppError(
                code="EXECUTION_SERVICE_UNAVAILABLE",
                message=(
                    "Code execution service is currently unavailable. Please try again shortly."
                ),
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            ) from root_exc

        logger.warning(
            "execution_fallback_triggered",
            primary_provider="judge0",
            fallback_provider="piston",
            language_slug=resolved_slug,
            primary_error_code=getattr(primary_exc, "code", type(primary_exc).__name__),
        )

        assert self._fallback is not None and resolved_slug is not None
        try:
            return await self._fallback.execute_test_case(
                source_code=source_code,
                language_slug=resolved_slug,
                stdin=stdin,
                expected_output=expected_output,
                cpu_time_limit_seconds=cpu_time_limit_seconds,
                memory_limit_kb=memory_limit_kb,
            )
        except Exception as fallback_exc:
            logger.error(
                "execution_both_providers_unavailable",
                language_slug=resolved_slug,
                primary_error=type(primary_exc).__name__ if primary_exc else "None",
                fallback_error=type(fallback_exc).__name__,
            )
            raise AppError(
                code="EXECUTION_SERVICE_UNAVAILABLE",
                message=(
                    "All configured code execution providers are currently unavailable. "
                    "Please try again shortly."
                ),
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            ) from fallback_exc
