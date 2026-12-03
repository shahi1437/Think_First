"""Regression tests for Piston verdict classification, Java JEP-330 caps, and runner_ctl."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import httpx
import pytest

from app.core.config import Settings
from app.integrations.piston.client import HttpPistonClient
from worker import runner_ctl


def _piston_settings(**overrides: Any) -> Settings:
    base: dict[str, Any] = {
        "_env_file": None,
        "app_env": "development",
        "execution_fallback_enabled": True,
        "piston_enabled": True,
        "piston_base_url": "http://127.0.0.1:2000",
        "piston_run_timeout_ms": 5000,
    }
    base.update(overrides)
    return Settings(**base)


@pytest.mark.asyncio
async def test_piston_status_to_classified_as_tle_not_mle(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Piston status='TO' ('Time limit exceeded') must always map to TLE even on fast wall_time."""
    client = HttpPistonClient(_piston_settings())

    async def _fake_runtimes() -> list[Any]:
        from app.integrations.piston.client import PistonRuntime

        return [PistonRuntime(language="java", version="15.0.2", aliases=())]

    monkeypatch.setattr(client, "list_runtimes", _fake_runtimes)

    captured_payload: dict[str, Any] = {}

    def _handler(request: httpx.Request) -> httpx.Response:
        import json

        captured_payload.update(json.loads(request.content.decode("utf-8")))
        return httpx.Response(
            200,
            json={
                "language": "java",
                "version": "15.0.2",
                "run": {
                    "signal": "SIGKILL",
                    "stdout": "",
                    "stderr": "",
                    "code": None,
                    "message": "Time limit exceeded",
                    "status": "TO",
                    "cpu_time": 3044,
                    "wall_time": 1200,
                },
            },
        )

    transport = httpx.MockTransport(_handler)
    orig_cls = httpx.AsyncClient

    def _patched_client(*args: Any, **kwargs: Any) -> httpx.AsyncClient:
        kwargs["transport"] = transport
        return orig_cls(*args, **kwargs)

    monkeypatch.setattr(httpx, "AsyncClient", _patched_client)

    outcome = await client.execute_test_case(
        source_code="public class Main {}",
        language_slug="java",
        stdin="",
        expected_output="42",
        cpu_time_limit_seconds=2.0,
        memory_limit_kb=262144,
    )
    assert outcome.verdict == "time_limit_exceeded"
    assert outcome.status_id == 5
    assert outcome.execution_provider == "piston"
    assert 4000 <= captured_payload["run_timeout"] <= 5000
    assert 5000 <= captured_payload["run_cpu_time"] <= 6000


