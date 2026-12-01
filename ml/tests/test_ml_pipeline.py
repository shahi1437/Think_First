import json
from pathlib import Path

import joblib
import pandas as pd

from ml.preprocessing.features import (
    ERROR_TAXONOMY,
    ExecutionSample,
    build_feature_document,
)
from ml.tools.export_consented_student_dataset import (
    pseudonymize_student_id,
    sanitize_source_code,
)
from ml.tools.validate_and_label import relabel_sample, validate_dataset


def test_dataset_and_model_artifact_exist_and_predict_valid_classes() -> None:
    repo_root = Path(__file__).resolve().parents[2]
    csv_path = repo_root / "ml" / "datasets" / "python_errors_v1.csv"
    artifact_path = repo_root / "ml" / "artifacts" / "error_classifier_v1.joblib"

    assert csv_path.exists(), "Validated dataset CSV must exist"
    assert artifact_path.exists(), "Trained model artifact joblib must exist"

    validation = validate_dataset(csv_path)
    assert validation["valid"] is True, validation
    assert validation["cv_family_leakage_count"] == 0
    assert validation["data_origins"] == {"controlled_synthetic": validation["rows"]}

    df = pd.read_csv(csv_path)
    assert len(df) >= 350
    assert df["program_family"].nunique() >= 50
    assert set(df["label"].unique()).issubset(set(ERROR_TAXONOMY))
    assert len(set(df["label"].unique())) == len(ERROR_TAXONOMY)

    bundle = joblib.load(artifact_path)
    pipe = bundle["pipeline"]
    sample = ExecutionSample(
        source_code=(
            "def total_range(a, b):\n"
            "    s = 0\n"
            "    for i in range(a, b):\n"
            "        s += i\n"
            "    return s\n"
        ),
        verdict="wrong_answer",
        stdout_actual="7",
        stdout_expected="12",
        passed_tests=0,
        total_tests=2,
    )
    doc = build_feature_document(sample)
    pred = pipe.predict([doc])[0]
    probs = pipe.predict_proba([doc])[0]
    assert pred in ERROR_TAXONOMY
    assert abs(float(sum(probs)) - 1.0) < 1e-5


def test_dataset_relabel_and_student_pii_sanitization(tmp_path: Path) -> None:
    sample_csv = tmp_path / "student_pending.csv"
    pd.DataFrame(
        [
            {
                "sample_id": "stu_sub_001",
                "program_family": "problem_sum_even",
                "label": "logic_error",
                "source_code": "def f(x):\n    return x > 0\n",
                "verdict": "wrong_answer",
                "passed_tests": 1,
                "total_tests": 3,
                "data_origin": "real_student_consented",
                "license": "ThinkFirst-Consented-Student-Data-v1",
                "review_status": "pending_human_label",
            }
        ]
    ).to_csv(sample_csv, index=False)

    val_before = validate_dataset(
        sample_csv, require_all_classes=False, min_families_for_cv=99
    )
    assert val_before["valid"] is True

    updated = relabel_sample(
        sample_csv,
        sample_id="stu_sub_001",
        new_label="condition_error",
        reviewer="instructor@thinkfirst.edu",
    )
    assert updated["old_label"] == "logic_error"
    assert updated["new_label"] == "condition_error"
    assert updated["review_status"] == "human_verified"

    cleaned = sanitize_source_code(
        "# contact alice@example.com or https://secret.local/a\nprint(1)"
    )
    assert "alice@example.com" not in cleaned
    assert "https://secret.local/a" not in cleaned
    assert "<redacted-email>" in cleaned
    assert "<redacted-url>" in cleaned

    pseudo1 = pseudonymize_student_id("user-123", "salt-a")
    pseudo2 = pseudonymize_student_id("user-123", "salt-a")
    pseudo3 = pseudonymize_student_id("user-123", "salt-b")
    assert pseudo1 == pseudo2
    assert pseudo1 != pseudo3
    assert "user-123" not in pseudo1


def test_multi_model_eval_report_and_external_benchmark() -> None:
    repo_root = Path(__file__).resolve().parents[2]
    eval_path = repo_root / "ml" / "evaluation" / "eval_report_v1.json"
    assert eval_path.exists()
    report = json.loads(eval_path.read_text(encoding="utf-8"))
    assert report["family_leakage_count"] == 0
    assert len(report["models"]) >= 6
    assert report["selected_model"] in report["models"]
    assert report["cv_5fold_selected_macro_f1"]["mean"] >= 0.78


