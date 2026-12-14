# V2 Progress
Current phase: 7   Last commit: 9b0b660

## Done
- [Step 0] Saved verbatim `docs/development/v2/V2_MASTER_PLAN.md` in `Think_First_Hardening`.
- [Phase 0] Created `v2/integration` from `develop` (`bf996e9`); baseline, inventory, bugs register, 32 before screenshots, Lighthouse (`95/100/100/100`), `feature-flags.ts` (`28659f0`).
- [Phase 1] Cold-start waking banner + 6-attempt GET backoff with jitter, free pinger docs, skeletons + SWR cache, self-hosted Monaco + 8s fallback + CSP tightened, Low-data mode, idle prefetch (`ac3c605`).
- [Phase 2] Safe zero-behavior-change splits: `api-client.ts` (`7b4b503`), `learning-dashboard-client.tsx` (`3390e91`), `coding-workspace.tsx` (`aece54b`), `problem-studio.tsx` (`8e8e281`).
- [Phase 3] Design system primitives, `GLOSSARY_BN.md`, 205-key `en.json`/`bn.json`, `I18nProvider` + `useT()` + `tf_lang` cookie + dynamic `<html lang>` + English hints/Bangla digits, visible `<LanguageSwitch />`, `i18n-audit.mjs` (`9e43a8e`).
- [Phase 4] `MobileBottomNav` + More `BottomSheet` behind `FF_BOTTOM_NAV`, cursor-inserting `MobileCodeToolbar`, `PullToRefresh`, unit & Playwright mobile tests (`35430de`).
- [Phase 5] Animated lesson experience behind `FF_LESSON_PLAYER`: markdown step parser, 9 visual explainers mapped to real `skill_slug`s with reduced-motion static step-through, `PredictOutputCard`, Check Yourself, `"Take the test / পরীক্ষা দিন"` CTA, `LessonMissionMap`, offline IndexedDB support (`9b0b660`).
- [Phase 6] Server-verified Engagement & Fun Pack: additive migration `20261214000025_v2_engagement_xp_streaks_badges.sql` (`xp_events`, `user_badges`, `daily_goal_settings`, `user_engagement_state`, `ENABLE + FORCE RLS`, `SECURITY DEFINER` with `search_path`), `EngagementService` (idempotent XP with hint penalty & zero-hint transfer bonus, local-timezone streak with 1 weekly freeze, 8 bilingual levels, 9 badges, deterministic Bug of the Day), 3 endpoints (`GET /growth/engagement`, `PUT /growth/daily-goal`, `GET /growth/bug-of-the-day`), Thinky SVG mascot (`FF_MASCOT`), Today's Goal hero + Bug of the Day + quick Predict-the-Output (`FF_FUN_PACK`), Badge Shelf + Canvas PNG Shareable Progress Card, optional WebAudio micro sounds (default OFF), Fun mode & daily goal Settings controls. Verified: backend `ruff`/`mypy`/`pytest` 226 passed; frontend `lint`/`typecheck`/40 files 209 tests/`build` green.

## In progress
- [Phase 7] Free push notifications (Web Push VAPID + FCM v1 + reminder endpoint + GitHub Actions schedule + SW push handlers + Settings opt-in).

## Next
- [Phase 8] Landing page rewrite, illustrations, public demo (`FF_DEMO_TRY`), SEO, onboarding polish.
- [Phase 8] Landing page rewrite, illustrations, public demo (`FF_DEMO_TRY`), SEO, onboarding polish.
- [Phase 9] Android APK with Capacitor (`mobile/`).
- [Phase 10] Leaderboard and study groups (`FF_SOCIAL`).
- [Phase 11] Final polish, verification, and deliverables.

## Decisions
- 2026-12-14: Kept `MobileCodeToolbar` mobile Run/Submit labels concise (`Run`/`Submit`, `চালান`/`জমা দিন`) so they fit cleanly on 360px screens and stay distinct from desktop `Run Code`/`Submit Code` buttons.
- 2026-12-14: Used `useContext(AppRouterContext)` in `PullToRefresh` so it works seamlessly inside Next.js App Router and degrades safely in isolated unit tests.

## Deferred (with reason)
- None yet.

## Not verified (and why)
- [Phase 0] Live Supabase/PostgreSQL E2E tests require a local Supabase Auth stack; never run against production.
