# Multi-Language ML Training Pipelines Evaluation Report (JS, C, C++, Java)

- **Evaluated At (UTC):** `2026-11-28T19:43:54.151368+00:00`
- **Split Strategy:** `Strict Nested StratifiedGroupKFold (outer 25% unseen holdout families; inner 3-fold CV strictly on train families)`
- **Validation Engine:** All reference solutions and mutations were execution-validated inside isolated local Docker Judge0 CE (`data_origin = controlled_synthetic`).
- **Deployment Policy:** Candidate artifacts are stored in `ml/artifacts/candidates/` and **NOT** deployed into production inference yet. Non-Python production diagnosis honestly retains deterministic `rule_based` diagnostics until real opt-in student submissions validate real-world generalization.

## Per-Language Summary (Unbiased Unseen Holdout Families)

| Language | Samples / Families | Production Rule-Based F1 | Selected Candidate | Inner CV F1 | Holdout Macro F1 | Holdout Acc | Status |
| :--- | :---: | :---: | :--- | :---: | :---: | :---: | :--- |
| `javascript` | 45 / 8 | 0.5298 | TF-IDF + Logistic Regression | 0.6397 | **0.6458** | 0.6364 | Candidate (awaiting real student data) |
| `c` | 41 / 8 | 0.5208 | TF-IDF + Calibrated LinearSVC | 0.6272 | **0.6667** | 0.6000 | Candidate (awaiting real student data) |
| `cpp` | 41 / 8 | 0.4444 | TF-IDF + Logistic Regression | 0.6236 | **0.5102** | 0.6000 | Candidate (awaiting real student data) |
| `java` | 41 / 8 | 0.5810 | TF-IDF + Logistic Regression | 0.5959 | **0.3095** | 0.3000 | Candidate (awaiting real student data) |

## Reproduction Commands
```bash
# 1. Execution-validate JS, C, C++, and Java datasets against isolated Docker Judge0
python -m ml.multilang.generate_multilang_datasets

# 2. Train & evaluate separate nested-CV candidate pipelines per language
python -m ml.multilang.train_multilang
```