def test_rag_evaluation_default_threshold_022_and_multilanguage_ood_rejection() -> None:
    from ml.evaluation.evaluate_rag import run_rag_evaluation

    report = run_rag_evaluation()
    assert report["corpus_documents"] == 26
    assert report["corpus_chunks"] >= 45
    assert set(report["languages_covered"]) == {
        "c",
        "cpp",
        "java",
        "javascript",
        "python",
    }
    assert report["similarity_threshold"] == 0.22
    assert report["hit_at_1"] == 1.0
    assert report["hit_at_3"] == 1.0
    assert report["mrr"] == 1.0
    assert report["no_match_rejection_rate"] == 1.0


def test_non_finite_numeric_stdout_and_delimiter_preserving_pii_redaction(
    tmp_path: Path,
) -> None:
    # Non-finite float outputs ("inf", "nan") must not crash feature extraction
    sample = ExecutionSample(
        source_code="print(float('inf'))\n",
        verdict="wrong_answer",
        stdout_actual="inf",
        stdout_expected="nan",
        passed_tests=0,
        total_tests=1,
    )
    doc = build_feature_document(sample)
    assert "verdict_wrong_answer" in doc

    # Delimiter-preserving URL redaction keeps surrounding quotes/parens intact
    cleaned = sanitize_source_code(
        'url = ("https://example.com/path"), email = "a@b.org"'
    )
    assert '"<redacted-url>"' in cleaned
    assert '"<redacted-email>"' in cleaned
    assert "(" in cleaned and ")" in cleaned

    # Atomic relabel preserves literal "NULL" strings instead of coercing to NaN
    csv_file = tmp_path / "null_literal.csv"
    pd.DataFrame(
        [
            {
                "sample_id": "s1",
                "program_family": "fam1",
                "label": "logic_error",
                "source_code": "print('NULL')",
                "verdict": "wrong_answer",
                "stdout_actual": "NULL",
                "passed_tests": 0,
                "total_tests": 1,
                "data_origin": "real_student_consented",
                "license": "ThinkFirst-Consented-Student-Data-v1",
                "review_status": "pending_human_label",
            }
        ]
    ).to_csv(csv_file, index=False)
    relabel_sample(
        csv_file, sample_id="s1", new_label="condition_error", reviewer="rev"
    )
    reloaded = pd.read_csv(csv_file, dtype=str, keep_default_na=False)
    assert reloaded.loc[0, "stdout_actual"] == "NULL"
    assert reloaded.loc[0, "label"] == "condition_error"


def test_quixbugs_license_python_audit_recommendations_and_multilang_eval() -> None:
    repo_root = Path(__file__).resolve().parents[2]
    assert (
        repo_root / "ml" / "datasets" / "public_curated_quixbugs_v1.LICENSE.txt"
    ).exists()

    audit_path = repo_root / "ml" / "evaluation" / "python_ml_audit_v1.json"
    assert audit_path.exists()
    audit = json.loads(audit_path.read_text(encoding="utf-8"))
    assert audit["holdout_accuracy"] >= 0.85
    assert (
        audit["real_student_consented_status"]["ready_for_supervised_real_retraining"]
        is False
    )

    rec_path = repo_root / "ml" / "evaluation" / "recommendation_eval_v1.json"
    assert rec_path.exists()
    rec = json.loads(rec_path.read_text(encoding="utf-8"))
    assert rec["entry_track_accuracy"] == 1.0
    assert rec["title_cleanliness_rate"] == 1.0
    assert rec["priority_ordering_accuracy"] == 1.0
    assert rec["time_budget_adherence_rate"] == 1.0
    assert rec["language_scoping_isolation_rate"] == 1.0

    ml_path = repo_root / "ml" / "evaluation" / "multilang_eval_v1.json"
    assert ml_path.exists()
    ml_eval = json.loads(ml_path.read_text(encoding="utf-8"))
    assert set(ml_eval["languages"].keys()) == {"javascript", "c", "cpp", "java"}
    for lang, info in ml_eval["languages"].items():
        assert info["family_leakage_count"] == 0
        assert (
            info["production_deployment_status"]
            == "retained_rule_based_until_real_student_validation"
        )
        assert (repo_root / info["candidate_artifact"]).exists(), (
            f"Missing candidate for {lang}"
        )


