import asyncio
import base64
from dataclasses import dataclass
from typing import Any, Literal, Protocol
from urllib.parse import urlparse

import httpx
from fastapi import status

from app.core.config import Settings
from app.core.errors import AppError
from app.core.http_client import shared_http_client
from app.core.logging import get_logger

logger = get_logger(__name__)

Verdict = Literal[
    "accepted",
    "wrong_answer",
    "compilation_error",
    "runtime_error",
    "time_limit_exceeded",
    "memory_limit_exceeded",
    "internal_error",
]


ExecutionProvider = Literal["onlinecompiler", "judge0", "piston"]


@dataclass(frozen=True, slots=True)
class Judge0Language:
    id: int
    name: str


@dataclass(frozen=True, slots=True)
class Judge0ExecutionOutcome:
    token: str
    status_id: int
    status_description: str
    verdict: Verdict
    stdout: str | None
    stderr: str | None
    compile_output: str | None
    runtime_ms: int | None
    memory_kb: int | None
    execution_provider: ExecutionProvider = "judge0"


class Judge0Client(Protocol):
    """Protocol for isolated code execution against Judge0 CE."""

    async def list_languages(self) -> list[Judge0Language]: ...

    async def execute_test_case(
        self,
        *,
        source_code: str,
        judge0_language_id: int,
        stdin: str,
        expected_output: str,
        cpu_time_limit_seconds: float,
        memory_limit_kb: int,
    ) -> Judge0ExecutionOutcome: ...


def _b64_encode(value: str) -> str:
    return base64.b64encode(value.encode("utf-8")).decode("ascii")


def _b64_decode(value: str | None) -> str | None:
    if value is None:
        return None
    try:
        return base64.b64decode(value.encode("ascii")).decode("utf-8", errors="replace")
    except Exception:
        return value


_MAX_JUDGE0_OUTPUT_CHARS = 131_072


def _cap_output(value: str | None, max_chars: int = _MAX_JUDGE0_OUTPUT_CHARS) -> str | None:
    if value is None:
        return None
    if len(value) <= max_chars:
        return value
    return value[:max_chars] + "\n...[output truncated]"


def map_judge0_status_to_verdict(
    status_id: int,
    stderr: str | None,
    *,
    memory_kb: int | None = None,
    memory_limit_kb: int | None = None,
    exit_code: int | None = None,
    exit_signal: int | None = None,
) -> Verdict:
    """Map Judge0 CE numeric status codes to canonical platform verdicts.

    Never reclassifies timeouts (`status_id == 5`) or arithmetic faults (`status_id == 9`,
    `SIGFPE`) as memory-limit exceeded. Only promotes kernel-killed runtime errors
    (`exit_code == 137` or `exit_signal == 9`) to `memory_limit_exceeded` when measured
    RSS/cgroup memory reaches >= 95% of the active sandbox memory cap.
    """
    if status_id == 3:
        return "accepted"
    if status_id == 4:
        return "wrong_answer"
    if status_id == 5:
        return "time_limit_exceeded"
    if status_id == 6:
        return "compilation_error"
    if status_id in (7, 8, 9, 10, 11, 12):
        lower_err = (stderr or "").lower()
        if any(
            marker in lower_err
            for marker in (
                "memoryerror",
                "outofmemoryerror",
                "std::bad_alloc",
                "heap out of memory",
                "allocation failed",
            )
        ):
            return "memory_limit_exceeded"
        is_sigkill = exit_code == 137 or exit_signal == 9
        if (
            is_sigkill
            and memory_kb is not None
            and memory_limit_kb is not None
            and memory_limit_kb > 0
            and memory_kb >= int(memory_limit_kb * 0.95)
        ):
            return "memory_limit_exceeded"
        return "runtime_error"
    return "internal_error"


def is_judge0_configured(settings: Settings) -> bool:
    """Return True only when direct HTTP Judge0 execution is enabled with a non-empty base URL."""
    mode = (settings.judge0_auth_mode or "auto").strip().lower()
    if mode in {"disabled", "worker_queue"}:
        return False
    return bool((settings.judge0_base_url or "").strip())


