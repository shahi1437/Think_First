"""Stage 4 Batches 3-9 verification: 70 original bilingual problems (420 test cases)."""

from __future__ import annotations

import json
import subprocess
import sys
import tempfile
from pathlib import Path

from app.schemas.admin import AdminCurriculumImportRequest
from app.schemas.problems import AdminProblemCreateRequest

CONTENT_DIR = Path(__file__).resolve().parents[1] / "content" / "stage4"
WRONG_PATH = Path(__file__).resolve().parent / "stage4_batches_3_to_9_wrong_solutions.json"


def _run_python_isolated(
    source_code: str, stdin_data: str, timeout_sec: float = 5.0
) -> tuple[bool, str]:
    with tempfile.TemporaryDirectory(prefix="tf_iso_s4_") as tmpdir:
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


def test_stage4_batches_3_to_9_all_70_problems_verified_in_isolated_runner() -> None:
    wrong_map: dict[str, str] = json.loads(WRONG_PATH.read_text(encoding="utf-8"))
    seen_slugs: set[str] = set()
    total_problems = 0

    for batch_num in range(3, 10):
        batch_path = CONTENT_DIR / f"batch_{batch_num:02d}_problems.json"
        assert batch_path.exists(), f"Missing {batch_path}"
        raw = json.loads(batch_path.read_text(encoding="utf-8"))
        AdminCurriculumImportRequest.model_validate(raw)

        problems = [AdminProblemCreateRequest.model_validate(p) for p in raw["problems"]]
        assert len(problems) == 10, f"Batch {batch_num} must have 10 problems"

        for prob in problems:
            assert prob.slug not in seen_slugs, f"Duplicate slug {prob.slug}"
            seen_slugs.add(prob.slug)
            total_problems += 1

            visible = sum(1 for t in prob.test_cases if not t.is_hidden)
            hidden = sum(1 for t in prob.test_cases if t.is_hidden)
            assert visible >= 2 and hidden >= 4, f"{prob.slug} needs >=2 visible and >=4 hidden"
            assert "## বাংলা" in prob.statement_md and "## English" in prob.statement_md

            py_var = next(v for v in prob.variants if v.language_slug == "python")
            for tc in prob.test_cases:
                ok, out = _run_python_isolated(py_var.reference_solution, tc.input_data)
                assert ok and out == tc.expected_output.strip(), (
                    f"Reference failed on {prob.slug}/{tc.name}: "
                    f"expected={tc.expected_output!r} got={out!r}"
                )

            wrong_code = wrong_map[prob.slug]
            wrong_failed = False
            for tc in prob.test_cases:
                ok, out = _run_python_isolated(wrong_code, tc.input_data)
                if not ok or out != tc.expected_output.strip():
                    wrong_failed = True
                    break
            assert wrong_failed, f"Common wrong solution passed all tests for {prob.slug}"

    assert total_problems == 70