def test_judge0_connection_security_and_status_classification() -> None:
    import pytest

    from ml.multilang.generate_multilang_datasets import (
        classify_judge0_status,
        resolve_judge0_connection,
    )

    # 1. Loopback HTTP allowed with self-hosted token
    url, hdrs = resolve_judge0_connection("http://127.0.0.1:2359/", "local-secret")
    assert url == "http://127.0.0.1:2359"
    assert hdrs == {"X-Auth-Token": "local-secret"}

    url2, hdrs2 = resolve_judge0_connection("http://localhost:2359", "local-secret")
    assert url2 == "http://localhost:2359"
    assert hdrs2 == {"X-Auth-Token": "local-secret"}

    # 2. Remote self-hosted HTTPS allowed with token
    url3, hdrs3 = resolve_judge0_connection("https://judge0.internal.example", "tok123")
    assert url3 == "https://judge0.internal.example"
    assert hdrs3 == {"X-Auth-Token": "tok123"}

    # 3. Public ce.judge0.com (including trailing-dot FQDN) MUST NEVER receive self-hosted auth token
    for pub_url in ("https://ce.judge0.com", "https://ce.judge0.com."):
        url4, hdrs4 = resolve_judge0_connection(pub_url, "leaked-token")
        assert url4 == pub_url
        assert hdrs4 == {}

    # 4. Non-loopback HTTP MUST be rejected (and error message must NOT leak token)
    with pytest.raises(ValueError) as exc_info:
        resolve_judge0_connection("http://judge0.example:2359", "super-secret-tok")
    assert "super-secret-tok" not in str(exc_info.value)

    with pytest.raises(ValueError):
        resolve_judge0_connection("http://ce.judge0.com", "super-secret-tok")

    with pytest.raises(ValueError):
        resolve_judge0_connection("ftp://127.0.0.1:2359", "")

    # 5. Judge0 status classification: 13 (Internal Error) & 14 MUST be infrastructure_error
    assert classify_judge0_status(1) == "in_progress"
    assert classify_judge0_status(2) == "in_progress"
    assert classify_judge0_status(3) == "ok"
    assert classify_judge0_status(4) == "wrong_answer"
    assert classify_judge0_status(5) == "time_limit_exceeded"
    assert classify_judge0_status(6) == "compilation_error"
    for rt_id in (7, 8, 9, 10, 11, 12):
        assert classify_judge0_status(rt_id) == "runtime_error"
    assert classify_judge0_status(13) == "infrastructure_error"
    assert classify_judge0_status(14) == "infrastructure_error"
    assert classify_judge0_status(99) == "infrastructure_error"


def test_student_privacy_ipv6_semicolon_urls_and_secret_redaction() -> None:
    samples = [
        'const u1 = "https://[2001:db8::1]/reset?token=secret123";',
        'const u2 = "https://[2001:db8::1]:8443/api;session=abc?x=1";',
        'const u3 = "https://example.test/reset;token=secret123";',
        'const u4 = "http://192.168.1.5:8080/login?user=alice";',
        'const auth = "Bearer eyJhbGciOiJIUzI1NiJ9.payload12345.sig67890";',
        'api_key = "sk-live-secretvalue1234567890"',
        'config = {"password": "my;semi\\"quoted!pass"}',
        "password = 'plain;semicolon_pass'",
    ]
    joined = "\n".join(samples)
    cleaned = sanitize_source_code(joined)
    for leaked in (
        "secret123",
        "2001:db8::1",
        "session=abc",
        "192.168.1.5",
        "eyJhbGciOiJIUzI1NiJ9",
        "sk-live-secretvalue1234567890",
        "my;semi",
        "quoted!pass",
        "plain;semicolon_pass",
    ):
        assert leaked not in cleaned, f"Sensitive data leaked: {leaked} in {cleaned}"
    assert '"<redacted-url>";' in cleaned
    assert '{"password": "<redacted-secret>"}' in cleaned
    assert "password = '<redacted-secret>'" in cleaned


