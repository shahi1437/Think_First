# Personalized Learning Recommendation Quality Evaluation Report

## 1. Summary Metrics
| Metric | Value |
| :--- | :---: |
| Entry-Track Placement Accuracy (8 scenarios) | 1.0000 |
| Title Prefix Deduplication Cleanliness (5 cases) | 1.0000 |
| Top-Priority Ordering Accuracy (5 cohorts, 5 languages) | 1.0000 |
| Time-Budget Adherence Rate | 1.0000 |
| Active-Language Isolation Rate | 1.0000 |
| Mean Weak/Due-Skill Targeting Precision | 1.0000 |

## 2. Cohort Breakdown
| Cohort | Language | Tasks | Minutes / Budget | First Priority OK | Language Isolated | Targeting Precision |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| `novice_python_no_diagnostic` | `python` | 2 | 30 / 30 | True | True | 1.0000 |
| `overdue_retention_priority_js` | `javascript` | 3 | 45 / 45 | True | True | 1.0000 |
| `weak_debugging_focus_c` | `c` | 2 | 30 / 30 | True | True | 1.0000 |
| `intermediate_transfer_cpp` | `cpp` | 1 | 15 / 60 | True | True | 1.0000 |
| `retention_and_weak_java` | `java` | 2 | 30 / 45 | True | True | 1.0000 |

## 3. Reproduction
```bash
python -m ml.evaluation.evaluate_recommendations
```
