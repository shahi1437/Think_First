"""V2 Phase 8 Public Demo Try-Without-Account API (sample tests only, strict IP + daily caps)."""

from __future__ import annotations

import threading
from datetime import UTC, datetime

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from app.api.v1.deps import get_judge0_client
from app.core.config import Settings, get_settings
from app.core.database import get_db_manager
from app.core.errors import AppError
from app.core.rate_limit import InMemorySlidingWindowRateLimiter
from app.integrations.judge0.client import Judge0Client

demo_router = APIRouter(prefix="/demo", tags=["public-demo"])

PYTHON_JUDGE0_LANG_ID = 71
DEMO_CPU_SECONDS = 2.0
# The cloud runner in production accepts exactly 512 MiB and refuses any other limit.
DEMO_MEMORY_LIMIT_KB = 524288

_DEMO_IP_LIMITER = InMemorySlidingWindowRateLimiter(window_seconds=600.0, max_keys=4096)


class _GlobalDailyCapTracker:
    """Thread-safe UTC daily execution counter protecting free OnlineCompiler monthly quota."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._day_key = ""
        self._count = 0

    def consume(self, cap: int) -> tuple[bool, int]:
        today = datetime.now(UTC).date().isoformat()
        with self._lock:
            if self._day_key != today:
                self._day_key = today
                self._count = 0
            if self._count >= cap:
                return False, 0
            self._count += 1
            return True, max(0, cap - self._count)

    def reset(self) -> None:
        with self._lock:
            self._day_key = ""
            self._count = 0


_GLOBAL_DAILY_CAP = _GlobalDailyCapTracker()


class DemoSampleTest(BaseModel):
    name: str
    input_data: str
    expected_output: str


class DemoProblemView(BaseModel):
    slug: str
    title_en: str
    title_bn: str
    prompt_en: str
    prompt_bn: str
    language_slug: str
    starter_code: str
    sample_tests: list[DemoSampleTest]


class DemoRunRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    source_code: str = Field(..., min_length=1, max_length=2500)


class DemoTestOutcome(BaseModel):
    name: str
    passed: bool
    expected_output: str
    actual_output: str
    stderr: str | None = None


class DemoRunResponse(BaseModel):
    passed_all: bool
    passed_count: int
    total_count: int
    outcomes: list[DemoTestOutcome]
    persisted: bool = False


PUBLIC_DEMO_PROBLEM = DemoProblemView(
    slug="demo-fix-inclusive-sum",
    title_en="Fix the Loop: Sum from 1 to N",
    title_bn="লুপের ভুল ঠিক করুন: ১ থেকে N পর্যন্ত যোগফল",
    prompt_en=(
        "This Python program reads an integer N and should print the sum 1 + 2 + ... + N. "
        "Spot the off-by-one bug in range() and fix it!"
    ),
    prompt_bn=(
        "এই পাইথন প্রোগ্রামটি একটি পূর্ণসংখ্যা N পড়ে ১ + ২ + ... + N এর যোগফল প্রিন্ট করবে। "
        "range()-এর বাউন্ডারি ভুলটি খুঁজে ঠিক করুন!"
    ),
    language_slug="python",
    starter_code=(
        "n = int(input().strip())\ntotal = 0\nfor i in range(1, n):\n    total += i\nprint(total)\n"
    ),
    sample_tests=[
        DemoSampleTest(name="Sample 1 (N=5)", input_data="5\n", expected_output="15"),
        DemoSampleTest(name="Sample 2 (N=1)", input_data="1\n", expected_output="1"),
    ],
)


def _client_ip_key(request: Request) -> str:
    # Resolved by the app middleware, which only trusts configured proxies.
    host = getattr(request.state, "client_ip", None) or (
        request.client.host if request.client else "unknown"
    )
    return f"demo-run:{host}"


async def _load_active_demo_problem(request: Request) -> DemoProblemView:
    """Load the active demo problem from public.public_demo_problems with safe fallback."""
    try:
        db_manager = getattr(request.app.state, "db_manager", None) or get_db_manager()
        async for session in db_manager.session():
            row = (
                (
                    await session.execute(
                        text(
                            """
                        SELECT slug, title_en, title_bn, prompt_en, prompt_bn,
                               language_slug, starter_code, sample_tests_json
                        FROM public.public_demo_problems
                        WHERE is_active = true
                        ORDER BY created_at ASC
                        LIMIT 1
                        """
                        )
                    )
                )
                .mappings()
                .first()
            )
            if row is not None:
                raw_tests = row["sample_tests_json"] or []
                tests = [DemoSampleTest.model_validate(item) for item in raw_tests]
                if tests:
                    return DemoProblemView(
                        slug=str(row["slug"]),
                        title_en=str(row["title_en"]),
                        title_bn=str(row["title_bn"]),
                        prompt_en=str(row["prompt_en"]),
                        prompt_bn=str(row["prompt_bn"]),
                        language_slug=str(row["language_slug"]),
                        starter_code=str(row["starter_code"]),
                        sample_tests=tests,
                    )
    except (SQLAlchemyError, RuntimeError, ValueError, KeyError, OSError):
        return PUBLIC_DEMO_PROBLEM
    return PUBLIC_DEMO_PROBLEM


@demo_router.get("/problem", response_model=DemoProblemView)
async def get_public_demo_problem(request: Request) -> DemoProblemView:
    """Return the dedicated public demo problem (sample tests only, zero hidden tests)."""
    return await _load_active_demo_problem(request)


@demo_router.post("/run", response_model=DemoRunResponse)
async def run_public_demo_code(
    request: Request,
    payload: DemoRunRequest,
    judge0: Judge0Client = Depends(get_judge0_client),
    settings: Settings = Depends(get_settings),
) -> DemoRunResponse:
    """Run demo code via the execution router with IP + daily caps and zero DB writes."""
    active_settings: Settings = getattr(request.app.state, "settings", settings)

    ip_decision = _DEMO_IP_LIMITER.check(
        _client_ip_key(request),
        limit=active_settings.demo_ip_rate_limit_per_10m,
    )
    if not ip_decision.allowed:
        raise AppError(
            status_code=429,
            code="demo_rate_limited",
            message=(
                "Demo run limit reached. Create a free account to keep running code "
                "without demo caps."
            ),
        )

    allowed_global, _remaining = _GLOBAL_DAILY_CAP.consume(active_settings.demo_global_daily_cap)
    if not allowed_global:
        raise AppError(
            status_code=429,
            code="demo_daily_quota_reached",
            message=(
                "Today's public demo sandbox quota is full. Create a free account to "
                "practice anytime."
            ),
        )

    demo_problem = await _load_active_demo_problem(request)
    outcomes: list[DemoTestOutcome] = []
    passed_count = 0

    for tc in demo_problem.sample_tests:
        result = await judge0.execute_test_case(
            source_code=payload.source_code,
            judge0_language_id=PYTHON_JUDGE0_LANG_ID,
            stdin=tc.input_data,
            expected_output=tc.expected_output,
            cpu_time_limit_seconds=DEMO_CPU_SECONDS,
            memory_limit_kb=DEMO_MEMORY_LIMIT_KB,
        )
        actual = (result.stdout or "").strip()
        expected = tc.expected_output.strip()
        err_text = (result.stderr or result.compile_output or "").strip() or None
        is_passed = result.verdict == "accepted" and actual == expected and err_text is None
        if is_passed:
            passed_count += 1
        outcomes.append(
            DemoTestOutcome(
                name=tc.name,
                passed=is_passed,
                expected_output=expected,
                actual_output=actual,
                stderr=err_text[:400] if err_text else None,
            )
        )

    return DemoRunResponse(
        passed_all=passed_count == len(demo_problem.sample_tests),
        passed_count=passed_count,
        total_count=len(demo_problem.sample_tests),
        outcomes=outcomes,
        persisted=False,
    )
