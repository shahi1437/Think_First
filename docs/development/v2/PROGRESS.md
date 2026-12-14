# V2 Progress
Current phase: 6   Last commit: pending-phase-5-commit

## Done
- [Step 0] Saved verbatim `docs/development/v2/V2_MASTER_PLAN.md` in `Think_First_Hardening`.
- [Phase 0] Created `v2/integration` from `develop` (`bf996e9`); baseline, inventory, bugs register, 32 before screenshots, Lighthouse (`95/100/100/100`), `feature-flags.ts` (`28659f0`).
- [Phase 1] Cold-start waking banner + 6-attempt GET backoff with jitter, free pinger docs, skeletons + SWR cache, self-hosted Monaco + 8s fallback + CSP tightened, Low-data mode, idle prefetch (`ac3c605`).
- [Phase 2] Safe zero-behavior-change splits: `api-client.ts` (`7b4b503`), `learning-dashboard-client.tsx` (`3390e91`), `coding-workspace.tsx` (`aece54b`), `problem-studio.tsx` (`8e8e281`).
- [Phase 3] Design system primitives, `GLOSSARY_BN.md`, 205-key `en.json`/`bn.json`, `I18nProvider` + `useT()` + `tf_lang` cookie + dynamic `<html lang>` + English hints/Bangla digits, visible `<LanguageSwitch />`, `i18n-audit.mjs` (`9e43a8e`).
- [Phase 4] `MobileBottomNav` + More `BottomSheet` behind `FF_BOTTOM_NAV`, cursor-inserting `MobileCodeToolbar`, `PullToRefresh`, unit & Playwright mobile tests (`35430de`).
- [Phase 5] Animated lesson experience behind `FF_LESSON_PLAYER`: deterministic markdown step parser with `<2`-step fallback, 9 typed authored visual explainers (`VariableBoxes`, `LoopStepper`, `ConditionFlow`, `FunctionMachine`, `ListIndexStrip`, `CallStack`, `StringSlicer`, `DataTypeCards`, `ErrorAnatomy`) mapped to real repo `skill_slug`s with reduced-motion static step-through, `PredictOutputCard`, gentle Check Yourself, `"Take the test / পরীক্ষা দিন"` completion CTA, `LessonMissionMap` on `/student/lessons`, offline IndexedDB `LessonPlayer` support, and 6 new Vitest suites (`tests/phase5-lesson-player.test.tsx`). Verified: 39 files / 206 tests, `lint`/`typecheck`/`build` all green.

## In progress
- [Phase 6] Engagement and Fun Pack (server-verified XP, streaks with weekly freeze, levels, badges, daily goal, Bug of the Day, Thinky mascot, shareable progress card, micro sounds).

## Next
- [Phase 7] Free push notifications.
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
