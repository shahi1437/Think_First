# V2 Progress
Current phase: 3   Last commit: pending-phase-2-final-commit

## Done
- [Step 0] Saved verbatim `docs/development/v2/V2_MASTER_PLAN.md` in `Think_First_Hardening`.
- [Phase 0] Created `v2/integration` from `develop` (`bf996e9`); recorded baseline (`BASELINE.md`), inventory (`INVENTORY.md`), `BUGS.md`, 32 "before" screenshots, Lighthouse baseline (`95/100/100/100`), and `feature-flags.ts` (`28659f0`).
- [Phase 1] Cold-start waking banner + 6-attempt GET backoff with jitter, free pinger docs in `DEPLOYMENT_GUIDE.md`, reusable skeleton loaders + account-scoped SWR cache, self-hosted Monaco (`/monaco/vs`, 8s bilingual fallback, CSP tightened removing `cdn.jsdelivr.net`), Low-data mode (`useLowData()`), and idle route prefetching (`ac3c605`).
- [Phase 2] Safe zero-behavior-change splits (one commit per split, verified with `lint`, `typecheck`, 194/194 unit tests, `build`):
  - `api-client.ts` -> 12 domain modules under `src/lib/api/` + compatibility barrel (`7b4b503`).
  - `learning-dashboard-client.tsx` -> 4 focused dashboard sections (`3390e91`).
  - `coding-workspace.tsx` -> 5 focused workspace modules (`aece54b`).
  - `problem-studio.tsx` -> 4 focused admin problem-studio modules.

## In progress
- [Phase 3] Design system and bilingual foundation:
  1. Design tokens in `globals.css` + shared UI primitives (`frontend/src/components/ui/`).
  2. i18n layer (`tf_lang` cookie, typed `messages/en.json` + `messages/bn.json`, `useT()`, server helper, dynamic `<html lang>`, English hints toggle).
  3. Visible "বাংলা | English" language switch in public navbar, auth pages, app shell, and Settings.
  4. Translate public navbar/footer, auth + errors, shell + navigation, student dashboard, lessons UI, problem bank, workspace labels/verdicts, diagnostics, retention, notifications, settings, profile, classroom, teacher/admin nav/headings/buttons.
  5. `docs/i18n/GLOSSARY_BN.md`, `frontend/scripts/i18n-audit.mjs`, key-parity & toggle-persistence tests.

## Next
- [Phase 4] Mobile app feel (bottom nav behind `FF_BOTTOM_NAV`, mobile workspace symbol bar, pull-to-refresh, transitions).
- [Phase 5] Animated lesson experience (step cards, visual explainers library, Predict the Output, Check yourself, mission map, offline support).
- [Phase 6] Engagement and Fun Pack (server-verified XP/streaks/badges/levels, Thinky mascot, Bug of the Day, shareable card, WebAudio).
- [Phase 7] Free push notifications (Web Push + FCM v1 interface, quiet hours, GitHub Actions reminders workflow, `sw.js` push handlers).
- [Phase 8] Landing page rewrite, original SVG illustration set, public demo problem (`FF_DEMO_TRY`), SEO/OG, onboarding polish.
- [Phase 9] Android APK with Capacitor (`mobile/`, plugins, App Links, release workflow, EN/BN docs).
- [Phase 10] Privacy-first weekly leaderboard and study groups (`FF_SOCIAL`).
- [Phase 11] Final polish, consistency sweep, full re-verification, README refresh, deliverables, `v2-candidate` tag.

## Decisions
- 2026-12-14: Branched `v2/integration` from `develop` (`bf996e9`) in `Think_First_Hardening` instead of `Think_First` (older PR #26 branch with 111 pre-existing staged files).
- 2026-12-14: Installed `scikit-learn==1.9.1` in `Think_First_Hardening/backend/.venv` to match `error_classifier_v1.joblib`.
- 2026-12-14: Git-ignored `frontend/public/monaco/` and generated it via `postinstall` + `prebuild` (`scripts/copy-monaco.mjs`), plus ignored it in ESLint.

## Deferred (with reason)
- None yet.

## Not verified (and why)
- [Phase 0] Live Supabase/PostgreSQL E2E tests (`pytest -m live`, authenticated portal Playwright tests, and `/student` Lighthouse) were not run because connecting to production Supabase/DB is prohibited and a local Supabase Auth stack is not running.
