"""Verify Stage 4 Python reference cases on the same Python 3.8 family as Judge0."""
import json
import subprocess
import sys
from pathlib import Path

root = Path(__file__).resolve().parents[2]
total = 0
problems = 0
for path in sorted((root / "backend/content/stage4").glob("batch_*_problems.json")):
    data = json.loads(path.read_text(encoding="utf-8"))
    for problem in data["problems"]:
        for variant in problem["variants"]:
            if variant["language_slug"] != "python":
                continue
            for field in ("starter_code", "reference_solution"):
                compile(variant[field], problem["slug"] + ":" + field, "exec")
            for case in problem["test_cases"]:
                proc = subprocess.run(
                    [sys.executable, "-I", "-c", variant["reference_solution"]],
                    input=case["input_data"], capture_output=True, text=True, timeout=8,
                )
                assert proc.returncode == 0 and proc.stdout.strip() == case["expected_output"].strip(), (
                    problem["slug"], case["name"], "reference did not pass"
                )
                total += 1
            if problem["mode"] == "debugging":
                bad = variant["buggy_starter_code"]
                broken = False
                for case in problem["test_cases"]:
                    proc = subprocess.run(
                        [sys.executable, "-I", "-c", bad],
                        input=case["input_data"], capture_output=True, text=True, timeout=8,
                    )
                    broken |= proc.returncode != 0 or proc.stdout.strip() != case["expected_output"].strip()
                assert broken, (problem["slug"], "buggy starter unexpectedly passes")
            problems += 1
assert (problems, total) == (90, 540), (problems, total)
print(f"Python {sys.version.split()[0]}: {problems}/90 problems, {total}/540 reference cases PASS")
