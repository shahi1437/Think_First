"""Read-only preflight verifier for Migrations 0012 & 0013 (ownership integrity + worker drain).

Usage:
    python scripts/migration_0012_preflight.py [--database-url URL] [--allow-active-workers]

Exits 0 ONLY when:
  1. Zero historical ownership mismatches exist across all 7 parent/child table pairs.
  2. Zero rows violate any of the 6 hardened CHECK constraints.
  3. Zero active execution workers hold live leases (confirming safe worker drain prior to
     creating the 3 transactional `execution_jobs` indexes in migration 0012), unless
     `--allow-active-workers` is explicitly passed for read-only inspection.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import sys
from pathlib import Path
from typing import Any

from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine

BACKEND_ROOT = Path(__file__).resolve().parents[1]
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from app.core.config import get_settings  # noqa: E402
from app.core.database import normalize_database_url_and_connect_args  # noqa: E402

OWNERSHIP_CHECKS: dict[str, str] = {
    "assignment_submissions_vs_assignments": """
        SELECT COUNT(*) FROM public.assignment_submissions s
        JOIN public.assignments a ON s.assignment_id = a.id
        WHERE s.course_id IS DISTINCT FROM a.course_id
    """,
    "assignment_attempts_vs_submissions": """
        SELECT COUNT(*) FROM public.assignment_attempts c
        JOIN public.assignment_submissions s ON c.assignment_submission_id = s.id
        WHERE c.assignment_id IS DISTINCT FROM s.assignment_id
           OR c.course_id IS DISTINCT FROM s.course_id
           OR c.student_id IS DISTINCT FROM s.student_id
    """,
    "assignment_grades_vs_submissions": """
        SELECT COUNT(*) FROM public.assignment_grades c
        JOIN public.assignment_submissions s ON c.assignment_submission_id = s.id
        WHERE c.assignment_id IS DISTINCT FROM s.assignment_id
           OR c.course_id IS DISTINCT FROM s.course_id
           OR c.student_id IS DISTINCT FROM s.student_id
    """,
    "teacher_feedback_vs_submissions": """
        SELECT COUNT(*) FROM public.teacher_feedback c
        JOIN public.assignment_submissions s ON c.assignment_submission_id = s.id
        WHERE c.assignment_id IS DISTINCT FROM s.assignment_id
           OR c.course_id IS DISTINCT FROM s.course_id
           OR c.student_id IS DISTINCT FROM s.student_id
    """,
    "grading_audit_events_vs_submissions": """
        SELECT COUNT(*) FROM public.grading_audit_events c
        JOIN public.assignment_submissions s ON c.assignment_submission_id = s.id
        WHERE c.assignment_id IS DISTINCT FROM s.assignment_id
           OR c.course_id IS DISTINCT FROM s.course_id
    """,
    "daily_plan_tasks_vs_plans": """
        SELECT COUNT(*) FROM public.daily_plan_tasks t
        JOIN public.daily_learning_plans p ON t.plan_id = p.id
        WHERE t.student_id IS DISTINCT FROM p.student_id
    """,
    "retention_attempts_vs_schedules": """
        SELECT COUNT(*) FROM public.retention_attempts ra
        JOIN public.retention_schedules rs ON ra.schedule_id = rs.id
        WHERE ra.student_id IS DISTINCT FROM rs.student_id
    """,
}

CONSTRAINT_CHECKS: dict[str, str] = {
    "chk_class_invitations_uses_le_max": """
        SELECT COUNT(*) FROM public.class_invitations
        WHERE max_uses IS NOT NULL AND uses_count > max_uses
    """,
    "chk_assignments_due_ge_opens": """
        SELECT COUNT(*) FROM public.assignments
        WHERE opens_at IS NOT NULL AND due_at IS NOT NULL AND due_at < opens_at
    """,
    "chk_assignment_attempts_counts": """
        SELECT COUNT(*) FROM public.assignment_attempts
        WHERE passed_tests < 0 OR total_tests < 0 OR passed_tests > total_tests OR hints_used < 0
    """,
    "chk_retention_attempts_counts": """
        SELECT COUNT(*) FROM public.retention_attempts
        WHERE passed_tests < 0 OR total_tests < 0 OR passed_tests > total_tests
           OR elapsed_hours_since_initial < 0
    """,
    "chk_submissions_test_counts": """
        SELECT COUNT(*) FROM public.submissions
        WHERE passed_tests < 0 OR total_tests < 0 OR passed_tests > total_tests
    """,
    "chk_execution_results_metrics_nonneg": """
        SELECT COUNT(*) FROM public.execution_results
        WHERE (runtime_ms IS NOT NULL AND runtime_ms < 0)
           OR (memory_kb IS NOT NULL AND memory_kb < 0)
    """,
}


async def run_preflight(
    *,
    database_url: str,
    allow_active_workers: bool = False,
    heartbeat_ttl_seconds: int | None = None,
) -> dict[str, Any]:
    ttl_seconds = (
        int(heartbeat_ttl_seconds)
        if heartbeat_ttl_seconds is not None
        else int(get_settings().execution_worker_heartbeat_ttl_seconds)
    )
    if ttl_seconds <= 0:
        raise ValueError(
            "heartbeat_ttl_seconds must be positive (> 0); "
            "use --allow-active-workers to explicitly bypass the worker drain check."
        )
    norm_url, connect_args = normalize_database_url_and_connect_args(database_url)
    engine = create_async_engine(norm_url, connect_args=connect_args, pool_pre_ping=True)
    report: dict[str, Any] = {
        "role_has_bypassrls": False,
        "ownership_conflicts": {},
        "constraint_violations": {},
        "duplicate_execution_results": 0,
        "heartbeat_ttl_seconds": ttl_seconds,
        "active_workers": 0,
        "inflight_execution_jobs": 0,
        "execution_jobs_total": 0,
        "ready_for_migration_0012": False,
    }
    try:
        async with engine.connect() as raw_conn:
            # Execute the entire preflight inside one REPEATABLE READ read-only snapshot
            # so active_workers, inflight_execution_jobs, and integrity counts are consistent.
            conn = await raw_conn.execution_options(isolation_level="REPEATABLE READ")
            async with conn.begin():
                await conn.execute(text("SET TRANSACTION READ ONLY"))
                bypass_res = await conn.execute(
                    text(
                        "SELECT COALESCE(BOOL_OR(rolsuper OR rolbypassrls), FALSE) "
                        "FROM pg_roles WHERE rolname = current_user"
                    )
                )
                report["role_has_bypassrls"] = bool(bypass_res.scalar_one())
                for name, sql in OWNERSHIP_CHECKS.items():
                    report["ownership_conflicts"][name] = int(
                        (await conn.execute(text(sql))).scalar_one()
                    )
                for name, sql in CONSTRAINT_CHECKS.items():
                    report["constraint_violations"][name] = int(
                        (await conn.execute(text(sql))).scalar_one()
                    )
                dup_exec_res = await conn.execute(
                    text(
                        "SELECT COUNT(*) FROM ("
                        "  SELECT submission_id, test_case_id "
                        "  FROM public.execution_results "
                        "  WHERE test_case_id IS NOT NULL "
                        "  GROUP BY submission_id, test_case_id "
                        "  HAVING COUNT(*) > 1"
                        ") AS dup_exec"
                    )
                )
                report["duplicate_execution_results"] = int(dup_exec_res.scalar_one())
                # Observe worker liveness and active jobs atomically in one SQL statement
                # inside the REPEATABLE READ transaction (CR6-06).
                drain_row = (
                    await conn.execute(
                        text(
                            "SELECT "
                            "  (SELECT COUNT(*) FROM public.execution_workers "
                            "   WHERE status = 'online' "
                            "     AND last_heartbeat_at >= NOW() - make_interval(secs => :ttl)) "
                            "    AS active_workers, "
                            "  (SELECT COUNT(*) FROM public.execution_jobs "
                            "   WHERE (status = 'queued' AND expires_at > NOW()) "
                            "      OR (status = 'running' AND ("
                            "          lease_expires_at IS NULL "
                            "          OR lease_expires_at > NOW() "
                            "          OR (expires_at > NOW() AND attempt_count < max_attempts)))) "
                            "    AS inflight_execution_jobs, "
                            "  (SELECT COUNT(*) FROM public.execution_jobs) "
                            "    AS execution_jobs_total"
                        ),
                        {"ttl": ttl_seconds},
                    )
                ).one()
                report["active_workers"] = int(drain_row[0])
                report["inflight_execution_jobs"] = int(drain_row[1])
                report["execution_jobs_total"] = int(drain_row[2])
    finally:
        await engine.dispose()

    total_ownership = sum(report["ownership_conflicts"].values())
    total_constraints = sum(report["constraint_violations"].values())
    total_dup_results = int(report["duplicate_execution_results"])
    workers_drained = allow_active_workers or (
        report["active_workers"] == 0 and report["inflight_execution_jobs"] == 0
    )
    # Fail closed if the connected role lacks BYPASSRLS/superuser so RLS cannot hide
    # duplicate execution_results or ownership conflicts and yield a false green (CR6-05).
    report["ready_for_migration_0012"] = (
        bool(report["role_has_bypassrls"])
        and total_ownership == 0
        and total_constraints == 0
        and total_dup_results == 0
        and workers_drained
    )
    return report


def main() -> int:
    parser = argparse.ArgumentParser(description="Preflight check for Migrations 0012 & 0013.")
    parser.add_argument("--database-url", default=None)
    parser.add_argument(
        "--heartbeat-ttl-seconds",
        type=int,
        default=None,
        help="Override EXECUTION_WORKER_HEARTBEAT_TTL_SECONDS for active worker detection.",
    )
    parser.add_argument(
        "--allow-active-workers",
        action="store_true",
        help="Inspect data integrity without requiring drained workers.",
    )
    args = parser.parse_args()
    settings = get_settings()
    db_url = args.database_url or settings.database_url
    try:
        report = asyncio.run(
            run_preflight(
                database_url=db_url,
                allow_active_workers=args.allow_active_workers,
                heartbeat_ttl_seconds=args.heartbeat_ttl_seconds,
            )
        )
    except ValueError as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 2
    print(json.dumps(report, indent=2))
    return 0 if report["ready_for_migration_0012"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
