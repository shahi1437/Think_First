"""Separate validated ML training & nested-CV evaluation pipelines for JS, C, C++, and Java.

Evaluates each language independently using strict Nested StratifiedGroupKFold
(outer unseen program families reserved exclusively for unbiased holdout evaluation;
inner CV strictly on training families for candidate selection) and benchmarks
every learned candidate against Think_First's production deterministic rule-based
classifier (`diagnose_non_python_submission`).

Promotion policy:
- Candidate artifacts are saved under `ml/artifacts/candidates/<lang>_error_classifier_v1.joblib`.
- Production inference for JS/C/C++/Java remains deterministic `rule_based` until
  real opt-in student submissions validate real-world generalization.
"""

from __future__ import annotations

import json
import sys
from collections import Counter
from collections.abc import Callable
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import joblib
import numpy as np
import pandas as pd
from sklearn.calibration import CalibratedClassifierCV
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, f1_score
from sklearn.model_selection import StratifiedGroupKFold
from sklearn.naive_bayes import ComplementNB
from sklearn.pipeline import FeatureUnion, Pipeline
from sklearn.svm import LinearSVC

REPO_ROOT = Path(__file__).resolve().parents[2]
BACKEND_DIR = REPO_ROOT / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.services.mentor.multilanguage_diagnosis import diagnose_non_python_submission

from ml.multilang.features import build_multilang_feature_document
from ml.preprocessing.features import ERROR_TAXONOMY, ExecutionSample

LANGUAGES = ("javascript", "c", "cpp", "java")


def _row_to_sample(row: dict[str, Any]) -> ExecutionSample:
    def _clean_text(val: Any) -> str:
        if val is None or (isinstance(val, float) and np.isnan(val)):
            return ""
        return str(val)

    return ExecutionSample(
        source_code=_clean_text(row.get("source_code")),
        verdict=_clean_text(row.get("verdict")),
        stderr=_clean_text(row.get("stderr")),
        compile_output=_clean_text(row.get("compile_output")),
        stdout_actual=_clean_text(row.get("stdout_actual")),
        stdout_expected=_clean_text(row.get("stdout_expected")),
        passed_tests=int(str(row["passed_tests"]).strip()),
        total_tests=int(str(row["total_tests"]).strip()),
    )


def _build_vectorizer() -> FeatureUnion:
    return FeatureUnion(
        [
            (
                "word_ngrams",
                TfidfVectorizer(
                    analyzer="word",
                    token_pattern=r"[A-Za-z_][A-Za-z0-9_]*|[!=<>]=|&&|\|\||[+\-*/%]=?|[:;(){}\[\]]",
                    ngram_range=(1, 2),
                    min_df=2,
                    sublinear_tf=True,
                ),
            ),
            (
                "char_ngrams",
                TfidfVectorizer(
                    analyzer="char_wb",
                    ngram_range=(3, 5),
                    min_df=2,
                    max_features=3500,
                    sublinear_tf=True,
                ),
            ),
        ]
    )


def _candidates() -> dict[str, tuple[str, Callable[[int], Pipeline]]]:
    def _build_linear_svc(min_class_count: int) -> Pipeline:
        base_svc = LinearSVC(C=1.0, class_weight="balanced", random_state=42)
        if min_class_count >= 2:
            clf: Any = CalibratedClassifierCV(
                estimator=base_svc,
                cv=min(3, min_class_count),
                method="sigmoid",
            )
        else:
            # LinearSVC lacks predict_proba; fall back to probabilistic LogisticRegression when a
            # class has <2 samples so evaluation & inference never raise AttributeError (CR-28).
            clf = LogisticRegression(
                C=1.0,
                max_iter=1000,
                class_weight="balanced",
                random_state=42,
            )
        return Pipeline([("features", _build_vectorizer()), ("clf", clf)])

    return {
        "tfidf_logistic_regression": (
            "TF-IDF + Logistic Regression",
            lambda _min_cls: Pipeline(
                [
                    ("features", _build_vectorizer()),
                    (
                        "clf",
                        LogisticRegression(
                            C=2.5,
                            max_iter=1000,
                            class_weight="balanced",
                            random_state=42,
                        ),
                    ),
                ]
            ),
        ),
        "tfidf_calibrated_linear_svc": (
            "TF-IDF + Calibrated LinearSVC",
            _build_linear_svc,
        ),
        "tfidf_complement_nb": (
            "TF-IDF + Complement Naive Bayes",
            lambda _min_cls: Pipeline(
                [
                    ("features", _build_vectorizer()),
                    ("clf", ComplementNB(alpha=0.5)),
                ]
            ),
        ),
    }


