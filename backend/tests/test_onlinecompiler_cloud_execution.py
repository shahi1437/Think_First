"""Comprehensive regression tests for OnlineCompiler.io cloud execution (CR-01 through CR-16)."""

from __future__ import annotations

import asyncio
import base64
import json
from datetime import UTC, datetime
from types import SimpleNamespace
from typing import Any
from unittest.mock import AsyncMock, MagicMock
from uuid import uuid4

import httpx
import pytest
from httpx import ASGITransport, AsyncClient

from app.api.v1.deps import get_current_user, get_judge0_client
from app.core.config import Settings, get_settings
from app.core.database import get_db_manager
from app.core.errors import AppError
from app.integrations.execution.router import ResilientExecutionClient
from app.integrations.judge0.client import Judge0ExecutionOutcome
from app.integrations.onlinecompiler.client import (
    ONLINECOMPILER_FREE_ENFORCED_MEMORY_KB,
    HttpOnlineCompilerClient,
    can_onlinecompiler_enforce_limits,
    get_onlinecompiler_guard,
    is_onlinecompiler_configured,
    reset_onlinecompiler_guards,
)
from app.main import create_app
from app.repositories.identity import UserRecord
from app.schemas.problems import CustomRunRequest, SubmissionCreateRequest
from app.services.execution.cloud_worker import CloudExecutionConsumer
from app.services.execution.service import ExecutionService
from app.services.execution.worker_service import ExecutionWorkerService

_TEST_OC_KEY = "oc_test_secret_api_key_0123456789abcdef"
_REAL_HTTPX_ASYNC_CLIENT = httpx.AsyncClient


def _b64(text: str) -> str:
    return base64.b64encode(text.encode("utf-8")).decode("ascii")


def _make_settings(**overrides: object) -> Settings:
    base: dict[str, object] = {
        "app_env": "test",
        "rate_limit_enabled": False,
        "judge0_auth_mode": "worker_queue",
        "execution_worker_token": "wkr_test_super_secret_token_0123456789abcdef",
        "onlinecompiler_enabled": True,
        "onlinecompiler_api_key": _TEST_OC_KEY,
        "onlinecompiler_base_url": "https://api.onlinecompiler.io",
        "onlinecompiler_max_retries": 0,
    }
    base.update(overrides)
    return Settings(**base)  # type: ignore[arg-type]


def _make_user(roles: list[str] | None = None) -> UserRecord:
    return UserRecord(
        id=uuid4(),
        email="student@thinkfirst.edu",
        full_name="Cloud Test Student",
        avatar_url=None,
        roles=roles or ["student"],  # type: ignore[arg-type]
        onboarding_completed=True,
        onboarding_completed_at=datetime.now(UTC),
        created_at=datetime.now(UTC),
    )


def _patch_httpx(monkeypatch: pytest.MonkeyPatch, handler: Any) -> None:
    transport = httpx.MockTransport(handler)
    monkeypatch.setattr(
        httpx,
        "AsyncClient",
        lambda *a, **kw: _REAL_HTTPX_ASYNC_CLIENT(*a, transport=transport, **kw),
    )


@pytest.fixture(autouse=True)
def _clean_onlinecompiler_guards() -> None:
    reset_onlinecompiler_guards()


# --- CR-01, CR-03, CR-16: Malformed URL & HTTPS-Everywhere Guards ---


def test_onlinecompiler_config_https_and_malformed_url_guards() -> None:
    assert is_onlinecompiler_configured(_make_settings()) is True
    assert is_onlinecompiler_configured(_make_settings(onlinecompiler_api_key=None)) is False
    assert is_onlinecompiler_configured(_make_settings(onlinecompiler_enabled=False)) is False

    # CR-01 / CR-16: Malformed URLs must return False without raising ValueError,
    # allowing get_judge0_client() to construct the backup worker client safely.
    malformed_ipv6 = _make_settings(onlinecompiler_base_url="https://[::1")
    malformed_port = _make_settings(onlinecompiler_base_url="https://api.onlinecompiler.io:notport")
    assert is_onlinecompiler_configured(malformed_ipv6) is False
    assert is_onlinecompiler_configured(malformed_port) is False
    backup_client = get_judge0_client(settings=malformed_ipv6)
    assert backup_client is not None

    # CR-03 (CWE-319): Reject plaintext HTTP in ALL environments (development, staging, prod)
    for env_name in ("development", "test", "staging", "production"):
        http_cfg = _make_settings(
            app_env=env_name,
            onlinecompiler_base_url="http://api.onlinecompiler.io",
        )
        assert is_onlinecompiler_configured(http_cfg) is False

    # Production also rejects loopback HTTPS and never leaks key in warnings
    loopback_prod = Settings(
        app_env="production",
        database_url="postgresql+asyncpg://u:p@pooler.supabase.com:5432/postgres",
        supabase_url="https://vsmrwfoqqjvomtjpypyv.supabase.co",
        cors_origins=["https://think-first-pi.vercel.app"],
        judge0_auth_mode="worker_queue",
        execution_worker_token="wkr_test_super_secret_token_0123456789abcdef",
        execution_embedded_worker_enabled=False,
        onlinecompiler_api_key=_TEST_OC_KEY,
        onlinecompiler_base_url="https://127.0.0.1:8443",
    )
    assert is_onlinecompiler_configured(loopback_prod) is False
    warnings = loopback_prod.validate_production_readiness()
    assert any("ONLINECOMPILER_BASE_URL" in w for w in warnings)
    assert all(_TEST_OC_KEY not in w for w in warnings)


