"""Stage 4 Batch 1 verification tests: schema + bilingual content + isolated runner execution."""

from __future__ import annotations

from pathlib import Path

from scripts.verify_problem_batch import verify_batch

BATCH_1_PATH = Path(__file__).resolve().parents[1] / "content" / "stage4" / "batch_01_problems.json"


def test_stage4_batch1_all_10_problems_pass_reference_and_reject_common_wrong() -> None:
    assert BATCH_1_PATH.exists(), "Batch 1 JSON bundle must exist"
    results = verify_batch(BATCH_1_PATH)
    assert len(results) == 10

    for r in results:
        assert r["visible_tests"] >= 2, f"{r['slug']} needs >=2 visible tests"
        assert r["hidden_tests"] >= 4, f"{r['slug']} needs >=4 hidden tests"
        assert r["ref_passed"] == r["total_tests"], (
            f"Reference solution failed for {r['slug']}: {r['ref_failures']}"
        )
        assert int(r["wrong_failed_tests"]) >= 1, (  # type: ignore[arg-type]
            f"Common wrong solution unexpectedly passed all tests for {r['slug']}"
        )
