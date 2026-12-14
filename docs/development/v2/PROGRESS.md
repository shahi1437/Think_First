# V2 Progress
Current phase: COMPLETE (Phases 0–11 done)   Last commit: v2-candidate

## Done
- [Step 0] Saved verbatim `docs/development/v2/V2_MASTER_PLAN.md` in `Think_First_Hardening`.
- [Phase 0] Created `v2/integration` from `develop` (`bf996e9`); baseline, inventory, bugs register, 32 before screenshots, Lighthouse (`95/100/100/100`), `feature-flags.ts` (`28659f0`).
- [Phase 1] Cold-start waking banner + 6-attempt GET backoff with jitter, free pinger docs, skeletons + SWR cache, self-hosted Monaco + 8s fallback + CSP tightened, Low-data mode, idle prefetch (`ac3c605`).
- [Phase 2] Safe zero-behavior-change splits: `api-client.ts` (`7b4b503`), `learning-dashboard-client.tsx` (`3390e91`), `coding-workspace.tsx` (`aece54b`), `problem-studio.tsx` (`8e8e281`).
- [Phase 3] Design system primitives, `GLOSSARY_BN.md`, 205-key `en.json`/`bn.json`, `I18nProvider` + `useT()` + `tf_lang` cookie + dynamic `<html lang>` + English hints/Bangla digits, visible `<LanguageSwitch />`, `i18n-audit.mjs` (`9e43a8e`).
- [Phase 4] `MobileBottomNav` + More `BottomSheet` behind `FF_BOTTOM_NAV`, cursor-inserting `MobileCodeToolbar`, `PullToRefresh`, unit & Playwright mobile tests (`35430de`).
- [Phase 5] Animated lesson experience behind `FF_LESSON_PLAYER`: markdown step parser, 9 visual explainers mapped to real `skill_slug`s with reduced-motion static step-through, `PredictOutputCard`, Check Yourself, `"Take the test / পরীক্ষা দিন"` CTA, `LessonMissionMap`, offline IndexedDB support (`9b0b660`).
- [Phase 6] Server-verified Engagement & Fun Pack: migration `20261214000025`, `EngagementService`, 3 endpoints, Thinky SVG mascot, Today's Goal hero, Bug of the Day, Badge Shelf + PNG Shareable Progress Card, micro sounds, Settings controls (`3cfa11d`).
- [Phase 7] Free Push Notifications: migration `20261214000026`, VAPID + FCM v1 `PushNotificationService`, `generate_vapid_keys.py`, constant-time reminder endpoint + `.github/workflows/reminders.yml`, SW `push`/`notificationclick` handlers, bilingual `PushNotificationCard` (`99017df`).
- [Phase 8] Bilingual Landing Page, 11 original SVGs + 14 KB `og-image.png`, Public Demo (`FF_DEMO_TRY`), SEO (`sitemap.ts`/`robots.ts`/JSON-LD), 3-step onboarding banner (`3f670b4`).
- [Phase 9] Android APK with Capacitor (`mobile/`), `.well-known/assetlinks.json`, web bridge, `.github/workflows/android-release.yml`, EN/BN APK guides (`1af9581`).
- [Phase 10] Privacy-First Weekly Leaderboard & Study Groups (`FF_SOCIAL`): migration `20261214000028`, `SocialService` (opt-in default `false`, EN+BN profanity filter, hashed invite codes + rate limits, report/block/moderation + `AuditLog`), `/student/community` (`8d0fb95`).
- [Phase 11] Updated `README.md`, `.env.example`, `render.yaml`; fixed WCAG AA contrast bug (`BUG-006`) and `I18nProvider` hydration bug (`BUG-007`); verified all suites green (Backend 240 passed, ML 16 passed, Frontend 44 files / 215 tests, `npm audit` 0 vulns, `i18n-audit` 205/205 parity, Playwright 8/8 passed, 30 after screenshots with 0 overflows and 0 console/page errors, Lighthouse `/` A11y 100 / BP 100 / SEO 100 / FCP 1.1s / LCP 1.1s / CLS 0 / Perf 77); authored `V2_FINAL_REPORT.md`, `DEPLOY_CHECKLIST_V2.md`, `USER_TODO_V2.md`, and created local annotated tag `v2-candidate`.

## In progress
- None.

## Next
- Owner review, manual credential setup (`docs/release/USER_TODO_V2.md`), and deployment (`docs/release/DEPLOY_CHECKLIST_V2.md`).
- [Phase 8] Landing page rewrite, illustrations, public demo (`FF_DEMO_TRY`), SEO, onboarding polish.
- [Phase 9] Android APK with Capacitor (`mobile/`).
- [Phase 10] Leaderboard and study groups (`FF_SOCIAL`).
- [Phase 11] Final polish, verification, and deliverables.

## Decisions
- 2026-12-14: Kept `MobileCodeToolbar` mobile Run/Submit labels concise (`Run`/`Submit`, `চালান`/`জমা দিন`) so they fit cleanly on 360px screens and stay distinct from desktop `Run Code`/`Submit Code` buttons.
- 2026-12-14: Used `useContext(AppRouterContext)` in `PullToRefresh` so it works seamlessly inside Next.js App Router and degrades safely in isolated unit tests.
- 2026-12-14: Updated `tests/e2e/pwa-universal-offline.spec.ts` for two intentional V2 requirement changes: (1) Phase 8 replaced the landing page `<h1>` with `"Write code, find your mistake, learn by thinking"`, and (2) Phase 3 added a global `"বাংলা | English"` switch in `PublicNavbar` alongside the offline lesson reader's language switch, so the offline E2E click is scoped to `group "Offline lesson language"`.

## Deferred (with reason)
- None yet.

## Not verified (and why)
- [Phase 0] Live Supabase/PostgreSQL E2E tests require a local Supabase Auth stack; never run against production.
- [Phase 9] Local `npx cap sync android` and Gradle debug APK build were not executed because Java JDK and Android SDK are not installed on this Windows host; `.github/workflows/android-release.yml` performs full Java 21 + Android SDK + Capacitor sync + signed APK build in CI.
