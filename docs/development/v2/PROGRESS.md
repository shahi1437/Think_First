# V2 Progress
Current stage: Stage 2 complete -> starting Stage 3 (Authenticated Playwright E2E, Visual Audit & Flag Matrix)

## Completed (Initial V2 Build — Phases 0–11 on `v2/integration` @ `v2-candidate`)
- [Phases 0–11] Completed initial V2 implementation through commit `a5d4423` (local tag `v2-candidate`).

## Verification & Production-Hardening Pass (Stages 0–9)

### Done
- [Stage 0] Verified clean working tree on `v2/integration`, inspected diff vs `develop` (15 commits, 254 files, `+23,080/-6,363`), created and verified off-OneDrive git bundle backup at `C:\Users\hafij\think_first_backups\think_first_v2_2026-12-16.bundle` (`19.5 MB`, 80 refs, `git bundle verify` OK), and wrote honest code-checked inventory in `docs/development/v2/STAGE0_AUDIT.md` (`4d9351b`).
- [Stage 1] Pinned `scikit-learn==1.9.1` in `backend/pyproject.toml`, added `"sklearn_version": "1.9.1"` to `ml/artifacts/manifest.json` + `backend/tests/test_ml_artifact_version.py`, generated locked `backend/requirements.lock.txt` & `backend/requirements-dev.lock.txt`, wired both `infrastructure/docker/backend.Dockerfile` and `.github/workflows/ci.yml` to install locked deps, proved in a brand-new venv (`pip check` clean, `ruff` 181 files, `mypy` 132 files, `pytest -m "not live"` 241 passed, `ml/tests` 16 passed), and fixed `minimatch` via `npm audit fix` (`0 vulnerabilities`).
- [Stage 2] Executed migrations `0001`–`0028` on real local PostgreSQL 17.12 (`supabase_db_think-first-codementor`): fresh path (`76` tables) and upgrade path (`0001`–`0024` + 4 seeds -> `0025`–`0028`, all seeded row counts 100% unchanged) both passed CI + extended V2 RLS assertions. Fixed `BUG-010` (RLS infinite recursion on `study_group_members`), `BUG-011` (`FOR UPDATE` concurrency locks on group member/owner cap triggers), and `BUG-012` (`leave_study_group`, DB-backed `public_demo_problems`, announcement push wiring). Added `backend/tests/test_live_v2_features.py` and ran ALL 18/18 live backend tests (16 existing + 2 new V2 real-JWT/PostgREST/RLS/20× XP race/10× group-cap race/Judge0 demo tests) -> 18 passed. Verified `develop` (`bf996e9`) backend live suites run cleanly against the `0001`–`0028` upgraded DB (13/13 DB/Supabase/Adaptive/Classroom/Admin/Concurrency live tests passed in disposable worktree).

### In progress
- [Stage 3] Full authenticated Playwright suite + new V2 authenticated E2E specs + mobile/desktop screenshots & visual fixes + feature flag kill-switch verification.

### Next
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
- Authenticated Playwright flows (scheduled for Stage 3), Lighthouse/bundle targets (Stage 4), and real-device Android APK (Stage 8).
