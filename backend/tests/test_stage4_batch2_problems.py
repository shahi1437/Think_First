"""Stage 4 Batch 2 verification tests: schema + bilingual content + isolated runner execution."""

from __future__ import annotations

import json
import subprocess
import sys
import tempfile
from pathlib import Path

from app.schemas.admin import AdminCurriculumImportRequest
from app.schemas.problems import AdminProblemCreateRequest

BATCH_2_PATH = Path(__file__).resolve().parents[1] / "content" / "stage4" / "batch_02_problems.json"

COMMON_WRONG_SOLUTIONS_BATCH_2: dict[str, tuple[str, str]] = {
    "mango-box-remainder": (
        "Uses float division / instead of integer floor division //",
        "m = int(input())\nk = int(input())\nprint(m / k, m % k)\n",
    ),
    "mobile-data-pack-alert": (
        "Uses <= 100 and <= 500 instead of < 100 and < 500",
        (
            "mb = int(input())\n"
            "if mb == 0: print('Empty')\n"
            "elif mb <= 100: print('Low')\n"
            "elif mb <= 500: print('Medium')\n"
            "else: print('Plenty')\n"
        ),
    ),
    "savings-box-weekly-total": (
        "Forgets break and prints the LAST day instead of the FIRST day",
        (
            "goal = int(input())\ncoins = list(map(int, input().split()))\n"
            "total = 0\nans = -1\n"
            "for day, c in enumerate(coins, start=1):\n"
            "    total += c\n    if total >= goal:\n        ans = day\nprint(ans)\n"
        ),
    ),
    "debug-leap-year-festival": (
        "Original buggy starter code (ignores % 100 != 0 century rule)",
        "year = int(input())\nprint('Leap' if year % 4 == 0 else 'Normal')\n",
    ),
    "roll-number-reverse-roster": (
        "Filters by even VALUE instead of even 0-based INDEX",
        (
            "rolls = list(map(int, input().split()))\n"
            "print(' '.join(str(x) for x in reversed(rolls) if x % 2 == 0))\n"
        ),
    ),
    "bangla-vowel-tag-counter": (
        "Counts spaces and digits as consonants",
        ("t = input()\nv = sum(1 for c in t if c.lower() in 'aeiou')\nprint(v, len(t) - v)\n"),
    ),
    "debug-average-quiz-score": (
        "Original buggy starter code (drops ALL copies of minimum score)",
        (
            "nums = list(map(int, input().split()))\n"
            "low = min(nums)\n"
            "kept = [s for s in nums if s != low]\n"
            "print(sum(kept) // len(kept))\n"
        ),
    ),
    "electricity-slab-bill": (
        "Forgets fixed 50 taka meter charge",
        (
            "u = int(input())\n"
            "if u <= 50: b = u * 4\n"
            "elif u <= 150: b = 200 + (u - 50) * 6\n"
            "elif u <= 300: b = 800 + (u - 150) * 8\n"
            "else: b = 2000 + (u - 300) * 10\nprint(b)\n"
        ),
    ),
    "canteen-queue-longest-wait": (
        "Forgets to advance free_at to arrival when counter was idle",
        (
            "n = int(input())\nfree = mw = 0\n"
            "for _ in range(n):\n"
            "    a, s = map(int, input().split())\n"
            "    w = max(0, free - a)\n"
            "    mw = max(mw, w)\n"
            "    free += s\nprint(mw)\n"
        ),
    ),
    "exam-room-seat-scheduler": (
        "Sorts by START time instead of END time (fails long-interval trap)",
        (
            "n = int(input())\n"
            "iv = sorted(tuple(map(int, input().split())) for _ in range(n))\n"
            "c = 0\nlast = -1\n"
            "for s, e in iv:\n"
            "    if s >= last:\n        c += 1\n        last = e\nprint(c)\n"
        ),
    ),
}


def _run_python_isolated(
    source_code: str, stdin_data: str, timeout_sec: float = 5.0
) -> tuple[bool, str]:
    with tempfile.TemporaryDirectory(prefix="tf_iso_b2_") as tmpdir:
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


def test_stage4_batch2_all_10_problems_pass_reference_and_reject_common_wrong() -> None:
    assert BATCH_2_PATH.exists(), "Batch 2 JSON bundle must exist"
    raw = json.loads(BATCH_2_PATH.read_text(encoding="utf-8"))
    AdminCurriculumImportRequest.model_validate(raw)

    problems = [AdminProblemCreateRequest.model_validate(p) for p in raw["problems"]]
    assert len(problems) == 10

    for prob in problems:
        visible = sum(1 for t in prob.test_cases if not t.is_hidden)
        hidden = sum(1 for t in prob.test_cases if t.is_hidden)
        assert visible >= 2, f"{prob.slug} needs >=2 visible tests"
        assert hidden >= 4, f"{prob.slug} needs >=4 hidden tests"
        assert "## বাংলা" in prob.statement_md and "## English" in prob.statement_md

        py_var = next(v for v in prob.variants if v.language_slug == "python")
        for tc in prob.test_cases:
            ok, out = _run_python_isolated(py_var.reference_solution, tc.input_data)
            assert ok and out == tc.expected_output.strip(), (
                f"Reference failed on {prob.slug}/{tc.name}: "
                f"expected={tc.expected_output!r} got={out!r}"
            )

        _, wrong_code = COMMON_WRONG_SOLUTIONS_BATCH_2[prob.slug]
        wrong_failures = sum(
            1
            for tc in prob.test_cases
            if (lambda res: not res[0] or res[1] != tc.expected_output.strip())(
                _run_python_isolated(wrong_code, tc.input_data)
            )
        )
        assert wrong_failures >= 1, (
            f"Common wrong solution unexpectedly passed all tests for {prob.slug}"
        )