def train_and_evaluate_language(repo_root: Path, language_slug: str) -> dict[str, Any]:
    csv_path = repo_root / "ml" / "datasets" / f"{language_slug}_errors_v1.csv"
    if not csv_path.exists():
        raise FileNotFoundError(
            f"Missing dataset {csv_path}. Run python -m ml.multilang.generate_multilang_datasets first."
        )

    # Preserve literal strings such as JavaScript "NaN", "null", and "NA"
    df = pd.read_csv(csv_path, dtype=str, keep_default_na=False)
    records = df.to_dict(orient="records")
    samples = [_row_to_sample(r) for r in records]
    docs = [build_multilang_feature_document(s, language_slug) for s in samples]
    labels = [str(r["label"]) for r in records]
    groups = [str(r["program_family"]) for r in records]

    # Strict Nested Group CV: outer 4-fold splits reserve 25% unseen families for final holdout
    outer_sgkf = StratifiedGroupKFold(n_splits=4, shuffle=True, random_state=42)
    train_idx, test_idx = next(outer_sgkf.split(docs, labels, groups))
    train_fams = {groups[i] for i in train_idx}
    test_fams = {groups[i] for i in test_idx}
    assert train_fams.isdisjoint(test_fams), f"Family leakage in {language_slug}!"

    x_train = [docs[i] for i in train_idx]
    y_train = [labels[i] for i in train_idx]
    g_train = [groups[i] for i in train_idx]
    x_test = [docs[i] for i in test_idx]
    y_test = [labels[i] for i in test_idx]
    test_samples = [samples[i] for i in test_idx]

    # Production rule-based baseline evaluated on identical reserved holdout families
    rule_preds = [
        diagnose_non_python_submission(
            s, language_slug=language_slug
        ).predicted_error_code
        for s in test_samples
    ]
    rule_macro_f1 = round(
        float(f1_score(y_test, rule_preds, average="macro", zero_division=0)), 4
    )
    rule_acc = round(float(accuracy_score(y_test, rule_preds)), 4)

    inner_sgkf = StratifiedGroupKFold(n_splits=3, shuffle=True, random_state=42)
    inner_splits = list(inner_sgkf.split(x_train, y_train, g_train))

    model_results: dict[str, dict[str, Any]] = {
        "production_rule_based": {
            "display_name": "Production Rule-Based Baseline",
            "inner_cv_macro_f1_mean": None,
            "holdout_macro_f1": rule_macro_f1,
            "holdout_accuracy": rule_acc,
        }
    }

    best_key = ""
    best_inner = -1.0
    cands = _candidates()
    for key, (disp, builder) in cands.items():
        fold_f1s: list[float] = []
        for tr_i, va_i in inner_splits:
            fold_y_tr = [y_train[i] for i in tr_i]
            min_cls_fold = min(Counter(fold_y_tr).values())
            fp = builder(min_cls_fold)
            fp.fit([x_train[i] for i in tr_i], fold_y_tr)
            preds_va = list(fp.predict([x_train[i] for i in va_i]))
            fold_f1s.append(
                float(
                    f1_score(
                        [y_train[i] for i in va_i],
                        preds_va,
                        average="macro",
                        zero_division=0,
                    )
                )
            )
        inner_mean = round(float(np.mean(fold_f1s)), 4)

        min_cls_train = min(Counter(y_train).values())
        pipe = builder(min_cls_train)
        pipe.fit(x_train, y_train)
        preds_te = list(pipe.predict(x_test))
        holdout_f1 = round(
            float(f1_score(y_test, preds_te, average="macro", zero_division=0)), 4
        )
        holdout_acc = round(float(accuracy_score(y_test, preds_te)), 4)

        model_results[key] = {
            "display_name": disp,
            "inner_cv_macro_f1_mean": inner_mean,
            "inner_cv_macro_f1_std": round(float(np.std(fold_f1s)), 4),
            "holdout_macro_f1": holdout_f1,
            "holdout_accuracy": holdout_acc,
        }
        if inner_mean > best_inner:
            best_inner = inner_mean
            best_key = key

    # Fit candidate artifact on full language dataset (kept in candidates/, NOT auto-promoted)
    sel_name, sel_builder = cands[best_key]
    final_pipe = sel_builder(min(Counter(labels).values()))
    final_pipe.fit(docs, labels)

    cand_dir = repo_root / "ml" / "artifacts" / "candidates"
    cand_dir.mkdir(parents=True, exist_ok=True)
    cand_path = cand_dir / f"{language_slug}_error_classifier_v1.joblib"
    joblib.dump(
        {
            "model_version": f"{language_slug}-candidate-v1.0.0",
            "language_slug": language_slug,
            "dataset_version": f"{language_slug}_errors_v1",
            "data_origin": "controlled_synthetic",
            "selected_algorithm": best_key,
            "taxonomy": list(ERROR_TAXONOMY),
            "pipeline": final_pipe,
            "holdout_macro_f1": model_results[best_key]["holdout_macro_f1"],
            "promotion_status": "candidate_pending_real_student_validation",
        },
        cand_path,
    )

    sel_holdout = model_results[best_key]["holdout_macro_f1"]
    return {
        "language_slug": language_slug,
        "dataset_version": f"{language_slug}_errors_v1",
        "data_origin": "controlled_synthetic",
        "total_samples": len(df),
        "total_families": len(set(groups)),
        "train_families": len(train_fams),
        "test_families": len(test_fams),
        "family_leakage_count": 0,
        "selected_candidate": best_key,
        "selected_candidate_name": sel_name,
        "beats_rule_based_on_synthetic_holdout": sel_holdout > rule_macro_f1,
        "production_deployment_status": "retained_rule_based_until_real_student_validation",
        "candidate_artifact": str(cand_path.relative_to(repo_root)).replace("\\", "/"),
        "models": model_results,
    }


