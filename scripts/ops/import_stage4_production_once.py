"""Resumable operator import: exact reviewed Stage 4 bundles using real local Judge0."""
from __future__ import annotations

import asyncio
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

import asyncpg

BUNDLES = [Path(f"content/stage4/batch_{i:02d}_problems.json") for i in range(1, 10)]
KNOWN_DRAFT = "train-platform-conflict-count"
FUTURE = "from __future__ import annotations\n\n"

async def inspect(items: list[dict]) -> dict[str, str]:
    conn = await asyncpg.connect(os.environ["DATABASE_URL"], timeout=20)
    try:
        migration_count = await conn.fetchval(
            "SELECT count(*) FROM supabase_migrations.schema_migrations "
            "WHERE version = ANY($1::text[])",
            [f"202612170000{i}" for i in range(29, 35)],
        )
        if migration_count != 6:
            raise RuntimeError("Expected six production migration versions")
        result = {}
        for p in items:
            row = await conn.fetchrow(
                """SELECT p.current_published_version_id, v.id, v.status, v.version_number,
                          vr.starter_code, vr.buggy_starter_code, ref.reference_solution
                   FROM public.problems p JOIN public.problem_versions v ON v.problem_id=p.id
                   JOIN public.problem_language_variants vr ON vr.problem_version_id=v.id AND vr.language_slug='python'
                   JOIN public.problem_reference_solutions ref ON ref.variant_id=vr.id
                   WHERE p.slug=$1 ORDER BY v.version_number DESC LIMIT 1""",
                p["slug"],
            )
            if row is None:
                if await conn.fetchval("SELECT EXISTS(SELECT 1 FROM public.problems WHERE slug=$1)", p["slug"]):
                    raise RuntimeError("Existing slug missing expected variant")
                result[p["slug"]] = "missing"
                continue
            cases = await conn.fetch(
                """SELECT ordinal, name, input_data, expected_output, is_hidden, weight
                   FROM public.test_cases WHERE problem_version_id=$1 ORDER BY ordinal""",
                row["id"],
            )
            fields = ("ordinal", "name", "input_data", "expected_output", "is_hidden", "weight")
            actual = [tuple(c[f] for f in fields) for c in cases]
            wanted = [tuple(c[f] for f in fields) for c in sorted(p["test_cases"], key=lambda c: c["ordinal"])]
            if actual != wanted:
                raise RuntimeError("Existing slug test cases do not match reviewed bundle")
            v = p["variants"][0]
            same = all(row[f] == v.get(f) for f in ("starter_code", "reference_solution", "buggy_starter_code"))
            if row["status"] == "published" and row["id"] == row["current_published_version_id"] and same:
                result[p["slug"]] = "published"
            elif (
                p["slug"] == KNOWN_DRAFT and row["status"] == "draft"
                and row["version_number"] == 1 and row["current_published_version_id"] is None
                and all(row[f] in (v.get(f), (v.get(f) or "").removeprefix(FUTURE)) for f in ("starter_code", "reference_solution", "buggy_starter_code"))
            ):
                result[p["slug"]] = "known_draft"
            else:
                raise RuntimeError("Existing slug content or status does not match reviewed bundle")
        return result
    finally:
        await conn.close()


def main() -> int:
    all_items = []
    batches = []
    for path in BUNDLES:
        contents = json.loads(path.read_text(encoding="utf-8"))
        probs = contents["problems"]
        if len(probs) != 10 or any(len(p["test_cases"]) != 6 for p in probs):
            raise RuntimeError("Unexpected Stage 4 bundle shape")
        if any(not p.get("publish", True) or not p.get("validate_with_judge0", True) for p in probs):
            raise RuntimeError("All records must be validated and published")
        all_items.extend(probs)
        batches.append((path, probs))
    if len({p["slug"] for p in all_items}) != 90:
        raise RuntimeError("Expected 90 unique Stage 4 slugs")

    existing = asyncio.run(inspect(all_items))
    print(f"Preflight: {list(existing.values()).count('published')} matching published problems; {list(existing.values()).count('known_draft')} verified draft to resume.", flush=True)

    for path, items in batches:
        pending = [p for p in items if existing[p["slug"]] != "published"]
        if pending:
            with tempfile.TemporaryDirectory(prefix="stage4-import-") as tmp:
                filtered = Path(tmp) / path.name
                filtered.write_text(json.dumps({"problems": pending}, ensure_ascii=False), encoding="utf-8")
                result = subprocess.run(
                    [sys.executable, "scripts/import_curriculum_bundle.py", "--file", str(filtered)],
                    text=True, capture_output=True, check=False,
                )
                if result.returncode:
                    print(f"{path.name}: import stopped (exit {result.returncode}); inspect only target slugs", flush=True)
                    # Classify trusted CLI validation report, not raw exceptions or credentials.
                    try:
                        report = json.JSONDecoder().raw_decode(result.stdout[result.stdout.index("{"):])[0]
                        for err in report.get("errors", []):
                            if isinstance(err, str) and "failed Judge0 validation" in err:
                                print("A reviewed problem failed Judge0 validation.", flush=True)
                    except (ValueError, KeyError, TypeError):
                        pass
                    return 1
        verified = asyncio.run(inspect(items))
        if list(verified.values()).count("published") != 10:
            print(f"{path.name}: exact publication/content check failed; stop", flush=True)
            return 1
        print(f"{path.name}: 10 published / 60 exact cases, real Judge0 validation PASS", flush=True)

    verified = asyncio.run(inspect(all_items))
    if list(verified.values()).count("published") != 90:
        raise RuntimeError("Final exact published slug and test-case verification failed")
    print("PRODUCTION STAGE 4 PASS: 90/90 published, 540/540 exact test cases.", flush=True)
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as exc:
        print(f"IMPORT STOPPED: {type(exc).__name__}", file=sys.stderr)
        sys.exit(1)