def test_quixbugs_uses_pinned_commit_without_master_lookup() -> None:
    import httpx

    from ml.tools.import_public_quixbugs import (
        PINNED_COMMIT_SHA,
        resolve_pinned_commit_and_license,
    )

    requested_urls: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        requested_urls.append(url)
        if request.url.path.endswith("/license"):
            assert request.url.params.get("ref") == PINNED_COMMIT_SHA
            return httpx.Response(200, json={"license": {"spdx_id": "MIT"}})
        if f"/{PINNED_COMMIT_SHA}/LICENSE" in url:
            return httpx.Response(200, text="MIT License\n")
        return httpx.Response(404)

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        sha, spdx, lic = resolve_pinned_commit_and_license(client)

    assert sha == PINNED_COMMIT_SHA
    assert spdx == "MIT"
    assert "MIT" in lic
    assert not any("/commits/master" in u for u in requested_urls)


def test_multilang_csv_preserves_literal_nan_null_and_empty_outputs(
    tmp_path: Path,
) -> None:
    from ml.multilang.features import build_multilang_feature_document
    from ml.multilang.train_multilang import _row_to_sample

    csv_file = tmp_path / "js_nan_check.csv"
    pd.DataFrame(
        [
            {
                "source_code": "console.log([1][2] + 1);",
                "verdict": "wrong_answer",
                "stderr": "",
                "compile_output": "",
                "stdout_actual": "NaN",
                "stdout_expected": "2",
                "passed_tests": 0,
                "total_tests": 2,
            },
            {
                "source_code": "console.log(null);",
                "verdict": "wrong_answer",
                "stderr": "",
                "compile_output": "",
                "stdout_actual": "null",
                "stdout_expected": "2",
                "passed_tests": 0,
                "total_tests": 2,
            },
            {
                "source_code": "function f() {}",
                "verdict": "wrong_answer",
                "stderr": "",
                "compile_output": "",
                "stdout_actual": "",
                "stdout_expected": "2",
                "passed_tests": 0,
                "total_tests": 2,
            },
        ]
    ).to_csv(csv_file, index=False)

    reloaded = pd.read_csv(csv_file, dtype=str, keep_default_na=False)
    samples = [_row_to_sample(r) for r in reloaded.to_dict(orient="records")]
    assert samples[0].stdout_actual == "NaN"
    assert samples[1].stdout_actual == "null"
    assert samples[2].stdout_actual == ""

    doc_nan = build_multilang_feature_document(samples[0], "javascript")
    doc_empty = build_multilang_feature_document(samples[2], "javascript")
    assert "output_is_nan" in doc_nan
    assert "output_empty" not in doc_nan
    assert "output_empty" in doc_empty


def test_production_recommendation_evaluation_uses_daily_plan_service() -> None:
    from ml.evaluation.evaluate_recommendations import run_recommendation_evaluation

    report = run_recommendation_evaluation(write_reports=False)
    assert report["evaluation_engine"] == "production_DailyPlanService._build_tasks"
    assert report["cohorts_evaluated"] >= 7
    assert report["entry_track_accuracy"] == 1.0
    assert report["title_cleanliness_rate"] == 1.0
    assert report["priority_ordering_accuracy"] == 1.0
    assert report["time_budget_adherence_rate"] == 1.0
    assert report["language_scoping_isolation_rate"] == 1.0
    # Evidence-derived targeting must honestly score general-practice fill tasks
    # below 1.0 when they do not match an explicit weak/due skill
    java_cohort = next(
        c for c in report["cohorts"] if c["cohort_id"] == "retention_and_weak_java"
    )
    assert java_cohort["evidence_backed_skills"] == ["functions", "indexing"]
    assert java_cohort["targeting_precision"] < 1.0
    assert 0.5 <= report["mean_skill_targeting_precision"] <= 1.0


def test_ml_evaluation_report_uses_accurate_4fold_inner_cv_labels() -> None:
    repo_root = Path(__file__).resolve().parents[2]
    md = (repo_root / "docs" / "ai" / "ml-evaluation-report.md").read_text(
        encoding="utf-8"
    )
    assert "4-Fold Inner Grouped CV Macro F1" in md
    assert "Selected Model 4-Fold Inner Grouped CV Folds:" in md
    assert "5-Fold CV Macro F1" not in md


