# V2 Progress
Current phase: 2   Last commit: pending-phase-1-commit

## Done
- [Step 0] Saved verbatim `docs/development/v2/V2_MASTER_PLAN.md` in `Think_First_Hardening`.
- [Phase 0] Created local branch `v2/integration` from `develop` (`bf996e9`); recorded baseline (`BASELINE.md`), full inventory (`INVENTORY.md`), bug register (`BUGS.md`), 32 "before" screenshots, Lighthouse baseline (`Perf 95 / A11y 100 / BP 100 / SEO 100`), and `frontend/src/lib/feature-flags.ts` (`28659f0`).
- [Phase 1] Implemented cold-start waking banner (`cold-start-store.ts` + `ColdStartBanner`) and 6-attempt exponential backoff with jitter for safe `GET`/`HEAD` requests while keeping `POST`/`PUT`/`DELETE` retry rules unchanged.
- [Phase 1] Documented zero-cost external pinger (`/health/live` every 10 min via UptimeRobot / cron-job.org) in `DEPLOYMENT_GUIDE.md`.
- [Phase 1] Added reusable skeleton loaders (`ui/skeleton.tsx`, route `loading.tsx` files, dashboard/problem-bank/profile skeletons) and account-scoped sessionStorage SWR helper (`swr-cache.ts`, cleared on logout/token cache clear).
- [Phase 1] Self-hosted Monaco (`scripts/copy-monaco.mjs` in `postinstall`/`prebuild`, `/monaco/vs` loader config, git-ignored `public/monaco/`, ESLint ignore, 8s bilingual fallback notice with retry button), removed `https://cdn.jsdelivr.net` from CSP in `next.config.ts`.
- [Phase 1] Added Low-data mode (`low-data.tsx` `useLowData()`, `DevicePreferencesCard` on `/student/settings`, 3D hero & auth stage low-data fallback, CSS animation suppression) and `IdleRoutePrefetcher` on `/student`.
- [Phase 1] Verified: `npm run lint` (0 errors/warnings), `npm run typecheck` (0 errors), `npm test` (36 files / 194 tests passed), `npm run build` (clean, gzip JS 653.8 KB vs 644.4 KB baseline = +9.4 KB).

## In progress
- [Phase 2] Safe refactor (zero behavior change):
  1. Split `frontend/src/lib/api-client.ts` into domain modules under `frontend/src/lib/api/` with barrel re-export.
  2. Split `coding-workspace.tsx`, `problem-studio.tsx`, and `learning-dashboard-client.tsx` into focused components/hooks (one commit per split).

## Next
- [Phase 3] Design system and bilingual foundation (`tf_lang`, `messages/en.json` + `messages/bn.json`, English hints, `GLOSSARY_BN.md`, `i18n-audit`).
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
- 2026-12-14: Git-ignored `frontend/public/monaco/` and generated it via `postinstall` and `prebuild` (`scripts/copy-monaco.mjs`) so Vercel/Docker/local builds always serve self-hosted Monaco without committing ~10 MB of vendor assets to Git; also added `public/monaco/**` to ESLint `globalIgnores`.

## Deferred (with reason)
- None yet.

## Not verified (and why)
- [Phase 0] Live Supabase/PostgreSQL E2E tests (`pytest -m live`, authenticated portal Playwright tests, and `/student` Lighthouse) were not run because connecting to production Supabase/DB is prohibited and a local Supabase Auth stack is not running.
