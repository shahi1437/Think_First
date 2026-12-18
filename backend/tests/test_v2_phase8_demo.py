"""V2 Phase 8 Public Demo tests: sample-only response, execution delegation, IP + daily caps."""

from __future__ import annotations

from pathlib import Path

import pytest
from httpx import ASGITransport, AsyncClient

from app.api.v1 import demo as demo_module
from app.api.v1.deps import get_judge0_client
from app.core.config import Settings
from app.integrations.judge0.client import Judge0ExecutionOutcome
from app.integrations.onlinecompiler.client import can_onlinecompiler_enforce_limits
from app.main import create_app


class _FakeDemoRunner:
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
        del judge0_language_id, cpu_time_limit_seconds, memory_limit_kb
        n_val = int((stdin or "0").strip())
        if "range(1, n + 1)" in source_code or "range(1, n+1)" in source_code:
            out = str(n_val * (n_val + 1) // 2)
        else:
            out = str((n_val - 1) * n_val // 2)
        passed = out == expected_output.strip()
        return Judge0ExecutionOutcome(
            token="demo-tok",
            status_id=3 if passed else 4,
            status_description="Accepted" if passed else "Wrong Answer",
            verdict="accepted" if passed else "wrong_answer",
            stdout=f"{out}\n",
            stderr=None,
            compile_output=None,
            runtime_ms=10,
            memory_kb=1024,
        )


@pytest.mark.asyncio
async def test_public_demo_problem_and_run_enforces_ip_and_daily_caps() -> None:
    demo_module._GLOBAL_DAILY_CAP.reset()
    demo_module._DEMO_IP_LIMITER._buckets.clear()

    settings = Settings(
        app_env="test",
        demo_ip_rate_limit_per_10m=2,
        demo_global_daily_cap=10,
    )
    app = create_app(settings=settings)
    app.dependency_overrides[get_judge0_client] = lambda: _FakeDemoRunner()

    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://testserver"
    ) as client:
        prob_res = await client.get("/api/v1/demo/problem")
        assert prob_res.status_code == 200
        prob = prob_res.json()
        assert prob["slug"] == "demo-fix-inclusive-sum"
        assert "hidden_tests" not in prob
        assert "reference_solution" not in prob
        assert len(prob["sample_tests"]) == 2

        # Buggy starter fails sample tests
        r1 = await client.post(
            "/api/v1/demo/run",
            json={"source_code": prob["starter_code"]},
        )
        assert r1.status_code == 200
        assert r1.json()["passed_all"] is False
        assert r1.json()["persisted"] is False

        # Fixed code passes all sample tests
        r2 = await client.post(
            "/api/v1/demo/run",
            json={"source_code": prob["starter_code"].replace("range(1, n)", "range(1, n + 1)")},
        )
        assert r2.status_code == 200
        assert r2.json()["passed_all"] is True
        assert r2.json()["passed_count"] == 2

        # 3rd call from same IP hits strict per-IP demo rate limit (limit=2)
        r3 = await client.post(
            "/api/v1/demo/run",
            json={"source_code": prob["starter_code"]},
        )
        assert r3.status_code == 429


def test_demo_limits_are_accepted_by_the_production_runner() -> None:
    assert can_onlinecompiler_enforce_limits(
        cpu_time_limit_seconds=demo_module.DEMO_CPU_SECONDS,
        memory_limit_kb=demo_module.DEMO_MEMORY_LIMIT_KB,
    )


def test_phase8_demo_migration_enforces_rls_force_and_no_hidden_tests() -> None:
    migration = (
        Path(__file__).resolve().parents[2]
        / "supabase"
        / "migrations"
        / "20261214000027_v2_public_demo_problem.sql"
    )
    sql = migration.read_text(encoding="utf-8")
    assert "ALTER TABLE public.public_demo_problems ENABLE ROW LEVEL SECURITY;" in sql
    assert "ALTER TABLE public.public_demo_problems FORCE ROW LEVEL SECURITY;" in sql
    assert "hidden_test" not in sql.lower()
