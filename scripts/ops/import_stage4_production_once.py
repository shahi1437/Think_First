"""One-shot operator import: exact reviewed Stage 4 bundles using real local Judge0."""
from __future__ import annotations

import asyncio
import json
import os
import subprocess
import sys
from pathlib import Path

import asyncpg

BUNDLES = [Path(f"content/stage4/batch_{i:02d}_problems.json") for i in range(1, 10)]

async def inspect(slugs: list[str]) -> tuple[int, int, int, int]:
    conn = await asyncpg.connect(os.environ["DATABASE_URL"], timeout=20)
    try:
        migration_count = await conn.fetchval(
            "SELECT count(*) FROM supabase_migrations.schema_migrations "
            "WHERE version = ANY($1::text[])",
            [f"202612170000{i}" for i in range(29, 35)],
        )
        if migration_count != 6:
            raise RuntimeError("Expected six production migration versions")
        rows = await conn.fetch(
            """SELECT p.slug, v.status, count(t.id) AS case_count
               FROM public.problems p
               LEFT JOIN public.problem_versions v ON v.id=p.current_published_version_id
               LEFT JOIN public.test_cases t ON t.problem_version_id=v.id
               WHERE p.slug=ANY($1::text[])
               GROUP BY p.slug,v.status""",
            slugs,
        )
        return (
            len(rows),
            sum(r["status"] == "published" for r in rows),
            sum(r["case_count"] for r in rows),
            sum(r["status"] == "published" and r["case_count"] == 6 for r in rows),
        )
    finally:
        await conn.close()


def main() -> int:
    all_slugs: list[str] = []
    batches: list[tuple[Path, list[str]]] = []
    for path in BUNDLES:
        contents = json.loads(path.read_text(encoding="utf-8"))
        probs = contents["problems"]
        if len(probs) != 10 or any(len(p["test_cases"]) != 6 for p in probs):
            raise RuntimeError("Unexpected Stage 4 bundle shape")
        if any(not p.get("publish", True) or not p.get("validate_with_judge0", True) for p in probs):
            raise RuntimeError("All records must be validated and published")
        slugs = [p["slug"] for p in probs]
        all_slugs.extend(slugs)
        batches.append((path, slugs))
    if len(set(all_slugs)) != 90:
        raise RuntimeError("Expected 90 unique Stage 4 slugs")

    # Reject partial or colliding batches rather than overwrite existing content.
    states = [asyncio.run(inspect(slugs)) for _, slugs in batches]
    if any(s not in {(0, 0, 0, 0), (10, 10, 60, 10)} for s in states):
        raise RuntimeError("Partial or colliding Stage 4 batch; no new imports performed")

    for (path, slugs), state in zip(batches, states, strict=True):
        if state == (10, 10, 60, 10):
            print(f"{path.name}: already published, skipped", flush=True)
            continue
        result = subprocess.run(
            [sys.executable, "scripts/import_curriculum_bundle.py", "--file", str(path)],
            text=True, capture_output=True, check=False,
        )
        if result.returncode:
            # Do not put database exceptions, credentials or row content in public CI logs.
            print(f"{path.name}: import failed (exit {result.returncode}); stop and inspect database status", flush=True)
            return 1
        verified = asyncio.run(inspect(slugs))
        if verified != (10, 10, 60, 10):
            print(f"{path.name}: publication/count check failed; stop", flush=True)
            return 1
        print(f"{path.name}: 10 published / 60 cases, real Judge0 validation PASS", flush=True)

    result = asyncio.run(inspect(all_slugs))
    if result != (90, 90, 540, 90):
        raise RuntimeError("Final exact published slug and test-case verification failed")
    print("PRODUCTION STAGE 4 PASS: 90/90 published, 540/540 test cases.", flush=True)
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as exc:
        # Log only exception class, never private connection or query data.
        print(f"IMPORT STOPPED: {type(exc).__name__}", file=sys.stderr)
        sys.exit(1)
