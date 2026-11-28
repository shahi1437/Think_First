# Personalized Learning Recommendation Quality Evaluation Report

- **Evaluated Engine:** `production_DailyPlanService._build_tasks` (actual production planner invoked directly with multi-language distractor fixtures; zero local simulator)
- **Scope & Honesty Note:** Evaluates deterministic production DailyPlanService ranking, budget caps, and cross-language distractor isolation against realistic fixture cohorts; online student engagement uplift requires live production telemetry.

## 1. Summary Metrics
| Metric | Value |
| :--- | :---: |
| Entry-Track Placement Accuracy (8 scenarios) | 1.0000 |
| Title Prefix Deduplication Cleanliness (5 cases) | 1.0000 |
| Top-Priority Ordering Accuracy (7 cohorts, 5 languages) | 1.0000 |
| Time-Budget Adherence Rate | 1.0000 |
| Active-Language Isolation Rate (with cross-language distractors) | 1.0000 |
| Mean Weak/Due-Skill Targeting Precision | 1.0000 |

## 2. Production `DailyPlanService` Cohort Breakdown
| Cohort | Language | Returned Task Types | Minutes / Budget | First Priority OK | Language Isolated | Targeting Precision |
| :--- | :---: | :--- | :---: | :---: | :---: | :---: |
| `novice_python_guided_before_readiness` | `python` | `lesson, lesson` | 30 / 30 | True | True | 1.0000 |
| `experienced_python_no_diagnostic` | `python` | `diagnostic, lesson` | 30 / 30 | True | True | 1.0000 |
| `overdue_retention_priority_js` | `javascript` | `retention, lesson, lesson` | 45 / 45 | True | True | 1.0000 |
| `diagnostic_gap_and_debugging_c` | `c` | `lesson, debugging` | 35 / 35 | True | True | 1.0000 |
| `unlocked_transfer_priority_cpp` | `cpp` | `transfer, debugging` | 40 / 45 | True | True | 1.0000 |
| `retention_and_weak_java` | `java` | `retention, lesson, problem` | 45 / 45 | True | True | 1.0000 |
| `tight_15m_budget_edge_case_python` | `python` | `retention` | 15 / 15 | True | True | 1.0000 |

## 3. Reproduction
```bash
python -m ml.evaluation.evaluate_recommendations
```
