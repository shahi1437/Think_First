# V2 Progress
Current phase: 1   Last commit: pending-phase-0-commit

## Done
- [Step 0] Saved verbatim `docs/development/v2/V2_MASTER_PLAN.md` in `Think_First_Hardening`.
- [Phase 0] Created local branch `v2/integration` from `develop` (`bf996e9`).
- [Phase 0] Read `AGENTS.md`, `README.md`, `DEPLOYMENT_GUIDE.md`, ADRs 001–009, and `docs/development/*`.
- [Phase 0] Audited and recorded full route, API, migration, and `public/`/`lib/` inventory in `docs/development/v2/INVENTORY.md`.
- [Phase 0] Ran all baseline verification suites (`lint`, `typecheck`, 184+2 Vitest tests, `build`, `npm audit`, `ruff check`, `ruff format`, `mypy`, 220/220 backend `pytest -m "not live"`, 16/16 `ml/tests`, 6/6 Playwright WCAG contrast + PWA E2E) and recorded metrics + Lighthouse baseline (`Perf 95 / A11y 100 / BP 100 / SEO 100`) in `docs/development/v2/BASELINE.md`.
- [Phase 0] Captured 32 "before" screenshots (`1280x800` and `390x844`, dark & light) in `docs/screenshots/v2/before/` with 0 console errors and 0 horizontal overflows.
- [Phase 0] Created `docs/development/v2/BUGS.md` and `frontend/src/lib/feature-flags.ts` (+ unit tests) with all 6 V2 feature flags defaulting ON.

## In progress
- [Phase 1] Speed and reliability (cold-start banner & GET retry backoff, pinger docs, skeleton loaders + SWR persistence, self-hosted Monaco + 8s fallback + CSP update, Low-data mode toggle & `useLowData()`, idle prefetch).

## Next
- [Phase 2] Safe refactor (zero behavior change) of `api-client.ts`, `coding-workspace.tsx`, `problem-studio.tsx`, `learning-dashboard-client.tsx`.
- [Phase 3] Design system and bilingual foundation (`tf_lang`, `en.json`/`bn.json`, English hints, `GLOSSARY_BN.md`, `i18n-audit`).
- [Phase 4] Mobile app feel (bottom nav behind `FF_BOTTOM_NAV`, mobile workspace symbol bar, pull-to-refresh, transitions).
- [Phase 5] Animated lesson experience (step cards, visual explainers library, Predict the Output, Check yourself, mission map, offline support).
- [Phase 6] Engagement and Fun Pack (server-verified XP/streaks/badges/levels, Thinky mascot, Bug of the Day, shareable card, WebAudio).
- [Phase 7] Free push notifications (Web Push + FCM v1 interface, quiet hours, GitHub Actions reminders workflow, `sw.js` push handlers).
- [Phase 8] Landing page rewrite, original SVG illustration set, public demo problem (`FF_DEMO_TRY`), SEO/OG, onboarding polish.
- [Phase 9] Android APK with Capacitor (`mobile/`, plugins, App Links, release workflow, EN/BN docs).
- [Phase 10] Privacy-first weekly leaderboard and study groups (`FF_SOCIAL`).
- [Phase 11] Final polish, consistency sweep, full re-verification, README refresh, deliverables, `v2-candidate` tag.

## Decisions
- 2026-12-14: Branched `v2/integration` from `develop` (`bf996e9`) in `Think_First_Hardening` instead of `Think_First`, because `Think_First` was checked out on older PR #26 branch `fix/pc-independent-execution` (38 commits behind `develop`, missing `sw.js`, icons, profiles, and PRs #25–#35) with 111 pre-existing staged files; both worktrees share the exact same `.git` repository.
- 2026-12-14: Installed `scikit-learn==1.9.1` in `Think_First_Hardening/backend/.venv` because `ml/artifacts/error_classifier_v1.joblib` was serialized with `1.9.1` and `1.10.0` triggers `InconsistentVersionWarning` under pytest's `filterwarnings = ["error"]`.

## Deferred (with reason)
- None yet.

## Not verified (and why)
- [Phase 0] Live Supabase/PostgreSQL E2E tests (`pytest -m live`, authenticated portal Playwright tests, and `/student` Lighthouse) were not run because connecting to production Supabase/DB is prohibited and a local Supabase Auth stack is not running. Public + offline Playwright E2E and all non-live backend/frontend/ML suites ran and passed 100%.
