# V2 Progress
Current phase: 5   Last commit: pending-phase-4-commit

## Done
- [Step 0] Saved verbatim `docs/development/v2/V2_MASTER_PLAN.md` in `Think_First_Hardening`.
- [Phase 0] Created `v2/integration` from `develop` (`bf996e9`); baseline, inventory, bugs register, 32 before screenshots, Lighthouse (`95/100/100/100`), `feature-flags.ts` (`28659f0`).
- [Phase 1] Cold-start waking banner + 6-attempt GET backoff with jitter, free pinger docs, skeletons + SWR cache, self-hosted Monaco + 8s fallback + CSP tightened, Low-data mode, idle prefetch (`ac3c605`).
- [Phase 2] Safe zero-behavior-change splits: `api-client.ts` (`7b4b503`), `learning-dashboard-client.tsx` (`3390e91`), `coding-workspace.tsx` (`aece54b`), `problem-studio.tsx` (`8e8e281`).
- [Phase 3] Design system primitives, `GLOSSARY_BN.md`, 205-key `en.json`/`bn.json`, `I18nProvider` + `useT()` + `tf_lang` cookie + dynamic `<html lang>` + English hints/Bangla digits, visible `<LanguageSwitch />`, `i18n-audit.mjs` (`9e43a8e`).
- [Phase 4] `MobileBottomNav` + More `BottomSheet` behind `FF_BOTTOM_NAV` (Student & Teacher tabs, >=48px targets, safe-area insets, keyboard auto-hide, desktop sidebar unchanged), cursor-inserting `MobileCodeToolbar` for Monaco + textarea fallback, editor font-size control, `PullToRefresh` on dashboard/lessons/problem bank, unit tests (`tests/phase4-mobile.test.tsx`), and mobile Playwright E2E spec (`v2-mobile-and-bilingual.spec.ts`). Verified: 38 files / 200 tests, `lint`/`typecheck`/`build` all green.

## In progress
- [Phase 5] Animated lesson experience (presentation layer behind `FF_LESSON_PLAYER`, zero content edits, skill-state machine unchanged):
  - 5.1 Step-card Lesson Player with deterministic markdown heading parser (fallback to old viewer if <2 steps or flag off), progress dots/bar, keyboard arrows, swipe, remaining read time, opening objectives card, reading completion on final step.
  - 5.2 Typed, data-driven visual explainers library (`VariableBoxes`, `LoopStepper`, `ConditionFlow`, `FunctionMachine`, `ListIndexStrip`, `CallStack`, `StringSlicer`, `DataTypeCards`, `ErrorAnatomy`) with play/pause/step/speed controls, bilingual captions, "Illustration / চিত্র" badge, reduced-motion static step-through, keyed by real `skill_slug`s.
  - 5.3 Predict the Output (using existing `interactive_examples` + normalized whitespace comparison before Run).
  - 5.4 Check yourself (up to 3 gentle non-penalizing checks built from existing objectives/examples).
  - 5.5 Completion summary + single clear primary button ("Take the test / পরীক্ষা দিন") leading to guided exercise / verified next step.
  - 5.6 Mission Map on `/student/lessons` reflecting real `prerequisites_met` and `progress_status`.
  - 5.7 Offline player support (IndexedDB lessons + queued sync events).
  - 5.8 Comprehensive tests (parser, visuals, reduced-motion, flag-off fallback, offline, EN/BN, a11y).

## Next
- [Phase 6] Engagement and Fun Pack (server-verified).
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