def train_all_multilang(repo_root: Path) -> dict[str, Any]:
    results = {lang: train_and_evaluate_language(repo_root, lang) for lang in LANGUAGES}
    summary = {
        "trained_at": datetime.now(UTC).isoformat(),
        "split_strategy": "Strict Nested StratifiedGroupKFold (outer 25% unseen holdout families; inner 3-fold CV strictly on train families)",
        "languages": results,
    }
    eval_path = repo_root / "ml" / "evaluation" / "multilang_eval_v1.json"
    eval_path.write_text(json.dumps(summary, indent=2), encoding="utf-8")
    _write_markdown(
        repo_root / "docs" / "ai" / "multilang-ml-evaluation-report.md", summary
    )
    return summary


def _write_markdown(path: Path, summary: dict[str, Any]) -> None:
    lines = [
        "# Multi-Language ML Training Pipelines Evaluation Report (JS, C, C++, Java)",
        "",
        f"- **Evaluated At (UTC):** `{summary['trained_at']}`",
        f"- **Split Strategy:** `{summary['split_strategy']}`",
        "- **Validation Engine:** All reference solutions and mutations were execution-validated inside isolated local Docker Judge0 CE (`data_origin = controlled_synthetic`).",
        "- **Deployment Policy:** Candidate artifacts are stored in `ml/artifacts/candidates/` and **NOT** deployed into production inference yet. Non-Python production diagnosis honestly retains deterministic `rule_based` diagnostics until real opt-in student submissions validate real-world generalization.",
        "",
        "## Per-Language Summary (Unbiased Unseen Holdout Families)",
        "",
        "| Language | Samples / Families | Production Rule-Based F1 | Selected Candidate | Inner CV F1 | Holdout Macro F1 | Holdout Acc | Status |",
        "| :--- | :---: | :---: | :--- | :---: | :---: | :---: | :--- |",
    ]
    for lang in LANGUAGES:
        r = summary["languages"][lang]
        rb = r["models"]["production_rule_based"]["holdout_macro_f1"]
        sel_m = r["models"][r["selected_candidate"]]
        lines.append(
            f"| `{lang}` | {r['total_samples']} / {r['total_families']} | {rb:.4f} | {r['selected_candidate_name']} | {sel_m['inner_cv_macro_f1_mean']:.4f} | **{sel_m['holdout_macro_f1']:.4f}** | {sel_m['holdout_accuracy']:.4f} | Candidate (awaiting real student data) |"
        )
    lines.extend(
        [
            "",
            "## Reproduction Commands",
            "```bash",
            "# 1. Execution-validate JS, C, C++, and Java datasets against isolated Docker Judge0",
            "python -m ml.multilang.generate_multilang_datasets",
            "",
            "# 2. Train & evaluate separate nested-CV candidate pipelines per language",
            "python -m ml.multilang.train_multilang",
            "```",
            "",
        ]
    )
    path.write_text("\n".join(lines), encoding="utf-8")


if __name__ == "__main__":
    print(json.dumps(train_all_multilang(REPO_ROOT), indent=2))
