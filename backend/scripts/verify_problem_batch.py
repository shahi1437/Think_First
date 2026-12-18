"""Isolated verifier for Stage 4 curriculum problem batches.

Validates every problem against `AdminProblemCreateRequest` and executes:
1. Every `reference_solution` against ALL visible + hidden test cases (must pass 100%).
2. A realistic `common_wrong_solution` per problem (must fail at least 1 test case).

Runs student/reference code strictly in an isolated subprocess (`python -I`, clean temp dir,
empty env, hard timeout) — never via in-process `eval`/`exec` or inside FastAPI.
"""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
import tempfile
from pathlib import Path

from app.schemas.admin import AdminCurriculumImportRequest
from app.schemas.problems import AdminProblemCreateRequest

# Common realistic beginner/intermediate wrong solutions for Batch 1
COMMON_WRONG_SOLUTIONS: dict[str, tuple[str, str]] = {
    "tea-stall-total-bill": (
        "Swapped prices (10 for tea, 15 for biscuits)",
        "cups = int(input())\npackets = int(input())\nprint(cups * 10 + packets * 15)\n",
    ),
    "rickshaw-fare-estimator": (
        "Charges 12 taka on ALL km instead of only beyond 2 km",
        "d = int(input())\nprint(30 + d * 12)\n",
    ),
    "cricket-over-run-counter": (
        "Counts non-zero scoring balls instead of dot balls",
        "b = list(map(int, input().split()))\nprint(sum(b), sum(1 for x in b if x > 0))\n",
    ),
    "debug-school-pass-threshold": (
        "Original buggy starter code (wrong branch order & strict >)",
        (
            "score = int(input())\n"
            "if score > 40:\n    print('Pass')\n"
            "elif score > 80:\n    print('A+')\n"
            "else:\n    print('Fail')\n"
        ),
    ),
    "bus-seat-window-checker": (
        "Forgets seat % 4 == 0 (right-side window seats)",
        "for s in map(int, input().split()):\n    print('Window' if s % 4 == 1 else 'Aisle')\n",
    ),
    "taka-note-breakdown": (
        "Omits 2-taka coin from denominations",
        (
            "amt = int(input())\nc = 0\n"
            "for n in [500, 100, 50, 20, 10, 5, 1]:\n"
            "    c += amt // n\n    amt %= n\nprint(c)\n"
        ),
    ),
    "debug-attendance-streak": (
        "Original buggy starter code (misses streak ending on final day)",
        (
            "days = input().split()\ncur = best = 0\n"
            "for d in days:\n    if d == 'P':\n        cur += 1\n"
            "    else:\n        if cur > best:\n            best = cur\n"
            "        cur = 0\nprint(best)\n"
        ),
    ),
    "library-fine-calculator": (
        "Applies top tier rate to ALL days instead of marginal tiers",
        (
            "def f(d):\n    if d <= 0: return 0\n    if d <= 5: return d * 2\n"
            "    if d <= 10: return d * 5\n    return d * 10\n"
            "print(sum(f(int(input())) for _ in range(int(input()))))\n"
        ),
    ),
    "bus-stop-peak-crowd": (
        "Uses >= instead of > (picks LAST tied peak stop instead of FIRST)",
        (
            "n = int(input())\ncur = best = best_stop = 0\n"
            "for i in range(1, n + 1):\n"
            "    off, on = map(int, input().split())\n"
            "    cur = cur - off + on\n"
            "    if cur >= best:\n        best = cur\n        best_stop = i\n"
            "print(best, best_stop)\n"
        ),
    ),
    "train-platform-conflict-count": (
        "Processes arrivals before departures at same minute (wrong tie-break)",
        (
            "n = int(input())\nev = []\n"
            "for _ in range(n):\n    a, d = map(int, input().split())\n"
            "    ev.append((a, -1))\n    ev.append((d, 1))\n"
            "ev.sort()\ncur = best = 0\n"
            "for _, delta in ev:\n    cur -= delta\n    if cur > best: best = cur\n"
            "print(best)\n"
        ),
    ),
}


