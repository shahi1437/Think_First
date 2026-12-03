"""Comprehensive tests for OnlineCompiler.io cloud execution, failover, quota, and Admin health."""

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

from app.api.v1.deps import get_current_user
from app.core.config import Settings, get_settings
from app.core.database import get_db_manager
from app.core.errors import AppError
from app.integrations.execution.router import ResilientExecutionClient
from app.integrations.judge0.client import Judge0ExecutionOutcome
from app.integrations.onlinecompiler.client import (
    HttpOnlineCompilerClient,
    is_onlinecompiler_configured,
    reset_onlinecompiler_guards,
)
from app.main import create_app
from app.repositories.identity import UserRecord
from app.schemas.problems import CustomRunRequest, SubmissionCreateRequest
from app.services.execution.service import ExecutionService
from app.services.execution.worker_service import ExecutionWorkerService

_TEST_OC_KEY = "oc_test_secret_api_key_0123456789abcdef"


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


@pytest.fixture(autouse=True)
def _clean_onlinecompiler_guards() -> None:
    reset_onlinecompiler_guards()


def test_onlinecompiler_config_and_production_https_guards() -> None:
    assert is_onlinecompiler_configured(_make_settings()) is True
    assert is_onlinecompiler_configured(_make_settings(onlinecompiler_api_key=None)) is False
    assert is_onlinecompiler_configured(_make_settings(onlinecompiler_enabled=False)) is False

    # Production requires HTTPS and non-loopback
    insecure_prod = Settings(
        app_env="production",
        database_url="postgresql+asyncpg://u:p@pooler.supabase.com:5432/postgres",
        supabase_url="https://vsmrwfoqqjvomtjpypyv.supabase.co",
        cors_origins=["https://think-first-pi.vercel.app"],
        judge0_auth_mode="worker_queue",
        execution_worker_token="wkr_test_super_secret_token_0123456789abcdef",
        execution_embedded_worker_enabled=False,
        onlinecompiler_api_key=_TEST_OC_KEY,
        onlinecompiler_base_url="http://api.onlinecompiler.io",
    )
    assert is_onlinecompiler_configured(insecure_prod) is False
    warnings = insecure_prod.validate_production_readiness()
    assert any("ONLINECOMPILER_BASE_URL" in w for w in warnings)
    assert all(_TEST_OC_KEY not in w for w in warnings)


