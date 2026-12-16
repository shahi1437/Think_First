# V2 Progress
Current stage: Stage 0 complete -> starting Stage 1 (Hardening & Verification Pass)

## Completed (Initial V2 Build — Phases 0–11 on `v2/integration` @ `v2-candidate`)
- [Phases 0–11] Completed initial V2 implementation through commit `a5d4423` (local tag `v2-candidate`).

## Verification & Production-Hardening Pass (Stages 0–9)

### Done
- [Stage 0] Verified clean working tree on `v2/integration`, inspected diff vs `develop` (15 commits, 254 files, `+23,080/-6,363`), created and verified off-OneDrive git bundle backup at `C:\Users\hafij\think_first_backups\think_first_v2_2026-12-16.bundle` (`19.5 MB`, 80 refs, `git bundle verify` OK), and wrote honest code-checked inventory in `docs/development/v2/STAGE0_AUDIT.md` (`4d9351b`).
- [Stage 1] Pinned `scikit-learn==1.9.1` in `backend/pyproject.toml`, added `"sklearn_version": "1.9.1"` to `ml/artifacts/manifest.json` + `backend/tests/test_ml_artifact_version.py`, generated locked `backend/requirements.lock.txt` & `backend/requirements-dev.lock.txt`, wired both `infrastructure/docker/backend.Dockerfile` and `.github/workflows/ci.yml` to install locked deps, proved in a brand-new venv (`pip check` clean, `ruff` 181 files, `mypy` 132 files, `pytest -m "not live"` 241 passed, `ml/tests` 16 passed), and fixed `minimatch` via `npm audit fix` (`0 vulnerabilities`).

### In progress
- [Stage 2] Run migrations 0001–0028 on real local Postgres/Supabase (fresh + upgrade), extend CI RLS checks, real JWT & concurrency tests, live backend tests, and `develop` backward-compatibility test.

### Next
- [Stage 3] Full authenticated Playwright suite + new V2 authenticated E2E specs + mobile/desktop screenshots & visual fixes + feature flag kill-switch verification.
- [Stage 4] Speed, 5× Lighthouse median, bundle analyzer, lazy loading, TBT/JS optimization.
- [Stage 5] Mobile app shell, unified Home feed, progress stories, reactions, notifications, profile privacy, search, and 1,000-user / 50,000-event `EXPLAIN ANALYZE` benchmark.
- [Stage 6] Finish Bangla translations, strict JSX `i18n-audit.mjs`, and `docs/release/BANGLA_REVIEW.md`.
- [Stage 7] Privacy/Terms, account deletion & export, Sentry with scrubbing, quota/retention admin, encrypted backup workflow + restore test, keep-alive verification, load test, V2 security review.
- [Stage 8] Capacitor vs TWA comparison (STOP for user choice), emulator/CI checks, `assetlinks.json` CI guard, Bangla keystore guide, Google Play/sideload developer verification guide.
- [Stage 9] Fixed deploy/rollback order (`DEPLOY_CHECKLIST_V2.md`, `USER_TODO_V2.md`), README refresh, `V2_VERIFIED_REPORT.md`, STOP before any push.

## Decisions
- 2026-12-16: Placed git bundle backup at `C:\Users\hafij\think_first_backups\think_first_v2_2026-12-16.bundle` (outside repo and outside OneDrive) so branch history is safely preserved locally.
- 2026-12-16: Marked every database/authenticated feature as `NOT VERIFIED` in `STAGE0_AUDIT.md` until exercised against real PostgreSQL/Supabase in Stages 2–3.

## Deferred (with reason)
- None.

## Not verified (and why)
- Migrations `0025`–`0028` on live Postgres, authenticated Playwright flows, real-device Android APK — scheduled for verification in Stages 2, 3, and 8.
