"""Stage 1 regression test: installed scikit-learn version matches ml/artifacts/manifest.json."""

from __future__ import annotations

import json
import warnings
from pathlib import Path

import joblib
import sklearn


def test_installed_sklearn_matches_manifest_and_loads_without_version_warning() -> None:
    repo_root = Path(__file__).resolve().parents[2]
    manifest_path = repo_root / "ml" / "artifacts" / "manifest.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))

    entry = manifest["artifacts"]["error_classifier_v1.joblib"]
    expected_version = entry.get("sklearn_version")
    assert expected_version == "1.9.1", "manifest.json must record exact training sklearn_version"
    assert sklearn.__version__ == expected_version, (
        f"Installed scikit-learn=={sklearn.__version__} does not match "
        f"manifest sklearn_version=={expected_version}"
    )

    artifact_path = repo_root / "ml" / "artifacts" / "error_classifier_v1.joblib"
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter("always")
        model = joblib.load(artifact_path)
    assert model is not None
    version_warnings = [w for w in caught if "InconsistentVersionWarning" in w.category.__name__]
    assert version_warnings == [], f"Unexpected version warnings: {version_warnings}"
