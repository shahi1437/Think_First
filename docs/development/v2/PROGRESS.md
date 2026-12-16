# V2 Progress
Current stage: Stage 3 complete -> STOPPED per user instruction before Stage 4

## Completed (Initial V2 Build — Phases 0–11 on `v2/integration` @ `v2-candidate`)
- [Phases 0–11] Completed initial V2 implementation through commit `a5d4423` (local tag `v2-candidate`).

## Verification & Production-Hardening Pass (Stages 0–9)

### Done
- [Stage 0] Verified clean working tree on `v2/integration`, inspected diff vs `develop` (15 commits, 254 files, `+23,080/-6,363`), created and verified off-OneDrive git bundle backup at `C:\Users\hafij\think_first_backups\think_first_v2_2026-12-16.bundle` (`19.5 MB`, 80 refs, `git bundle verify` OK), and wrote honest code-checked inventory in `docs/development/v2/STAGE0_AUDIT.md` (`4d9351b`).
- [Stage 1] Pinned `scikit-learn==1.9.1` in `backend/pyproject.toml`, added `"sklearn_version": "1.9.1"` to `ml/artifacts/manifest.json` + `backend/tests/test_ml_artifact_version.py`, generated locked `backend/requirements.lock.txt` & `backend/requirements-dev.lock.txt`, wired both `infrastructure/docker/backend.Dockerfile` and `.github/workflows/ci.yml` to install locked deps, proved in a brand-new venv (`pip check` clean, `ruff` 181 files, `mypy` 132 files, `pytest -m "not live"` 241 passed, `ml/tests` 16 passed), and fixed `minimatch` via `npm audit fix` (`0 vulnerabilities`).
- [Stage 2] Executed migrations `0001`–`0028` on real local PostgreSQL 17.12 (`supabase_db_think-first-codementor`): fresh path (`76` tables) and upgrade path (`0001`–`0024` + 4 seeds -> `0025`–`0028`, all seeded row counts 100% unchanged) both passed CI + extended V2 RLS assertions. Fixed `BUG-010` (RLS infinite recursion on `study_group_members`), `BUG-011` (`FOR UPDATE` concurrency locks on group member/owner cap triggers), and `BUG-012` (`leave_study_group`, DB-backed `public_demo_problems`, announcement push wiring). Added `backend/tests/test_live_v2_features.py` and ran ALL 18/18 live backend tests (16 existing + 2 new V2 real-JWT/PostgREST/RLS/20× XP race/10× group-cap race/Judge0 demo tests) -> 18 passed. Verified `develop` (`bf996e9`) backend live suites run cleanly against the `0001`–`0028` upgraded DB (13/13 DB/Supabase/Adaptive/Classroom/Admin/Concurrency live tests passed in disposable worktree).
- [Stage 3] Ran all 18 existing Playwright specs + added `frontend/tests/e2e/v2-authenticated-student.spec.ts` (2 tests covering Lesson Player, Take the test, Judge0 solve -> real XP/streak/badges, Bug of the Day, Community group create/join/report/leave, Leaderboard opt-in/out, Push card, Language reload persistence, Offline lesson, and `360x640`/`390x844` touch Bottom Nav + More sheet). Fixed `BUG-013` (3 WCAG 2.2 AA contrast fixes -> 0 violations across all 48 Student/Teacher/Admin routes), `BUG-014` (visible desktop sidebar `Sign out`), `BUG-016` (removed overriding `aria-label` in `problem-statement-pane.tsx`), `BUG-017` (`360px` `PublicNavbar` clipping), `BUG-018` (`360px` `AppShell` avatar clipping), and `BUG-019` (`Admin Overview` `onlinecompiler_cloud` badge overflow). Documented `BUG-015` (React 19.2 300ms `$RC` hidden `S:1` race under fast local `next start`). Captured & visually inspected 104 authenticated screenshots (`docs/screenshots/v2/stage3/`, 0 overflows, 0 broken images, 0 console errors). Verified all 6 `NEXT_PUBLIC_FF_*` kill switches individually via Vitest (`frontend/tests/stage3-feature-flags-killswitch.test.tsx`) + real per-flag `next build` & HTTP runtime matrix (`docs/development/v2/STAGE3_REPORT.md`).

### In progress
- Paused cleanly after Stage 3 commit per user instruction (awaiting user instruction to begin Stage 4).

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

- 2026-12-16: Updated 6 existing Playwright specs ONLY for intentional V2 requirements (`phase3-journey` & `redesign-features` for V2 Phase 8 headline/navbar portals; `phase4-intelligent`, `phase5-adaptive`, `phase6-growth` scoping in-panel language buttons due to V2 global `LanguageSwitch`; `phase4-adaptive-learning-flow`, `phase5-adaptive`, `phase6-growth` stepping through V2 `LessonPlayer` to reach `Mark Reading Complete`).

## Deferred (with reason)
- None.

## Not verified (and why)
- `auth-recovery-and-session.spec.ts` recovery OTP step (line 316): local Supabase Docker Mailpit recovery template sends a link without a 6-digit OTP token; all other auth/portal/logout/multi-tab assertions in that spec passed.
- 6 legacy specs (`multilanguage-learning`, `phase7-classroom`, `phase8-admin`, `phase12-learning-completion`, `redesign-features`, `teacher-management`) hit `BUG-015` (React 19.2's 300ms `$RC` hidden `<div hidden id="S:1">` strict-mode collision under fast local `next start`).
- Stage 4 speed/Lighthouse targets, Stage 5–7 features, and Stage 8 real-device Android APK (not yet started; paused cleanly after Stage 3 per user instruction).
