# V2 Progress
Current phase: 4   Last commit: pending-phase-3-commit

## Done
- [Step 0] Saved verbatim `docs/development/v2/V2_MASTER_PLAN.md` in `Think_First_Hardening`.
- [Phase 0] Created `v2/integration` from `develop` (`bf996e9`); baseline, inventory, bugs register, 32 before screenshots, Lighthouse (`95/100/100/100`), `feature-flags.ts` (`28659f0`).
- [Phase 1] Cold-start waking banner + 6-attempt GET backoff with jitter, free pinger docs, skeletons + SWR cache, self-hosted Monaco + 8s fallback + CSP tightened, Low-data mode, idle prefetch (`ac3c605`).
- [Phase 2] Safe zero-behavior-change splits: `api-client.ts` (`7b4b503`), `learning-dashboard-client.tsx` (`3390e91`), `coding-workspace.tsx` (`aece54b`), `problem-studio.tsx` (`8e8e281`).
- [Phase 3] Design system primitives (`Card`, `Input`, `Select`, `Tabs`, `BottomSheet`/`Dialog`, `Toast`, `EmptyState`, `ProgressRing`, `IconButton`), Bangla typography tokens in `globals.css`, `docs/i18n/GLOSSARY_BN.md`, 205-key `en.json` & `bn.json`, `I18nProvider` + `useT()` + `getServerLocale()` + `tf_lang` cookie + dynamic `<html lang>` + English hints & Bangla digits toggles, visible `<LanguageSwitch />` in public navbar/auth shell/app shell/settings, localized nav-links/verdicts/footer/dashboard sync, `scripts/i18n-audit.mjs`, and `tests/i18n.test.tsx`. Verified: 197/197 tests, `lint`/`typecheck`/`build`/`i18n-audit` all green.

## In progress
- [Phase 4] Mobile app feel:
  1. Bottom tab bar + "More" bottom sheet for phones (<768px) behind `FF_BOTTOM_NAV` (Student & Teacher tabs, safe-area insets, >=48px targets, keyboard-open auto-hide, desktop sidebar unchanged).
  2. Mobile coding workspace enhancements: cursor-inserting scrollable symbol bar (`{ } ( ) [ ] ; : = " ' < > Tab`) working in BOTH Monaco and textarea fallback, sticky bottom Run/Submit bar, font-size control.
  3. Pull-to-refresh component for dashboard, lessons, and problem list (reduced-motion safe, no editor conflict).
  4. Unit + Playwright tests at `390x844` and `360x640` + screenshots in `docs/screenshots/v2/phase-4/`.

## Next
- [Phase 5] Animated lesson experience.
- [Phase 6] Engagement and Fun Pack (server-verified).
- [Phase 7] Free push notifications.
- [Phase 8] Landing page rewrite, illustrations, public demo (`FF_DEMO_TRY`), SEO, onboarding polish.
- [Phase 9] Android APK with Capacitor (`mobile/`).
- [Phase 10] Leaderboard and study groups (`FF_SOCIAL`).
- [Phase 11] Final polish, verification, and deliverables.

## Decisions
- 2026-12-14: Kept `RootLayout` statically prerenderable by restoring `tf_lang` in the pre-hydration inline script + `I18nProvider` while dynamic server routes can use `getServerLocale()`, preserving static prerendering for `/` and `/offline`.
- 2026-12-14: Kept `activeRole === "admin"` mobile navigation using the existing mobile drawer while enabling the native Bottom Tab Bar behind `FF_BOTTOM_NAV` for Student and Teacher portals (matching the Phase 4 tab spec and preserving existing admin console navigation tests).

## Deferred (with reason)
- None yet.

## Not verified (and why)
- [Phase 0] Live Supabase/PostgreSQL E2E tests (`pytest -m live`, authenticated portal Playwright tests, and `/student` Lighthouse) require a local Supabase Auth stack; never run against production.