@pytest.mark.asyncio
async def test_onlinecompiler_verdicts_and_hidden_expected_output_never_sent(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Server compares expected_output locally; hidden expected answers never leave Think_First."""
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
            "memory": 0,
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

    orig_cls = httpx.AsyncClient
    transport = httpx.MockTransport(_handler)

    def _patched(*args: Any, **kwargs: Any) -> httpx.AsyncClient:
        kwargs["transport"] = transport
        return orig_cls(*args, **kwargs)

    monkeypatch.setattr(httpx, "AsyncClient", _patched)

    client = HttpOnlineCompilerClient(_make_settings())
    cases = [
        ("print(12)", "12", "accepted"),
        ("print(99)", "12", "wrong_answer"),
        ("broken", "12", "compilation_error"),
        ("print(1/0)", "12", "runtime_error"),
        ("while True: pass", "12", "time_limit_exceeded"),
    ]
    for src, expected, expected_verdict in cases:
        outcome = await client.execute_test_case(
            source_code=src,
            judge0_language_id=71,
            stdin="1 2 3 4 5 6",
            expected_output=expected,
            cpu_time_limit_seconds=2.0,
            memory_limit_kb=131072,
        )
        assert outcome.verdict == expected_verdict
        assert outcome.execution_provider == "onlinecompiler"

    # Security invariant: expected_output MUST NOT be transmitted to third-party cloud sandbox
    assert len(captured_payloads) == 5
    for sent in captured_payloads:
        assert "expected_output" not in sent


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

    orig_cls = httpx.AsyncClient
    transport = httpx.MockTransport(_handler)
    monkeypatch.setattr(
        httpx, "AsyncClient", lambda *a, **kw: orig_cls(*a, transport=transport, **kw)
    )

    client = HttpOnlineCompilerClient(_make_settings())
    snap = await client.fetch_usage()
    assert snap is not None
    assert snap.month == "2026-12"
    assert snap.submissions == 15
    assert snap.remaining == 99985
    assert snap.monthly_limit == 100000
    assert _TEST_OC_KEY not in repr(snap)


@pytest.mark.asyncio
async def test_onlinecompiler_429_opens_circuit_breaker_without_leaking_key(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    call_count = 0

    def _handler(_request: httpx.Request) -> httpx.Response:
        nonlocal call_count
        call_count += 1
        return httpx.Response(429, json={"detail": "Rate limit exceeded"})

    orig_cls = httpx.AsyncClient
    transport = httpx.MockTransport(_handler)
    monkeypatch.setattr(
        httpx, "AsyncClient", lambda *a, **kw: orig_cls(*a, transport=transport, **kw)
    )

    settings = _make_settings(
        onlinecompiler_circuit_breaker_threshold=2,
        onlinecompiler_circuit_breaker_cooldown_seconds=30.0,
    )
    client = HttpOnlineCompilerClient(settings)

    for _ in range(2):
        with pytest.raises(AppError) as exc_info:
            await client.execute_test_case(
                source_code="print(1)",
                judge0_language_id=71,
                stdin="",
                expected_output="1",
                cpu_time_limit_seconds=2.0,
                memory_limit_kb=131072,
            )
        assert exc_info.value.status_code == 429
        assert _TEST_OC_KEY not in exc_info.value.message

    # 3rd call must be blocked immediately by open circuit breaker without another HTTP request
    assert call_count == 2
    with pytest.raises(AppError) as cb_exc:
        await client.execute_test_case(
            source_code="print(1)",
            judge0_language_id=71,
            stdin="",
            expected_output="1",
            cpu_time_limit_seconds=2.0,
            memory_limit_kb=131072,
        )
    assert cb_exc.value.status_code == 503
    assert "circuit breaker" in cb_exc.value.message.lower()
    assert call_count == 2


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

    # 1. Wrong Answer from cloud MUST NOT call Judge0 or Piston
    cloud_wa = MagicMock()
    cloud_wa.execute_test_case = AsyncMock(
        return_value=Judge0ExecutionOutcome(
            token="oc-wa",
            status_id=4,
            status_description="Wrong Answer",
            verdict="wrong_answer",
            stdout="0\n",
            stderr=None,
            compile_output=None,
            runtime_ms=20,
            memory_kb=12000,
            execution_provider="onlinecompiler",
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
        memory_limit_kb=131072,
    )
    assert res_wa.verdict == "wrong_answer"
    assert res_wa.execution_provider == "onlinecompiler"
    judge0_mock.execute_test_case.assert_not_awaited()
    piston_mock.execute_test_case.assert_not_awaited()

    # 2. Cloud 429 quota error -> falls over to Judge0; Judge0 down -> falls over to Piston
    cloud_down = MagicMock()
    cloud_down.execute_test_case = AsyncMock(
        side_effect=AppError(
            code="EXECUTION_QUOTA_EXCEEDED",
            message="Quota reached",
            status_code=429,
        )
    )
    judge0_down = MagicMock()
    judge0_down.execute_test_case = AsyncMock(side_effect=httpx.ConnectError("Judge0 offline"))
    piston_ok = MagicMock()
    piston_ok.execute_test_case = AsyncMock(
        return_value=Judge0ExecutionOutcome(
            token="piston-ok",
            status_id=3,
            status_description="Accepted",
            verdict="accepted",
            stdout="3\n",
            stderr=None,
            compile_output=None,
            runtime_ms=35,
            memory_kb=10000,
            execution_provider="piston",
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
        memory_limit_kb=131072,
    )
    assert res_fb.verdict == "accepted"
    assert res_fb.execution_provider == "piston"


@pytest.mark.asyncio
async def test_pc_independent_availability_and_custom_run_when_local_worker_offline() -> None:
    """When local worker is offline (active_workers=0), Cloud API keeps Think_First fully online."""
    settings = _make_settings()
    queue_repo = MagicMock()
    queue_repo.sweep_expired_and_stale_jobs = AsyncMock(return_value=0)
    queue_repo.get_online_workers_summary = AsyncMock(return_value=(0, None, 0))
    queue_repo.get_cloud_monthly_usage = AsyncMock(return_value=None)

    worker_svc = ExecutionWorkerService(repo=queue_repo, settings=settings)
    avail = await worker_svc.get_availability()
    assert avail.available is True
    assert avail.mode == "cloud_onlinecompiler"
    assert avail.pc_independent is True
    assert avail.cloud_available is True
    assert avail.worker_online is False
    assert avail.primary_provider == "onlinecompiler"

    # Also verify Submission & Custom Input succeed via cloud with 0 local workers
    problem_id = uuid4()
    version_id = uuid4()
    tc_pub = SimpleNamespace(
        id=uuid4(),
        ordinal=1,
        name="Public",
        input_data="1 2 4",
        expected_output="6",
        is_hidden=False,
    )
    tc_hid = SimpleNamespace(
        id=uuid4(),
        ordinal=2,
        name="Hidden",
        input_data="-4 2",
        expected_output="-2",
        is_hidden=True,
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
                memory_limit_kb=131072,
                variants=[SimpleNamespace(language_slug="python")],
                test_cases=[tc_pub, tc_hid],
            ),
        )
    )
    problem_repo.get_language_by_slug = AsyncMock(
        return_value=SimpleNamespace(slug="python", is_enabled=True, judge0_language_id=71)
    )
    sub_id = uuid4()
    now = datetime.now(UTC)
    created_sub = SimpleNamespace(
        id=sub_id,
        problem_id=problem_id,
        problem_version_id=version_id,
        language_slug="python",
        submission_kind="submit",
        source_code="print(6)",
        prediction_text=None,
        explanation_text=None,
        status="running",
        verdict="pending",
        passed_tests=0,
        total_tests=2,
        runtime_ms=None,
        memory_kb=None,
        execution_provider="onlinecompiler",
        execution_evidence={},
        results=[],
        created_at=now,
    )
    problem_repo.create_submission = AsyncMock(return_value=created_sub)
    problem_repo.save_revision = AsyncMock()

    async def _finalize(**kwargs: Any) -> Any:
        created_sub.status = kwargs["status_value"]
        created_sub.verdict = kwargs["verdict"]
        created_sub.passed_tests = kwargs["passed_tests"]
        created_sub.total_tests = kwargs["total_tests"]
        created_sub.runtime_ms = kwargs["runtime_ms"]
        created_sub.memory_kb = kwargs["memory_kb"]
        created_sub.execution_provider = kwargs["execution_provider"]
        created_sub.execution_evidence = kwargs["execution_evidence"]
        created_sub.results = kwargs["results"]
        return created_sub

    problem_repo.finalize_submission = AsyncMock(side_effect=_finalize)

    cloud_mock = MagicMock()
    cloud_mock.execute_test_case = AsyncMock(
        side_effect=[
            Judge0ExecutionOutcome(
                "oc-1", 3, "Accepted", "accepted", "6\n", None, None, 25, 12000, "onlinecompiler"
            ),
            Judge0ExecutionOutcome(
                "oc-2", 3, "Accepted", "accepted", "-2\n", None, None, 28, 12000, "onlinecompiler"
            ),
            Judge0ExecutionOutcome(
                "oc-3", 3, "Accepted", "accepted", "10\n", None, None, 20, 12000, "onlinecompiler"
            ),
        ]
    )
    router = ResilientExecutionClient(
        cloud=cloud_mock, primary=MagicMock(), fallback=None, settings=settings
    )
    svc = ExecutionService(
        repository=problem_repo,
        judge0=router,
        settings=settings,
        queue_repository=queue_repo,
    )
    student = _make_user()

    sub_res = await svc.execute_submission(
        user=student,
        payload=SubmissionCreateRequest(
            problem_id=problem_id,
            language_slug="python",
            submission_kind="submit",
            source_code="print(sum(x for x in map(int, input().split()) if x % 2 == 0))",
        ),
    )
    assert sub_res.status == "completed"
    assert sub_res.verdict == "accepted"
    assert sub_res.passed_tests == 2
    assert sub_res.execution_provider == "onlinecompiler"
    assert sub_res.execution_evidence["execution_transport"] == "cloud_onlinecompiler"
    # Hidden test input/output MUST remain stripped from student response
    hidden_view = next(r for r in sub_res.results if r.is_hidden)
    assert hidden_view.input_data is None
    assert hidden_view.expected_output is None
    assert hidden_view.stdout is None

    # Custom input run with expected output match
    custom_res = await svc.execute_custom_run(
        user=student,
        payload=CustomRunRequest(
            problem_id=problem_id,
            language_slug="python",
            source_code="print(10)",
            custom_input="2 8",
            expected_output="10",
        ),
    )
    assert custom_res.verdict == "accepted"
    assert custom_res.matched_expected is True
    assert custom_res.execution_provider == "onlinecompiler"
    assert custom_res.stdout == "10\n"


@pytest.mark.asyncio
async def test_concurrent_duplicate_submission_blocked_in_cloud_mode() -> None:
    settings = _make_settings(execution_max_concurrent_jobs_per_user=1)
    problem_id = uuid4()
    version_id = uuid4()
    tc = SimpleNamespace(
        id=uuid4(), ordinal=1, name="Pub", input_data="1", expected_output="1", is_hidden=False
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
                memory_limit_kb=131072,
                variants=[SimpleNamespace(language_slug="python")],
                test_cases=[tc],
            ),
        )
    )
    problem_repo.get_language_by_slug = AsyncMock(
        return_value=SimpleNamespace(slug="python", is_enabled=True, judge0_language_id=71)
    )
    now = datetime.now(UTC)
    sub_obj = SimpleNamespace(
        id=uuid4(),
        problem_id=problem_id,
        problem_version_id=version_id,
        language_slug="python",
        submission_kind="run",
        source_code="print(1)",
        prediction_text=None,
        explanation_text=None,
        status="completed",
        verdict="accepted",
        passed_tests=1,
        total_tests=1,
        runtime_ms=10,
        memory_kb=1000,
        execution_provider="onlinecompiler",
        execution_evidence={},
        results=[],
        created_at=now,
    )
    problem_repo.create_submission = AsyncMock(return_value=sub_obj)
    problem_repo.save_revision = AsyncMock()
    problem_repo.finalize_submission = AsyncMock(return_value=sub_obj)

    started = asyncio.Event()
    release = asyncio.Event()

    async def _slow_exec(**_kwargs: Any) -> Judge0ExecutionOutcome:
        started.set()
        await release.wait()
        return Judge0ExecutionOutcome(
            "oc-slow", 3, "Accepted", "accepted", "1\n", None, None, 10, 1000, "onlinecompiler"
        )

    cloud = MagicMock()
    cloud.execute_test_case = AsyncMock(side_effect=_slow_exec)
    router = ResilientExecutionClient(
        cloud=cloud, primary=MagicMock(), fallback=None, settings=settings
    )
    svc = ExecutionService(repository=problem_repo, judge0=router, settings=settings)
    student = _make_user()
    req = SubmissionCreateRequest(
        problem_id=problem_id, language_slug="python", submission_kind="run", source_code="print(1)"
    )

    task1 = asyncio.create_task(svc.execute_submission(user=student, payload=req))
    await started.wait()

    with pytest.raises(AppError) as dup_exc:
        await svc.execute_submission(user=student, payload=req)
    assert dup_exc.value.status_code == 429
    assert dup_exc.value.code == "CONCURRENT_EXECUTION_LIMIT"

    release.set()
    res1 = await task1
    assert res1.verdict == "accepted"


@pytest.mark.asyncio
async def test_admin_operations_health_ok_when_cloud_healthy_and_local_worker_offline(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Local worker being offline MUST NOT degrade Admin overall status when Cloud API is ok."""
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

    def _handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/api/health/":
            return httpx.Response(200, json={"status": "ok", "checks": {"sandbox": "ok"}})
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

    orig_cls = httpx.AsyncClient
    transport = httpx.MockTransport(_handler)
    monkeypatch.setattr(
        httpx, "AsyncClient", lambda *a, **kw: orig_cls(*a, transport=transport, **kw)
    )

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        resp = await client.get("/api/v1/admin/operations/health")

    assert resp.status_code == 200
    assert _TEST_OC_KEY not in resp.text
    body = resp.json()
    assert body["overall_status"] == "ok"
    ce = body["cloud_execution"]
    assert ce["cloud_api_configured"] is True
    assert ce["cloud_api_status"] == "ok"
    assert ce["pc_independent"] is True
    assert ce["active_provider"] == "onlinecompiler"
    assert ce["external_worker_status"] == "offline"
    assert ce["provider_monthly_used"] == 11
    assert ce["provider_monthly_remaining"] == 99989
    assert ce["provider_monthly_limit"] == 100000