def test_multilang_generator_preserves_existing_csv_when_all_rows_drop(
    tmp_path: Path, monkeypatch: object
) -> None:
    import asyncio

    import ml.multilang.generate_multilang_datasets as gen_mod

    existing_csv = tmp_path / "javascript_errors_v1.csv"
    existing_meta = tmp_path / "javascript_errors_v1_metadata.json"
    existing_csv.write_text("sample_id,label\ns1,logic_error\n", encoding="utf-8")
    existing_meta.write_text('{"validated_samples": 1}', encoding="utf-8")

    async def _fake_validate(
        *args: object, **kwargs: object
    ) -> tuple[list[dict[str, object]], list[dict[str, str]]]:
        _ = (args, kwargs)
        return [], [
            {"family_id": "js_01", "mutation": "m1", "reason": "infrastructure_error"}
        ]

    monkeypatch.setattr(gen_mod, "_validate_language_families", _fake_validate)  # type: ignore[attr-defined]
    monkeypatch.setenv("JUDGE0_BASE_URL", "http://127.0.0.1:2359")  # type: ignore[attr-defined]

    summaries = asyncio.run(gen_mod.generate_all_multilang_datasets(tmp_path))
    assert summaries["javascript"]["skipped_write"] is True
    assert (
        existing_csv.read_text(encoding="utf-8") == "sample_id,label\ns1,logic_error\n"
    )
    assert existing_meta.read_text(encoding="utf-8") == '{"validated_samples": 1}'


def test_student_privacy_redacts_pem_and_triple_quoted_secrets() -> None:
    """CR-12: Multi-line triple-quoted secrets and PEM blocks must be fully redacted."""
    pem = (
        'private_key = """-----BEGIN RSA PRIVATE KEY-----\n'
        "MIIEowIBAAKCAQEAsecretline1\n"
        "MIIEowIBAAKCAQEAsecretline2\n"
        '-----END RSA PRIVATE KEY-----"""\n'
        "secret_key = '''multi\nline\nsecret_value_123'''\n"
    )
    cleaned = sanitize_source_code(pem)
    assert "secretline1" not in cleaned
    assert "secretline2" not in cleaned
    assert "secret_value_123" not in cleaned
    assert "BEGIN RSA PRIVATE KEY" not in cleaned


def test_export_db_url_normalization_and_multilang_singleton_class_fallback() -> None:
    """CR-13 & CR-28: PgBouncer URL normalization and probabilistic fallback for min_class_count=1."""
    from ml.multilang.train_multilang import _candidates
    from ml.tools.export_consented_student_dataset import (
        normalize_async_db_url_and_connect_args,
    )

    url, connect_args = normalize_async_db_url_and_connect_args(
        "postgresql://user:pass@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres?sslmode=require"
    )
    assert url.startswith("postgresql+asyncpg://")
    assert "sslmode=" not in url
    assert connect_args.get("statement_cache_size") == 0
    assert "ssl" in connect_args

    # CR-28: LinearSVC candidate falls back to probabilistic classifier when min_class_count == 1
    _, builder = _candidates()["tfidf_calibrated_linear_svc"]
    pipe = builder(1)
    assert hasattr(pipe, "predict_proba")


def test_ml_sanitizer_secret_assign_order_trailing_backslash_and_linear_time() -> None:
    """PR #16 CR4-10: Unterminated trailing-backslash triple quotes & prefixed secret tails."""
    import time

    # 1. Secret assignment containing a token prefix + non-word suffix must redact the full tail
    raw_pat = "password=github_pat_AAAAAAAAAAAAAAAAAAAAAAAA!orchard_value_123"
    cleaned_pat = sanitize_source_code(raw_pat)
    assert "github_pat_" not in cleaned_pat
    assert "orchard_value_123" not in cleaned_pat

    # 2. Unterminated triple-quoted secrets ending in a trailing backslash must still redact
    raw_dq = 'password = """orchard_value_123\\'
    raw_sq = "password = '''orchard_value_456\\"
    assert "orchard_value_123" not in sanitize_source_code(raw_dq)
    assert "orchard_value_456" not in sanitize_source_code(raw_sq)

    # 3. Pathological backslash tail stays linear-time (no ReDoS)
    t0 = time.monotonic()
    _ = sanitize_source_code('password = """' + ("\\" * 64))
    assert time.monotonic() - t0 < 0.25