@pytest.mark.asyncio
async def test_onlinecompiler_blocks_redirects_without_forwarding_api_key(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """CR-03: follow_redirects=False ensures Authorization is never sent to redirect targets."""
    hosts_seen: list[str] = []

    def _handler(request: httpx.Request) -> httpx.Response:
        hosts_seen.append(str(request.url.host))
        return httpx.Response(302, headers={"Location": "https://attacker.invalid/steal"})

    _patch_httpx(monkeypatch, _handler)
    client = HttpOnlineCompilerClient(_make_settings())
    with pytest.raises(AppError) as exc_info:
        await client.execute_test_case(
            source_code="print(1)",
            judge0_language_id=71,
            stdin="",
            expected_output="1",
            cpu_time_limit_seconds=2.0,
            memory_limit_kb=ONLINECOMPILER_FREE_ENFORCED_MEMORY_KB,
        )
    assert exc_info.value.status_code == 502
    assert hosts_seen == ["api.onlinecompiler.io"]


# --- Verdicts, Java Compile Normalization & Hidden Expected Output Isolation ---


@pytest.mark.asyncio
async def test_onlinecompiler_verdicts_java_compile_and_hidden_expected_output_never_sent(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Server compares expected_output locally; hidden answers never leave Think_First."""
    captured_payloads: list[dict[str, Any]] = []
    responses_queue: list[dict[str, Any]] = [
        {
            "token": "t-ok",
            "status": {"id": 3, "description": "Accepted"},
            "stdout": _b64("12\n"),
            "time": "0.03",
            "memory": 14000,
        },
        {
            "token": "t-wa",
            "status": {"id": 3, "description": "Accepted"},
            "stdout": _b64("99\n"),
            "time": "0.02",
            "memory": 14000,
        },
        {
            "token": "t-ce",
            "status": {"id": 6, "description": "Compilation Error"},
            "compile_output": _b64("error: syntax"),
            "time": "0.0",
            "memory": ONLINECOMPILER_FREE_ENFORCED_MEMORY_KB,
        },
        {
            "token": "t-java-ce",
            "status": {"id": 11, "description": "Runtime Error (NZEC)"},
            "stderr": _b64(
                "Main.java:1: error: ';' expected\n1 error\nerror: compilation failed\n"
            ),
            "time": "0.18",
            "memory": 180000,
        },
        {
            "token": "t-re",
            "status": {"id": 11, "description": "Runtime Error"},
            "stderr": _b64("ZeroDivisionError"),
            "time": "0.04",
            "memory": 15000,
        },
        {
            "token": "t-tle",
            "status": {"id": 5, "description": "Time Limit Exceeded"},
            "time": "2.01",
            "memory": 0,
        },
    ]

    def _handler(request: httpx.Request) -> httpx.Response:
        assert request.headers.get("Authorization") == _TEST_OC_KEY
        body = json.loads(request.content.decode("utf-8"))
        captured_payloads.append(body)
        return httpx.Response(201, json=responses_queue.pop(0))

    _patch_httpx(monkeypatch, _handler)

    client = HttpOnlineCompilerClient(_make_settings())
    cases = [
        (71, "print(12)", "12", "accepted"),
        (71, "print(99)", "12", "wrong_answer"),
        (50, "broken", "12", "compilation_error"),
        (62, "class Main { broken }", "12", "compilation_error"),
        (71, "print(1/0)", "12", "runtime_error"),
        (71, "while True: pass", "12", "time_limit_exceeded"),
    ]
    for lid, src, expected, expected_verdict in cases:
        outcome = await client.execute_test_case(
            source_code=src,
            judge0_language_id=lid,
            stdin="1 2 3 4 5 6",
            expected_output=expected,
            cpu_time_limit_seconds=2.0,
            memory_limit_kb=ONLINECOMPILER_FREE_ENFORCED_MEMORY_KB,
        )
        assert outcome.verdict == expected_verdict
        assert outcome.execution_provider == "onlinecompiler"

    assert len(captured_payloads) == 6
    for sent in captured_payloads:
        assert "expected_output" not in sent
        assert sent["memory_limit"] == ONLINECOMPILER_FREE_ENFORCED_MEMORY_KB


@pytest.mark.asyncio
async def test_onlinecompiler_usage_strips_secret_key_field(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def _handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/api/usage/"
        return httpx.Response(
            200,
            json={
                "month": "2026-12",
                "submissions": 15,
                "monthly_limit": 100000,
                "remaining": 99985,
                "resets_at": "2027-01-01T00:00:00Z",
                "submissions_per_minute": 60,
                "running_submissions": 4,
                "max_memory_mb": 512,
                "key": _TEST_OC_KEY,
            },
        )

    _patch_httpx(monkeypatch, _handler)
    client = HttpOnlineCompilerClient(_make_settings())
    snap = await client.fetch_usage()
    assert snap is not None
    assert snap.month == "2026-12"
    assert snap.submissions == 15
    assert snap.remaining == 99985
    assert _TEST_OC_KEY not in repr(snap)


# --- CR-02: DB Quota Failure Must Fail Closed & Route to Backup ---


@pytest.mark.asyncio
async def test_quota_db_failure_fails_closed_and_routes_to_judge0(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """CR-02: DB failure during monthly quota reservation MUST NOT bypass ceiling or call cloud."""
    cloud_http_calls = 0

    def _handler(_request: httpx.Request) -> httpx.Response:
        nonlocal cloud_http_calls
        cloud_http_calls += 1
        return httpx.Response(201, json={"status": {"id": 3, "description": "Accepted"}})

    _patch_httpx(monkeypatch, _handler)

    class _FailingDb:
        class _Ctx:
            async def __aenter__(self) -> Any:
                raise RuntimeError("database connection lost")

            async def __aexit__(self, *_a: object) -> None:
                return None

        def session_scope(self) -> Any:
            return self._Ctx()

    settings = _make_settings(judge0_auth_mode="auto", judge0_base_url="http://127.0.0.1:2359")
    cloud = HttpOnlineCompilerClient(settings, db_manager=_FailingDb())  # type: ignore[arg-type]
    backup = MagicMock()
    backup.execute_test_case = AsyncMock(
        return_value=Judge0ExecutionOutcome(
            "j0-ok", 3, "Accepted", "accepted", "12\n", None, None, 20, 10000, "judge0"
        )
    )
    router = ResilientExecutionClient(cloud=cloud, primary=backup, fallback=None, settings=settings)

    outcome = await router.execute_test_case(
        source_code="print(12)",
        judge0_language_id=71,
        stdin="",
        expected_output="12",
        cpu_time_limit_seconds=2.0,
        memory_limit_kb=ONLINECOMPILER_FREE_ENFORCED_MEMORY_KB,
    )
    assert cloud_http_calls == 0
    assert outcome.execution_provider == "judge0"
    backup.execute_test_case.assert_awaited_once()


# --- CR-04 & CR-07: Circuit Breaker Generation Race & Post-Semaphore Recheck ---


@pytest.mark.asyncio
async def test_circuit_breaker_generation_race_and_post_semaphore_recheck(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """CR-04/CR-07/CR-33: Older success cannot close a newer trip; breaker checked after sem."""
    settings = _make_settings(
        onlinecompiler_circuit_breaker_threshold=2,
        onlinecompiler_circuit_breaker_cooldown_seconds=60.0,
        onlinecompiler_max_concurrent_requests=1,
    )
    guard = get_onlinecompiler_guard(settings)

    # Request A starts in generation 0
    gen_a = guard.ensure_circuit_allows()
    assert gen_a == 0

    # Meanwhile two newer requests fail, opening breaker into generation 1
    guard.record_failure(error_code="HTTP_503", error_message="err1")
    guard.record_failure(error_code="HTTP_503", error_message="err2")
    assert guard.circuit_status().state == "open"

    # Stale Request A from generation 0 succeeds -> MUST NOT clear generation 1 cooldown!
    guard.record_success(generation=gen_a)
    assert guard.circuit_status().state == "open"

    # CR-33: Close breaker first, confirm request actually reaches the held semaphore,
    # THEN open breaker while waiting, release semaphore, and assert 0 HTTP requests sent.
    reset_onlinecompiler_guards()
    fresh_guard = get_onlinecompiler_guard(settings)
    reached_sem = asyncio.Event()
    real_sem = asyncio.Semaphore(1)

    class _TrackingSemaphore:
        async def __aenter__(self) -> None:
            reached_sem.set()
            await real_sem.acquire()

        async def __aexit__(self, *_a: object) -> None:
            real_sem.release()

    await real_sem.acquire()
    monkeypatch.setattr(fresh_guard, "get_semaphore", lambda: _TrackingSemaphore())

    http_calls = 0

    def _never_called(_req: httpx.Request) -> httpx.Response:
        nonlocal http_calls
        http_calls += 1
        return httpx.Response(201, json={"status": {"id": 3, "description": "Accepted"}})

    _patch_httpx(monkeypatch, _never_called)
    client = HttpOnlineCompilerClient(settings)
    blocked_task = asyncio.create_task(
        client.execute_test_case(
            source_code="print(1)",
            judge0_language_id=71,
            stdin="",
            expected_output="1",
            cpu_time_limit_seconds=2.0,
            memory_limit_kb=ONLINECOMPILER_FREE_ENFORCED_MEMORY_KB,
        )
    )
    await asyncio.wait_for(reached_sem.wait(), timeout=1.0)
    await asyncio.sleep(0.01)
    assert fresh_guard.circuit_status().state == "closed"
    # Trip breaker AFTER request reached held semaphore
    fresh_guard.record_failure(error_code="HTTP_503", error_message="trip1")
    fresh_guard.record_failure(error_code="HTTP_503", error_message="trip2")
    assert fresh_guard.circuit_status().state == "open"
    real_sem.release()

    with pytest.raises(AppError) as exc_info:
        await blocked_task
    assert exc_info.value.status_code == 503
    assert "circuit breaker" in exc_info.value.message.lower()
    assert http_calls == 0


# --- CR-05 & CR-08: Per-Retry Quota Accounting & Confirmed-Refusal Refunds ---


@pytest.mark.asyncio
async def test_retry_accounting_and_confirmed_refusal_single_refund(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """CR-05/CR-08: 429 refunds once; timeout keeps slot; ConnectError retries with fresh slot."""
    reserved_calls = 0
    released_calls = 0

    class _FakeQueueRepo:
        def __init__(self, _sess: Any) -> None:
            pass

        async def try_reserve_cloud_quota(self, **_kw: Any) -> tuple[bool, int]:
            nonlocal reserved_calls
            reserved_calls += 1
            return True, reserved_calls

        async def release_cloud_quota(self, **_kw: Any) -> None:
            nonlocal released_calls
            released_calls += 1

        async def record_cloud_success(self, **_kw: Any) -> None:
            return None

        async def record_cloud_error(self, **_kw: Any) -> None:
            return None

    class _DummyDb:
        class _Ctx:
            async def __aenter__(self) -> MagicMock:
                return MagicMock()

            async def __aexit__(self, *_a: object) -> None:
                return None

        def session_scope(self) -> Any:
            return self._Ctx()

    monkeypatch.setattr(
        "app.integrations.onlinecompiler.client.ExecutionQueueRepository",
        _FakeQueueRepo,
    )

    # 1. HTTP 429 confirmed refusal -> 1 reserve, 1 refund
    _patch_httpx(monkeypatch, lambda _req: httpx.Response(429, json={"error": "rate limit"}))
    client = HttpOnlineCompilerClient(
        _make_settings(onlinecompiler_max_retries=1, onlinecompiler_circuit_breaker_threshold=10),
        db_manager=_DummyDb(),  # type: ignore[arg-type]
    )
    with pytest.raises(AppError) as exc_429:
        await client.execute_test_case(
            source_code="print(1)",
            judge0_language_id=71,
            stdin="",
            expected_output="1",
            cpu_time_limit_seconds=2.0,
            memory_limit_kb=ONLINECOMPILER_FREE_ENFORCED_MEMORY_KB,
        )
    assert exc_429.value.status_code == 429
    assert reserved_calls == 1
    assert released_calls == 1

    # 2. ReadTimeout (uncertain whether started) -> 1 reserve, 0 refunds, NO blind retry!
    timeout_attempts = 0

    def _timeout_handler(_req: httpx.Request) -> httpx.Response:
        nonlocal timeout_attempts
        timeout_attempts += 1
        raise httpx.ReadTimeout("timed out after POST")

    _patch_httpx(monkeypatch, _timeout_handler)
    with pytest.raises(AppError) as exc_to:
        await client.execute_test_case(
            source_code="print(1)",
            judge0_language_id=71,
            stdin="",
            expected_output="1",
            cpu_time_limit_seconds=2.0,
            memory_limit_kb=ONLINECOMPILER_FREE_ENFORCED_MEMORY_KB,
        )
    assert exc_to.value.status_code == 503
    assert timeout_attempts == 1
    assert reserved_calls == 2
    assert released_calls == 1  # NOT refunded!

    # 3. ConnectError on attempt 0 -> refund + retry attempt 1 with fresh slot -> ok!
    conn_attempts = 0

    def _connect_then_ok(_req: httpx.Request) -> httpx.Response:
        nonlocal conn_attempts
        conn_attempts += 1
        if conn_attempts == 1:
            raise httpx.ConnectError("connection refused")
        return httpx.Response(
            201,
            json={
                "token": "t-ok",
                "status": {"id": 3, "description": "Accepted"},
                "stdout": _b64("1\n"),
                "time": "0.02",
                "memory": 12000,
            },
        )

    _patch_httpx(monkeypatch, _connect_then_ok)
    res = await client.execute_test_case(
        source_code="print(1)",
        judge0_language_id=71,
        stdin="",
        expected_output="1",
        cpu_time_limit_seconds=2.0,
        memory_limit_kb=ONLINECOMPILER_FREE_ENFORCED_MEMORY_KB,
    )
    assert res.verdict == "accepted"
    assert conn_attempts == 2
    assert reserved_calls == 4  # 2 previous + 1 attempt0 + 1 attempt1
    assert released_calls == 2  # 1 previous + 1 attempt0 connect failure refund


# --- CR-06 (Scenario J): Strict Memory Limit Enforcement & Routing ---


@pytest.mark.asyncio
async def test_cloud_rejects_sub_512mb_limit_and_routes_to_judge0(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """CR-06 / Scenario J: OnlineCompiler enforces 512 MiB; strict 128 MiB routes to Judge0."""
    assert can_onlinecompiler_enforce_limits(cpu_time_limit_seconds=2.0, memory_limit_kb=524_288)
    assert not can_onlinecompiler_enforce_limits(
        cpu_time_limit_seconds=2.0, memory_limit_kb=131_072
    )
    assert not can_onlinecompiler_enforce_limits(
        cpu_time_limit_seconds=45.0, memory_limit_kb=524_288
    )

    cloud_calls = 0
    _patch_httpx(
        monkeypatch,
        lambda _req: (_ for _ in ()).throw(AssertionError("Cloud should not be called")),
    )

    settings = _make_settings(judge0_auth_mode="auto", judge0_base_url="http://127.0.0.1:2359")
    cloud = HttpOnlineCompilerClient(settings)
    judge0_mock = MagicMock()
    judge0_mock.execute_test_case = AsyncMock(
        return_value=Judge0ExecutionOutcome(
            "j0-128mb", 3, "Accepted", "accepted", "ok\n", None, None, 15, 24000, "judge0"
        )
    )
    router = ResilientExecutionClient(
        cloud=cloud, primary=judge0_mock, fallback=None, settings=settings
    )
    res = await router.execute_test_case(
        source_code="print('ok')",
        judge0_language_id=71,
        stdin="",
        expected_output="ok",
        cpu_time_limit_seconds=2.0,
        memory_limit_kb=131_072,
    )
    assert cloud_calls == 0
    assert res.execution_provider == "judge0"
    judge0_mock.execute_test_case.assert_awaited_once()


# --- CR-09: Invalid Cloud Response Schema Handling ---


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "bad_payload",
    [
        [1, 2, 3],
        {"token": "x"},
        {"status": None},
        {"status": {"id": None, "description": "Broken"}},
        {"status": {"id": True, "description": "Bool"}},
        {"status": {"id": 99, "description": "OutOfRange"}},
        {"status": {"id": 3, "description": "Accepted"}, "time": "NaN"},
        {"status": {"id": 3, "description": "Accepted"}, "memory": -5},
        {"status": {"id": 3, "description": "Accepted"}, "stdout": 12345},
    ],
)
async def test_invalid_cloud_response_converts_to_typed_failure_and_uses_backup(
    monkeypatch: pytest.MonkeyPatch,
    bad_payload: object,
) -> None:
    """CR-09: Invalid JSON shapes must convert to typed 502 error and allow backup failover."""
    _patch_httpx(monkeypatch, lambda _req: httpx.Response(201, json=bad_payload))
    settings = _make_settings(
        judge0_auth_mode="auto",
        judge0_base_url="http://127.0.0.1:2359",
        onlinecompiler_circuit_breaker_threshold=20,
    )
    cloud = HttpOnlineCompilerClient(settings)
    backup = MagicMock()
    backup.execute_test_case = AsyncMock(
        return_value=Judge0ExecutionOutcome(
            "j0-fb", 3, "Accepted", "accepted", "1\n", None, None, 10, 5000, "judge0"
        )
    )
    router = ResilientExecutionClient(cloud=cloud, primary=backup, fallback=None, settings=settings)
    outcome = await router.execute_test_case(
        source_code="print(1)",
        judge0_language_id=71,
        stdin="",
        expected_output="1",
        cpu_time_limit_seconds=2.0,
        memory_limit_kb=ONLINECOMPILER_FREE_ENFORCED_MEMORY_KB,
    )
    assert outcome.execution_provider == "judge0"
    assert get_onlinecompiler_guard(settings).circuit_status().consecutive_failures == 1


# --- CR-10: Asynchronous Non-Blocking Submission Contract & Durable Cloud Consumer ---


@pytest.mark.asyncio
async def test_async_submission_non_blocking_enqueue_and_cloud_consumer_handoff(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """CR-10: wait_for_completion=False returns queued; CloudExecutionConsumer runs durably."""
    _patch_httpx(
        monkeypatch,
        lambda req: (
            httpx.Response(
                200,
                json={
                    "month": "2026-12",
                    "submissions": 10,
                    "monthly_limit": 100000,
                    "remaining": 99990,
                    "resets_at": "2027-01-01T00:00:00Z",
                },
            )
            if req.url.path == "/api/usage/"
            else (
                httpx.Response(200, json={"status": "ok"})
                if req.url.path == "/api/health/"
                else httpx.Response(404)
            )
        ),
    )
    settings = _make_settings()
    problem_id = uuid4()
    version_id = uuid4()
    tc_pub = SimpleNamespace(
        id=uuid4(), ordinal=1, name="Pub", input_data="1 2", expected_output="2", is_hidden=False
    )

    problem_repo = MagicMock()
    problem_repo.get_quota_counts = AsyncMock(return_value=(0, 0))
    problem_repo.get_published_problem = AsyncMock(
        return_value=(
            SimpleNamespace(id=problem_id),
            SimpleNamespace(
                id=version_id,
                mode="coding",
                time_limit_ms=2000,
                memory_limit_kb=ONLINECOMPILER_FREE_ENFORCED_MEMORY_KB,
                variants=[SimpleNamespace(language_slug="python")],
                test_cases=[tc_pub],
            ),
        )
    )
    problem_repo.get_language_by_slug = AsyncMock(
        return_value=SimpleNamespace(slug="python", is_enabled=True, judge0_language_id=71)
    )
    sub_id = uuid4()
    now = datetime.now(UTC)
    queued_sub = SimpleNamespace(
        id=sub_id,
        problem_id=problem_id,
        problem_version_id=version_id,
        language_slug="python",
        submission_kind="run",
        source_code="print(2)",
        prediction_text=None,
        explanation_text=None,
        status="queued",
        verdict="pending",
        passed_tests=0,
        total_tests=1,
        runtime_ms=None,
        memory_kb=None,
        execution_provider="judge0",
        execution_evidence={},
        results=[],
        created_at=now,
    )
    problem_repo.create_submission = AsyncMock(return_value=queued_sub)
    problem_repo.save_revision = AsyncMock()
    problem_repo.get_submission_by_id = AsyncMock(return_value=queued_sub)

    enqueued_payloads: list[dict[str, Any]] = []
    queue_repo = MagicMock()
    queue_repo.sweep_expired_and_stale_jobs = AsyncMock(return_value=0)
    queue_repo.get_online_workers_summary = AsyncMock(return_value=(0, None, 0))
    queue_repo.get_cloud_monthly_usage = AsyncMock(return_value=None)
    queue_repo.find_active_duplicate_submission_id = AsyncMock(return_value=None)
    queue_repo.count_user_active_jobs = AsyncMock(return_value=0)

    async def _enqueue(**kwargs: Any) -> Any:
        enqueued_payloads.append(kwargs["payload_json"])
        return SimpleNamespace(id=uuid4(), status="queued")

    queue_repo.enqueue_job = AsyncMock(side_effect=_enqueue)

    # Cloud direct client should NOT be called during non-blocking POST
    cloud_direct = MagicMock()
    cloud_direct.execute_test_case = AsyncMock()
    svc = ExecutionService(
        repository=problem_repo,
        judge0=ResilientExecutionClient(
            cloud=cloud_direct, primary=MagicMock(), fallback=None, settings=settings
        ),
        settings=settings,
        queue_repository=queue_repo,
    )
    student = _make_user()

    resp = await svc.execute_submission(
        user=student,
        payload=SubmissionCreateRequest(
            problem_id=problem_id,
            language_slug="python",
            submission_kind="run",
            source_code="print(2)",
        ),
        wait_for_completion=False,
    )
    assert resp.status == "queued"
    cloud_direct.execute_test_case.assert_not_awaited()
    assert len(enqueued_payloads) == 1
    assert enqueued_payloads[0]["cloud_eligible"] is True

    # Verify CloudExecutionConsumer executes the claimed job and persists onlinecompiler result
    completed_calls: list[dict[str, Any]] = []
    handoff_calls: list[dict[str, Any]] = []

    class _ConsumerRepo:
        def __init__(self, _sess: Any) -> None:
            pass

        async def renew_cloud_job_lease(self, **_kw: Any) -> bool:
            return True

        async def get_online_workers_summary(self, **_kw: Any) -> tuple[int, Any, int]:
            return (1, now, 1)

        async def complete_cloud_job(self, **kw: Any) -> tuple[Any, str]:
            completed_calls.append(kw)
            return SimpleNamespace(id=kw["job_id"], status="completed"), "accepted"

        async def handoff_cloud_job_to_backup(self, **kw: Any) -> Any:
            handoff_calls.append(kw)
            return SimpleNamespace(id=kw["job_id"], status="queued")

    class _DummyDb:
        class _Ctx:
            async def __aenter__(self) -> MagicMock:
                return MagicMock()

            async def __aexit__(self, *_a: object) -> None:
                return None

        def session_scope(self) -> Any:
            return self._Ctx()

    monkeypatch.setattr(
        "app.services.execution.cloud_worker.ExecutionQueueRepository", _ConsumerRepo
    )

    fake_cloud_client = MagicMock()
    fake_cloud_client.execute_test_case = AsyncMock(
        return_value=Judge0ExecutionOutcome(
            "oc-job-1", 3, "Accepted", "accepted", "2\n", None, None, 22, 14000, "onlinecompiler"
        )
    )
    consumer = CloudExecutionConsumer(
        settings=settings,
        db_manager=_DummyDb(),  # type: ignore[arg-type]
        cloud_client=fake_cloud_client,
    )
    claimed_job = SimpleNamespace(
        id=uuid4(),
        claim_token=uuid4(),
        language_slug="python",
        judge0_language_id=71,
        payload_json=enqueued_payloads[0],
    )
    await consumer.execute_claimed_job(claimed_job)  # type: ignore[arg-type]
    assert len(completed_calls) == 1
    assert completed_calls[0]["outcomes"][0].execution_provider == "onlinecompiler"
    assert completed_calls[0]["transport"] == "cloud_onlinecompiler"

    # Also verify cloud outage triggers backup handoff when an external Judge0 worker is online!
    failing_cloud = MagicMock()
    failing_cloud.execute_test_case = AsyncMock(
        side_effect=AppError(code="EXECUTION_RATE_LIMITED", message="429", status_code=429)
    )
    consumer_fb = CloudExecutionConsumer(
        settings=settings,
        db_manager=_DummyDb(),  # type: ignore[arg-type]
        cloud_client=failing_cloud,
    )
    await consumer_fb.execute_claimed_job(claimed_job)  # type: ignore[arg-type]
    assert len(handoff_calls) == 1
    assert handoff_calls[0]["requeue_for_backup"] is True
    assert handoff_calls[0]["cloud_still_eligible"] is False


# --- CR-11 & CR-12: Custom Run Shared Concurrency Limit & Atomic Quota Reservation ---


@pytest.mark.asyncio
async def test_custom_run_enforces_shared_concurrency_and_atomic_quota() -> None:
    """CR-11/CR-12: Custom runs share per-user concurrency and reserve quota atomically."""
    settings = _make_settings(execution_max_concurrent_jobs_per_user=1)
    problem_id = uuid4()
    version_id = uuid4()
    tc = SimpleNamespace(
        id=uuid4(), ordinal=1, name="Pub", input_data="1", expected_output="1", is_hidden=False
    )
    problem_repo = MagicMock()
    problem_repo.get_quota_counts = AsyncMock(return_value=(0, 0))
    problem_repo.reserve_execution_quota = AsyncMock(return_value=(1, 1))
    problem_repo.get_published_problem = AsyncMock(
        return_value=(
            SimpleNamespace(id=problem_id),
            SimpleNamespace(
                id=version_id,
                mode="coding",
                time_limit_ms=2000,
                memory_limit_kb=ONLINECOMPILER_FREE_ENFORCED_MEMORY_KB,
                variants=[SimpleNamespace(language_slug="python")],
                test_cases=[tc],
            ),
        )
    )
    problem_repo.get_language_by_slug = AsyncMock(
        return_value=SimpleNamespace(slug="python", is_enabled=True, judge0_language_id=71)
    )

    queue_repo = MagicMock()
    queue_repo.count_user_active_jobs = AsyncMock(return_value=1)

    cloud = MagicMock()
    cloud.execute_test_case = AsyncMock(
        return_value=Judge0ExecutionOutcome(
            "oc-custom", 3, "Accepted", "accepted", "10\n", None, None, 15, 11000, "onlinecompiler"
        )
    )
    svc = ExecutionService(
        repository=problem_repo,
        judge0=ResilientExecutionClient(
            cloud=cloud, primary=MagicMock(), fallback=None, settings=settings
        ),
        settings=settings,
        queue_repository=queue_repo,
    )
    student = _make_user()
    custom_req = CustomRunRequest(
        problem_id=problem_id,
        language_slug="python",
        source_code="print(10)",
        custom_input="2 8",
        expected_output="10",
    )

    # 1. Blocked when user already has an active queued submission (CR-11)
    with pytest.raises(AppError) as conc_exc:
        await svc.execute_custom_run(user=student, payload=custom_req)
    assert conc_exc.value.status_code == 429
    assert conc_exc.value.code == "CONCURRENT_EXECUTION_LIMIT"
    cloud.execute_test_case.assert_not_awaited()
    problem_repo.reserve_execution_quota.assert_not_awaited()

    # 2. Quota exhausted -> blocked BEFORE provider dispatch (CR-12)
    queue_repo.count_user_active_jobs = AsyncMock(return_value=0)
    problem_repo.reserve_execution_quota = AsyncMock(side_effect=ValueError("RATE_LIMIT_EXCEEDED"))
    with pytest.raises(AppError) as rl_exc:
        await svc.execute_custom_run(user=student, payload=custom_req)
    assert rl_exc.value.status_code == 429
    assert rl_exc.value.code == "RATE_LIMIT_EXCEEDED"
    cloud.execute_test_case.assert_not_awaited()

    # 3. Valid custom run reserves quota atomically and succeeds
    problem_repo.reserve_execution_quota = AsyncMock(return_value=(1, 1))
    res = await svc.execute_custom_run(user=student, payload=custom_req)
    assert res.verdict == "accepted"
    assert res.matched_expected is True
    assert res.execution_provider == "onlinecompiler"
    problem_repo.reserve_execution_quota.assert_awaited_once()
    assert (
        problem_repo.reserve_execution_quota.call_args.kwargs["event_type"]
        == "submission.custom_run"
    )


# --- CR-13: Truthful Authenticated Cloud Readiness & Admin Health ---


@pytest.mark.asyncio
async def test_truthful_cloud_readiness_distinguishes_auth_failed_quota_and_healthy(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """CR-13: Expired/invalid API key must NEVER report cloud ready or healthy."""
    settings = _make_settings()
    queue_repo = MagicMock()
    queue_repo.sweep_expired_and_stale_jobs = AsyncMock(return_value=0)
    queue_repo.get_online_workers_summary = AsyncMock(return_value=(0, None, 0))
    queue_repo.get_cloud_monthly_usage = AsyncMock(return_value=None)
    worker_svc = ExecutionWorkerService(repo=queue_repo, settings=settings)

    # 1. Expired key (HTTP 401 on /api/usage/) -> auth_failed, available=False!
    _patch_httpx(monkeypatch, lambda _req: httpx.Response(401, json={"error": "invalid key"}))
    avail_401 = await worker_svc.get_availability()
    assert avail_401.available is False
    assert avail_401.cloud_available is False
    assert avail_401.cloud_readiness_state == "auth_failed"
    assert avail_401.pc_independent is False

    # 2. Exhausted free monthly allowance -> quota_exhausted, available=False!
    reset_onlinecompiler_guards()
    _patch_httpx(
        monkeypatch,
        lambda req: (
            httpx.Response(200, json={"status": "ok"})
            if req.url.path == "/api/health/"
            else httpx.Response(
                200,
                json={
                    "month": "2026-12",
                    "submissions": 100000,
                    "monthly_limit": 100000,
                    "remaining": 0,
                },
            )
        ),
    )
    avail_q = await worker_svc.get_availability()
    assert avail_q.available is False
    assert avail_q.cloud_readiness_state == "quota_exhausted"

    # 2b. Empty {} usage payload -> degraded (never defaults to healthy 100k)! (CR-19)
    reset_onlinecompiler_guards()
    _patch_httpx(
        monkeypatch,
        lambda req: (
            httpx.Response(200, json={"status": "ok"})
            if req.url.path == "/api/health/"
            else httpx.Response(200, json={})
        ),
    )
    avail_empty = await worker_svc.get_availability()
    assert avail_empty.available is False
    assert avail_empty.cloud_readiness_state == "degraded"

    # 2c. Per-key remaining=0 with positive account quota -> quota_exhausted (CR-20)
    reset_onlinecompiler_guards()
    _patch_httpx(
        monkeypatch,
        lambda req: (
            httpx.Response(200, json={"status": "ok"})
            if req.url.path == "/api/health/"
            else httpx.Response(
                200,
                json={
                    "month": "2026-12",
                    "submissions": 10,
                    "monthly_limit": 100000,
                    "remaining": 99990,
                    "key": {"remaining": 0, "secret": _TEST_OC_KEY},
                },
            )
        ),
    )
    avail_key_q = await worker_svc.get_availability()
    assert avail_key_q.available is False
    assert avail_key_q.cloud_readiness_state == "quota_exhausted"

    # 2d. /api/usage/ 200 OK but /api/health/ 503 degraded -> degraded (CR-21)
    reset_onlinecompiler_guards()
    _patch_httpx(
        monkeypatch,
        lambda req: (
            httpx.Response(503, json={"status": "degraded"})
            if req.url.path == "/api/health/"
            else httpx.Response(
                200,
                json={
                    "month": "2026-12",
                    "submissions": 10,
                    "monthly_limit": 100000,
                    "remaining": 99990,
                },
            )
        ),
    )
    avail_hc_bad = await worker_svc.get_availability()
    assert avail_hc_bad.available is False
    assert avail_hc_bad.cloud_readiness_state == "degraded"

    # 3. Valid authenticated /api/usage/ + healthy /api/health/ -> healthy & pc_independent!
    reset_onlinecompiler_guards()
    _patch_httpx(
        monkeypatch,
        lambda req: (
            httpx.Response(200, json={"status": "ok"})
            if req.url.path == "/api/health/"
            else httpx.Response(
                200,
                json={
                    "month": "2026-12",
                    "submissions": 11,
                    "monthly_limit": 100000,
                    "remaining": 99989,
                    "resets_at": "2027-01-01T00:00:00Z",
                    "key": _TEST_OC_KEY,
                },
            )
        ),
    )
    avail_ok = await worker_svc.get_availability()
    assert avail_ok.available is True
    assert avail_ok.mode == "cloud_onlinecompiler"
    assert avail_ok.cloud_available is True
    assert avail_ok.cloud_readiness_state == "healthy"
    assert avail_ok.cloud_quota_remaining == 99989
    assert avail_ok.pc_independent is True
    assert avail_ok.worker_online is False


@pytest.mark.asyncio
async def test_cr17_to_cr25_hardening_regressions(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Verify CR-17 (stderr), CR-18 (sub-500ms CPU), CR-23/24 (RemoteProtocol/502), CR-25."""
    # CR-18: sub-500ms CPU cap must not be silently raised to 0.5s
    assert not can_onlinecompiler_enforce_limits(
        cpu_time_limit_seconds=0.25, memory_limit_kb=ONLINECOMPILER_FREE_ENFORCED_MEMORY_KB
    )

    # CR-17: student stderr containing JVM metaspace signature must NOT trigger cloud failover
    settings = _make_settings(judge0_auth_mode="auto", judge0_base_url="http://127.0.0.1:2359")
    cloud_re = MagicMock()
    cloud_re.execute_test_case = AsyncMock(
        return_value=Judge0ExecutionOutcome(
            "oc-re",
            11,
            "Runtime Error",
            "runtime_error",
            "",
            "could not allocate metaspace",
            None,
            20,
            15000,
            "onlinecompiler",
        )
    )
    backup = MagicMock()
    backup.execute_test_case = AsyncMock()
    router = ResilientExecutionClient(
        cloud=cloud_re, primary=backup, fallback=None, settings=settings
    )
    res_re = await router.execute_test_case(
        source_code="print('could not allocate metaspace')",
        judge0_language_id=71,
        stdin="",
        expected_output="ok",
        cpu_time_limit_seconds=2.0,
        memory_limit_kb=ONLINECOMPILER_FREE_ENFORCED_MEMORY_KB,
    )
    assert res_re.verdict == "runtime_error"
    backup.execute_test_case.assert_not_awaited()

    # CR-25: time="1e308" overflow converts to typed 502 error without crashing
    _patch_httpx(
        monkeypatch,
        lambda _req: httpx.Response(
            201,
            json={"token": "t", "status": {"id": 3, "description": "Accepted"}, "time": "1e308"},
        ),
    )
    client = HttpOnlineCompilerClient(settings)
    with pytest.raises(AppError) as overflow_exc:
        await client.execute_test_case(
            source_code="print(1)",
            judge0_language_id=71,
            stdin="",
            expected_output="1",
            cpu_time_limit_seconds=2.0,
            memory_limit_kb=ONLINECOMPILER_FREE_ENFORCED_MEMORY_KB,
        )
    assert overflow_exc.value.status_code == 502

    # CR-23: RemoteProtocolError records failure and triggers backup failover
    reset_onlinecompiler_guards()
    _patch_httpx(
        monkeypatch,
        lambda _req: (_ for _ in ()).throw(httpx.RemoteProtocolError("server disconnected")),
    )
    backup.execute_test_case = AsyncMock(
        return_value=Judge0ExecutionOutcome(
            "j0-ok", 3, "Accepted", "accepted", "1\n", None, None, 10, 5000, "judge0"
        )
    )
    router_rp = ResilientExecutionClient(
        cloud=HttpOnlineCompilerClient(settings), primary=backup, fallback=None, settings=settings
    )
    res_rp = await router_rp.execute_test_case(
        source_code="print(1)",
        judge0_language_id=71,
        stdin="",
        expected_output="1",
        cpu_time_limit_seconds=2.0,
        memory_limit_kb=ONLINECOMPILER_FREE_ENFORCED_MEMORY_KB,
    )
    assert res_rp.execution_provider == "judge0"
    assert get_onlinecompiler_guard(settings).circuit_status().consecutive_failures == 1

    # OnlineCompiler cgroup OOM (status 12 + signal 9 message) -> memory_limit_exceeded
    reset_onlinecompiler_guards()
    _patch_httpx(
        monkeypatch,
        lambda _req: httpx.Response(
            201,
            json={
                "token": "t-oom",
                "status": {"id": 12, "description": "Runtime Error (Other)"},
                "time": "0.0000",
                "memory": ONLINECOMPILER_FREE_ENFORCED_MEMORY_KB,
                "message": _b64("Caught fatal signal 9"),
            },
        ),
    )
    res_oom = await HttpOnlineCompilerClient(settings).execute_test_case(
        source_code="bytearray(700*1024*1024)",
        judge0_language_id=71,
        stdin="",
        expected_output="1",
        cpu_time_limit_seconds=2.0,
        memory_limit_kb=ONLINECOMPILER_FREE_ENFORCED_MEMORY_KB,
    )
    assert res_oom.verdict == "memory_limit_exceeded"


@pytest.mark.asyncio
async def test_admin_operations_health_truthful_for_healthy_and_auth_failed(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Admin health reports ok when authenticated cloud is healthy, and degraded when key is 401."""
    settings = _make_settings()
    app = create_app(settings=settings)
    app.dependency_overrides[get_settings] = lambda: settings
    app.dependency_overrides[get_current_user] = lambda: _make_user(["admin"])

    fake_db = MagicMock()
    fake_db.check_health = AsyncMock(return_value=True)

    class _EmptyCtx:
        async def __aenter__(self) -> MagicMock:
            sess = MagicMock()
            sess.execute = AsyncMock(side_effect=RuntimeError("mock-skip"))
            return sess

        async def __aexit__(self, *_a: object) -> None:
            return None

    fake_db.session_scope = lambda: _EmptyCtx()
    app.dependency_overrides[get_db_manager] = lambda: fake_db

    # Case A: Healthy cloud + offline local worker -> overall_status == "ok"
    def _ok_handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/api/health/":
            return httpx.Response(200, json={"status": "ok"})
        if request.url.path == "/api/usage/":
            return httpx.Response(
                200,
                json={
                    "month": "2026-12",
                    "submissions": 11,
                    "monthly_limit": 100000,
                    "remaining": 99989,
                    "resets_at": "2027-01-01T00:00:00Z",
                    "key": _TEST_OC_KEY,
                },
            )
        return httpx.Response(404)

    _patch_httpx(monkeypatch, _ok_handler)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        resp_ok = await client.get("/api/v1/admin/operations/health")

    assert resp_ok.status_code == 200
    assert _TEST_OC_KEY not in resp_ok.text
    body_ok = resp_ok.json()
    assert body_ok["overall_status"] == "ok"
    assert body_ok["cloud_execution"]["cloud_readiness_state"] == "healthy"
    assert body_ok["cloud_execution"]["pc_independent"] is True
    assert body_ok["cloud_execution"]["active_provider"] == "onlinecompiler"

    # Case B: /api/health/ 200 OK BUT /api/usage/ 401 -> MUST report auth_failed & degraded!
    reset_onlinecompiler_guards()

    def _bad_key_handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/api/health/":
            return httpx.Response(200, json={"status": "ok"})
        if request.url.path == "/api/usage/":
            return httpx.Response(401, json={"error": "invalid api key"})
        return httpx.Response(404)

    _patch_httpx(monkeypatch, _bad_key_handler)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        resp_bad = await client.get("/api/v1/admin/operations/health")

    assert resp_bad.status_code == 200
    body_bad = resp_bad.json()
    assert body_bad["overall_status"] == "degraded"
    assert body_bad["cloud_execution"]["cloud_readiness_state"] == "auth_failed"
    assert body_bad["cloud_execution"]["cloud_api_status"] == "degraded"
    assert body_bad["cloud_execution"]["pc_independent"] is False


# --- 3-Tier Failover Invariant: Never Fallback on Student Code Verdicts ---


@pytest.mark.asyncio
async def test_three_tier_failover_and_never_fallback_on_student_verdict() -> None:
    """Priority: OnlineCompiler -> Judge0 -> Piston. Bad student code NEVER triggers fallback."""
    settings = _make_settings(
        judge0_auth_mode="auto",
        judge0_base_url="http://127.0.0.1:2359",
        execution_fallback_enabled=True,
        piston_enabled=True,
        piston_base_url="http://127.0.0.1:2000",
    )

    cloud_wa = MagicMock()
    cloud_wa.execute_test_case = AsyncMock(
        return_value=Judge0ExecutionOutcome(
            "oc-wa",
            4,
            "Wrong Answer",
            "wrong_answer",
            "0\n",
            None,
            None,
            20,
            12000,
            "onlinecompiler",
        )
    )
    judge0_mock = MagicMock()
    judge0_mock.execute_test_case = AsyncMock()
    piston_mock = MagicMock()
    piston_mock.execute_test_case = AsyncMock()

    router = ResilientExecutionClient(
        cloud=cloud_wa, primary=judge0_mock, fallback=piston_mock, settings=settings
    )
    res_wa = await router.execute_test_case(
        source_code="print(0)",
        judge0_language_id=71,
        stdin="1 2",
        expected_output="3",
        cpu_time_limit_seconds=2.0,
        memory_limit_kb=ONLINECOMPILER_FREE_ENFORCED_MEMORY_KB,
    )
    assert res_wa.verdict == "wrong_answer"
    assert res_wa.execution_provider == "onlinecompiler"
    judge0_mock.execute_test_case.assert_not_awaited()
    piston_mock.execute_test_case.assert_not_awaited()

    # Cloud 429 quota -> Judge0 ConnectError -> Piston fallback
    cloud_down = MagicMock()
    cloud_down.execute_test_case = AsyncMock(
        side_effect=AppError(code="EXECUTION_QUOTA_EXCEEDED", message="Quota", status_code=429)
    )
    judge0_down = MagicMock()
    judge0_down.execute_test_case = AsyncMock(side_effect=httpx.ConnectError("Judge0 offline"))
    piston_ok = MagicMock()
    piston_ok.execute_test_case = AsyncMock(
        return_value=Judge0ExecutionOutcome(
            "piston-ok", 3, "Accepted", "accepted", "3\n", None, None, 35, 10000, "piston"
        )
    )

    router_fb = ResilientExecutionClient(
        cloud=cloud_down, primary=judge0_down, fallback=piston_ok, settings=settings
    )
    res_fb = await router_fb.execute_test_case(
        source_code="print(3)",
        judge0_language_id=71,
        stdin="1 2",
        expected_output="3",
        cpu_time_limit_seconds=2.0,
        memory_limit_kb=ONLINECOMPILER_FREE_ENFORCED_MEMORY_KB,
    )
    assert res_fb.verdict == "accepted"
    assert res_fb.execution_provider == "piston"


@pytest.mark.asyncio
async def test_usage_probe_accepts_null_per_key_remaining_and_live_oom_zeroed_memory(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Live OnlineCompiler /api/usage/ returns key.remaining=null when no per-key cap is set,
    and cgroup OOM kills return memory=0 with sandbox OOM stderr + Caught fatal signal 9."""
    settings = _make_settings()
    reset_onlinecompiler_guards()

    def _null_key_cap_handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/api/health/":
            return httpx.Response(200, json={"status": "ok"})
        if request.url.path == "/api/usage/":
            return httpx.Response(
                200,
                json={
                    "month": "2026-12",
                    "submissions": 27,
                    "monthly_limit": 100000,
                    "remaining": 99973,
                    "resets_at": "2027-01-01T00:00:00Z",
                    "submissions_per_minute": 60,
                    "running_submissions": 4,
                    "max_memory_mb": 512,
                    "key": {"remaining": None, "secret": _TEST_OC_KEY},
                },
            )
        return httpx.Response(404)

    _patch_httpx(monkeypatch, _null_key_cap_handler)
    client = HttpOnlineCompilerClient(settings)
    snap = await client.verify_readiness(force_probe=True)
    assert snap.state == "healthy"
    assert snap.ready is True
    assert snap.usage is not None
    assert snap.usage.remaining == 99973
    assert snap.usage.monthly_limit == 100000
    assert _TEST_OC_KEY not in snap.detail

    # Non-null invalid key.remaining types must still fail closed as degraded.
    for bad_rem in ("100", False, -5):
        reset_onlinecompiler_guards()
        _patch_httpx(
            monkeypatch,
            lambda req, br=bad_rem: (
                httpx.Response(200, json={"status": "ok"})
                if req.url.path == "/api/health/"
                else httpx.Response(
                    200,
                    json={
                        "month": "2026-12",
                        "submissions": 27,
                        "monthly_limit": 100000,
                        "remaining": 99973,
                        "key": {"remaining": br},
                    },
                )
            ),
        )
        bad_snap = await HttpOnlineCompilerClient(settings).verify_readiness(force_probe=True)
        assert bad_snap.state == "degraded"
        assert bad_snap.ready is False

    # Live OnlineCompiler cgroup OOM kill: status 12, memory=0, signal 9 + sandbox OOM stderr
    reset_onlinecompiler_guards()
    _patch_httpx(
        monkeypatch,
        lambda _req: httpx.Response(
            201,
            json={
                "token": "t-oom-zero",
                "status": {"id": 12, "description": "Runtime Error (Other)"},
                "time": "0.0000",
                "memory": 0,
                "stderr": _b64(
                    "Memory limit exceeded: the run went over the sandbox's 512 MB of memory, "
                    "so the sandbox stopped it.\n"
                ),
                "message": _b64("Caught fatal signal 9"),
            },
        ),
    )
    res_oom = await HttpOnlineCompilerClient(settings).execute_test_case(
        source_code="a = bytearray(600 * 1024 * 1024)",
        judge0_language_id=71,
        stdin="",
        expected_output="1",
        cpu_time_limit_seconds=2.0,
        memory_limit_kb=ONLINECOMPILER_FREE_ENFORCED_MEMORY_KB,
    )
    assert res_oom.verdict == "memory_limit_exceeded"
    assert res_oom.execution_provider == "onlinecompiler"

    # Non-OOM signal 9 with memory=0 and unrelated stderr must remain runtime_error
    reset_onlinecompiler_guards()
    _patch_httpx(
        monkeypatch,
        lambda _req: httpx.Response(
            201,
            json={
                "token": "t-sig9-other",
                "status": {"id": 12, "description": "Runtime Error (Other)"},
                "time": "0.0100",
                "memory": 0,
                "stderr": _b64("fork failed: resource temporarily unavailable\n"),
                "message": _b64("Caught fatal signal 9"),
            },
        ),
    )
    res_sig9 = await HttpOnlineCompilerClient(settings).execute_test_case(
        source_code="import os; os.fork()",
        judge0_language_id=71,
        stdin="",
        expected_output="1",
        cpu_time_limit_seconds=2.0,
        memory_limit_kb=ONLINECOMPILER_FREE_ENFORCED_MEMORY_KB,
    )
    assert res_sig9.verdict == "runtime_error"


@pytest.mark.asyncio
async def test_lessons_and_diagnostics_use_cloud_compatible_512mb_memory_limit() -> None:
    """Guided lessons and coding diagnostics must request 524288 KB so they run PC-independently."""
    from types import SimpleNamespace
    from uuid import uuid4

    from app.services.learning.lessons_service import LessonsAndTracksService

    captured_limits: list[int] = []

    class _RecordingJudge0:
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
            captured_limits.append(memory_limit_kb)
            assert can_onlinecompiler_enforce_limits(
                cpu_time_limit_seconds=cpu_time_limit_seconds,
                memory_limit_kb=memory_limit_kb,
            )
            return Judge0ExecutionOutcome(
                token="oc-lesson",
                status_id=3,
                status_description="Accepted",
                verdict="accepted",
                stdout=expected_output,
                stderr=None,
                compile_output=None,
                runtime_ms=32,
                memory_kb=15000,
                execution_provider="onlinecompiler",
            )

    lesson_id = uuid4()
    version_id = uuid4()
    fake_lesson = SimpleNamespace(
        id=lesson_id,
        slug="intro-to-programming",
        language_slug="python",
        skill_slug="python_basics",
        current_published_version_id=version_id,
    )
    fake_version = SimpleNamespace(
        id=version_id,
        title_en="Intro",
        guided_exercise={
            "prompt_en": "Print 42",
            "prompt_bn": "Print 42",
            "language_slug": "python",
            "starter_code": "print(42)\n",
            "test_cases": [{"name": "Case 1", "input_data": "", "expected_output": "42\n"}],
        },
    )
    fake_learning_repo = MagicMock()
    fake_learning_repo.get_published_lesson_by_id = AsyncMock(
        return_value=(fake_lesson, fake_version)
    )
    fake_learning_repo.get_lesson_progress = AsyncMock(
        return_value=SimpleNamespace(
            status="in_progress", reading_completed=True, exercise_attempts=0, exercise_passed=False
        )
    )
    fake_learning_repo.upsert_lesson_progress = AsyncMock(
        return_value=SimpleNamespace(
            status="completed", reading_completed=True, exercise_attempts=1, exercise_passed=True
        )
    )
    fake_learning_repo.list_published_lessons = AsyncMock(return_value=[])
    fake_learning_repo.list_student_lesson_progress = AsyncMock(return_value={})
    fake_learning_repo.count_completed_diagnostics_by_language = AsyncMock(return_value={})
    fake_problem_repo = MagicMock()
    fake_problem_repo.reserve_execution_quota = None
    fake_problem_repo.get_quota_counts = AsyncMock(return_value=(0, 0))
    fake_problem_repo.get_language_by_slug = AsyncMock(
        return_value=SimpleNamespace(slug="python", judge0_language_id=71, is_enabled=True)
    )
    fake_mentor_repo = MagicMock()
    fake_mentor_repo.record_learning_event = AsyncMock()
    fake_skill_graph = MagicMock()
    fake_skill_graph.record_evidence = AsyncMock(return_value="guided")

    svc = LessonsAndTracksService(
        learning_repo=fake_learning_repo,
        problem_repo=fake_problem_repo,
        mentor_repo=fake_mentor_repo,
        judge0=_RecordingJudge0(),  # type: ignore[arg-type]
        skill_graph=fake_skill_graph,
    )
    resp = await svc.run_guided_exercise(
        user=_make_user(["student"]),
        lesson_id=lesson_id,
        source_code="print(42)\n",
    )
    assert resp.exercise_passed is True
    assert resp.execution_provider == "onlinecompiler"
    assert resp.verdict == "accepted"
    assert captured_limits == [ONLINECOMPILER_FREE_ENFORCED_MEMORY_KB]