@pytest.mark.asyncio
async def test_piston_exit_137_fast_kill_classified_as_mle(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Bash-wrapped Piston cgroup OOM kills exit with code=137, signal=None -> MLE."""
    client = HttpPistonClient(_piston_settings())

    async def _fake_runtimes() -> list[Any]:
        from app.integrations.piston.client import PistonRuntime

        return [PistonRuntime(language="java", version="15.0.2", aliases=())]

    monkeypatch.setattr(client, "list_runtimes", _fake_runtimes)

    def _handler(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={
                "language": "java",
                "version": "15.0.2",
                "run": {
                    "signal": None,
                    "stdout": "",
                    "stderr": "",
                    "code": 137,
                    "message": None,
                    "status": "RE",
                },
            },
        )

    transport = httpx.MockTransport(_handler)
    orig_cls = httpx.AsyncClient

    def _patched_client(*args: Any, **kwargs: Any) -> httpx.AsyncClient:
        kwargs["transport"] = transport
        return orig_cls(*args, **kwargs)

    monkeypatch.setattr(httpx, "AsyncClient", _patched_client)

    outcome = await client.execute_test_case(
        source_code="public class Main {}",
        language_slug="java",
        stdin="",
        expected_output="",
        cpu_time_limit_seconds=2.0,
        memory_limit_kb=262144,
    )
    assert outcome.verdict == "memory_limit_exceeded"
    assert outcome.execution_provider == "piston"


@pytest.mark.asyncio
async def test_piston_status_ol_classified_as_output_limit_error(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Piston status='OL' maps cleanly to Output Limit Exceeded runtime error."""
    client = HttpPistonClient(_piston_settings())

    async def _fake_runtimes() -> list[Any]:
        from app.integrations.piston.client import PistonRuntime

        return [PistonRuntime(language="python", version="3.9.4", aliases=("py",))]

    monkeypatch.setattr(client, "list_runtimes", _fake_runtimes)

    def _handler(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={
                "language": "python",
                "version": "3.9.4",
                "run": {
                    "signal": "SIGKILL",
                    "stdout": "A" * 1000,
                    "stderr": "",
                    "code": None,
                    "message": "Output limit exceeded",
                    "status": "OL",
                },
            },
        )

    transport = httpx.MockTransport(_handler)
    orig_cls = httpx.AsyncClient

    def _patched_client(*args: Any, **kwargs: Any) -> httpx.AsyncClient:
        kwargs["transport"] = transport
        return orig_cls(*args, **kwargs)

    monkeypatch.setattr(httpx, "AsyncClient", _patched_client)

    outcome = await client.execute_test_case(
        source_code="print('A' * 1000000)",
        language_slug="python",
        stdin="",
        expected_output="ok",
        cpu_time_limit_seconds=2.0,
        memory_limit_kb=131072,
    )
    assert outcome.verdict == "runtime_error"
    assert "Output Limit Exceeded" in outcome.status_description


def test_runner_ctl_status_never_leaks_secrets(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    """status_runner prints all required diagnostic labels and NEVER leaks tokens."""
    secret_worker_tok = "super_secret_worker_token_1234567890_abcdef"
    secret_j0_tok = "super_secret_judge0_token_9876543210_zyxwvu"
    env_file = tmp_path / "runner.env"
    env_file.write_text(
        f"THINKFIRST_API_BASE_URL=https://codementor-ai-backend-6sbr.onrender.com\n"
        f"EXECUTION_WORKER_ID=qa-unit-worker\n"
        f"EXECUTION_WORKER_TOKEN={secret_worker_tok}\n"
        f"JUDGE0_BASE_URL=http://127.0.0.1:2359\n"
        f"JUDGE0_AUTH_TOKEN={secret_j0_tok}\n"
        f"PISTON_ENABLED=true\n"
        f"PISTON_BASE_URL=http://127.0.0.1:2000\n",
        encoding="utf-8",
    )

    monkeypatch.setattr(runner_ctl, "_docker_available", lambda: True)
    monkeypatch.setattr(runner_ctl, "_container_state", lambda _name: "RUNNING")
    monkeypatch.setattr(runner_ctl, "_check_judge0_api", lambda _u, _t: (True, "1.13.1"))
    monkeypatch.setattr(
        runner_ctl,
        "_inspect_piston_runtimes",
        lambda _u: (
            True,
            [
                "Python (3.9.4)",
                "JavaScript (20.11.1)",
                "C (10.2.0)",
                "C++ (10.2.0)",
                "Java (15.0.2)",
            ],
            [],
        ),
    )

    rc = runner_ctl.status_runner(env_file, probe_production=False)
    out = capsys.readouterr().out
    assert rc == 1  # worker not running
    assert secret_worker_tok not in out
    assert secret_j0_tok not in out
    for required_field in (
        "Docker Desktop",
        "Judge0 Container",
        "Judge0 API",
        "Piston Container",
        "Piston API",
        "Installed Languages",
        "External Worker",
        "Production Connection",
        "Last Successful Heartbeat",
        "Execution Queue",
        "Primary Execution Provider",
        "Piston Fallback",
        "Production Execution",
    ):
        assert required_field in out


def test_seeded_python_snippets_are_python38_compatible() -> None:
    """Seeded Python starter/reference SQL must stay compatible with Judge0 Python 3.8.1."""
    import re

    seed_dir = Path(__file__).resolve().parents[2] / "supabase" / "seed"
    pep585_re = re.compile(r"\b(?:list|dict|tuple|set)\[")
    offenders: list[str] = []
    for sql_file in sorted(seed_dir.glob("*.sql")):
        for lineno, line in enumerate(sql_file.read_text(encoding="utf-8").splitlines(), start=1):
            if pep585_re.search(line):
                offenders.append(f"{sql_file.name}:{lineno}")
    assert offenders == [], f"Found Python 3.9+ PEP 585 generics in seed SQL: {offenders}"


@pytest.mark.asyncio
async def test_worker_heartbeat_returns_last_completed_job_at() -> None:
    """Worker heartbeat surfaces DB-verified last_completed_job_at for runner status telemetry."""
    from datetime import UTC, datetime
    from types import SimpleNamespace
    from unittest.mock import AsyncMock, MagicMock

    from app.core.config import Settings
    from app.schemas.execution_queue import WorkerHeartbeatRequest
    from app.services.execution.worker_service import ExecutionWorkerService

    completed_ts = datetime(2026, 12, 2, 18, 41, 53, tzinfo=UTC)
    repo = MagicMock()
    repo.sweep_expired_and_stale_jobs = AsyncMock(return_value=0)
    repo.upsert_worker_heartbeat = AsyncMock(return_value=SimpleNamespace(worker_id="win-shahi"))
    repo.get_online_workers_summary = AsyncMock(return_value=(1, completed_ts, 0))
    repo.get_worker_last_completed_job_at = AsyncMock(return_value=completed_ts)

    svc = ExecutionWorkerService(
        repo=repo,
        settings=Settings(
            app_env="test",
            judge0_auth_mode="worker_queue",
            execution_worker_token="wkr_test_super_secret_token_0123456789abcdef",
        ),
    )
    resp = await svc.heartbeat(
        worker_id="win-shahi",
        payload=WorkerHeartbeatRequest(display_name="Win Runner", supported_languages=["python"]),
    )
    assert resp.worker_id == "win-shahi"
    assert resp.last_completed_job_at == completed_ts


def test_runner_ctl_status_marks_verified_execution_from_heartbeat(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    """status_runner reports Production Execution VERIFIED when heartbeat includes last run."""
    env_file = tmp_path / "runner.env"
    env_file.write_text(
        "THINKFIRST_API_BASE_URL=https://codementor-ai-backend-6sbr.onrender.com\n"
        "EXECUTION_WORKER_ID=win-shahi\n"
        "EXECUTION_WORKER_TOKEN=wkr_test_super_secret_token_0123456789abcdef\n"
        "JUDGE0_BASE_URL=http://127.0.0.1:2359\n"
        "JUDGE0_AUTH_TOKEN=judge0_test_token\n"
        "PISTON_ENABLED=true\n"
        "PISTON_BASE_URL=http://127.0.0.1:2000\n",
        encoding="utf-8",
    )
    (tmp_path / "worker.pid").write_text("99999", encoding="ascii")

    monkeypatch.setattr(runner_ctl, "_docker_available", lambda: True)
    monkeypatch.setattr(runner_ctl, "_container_state", lambda _name: "RUNNING")
    monkeypatch.setattr(runner_ctl, "_check_judge0_api", lambda _u, _t: (True, "1.13.1"))
    monkeypatch.setattr(runner_ctl, "_is_pid_running", lambda pid: pid == 99999)
    monkeypatch.setattr(
        runner_ctl,
        "_inspect_piston_runtimes",
        lambda _u: (True, ["Python (3.9.4)"], []),
    )

    last_run_iso = "2026-12-02T18:41:53+00:00"

    def _handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/health/ready"):
            return httpx.Response(200, json={"status": "ok", "database": "ok"})
        if request.url.path.endswith("/heartbeat"):
            return httpx.Response(
                200,
                json={
                    "worker_id": "win-shahi",
                    "status": "online",
                    "queue_depth": 0,
                    "server_time": "2026-12-02T18:45:00+00:00",
                    "last_completed_job_at": last_run_iso,
                },
            )
        return httpx.Response(404)

    transport = httpx.MockTransport(_handler)
    orig_client = httpx.Client

    def _patched_client(*args: Any, **kwargs: Any) -> httpx.Client:
        kwargs["transport"] = transport
        return orig_client(*args, **kwargs)

    monkeypatch.setattr(httpx, "Client", _patched_client)

    rc = runner_ctl.status_runner(env_file, probe_production=True)
    out = capsys.readouterr().out
    assert rc == 0
    assert f"VERIFIED (last live run: {last_run_iso})" in out

    # Switching to another worker ID with no completed runs must NOT inherit prior VERIFIED status
    env_file.write_text(
        "THINKFIRST_API_BASE_URL=https://codementor-ai-backend-6sbr.onrender.com\n"
        "EXECUTION_WORKER_ID=win-other\n"
        "EXECUTION_WORKER_TOKEN=wkr_test_super_secret_token_0123456789abcdef\n"
        "JUDGE0_BASE_URL=http://127.0.0.1:2359\n"
        "JUDGE0_AUTH_TOKEN=judge0_test_token\n"
        "PISTON_ENABLED=true\n"
        "PISTON_BASE_URL=http://127.0.0.1:2000\n",
        encoding="utf-8",
    )

    def _handler_worker_b(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/health/ready"):
            return httpx.Response(200, json={"status": "ok", "database": "ok"})
        if request.url.path.endswith("/heartbeat"):
            return httpx.Response(
                200,
                json={
                    "worker_id": "win-other",
                    "status": "online",
                    "queue_depth": 0,
                    "server_time": "2026-12-02T18:46:00+00:00",
                    "last_completed_job_at": None,
                },
            )
        return httpx.Response(404)

    transport_b = httpx.MockTransport(_handler_worker_b)

    def _patched_client_b(*args: Any, **kwargs: Any) -> httpx.Client:
        kwargs["transport"] = transport_b
        return orig_client(*args, **kwargs)

    monkeypatch.setattr(httpx, "Client", _patched_client_b)

    rc_b = runner_ctl.status_runner(env_file, probe_production=True)
    out_b = capsys.readouterr().out
    assert rc_b == 0
    assert "NOT VERIFIED" in out_b
    assert last_run_iso not in out_b