def resolve_judge0_auth_mode(
    settings: Settings,
) -> Literal["auth_token", "rapidapi", "worker_queue", "disabled"]:
    """Resolve effective Judge0 CE authentication mode without mutating config."""
    mode = (settings.judge0_auth_mode or "auto").strip().lower()
    if mode == "disabled":
        return "disabled"
    if mode == "worker_queue":
        return "worker_queue"
    if mode not in {"auto", "auth_token", "rapidapi"}:
        raise AppError(
            code="INVALID_EXECUTION_CONFIG",
            message="Judge0 authentication mode configuration is invalid.",
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        )
    if mode == "rapidapi":
        return "rapidapi"
    if mode == "auth_token":
        return "auth_token"

    if (settings.judge0_rapidapi_key or "").strip() or (
        "rapidapi.com" in settings.judge0_base_url.lower()
    ):
        return "rapidapi"
    return "auth_token"


def build_judge0_auth_headers(settings: Settings) -> dict[str, str]:
    """Build Judge0 authentication headers for self-hosted X-Auth-Token or RapidAPI."""
    mode = resolve_judge0_auth_mode(settings)
    if mode in {"disabled", "worker_queue"} or not (settings.judge0_base_url or "").strip():
        raise AppError(
            code="EXECUTION_SERVICE_UNAVAILABLE",
            message=(
                "Live code execution is temporarily unavailable while the remote sandbox is "
                "offline. You can still read lessons, save code revisions, complete MCQ "
                "diagnostics, and use your learning dashboard."
            ),
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        )
    if mode == "rapidapi":
        api_key = (settings.judge0_rapidapi_key or "").strip()
        if not api_key:
            raise AppError(
                code="EXECUTION_SERVICE_UNAVAILABLE",
                message="RapidAPI code execution credentials are not configured.",
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        parsed_host = urlparse(settings.judge0_base_url).netloc
        rapidapi_host = (settings.judge0_rapidapi_host or "").strip() or parsed_host
        if not rapidapi_host:
            rapidapi_host = "judge0-ce.p.rapidapi.com"
        return {
            "X-RapidAPI-Key": api_key,
            "X-RapidAPI-Host": rapidapi_host,
        }

    auth_token = (settings.judge0_auth_token or "").strip()
    if auth_token:
        return {"X-Auth-Token": auth_token}
    return {}


class _Judge0ValidationError(Exception):
    """Internal signal that Judge0 rejected submission limit overrides with HTTP 422."""


class HttpJudge0Client:
    """Async HTTP client for Judge0 CE with base64 safety, bounded retries, and polling."""

    def __init__(self, settings: Settings) -> None:
        self._settings = settings
        self._base_url = (
            settings.judge0_base_url.rstrip("/") if is_judge0_configured(settings) else ""
        )
        self._http_timeout = max(settings.judge0_http_timeout_seconds, 1.0)
        self._poll_interval = max(settings.judge0_poll_interval_seconds, 0.1)
        self._poll_timeout = max(settings.judge0_poll_timeout_seconds, 1.0)
        self._max_retries = max(settings.judge0_max_retries, 0)
        self._config_info_checked: bool = False
        self._config_info_lock = asyncio.Lock()
        self._cgroup_rss_mode: bool = False
        self._server_max_memory_kb: int | None = None
        self._server_max_procs: int | None = None

    async def _probe_server_memory_mode(self, client: httpx.AsyncClient) -> None:
        """Best-effort inspect Judge0 `/config_info` once to distinguish cgroup RSS vs RLIMIT_AS."""
        if self._config_info_checked:
            return
        async with self._config_info_lock:
            if self._config_info_checked:
                return
            try:
                resp = await client.get(
                    f"{self._base_url}/config_info",
                    headers=self._headers(),
                    timeout=min(self._http_timeout, 3.0),
                )
            except Exception:
                # Transient network error or timeout: keep safe defaults and allow later retry.
                return
            if resp.status_code in (401, 403, 404, 405):
                # Managed providers (e.g. RapidAPI) permanently disallow /config_info.
                self._config_info_checked = True
                return
            if resp.status_code != 200:
                return
            try:
                info = resp.json()
            except Exception:
                return
            if isinstance(info, dict):
                per_proc_mem = info.get("enable_per_process_and_thread_memory_limit")
                if per_proc_mem is False:
                    self._cgroup_rss_mode = True
                    max_mem = info.get("max_memory_limit")
                    if isinstance(max_mem, int) and max_mem >= 16384:
                        self._server_max_memory_kb = max_mem
                    max_procs = info.get("max_max_processes_and_or_threads")
                    if isinstance(max_procs, int) and max_procs >= 16:
                        self._server_max_procs = max_procs
            self._config_info_checked = True

    def _ensure_configured(self) -> None:
        if not is_judge0_configured(self._settings):
            raise AppError(
                code="EXECUTION_SERVICE_UNAVAILABLE",
                message=(
                    "Live code execution is temporarily unavailable while the remote sandbox is "
                    "offline. You can still read lessons, save code revisions, complete MCQ "
                    "diagnostics, and use your learning dashboard."
                ),
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

    def _headers(self) -> dict[str, str]:
        headers = {"Content-Type": "application/json", "Accept": "application/json"}
        headers.update(build_judge0_auth_headers(self._settings))
        return headers

    async def _request_with_retry(
        self,
        client: httpx.AsyncClient,
        method: str,
        url: str,
        **kwargs: Any,
    ) -> httpx.Response:
        self._ensure_configured()
        last_exc: Exception | None = None
        auth_mode = resolve_judge0_auth_mode(self._settings)
        request_headers = self._headers()
        for attempt in range(self._max_retries + 1):
            try:
                response = await client.request(method, url, headers=request_headers, **kwargs)
                if response.status_code == 429:
                    logger.warning("judge0_rate_limited", status_code=429, auth_mode=auth_mode)
                    raise AppError(
                        code="EXECUTION_RATE_LIMITED",
                        message=(
                            "Code execution service rate or quota limit reached. "
                            "Please try again shortly."
                        ),
                        status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    )
                if response.status_code in (401, 403):
                    logger.error(
                        "judge0_auth_failed",
                        status_code=response.status_code,
                        auth_mode=auth_mode,
                    )
                    raise AppError(
                        code="EXECUTION_SERVICE_UNAVAILABLE",
                        message="Code execution service authentication failed.",
                        status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                    )
                if response.status_code == 422:
                    raise _Judge0ValidationError("Judge0 rejected submission resource limits.")
                if response.status_code >= 500 and attempt < self._max_retries:
                    await asyncio.sleep(0.3 * (attempt + 1))
                    continue
                response.raise_for_status()
                return response
            except (AppError, _Judge0ValidationError):
                raise
            except (httpx.ConnectError, httpx.TimeoutException, httpx.HTTPStatusError) as exc:
                last_exc = exc
                is_transient = isinstance(exc, (httpx.ConnectError, httpx.TimeoutException)) or (
                    isinstance(exc, httpx.HTTPStatusError) and exc.response.status_code >= 500
                )
                if is_transient and attempt < self._max_retries:
                    await asyncio.sleep(0.3 * (attempt + 1))
                    continue
                break
            except httpx.HTTPError as exc:
                last_exc = exc
                break

        logger.error(
            "judge0_request_failed",
            error_type=type(last_exc).__name__,
            auth_mode=auth_mode,
        )
        raise AppError(
            code="EXECUTION_SERVICE_UNAVAILABLE",
            message="Code execution service is currently unavailable.",
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        ) from last_exc

    async def list_languages(self) -> list[Judge0Language]:
        self._ensure_configured()
        async with shared_http_client(timeout=self._http_timeout) as client:
            response = await self._request_with_retry(client, "GET", f"{self._base_url}/languages")
            items = response.json()
            languages: list[Judge0Language] = []
            if isinstance(items, list):
                for item in items:
                    if isinstance(item, dict) and isinstance(item.get("id"), int):
                        languages.append(
                            Judge0Language(id=item["id"], name=str(item.get("name", "")))
                        )
            return languages

    async def execute_test_case(
        self,
        *,
        source_code: str,
        judge0_language_id: int,
        stdin: str,
        expected_output: str,
        cpu_time_limit_seconds: float,
        memory_limit_kb: int,
    ) -> Judge0ExecutionOutcome:
        self._ensure_configured()
        async with shared_http_client(timeout=self._http_timeout) as client:
            if judge0_language_id in (62, 63):
                await self._probe_server_memory_mode(client)

            # Under legacy RLIMIT_AS, V8 (Node.js id=63) and OpenJDK (Java id=62) reserve
            # >1GB virtual address space even while using <120MB resident RAM. When Judge0
            # confirms cgroup RSS mode (`enable_per_process_and_thread_memory_limit=false`),
            # enforce tight RSS limits (256 MiB floor) directly without 422 round-trips.
            effective_memory_kb = min(max(memory_limit_kb, 16384), 524288)
            effective_procs = 32
            min_cpu_seconds = 0.5
            min_wall_seconds = 2.0
            if judge0_language_id == 63:
                if self._cgroup_rss_mode:
                    max_mem = self._server_max_memory_kb or 524288
                    effective_memory_kb = min(max(effective_memory_kb, 262144), max_mem)
                    effective_procs = min(64, self._server_max_procs or 64)
                else:
                    effective_memory_kb = max(effective_memory_kb, 2097152)
                    effective_procs = 64
                min_cpu_seconds = 2.5
                min_wall_seconds = 6.0
            elif judge0_language_id == 62:
                if self._cgroup_rss_mode:
                    max_mem = self._server_max_memory_kb or 524288
                    effective_memory_kb = min(max(effective_memory_kb, 262144), max_mem)
                    effective_procs = min(64, self._server_max_procs or 64)
                else:
                    effective_memory_kb = max(effective_memory_kb, 4194304)
                    effective_procs = 64
                min_cpu_seconds = 3.0
                min_wall_seconds = 8.0

            effective_cpu = min(max(cpu_time_limit_seconds, min_cpu_seconds), 10.0)
            effective_wall = min(max(effective_cpu * 3.0, min_wall_seconds), 15.0)

            payload: dict[str, Any] = {
                "source_code": _b64_encode(source_code),
                "language_id": judge0_language_id,
                "stdin": _b64_encode(stdin),
                "expected_output": _b64_encode(expected_output),
                "cpu_time_limit": effective_cpu,
                "wall_time_limit": effective_wall,
                "memory_limit": effective_memory_kb,
                "max_processes_and_or_threads": effective_procs,
                "max_file_size": 1024,
                "enable_network": False,
            }
            submitted_memory_kb: int | None = effective_memory_kb

            submit_url = f"{self._base_url}/submissions?base64_encoded=true&wait=false"
            try:
                create_resp = await self._request_with_retry(
                    client, "POST", submit_url, json=payload
                )
            except _Judge0ValidationError:
                # Managed providers (e.g. RapidAPI Judge0 CE) & cgroup-v1 Linux hosts cap
                # RSS memory at 512000 KB and threads at 60; retry with compatible bounds.
                clamped_mem = min(effective_memory_kb, 512000)
                clamped_payload = {
                    **payload,
                    "memory_limit": clamped_mem,
                    "max_processes_and_or_threads": min(effective_procs, 60),
                }
                submitted_memory_kb = clamped_mem
                try:
                    create_resp = await self._request_with_retry(
                        client, "POST", submit_url, json=clamped_payload
                    )
                except _Judge0ValidationError as exc:
                    # Final safe fallback: omit optional overrides so server-side caps apply
                    minimal_payload = {
                        k: v
                        for k, v in payload.items()
                        if k not in {"memory_limit", "max_processes_and_or_threads"}
                    }
                    submitted_memory_kb = None
                    try:
                        create_resp = await self._request_with_retry(
                            client, "POST", submit_url, json=minimal_payload
                        )
                    except _Judge0ValidationError as final_exc:
                        logger.error(
                            "judge0_submission_rejected_422",
                            language_id=judge0_language_id,
                        )
                        raise AppError(
                            code="EXECUTION_SERVICE_UNAVAILABLE",
                            message="Code execution service rejected submission limits.",
                            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                        ) from final_exc
                    _ = exc
            token = create_resp.json().get("token")
            if not isinstance(token, str) or not token:
                raise AppError(
                    code="EXECUTION_SERVICE_ERROR",
                    message="Execution engine did not return a submission token.",
                    status_code=status.HTTP_502_BAD_GATEWAY,
                )

            deadline = asyncio.get_running_loop().time() + self._poll_timeout
            fields = (
                "token,status,stdout,stderr,compile_output,"
                "time,memory,message,exit_code,exit_signal"
            )
            while True:
                poll_resp = await self._request_with_retry(
                    client,
                    "GET",
                    f"{self._base_url}/submissions/{token}?base64_encoded=true&fields={fields}",
                )
                data = poll_resp.json()
                status_obj = data.get("status") or {}
                status_id = int(status_obj.get("id", 13))
                status_desc = str(status_obj.get("description", "Unknown"))

                # Judge0 statuses 1 (In Queue) and 2 (Processing) are non-terminal
                if status_id >= 3:
                    raw_stdout = _b64_decode(data.get("stdout"))
                    raw_stderr = _b64_decode(data.get("stderr"))
                    stderr = _cap_output(raw_stderr)
                    compile_output = _cap_output(_b64_decode(data.get("compile_output")))
                    raw_time = data.get("time")
                    runtime_ms = round(float(raw_time) * 1000) if raw_time is not None else None
                    raw_mem = data.get("memory")
                    memory_kb = int(raw_mem) if raw_mem is not None else None
                    raw_exit_code = data.get("exit_code")
                    exit_code = int(raw_exit_code) if raw_exit_code is not None else None
                    raw_exit_signal = data.get("exit_signal")
                    exit_signal = int(raw_exit_signal) if raw_exit_signal is not None else None

                    # Classify full decoded stderr & kernel OOM metadata BEFORE output truncation
                    # so late MemoryError markers or cgroup-v2 SIGKILL OOM kills are never missed.
                    verdict = map_judge0_status_to_verdict(
                        status_id,
                        raw_stderr,
                        memory_kb=memory_kb,
                        memory_limit_kb=submitted_memory_kb,
                        exit_code=exit_code,
                        exit_signal=exit_signal,
                    )
                    # Normalize trailing whitespace safely before truncation (CR-25, CR-52)
                    if (
                        verdict == "wrong_answer"
                        and raw_stdout is not None
                        and raw_stdout.strip() == expected_output.strip()
                    ):
                        verdict = "accepted"
                    stdout = _cap_output(raw_stdout)

                    return Judge0ExecutionOutcome(
                        token=token,
                        status_id=status_id,
                        status_description=status_desc,
                        verdict=verdict,
                        stdout=stdout,
                        stderr=stderr,
                        compile_output=compile_output,
                        runtime_ms=runtime_ms,
                        memory_kb=memory_kb,
                    )

                if asyncio.get_running_loop().time() >= deadline:
                    return Judge0ExecutionOutcome(
                        token=token,
                        status_id=5,
                        status_description="Execution Poll Timeout",
                        verdict="time_limit_exceeded",
                        stdout=None,
                        stderr="Execution timed out while polling sandbox.",
                        compile_output=None,
                        runtime_ms=int(self._poll_timeout * 1000),
                        memory_kb=None,
                    )

                await asyncio.sleep(self._poll_interval)
