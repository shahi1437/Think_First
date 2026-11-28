"""Deep calibration, selective-accuracy, and OOD audit for Python ML error classifier."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import joblib
import numpy as np
import pandas as pd
from sklearn.model_selection import StratifiedGroupKFold

from ml.preprocessing.features import ERROR_TAXONOMY, build_feature_document
from ml.training.train import (
    DATASET_VERSION,
    PUBLIC_BENCHMARK_VERSION,
    _candidate_factories,
    _row_to_sample,
)


def compute_ece(
    confidences: np.ndarray, correct: np.ndarray, n_bins: int = 10
) -> float:
    """Compute Expected Calibration Error (ECE) over equal-width probability bins."""
    if len(confidences) == 0:
        return 0.0
    bins = np.linspace(0.0, 1.0, n_bins + 1)
    ece = 0.0
    n = float(len(confidences))
    for i in range(n_bins):
        lo, hi = bins[i], bins[i + 1]
        mask = (confidences >= lo) & (
            confidences <= hi if i == n_bins - 1 else confidences < hi
        )
        if not np.any(mask):
            continue
        bin_acc = float(np.mean(correct[mask]))
        bin_conf = float(np.mean(confidences[mask]))
        ece += (float(np.sum(mask)) / n) * abs(bin_acc - bin_conf)
    return round(float(ece), 4)


def compute_multiclass_brier(
    probs: np.ndarray, y_true: list[str], classes: list[str]
) -> float:
    """Compute mean multi-class Brier score."""
    idx_map = {c: i for i, c in enumerate(classes)}
    one_hot = np.zeros_like(probs, dtype=float)
    for row_i, lbl in enumerate(y_true):
        if lbl in idx_map:
            one_hot[row_i, idx_map[lbl]] = 1.0
    return round(float(np.mean(np.sum((probs - one_hot) ** 2, axis=1))), 4)


def run_python_ml_audit(repo_root: Path) -> dict[str, Any]:
    artifact_path = repo_root / "ml" / "artifacts" / "error_classifier_v1.joblib"
    bundle = joblib.load(artifact_path)
    selected_alg = str(bundle.get("selected_algorithm", "tfidf_calibrated_linear_svc"))

    csv_path = repo_root / "ml" / "datasets" / f"{DATASET_VERSION}.csv"
    df = pd.read_csv(csv_path)
    records = df.to_dict(orient="records")
    samples = [_row_to_sample(r) for r in records]
    docs = [build_feature_document(s) for s in samples]
    labels = [str(r["label"]) for r in records]
    groups = [str(r["program_family"]) for r in records]

    # Fit strictly on outer train families to audit unbiased calibration on unseen holdout families
    outer_sgkf = StratifiedGroupKFold(n_splits=5, shuffle=True, random_state=42)
    train_idx, test_idx = next(outer_sgkf.split(docs, labels, groups))
    _, builder = _candidate_factories()[selected_alg]
    holdout_pipe = builder()
    holdout_pipe.fit([docs[i] for i in train_idx], [labels[i] for i in train_idx])

    x_test = [docs[i] for i in test_idx]
    y_test = [labels[i] for i in test_idx]
    probs = np.asarray(holdout_pipe.predict_proba(x_test), dtype=float)
    classes = list(holdout_pipe.classes_)
    pred_idx = np.argmax(probs, axis=1)
    y_pred = [str(classes[i]) for i in pred_idx]
    top_conf = np.max(probs, axis=1)
    correct = np.asarray(
        [p == t for p, t in zip(y_pred, y_test, strict=True)], dtype=float
    )

    sorted_probs = np.sort(probs, axis=1)
    margins = sorted_probs[:, -1] - sorted_probs[:, -2]

    threshold_curve: list[dict[str, Any]] = []
    for thr in (0.45, 0.55, 0.65, 0.75):
        accepted = (top_conf >= thr) & (margins >= 0.12)
        cov = float(np.mean(accepted))
        sel_acc = float(np.mean(correct[accepted])) if np.any(accepted) else None
        threshold_curve.append(
            {
                "threshold": thr,
                "coverage": round(cov, 4),
                "accepted_samples": int(np.sum(accepted)),
                "selective_accuracy": round(sel_acc, 4)
                if sel_acc is not None
                else None,
            }
        )

    # Top error pairs on unseen holdout families
    misclassifications: dict[str, int] = {}
    for t, p in zip(y_test, y_pred, strict=True):
        if t != p:
            pair = f"{t} -> {p}"
            misclassifications[pair] = misclassifications.get(pair, 0) + 1
    top_confusions = sorted(
        misclassifications.items(), key=lambda kv: kv[1], reverse=True
    )[:8]

    # Check real consented student dataset status honestly (never fabricate)
    real_csv = repo_root / "ml" / "datasets" / "real_student_consented.csv"
    real_rows = 0
    real_verified = 0
    if real_csv.exists():
        rdf = pd.read_csv(real_csv)
        real_rows = len(rdf)
        if "review_status" in rdf.columns:
            real_verified = int((rdf["review_status"] == "human_verified").sum())

    # QuixBugs MIT external calibration check
    ext_csv = repo_root / "ml" / "datasets" / f"{PUBLIC_BENCHMARK_VERSION}.csv"
    ext_summary: dict[str, Any] | None = None
    if ext_csv.exists():
        edf = pd.read_csv(ext_csv)
        e_docs = [
            build_feature_document(_row_to_sample(r))
            for r in edf.to_dict(orient="records")
        ]
        e_true = [str(r["label"]) for r in edf.to_dict(orient="records")]
        full_pipe = bundle["pipeline"]
        e_probs = np.asarray(full_pipe.predict_proba(e_docs), dtype=float)
        e_classes = list(full_pipe.classes_)
        e_pred = [str(e_classes[i]) for i in np.argmax(e_probs, axis=1)]
        e_conf = np.max(e_probs, axis=1)
        e_corr = np.asarray(
            [p == t for p, t in zip(e_pred, e_true, strict=True)], dtype=float
        )
        ext_summary = {
            "samples": len(edf),
            "accuracy": round(float(np.mean(e_corr)), 4),
            "mean_confidence": round(float(np.mean(e_conf)), 4),
            "ece": compute_ece(e_conf, e_corr),
            "brier_score": compute_multiclass_brier(e_probs, e_true, e_classes),
        }

    audit = {
        "model_version": str(bundle.get("model_version", "unknown")),
        "selected_algorithm": selected_alg,
        "taxonomy_size": len(ERROR_TAXONOMY),
        "holdout_samples": len(y_test),
        "holdout_accuracy": round(float(np.mean(correct)), 4),
        "holdout_mean_confidence": round(float(np.mean(top_conf)), 4),
        "holdout_ece": compute_ece(top_conf, correct),
        "holdout_brier_score": compute_multiclass_brier(probs, y_test, classes),
        "selective_accuracy_curve": threshold_curve,
        "top_misclassifications": [{"pair": k, "count": v} for k, v in top_confusions],
        "external_quixbugs_calibration": ext_summary,
        "real_student_consented_status": {
            "exported_rows": real_rows,
            "human_verified_rows": real_verified,
            "ready_for_supervised_real_retraining": real_verified >= 100,
        },
    }

    out_json = repo_root / "ml" / "evaluation" / "python_ml_audit_v1.json"
    out_json.write_text(json.dumps(audit, indent=2), encoding="utf-8")
    return audit


if __name__ == "__main__":
    root = Path(__file__).resolve().parents[2]
    print(json.dumps(run_python_ml_audit(root), indent=2))