def run_python_isolated(
    source_code: str, stdin_data: str, timeout_sec: float = 5.0
) -> tuple[bool, str]:
    """Execute Python code in an isolated child process (`python -I`, empty temp dir)."""
    with tempfile.TemporaryDirectory(prefix="tf_iso_") as tmpdir:
        script_path = Path(tmpdir) / "solution.py"
        script_path.write_text(source_code, encoding="utf-8")
        try:
            proc = subprocess.run(
                [sys.executable, "-I", str(script_path)],
                input=stdin_data,
                capture_output=True,
                text=True,
                cwd=tmpdir,
                env={},
                timeout=timeout_sec,
                check=False,
            )
        except subprocess.TimeoutExpired:
            return False, "<TIMEOUT>"
        if proc.returncode != 0:
            return False, f"<RC={proc.returncode}> {proc.stderr.strip()}"
        return True, proc.stdout.strip()


def verify_batch(bundle_path: Path) -> list[dict[str, object]]:
    raw = json.loads(bundle_path.read_text(encoding="utf-8"))
    AdminCurriculumImportRequest.model_validate(raw)

    problems_raw = raw.get("problems", [])
    results: list[dict[str, object]] = []
    for item in problems_raw:
        prob = AdminProblemCreateRequest.model_validate(item)
        py_variant = next((v for v in prob.variants if v.language_slug == "python"), None)
        if py_variant is None:
            raise ValueError(f"Problem {prob.slug} missing python variant")

        ref_passed = 0
        ref_failures: list[str] = []
        for tc in prob.test_cases:
            ok, out = run_python_isolated(py_variant.reference_solution, tc.input_data)
            expected = tc.expected_output.strip()
            if ok and out == expected:
                ref_passed += 1
            else:
                ref_failures.append(f"{tc.name}: expected={expected!r} got={out!r}")

        wrong_desc, wrong_code = COMMON_WRONG_SOLUTIONS[prob.slug]
        wrong_failed = 0
        for tc in prob.test_cases:
            ok, out = run_python_isolated(wrong_code, tc.input_data)
            if not ok or out != tc.expected_output.strip():
                wrong_failed += 1

        results.append(
            {
                "slug": prob.slug,
                "difficulty": prob.difficulty,
                "mode": prob.mode,
                "total_tests": len(prob.test_cases),
                "visible_tests": sum(1 for t in prob.test_cases if not t.is_hidden),
                "hidden_tests": sum(1 for t in prob.test_cases if t.is_hidden),
                "ref_passed": ref_passed,
                "ref_failures": ref_failures,
                "wrong_desc": wrong_desc,
                "wrong_failed_tests": wrong_failed,
            }
        )
    return results


def main() -> int:
    parser = argparse.ArgumentParser(description="Verify a Stage 4 problem batch")
    parser.add_argument("bundle", type=Path, help="Path to batch JSON file")
    args = parser.parse_args()

    results = verify_batch(args.bundle)
    all_ok = True
    print(f"{'Slug':34} {'Diff':12} {'Ref':8} {'WrongFail':10} {'Status'}")
    print("-" * 78)
    for r in results:
        ref_ok = r["ref_passed"] == r["total_tests"]
        wrong_ok = int(r["wrong_failed_tests"]) >= 1  # type: ignore[arg-type]
        status = "PASS" if (ref_ok and wrong_ok) else "FAIL"
        if not (ref_ok and wrong_ok):
            all_ok = False
        print(
            f"{r['slug']!s:34} {r['difficulty']!s:12} "
            f"{r['ref_passed']}/{r['total_tests']:<6} "
            f"{r['wrong_failed_tests']}/{r['total_tests']:<8} {status}"
        )
        if r["ref_failures"]:
            print("  REF FAILURES:", r["ref_failures"])
    return 0 if all_ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
