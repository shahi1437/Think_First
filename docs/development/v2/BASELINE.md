# Think_First V2 Baseline Verification Report

- **Date:** 2026-12-14
- **Base Branch / Commit:** `develop` @ `bf996e9` -> branched to `v2/integration`
- **Worktree:** `Think_First_Hardening` (selected over `Think_First`, which was checked out on older PR #26 branch `fix/pc-independent-execution` 38 commits behind `develop` and missing PWA/profiles/hardening commits)
- **Toolchain:** Node `v26.15.0`, npm `11.21.3`, Python `3.14.7`, Playwright `1.65.1`, Docker `29.9.3`

---

## 1. Automated Test & Quality Suite Results

| Suite | Command | Result | Counts / Notes | Duration |
| :--- | :--- | :--- | :--- | :--- |
| Frontend Lint | `npm run lint` | PASS | 0 errors, 0 warnings | 37.5s |
| Frontend Typecheck | `npm run typecheck` | PASS | 0 errors (`tsc --noEmit`) | 7.9s |
| Frontend Unit Tests | `npm test` | PASS | 33 files, 184 tests passed (+ 1 file / 2 tests for `feature-flags.test.ts` -> 34 files, 186 tests) | 21.9s |
| Frontend Build | `npm run build` | PASS | Next.js 16.4.6 (Turbopack), 42 routes compiled | 28.0s |
| Frontend Security Audit | `npm audit --omit=dev --audit-level=high` | PASS | 0 vulnerabilities | <2s |
| Backend Ruff Check | `ruff check app worker tests scripts` | PASS | All checks passed | <2s |
| Backend Ruff Format | `ruff format --check app worker tests scripts` | PASS | 167 files already formatted | <2s |
| Backend Mypy | `mypy app worker` | PASS | 0 issues in 124 source files (strict mode) | ~12s |
| Backend Unit/Integration Tests | `pytest -m "not live"` | PASS | 220 passed, 16 live deselected (with `scikit-learn==1.9.1` matching `error_classifier_v1.joblib`) | 31.7s |
| ML & RAG Pipeline Tests | `python -m pytest -v ml/tests` | PASS | 16 passed | 29.2s |
| Playwright E2E (Contrast + PWA) | `npx playwright test tests/e2e/dark-mode-and-contrast.spec.ts tests/e2e/pwa-universal-offline.spec.ts` | PASS | 6 passed against local `next start` (`127.0.0.1:3099`) | 57.0s |

### Environment Note Recorded in Baseline
- Installing unpinned `scikit-learn>=1.6.0,<2.0.0` on 2026-12-14 pulled `scikit-learn==1.10.0`, which caused 3 ML tests (`test_ml_artifact_path_containment_and_sha256_manifest_integrity`, `test_multilanguage_diagnosis_is_honest_about_ml_vs_rule_based`, `test_ml_inference_predicts_error_and_handles_uncertainty`) to fail under `filterwarnings = ["error"]` due to `InconsistentVersionWarning` when loading `error_classifier_v1.joblib` (trained with `1.9.1`). Matching `scikit-learn==1.9.1` in `backend/.venv` brought `pytest -m "not live"` to 220/220 passing.

---

## 2. Bundle Size Baseline (`frontend/.next/static/chunks`)

| Metric | Baseline Value |
| :--- | :--- |
| Total `.js` chunk files | 67 |
| Total raw JS size | 2,245.7 KB |
| Total gzip JS size | 644.4 KB |

---

## 3. Lighthouse Baseline (Local `next start` on `http://127.0.0.1:3099/`)

| Page | Performance | Accessibility | Best Practices | SEO | FCP | LCP | CLS | TBT |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `/` (Landing — Mobile preset) | 95 | 100 | 100 | 100 | 1.2 s | 1.2 s | 0 | 270 ms |
| `/student` (Student Dashboard) | *Not verified* | — | — | — | — | — | — | — |

> **Why `/student` Lighthouse & authenticated portal "before" screenshots were not run:** Authenticated portals require a live local Supabase Auth + PostgreSQL stack (per Section 3 prohibitions, production Supabase/DB credentials are never accessed). Public & auth routes (`/`, `/login`, `/login/student`, `/login/teacher`, `/login/admin`, `/register`, `/forgot-password`, `/offline`) were captured across `1280x800` and `390x844` in both `dark` and `light` themes (32 PNGs in `docs/screenshots/v2/before/`, 0 horizontal overflows, 0 console/page errors).

---

## 4. Before Screenshots Captured (`docs/screenshots/v2/before/`)

- 8 routes × 2 viewports (`1280x800`, `390x844`) × 2 themes (`dark`, `light`) = **32 screenshots** + `capture_report.json`.
- Verified **0 horizontal overflows** and **0 console/page errors** across all 32 captures.
