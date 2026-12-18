"""Audit and isolate public GitHub-exposed demo assessments in live databases."""

from __future__ import annotations

import argparse
import asyncio

from sqlalchemy import text

from app.core.database import get_db_manager

# Slugs shipped in public GitHub seed files (`supabase/seed/001_*.sql` & `002_*.sql`).
# Their hidden test cases and reference solutions are publicly readable in Git and must
# be treated as demo-only (not real unseen assessment items) on public deployments.
PUBLIC_DEMO_PROBLEM_SLUGS: tuple[str, ...] = (
    "sum-of-even-numbers",
    "word-frequency-counter",
    "debug-range-sum-off-by-one",
    "debug-max-negative-init",
    "transfer-step-range-sum",
    "transfer-min-temperature",
)

# Diagnostic slugs shipped in public GitHub seed `supabase/seed/003_*.sql` whose MCQ
# answer keys and coding evaluation tests are publicly visible in Git.
PUBLIC_DEMO_DIAGNOSTIC_SLUGS: tuple[str, ...] = (
    "diag-cond-core-1",
    "diag-cond-found-1",
    "diag-dbg-core-1",
    "diag-dbg-found-1",
    "diag-fn-core-1",
    "diag-fn-stretch-code",
    "diag-idx-core-1",
    "diag-idx-found-1",
    "diag-list-core-1",
    "diag-list-found-1",
    "diag-loop-core-1",
    "diag-loop-found-1",
    "diag-loop-stretch-code",
    "diag-mix-core-1",
    "diag-mix-stretch-code",
    "diag-var-core-1",
    "diag-var-found-1",
    "diag-var-stretch-code",
)


async def _run(mode: str) -> int:
    db_manager = get_db_manager()
    try:
        async for session in db_manager.session():
            active_demo_rows = (
                await session.execute(
                    text(
                        """
                        SELECT p.slug, pv.status
                        FROM public.problems p
                        LEFT JOIN public.problem_versions pv
                          ON pv.id = p.current_published_version_id
                        WHERE p.slug = ANY(:slugs) AND p.is_archived = false
                        ORDER BY p.slug
                        """
                    ),
                    {"slugs": list(PUBLIC_DEMO_PROBLEM_SLUGS)},
                )
            ).all()

            total_published_problems = (
                await session.execute(
                    text(
                        """
                        SELECT count(*)
                        FROM public.problems
                        WHERE is_archived = false
                          AND current_published_version_id IS NOT NULL
                        """
                    )
                )
            ).scalar_one()

            private_published_count = (
                await session.execute(
                    text(
                        """
                        SELECT count(*)
                        FROM public.problems
                        WHERE is_archived = false
                          AND current_published_version_id IS NOT NULL
                          AND NOT (slug = ANY(:slugs))
                        """
                    ),
                    {"slugs": list(PUBLIC_DEMO_PROBLEM_SLUGS)},
                )
            ).scalar_one()

            active_demo_diag_rows = (
                await session.execute(
                    text(
                        """
                        SELECT slug, status
                        FROM public.diagnostic_questions
                        WHERE slug = ANY(:slugs) AND status = 'published'
                        ORDER BY slug
                        """
                    ),
                    {"slugs": list(PUBLIC_DEMO_DIAGNOSTIC_SLUGS)},
                )
            ).all()

            private_published_diag_count = (
                await session.execute(
                    text(
                        """
                        SELECT count(*)
                        FROM public.diagnostic_questions
                        WHERE status = 'published'
                          AND NOT (slug = ANY(:slugs))
                        """
                    ),
                    {"slugs": list(PUBLIC_DEMO_DIAGNOSTIC_SLUGS)},
                )
            ).scalar_one()

            print(
                f"[audit] published_total={total_published_problems} "
                f"private_published={private_published_count} "
                f"active_public_demo={len(active_demo_rows)} "
                f"private_published_diagnostics={private_published_diag_count} "
                f"active_public_demo_diagnostics={len(active_demo_diag_rows)}"
            )
            for slug, status in active_demo_rows:
                print(f"  - public_demo_problem: slug={slug} status={status}")
            for slug, status in active_demo_diag_rows:
                print(f"  - public_demo_diagnostic: slug={slug} status={status}")

            if mode == "archive-compromised-demo":
                if active_demo_rows and private_published_count == 0:
                    print(
                        "[ABORT] Zero private protected problems found! Import protected "
                        "curriculum first via import_curriculum_bundle.py before archiving."
                    )
                    return 2
                if active_demo_diag_rows and private_published_diag_count == 0:
                    print(
                        "[ABORT] Zero private protected diagnostics found! Import protected "
                        "diagnostic items first before archiving public demo diagnostics."
                    )
                    return 2
                if active_demo_rows:
                    await session.execute(
                        text(
                            """
                            UPDATE public.problems
                            SET is_archived = true, updated_at = now()
                            WHERE slug = ANY(:slugs) AND is_archived = false
                            """
                        ),
                        {"slugs": list(PUBLIC_DEMO_PROBLEM_SLUGS)},
                    )
                if active_demo_diag_rows:
                    await session.execute(
                        text(
                            """
                            UPDATE public.diagnostic_questions
                            SET status = 'archived', updated_at = now()
                            WHERE slug = ANY(:slugs) AND status = 'published'
                            """
                        ),
                        {"slugs": list(PUBLIC_DEMO_DIAGNOSTIC_SLUGS)},
                    )
                if active_demo_rows or active_demo_diag_rows:
                    await session.commit()
                    print(
                        f"[done] Archived {len(active_demo_rows)} public demo problems and "
                        f"{len(active_demo_diag_rows)} public demo diagnostics safely."
                    )
    finally:
        await db_manager.dispose()
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(
        description=(
            "Audit or archive GitHub-exposed demo problems and diagnostics "
            "for production deployments."
        )
    )
    parser.add_argument(
        "--mode",
        choices=("audit", "archive-compromised-demo"),
        default="audit",
    )
    args = parser.parse_args()
    return asyncio.run(_run(args.mode))


if __name__ == "__main__":
    raise SystemExit(main())
