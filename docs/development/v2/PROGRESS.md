# V2 Progress
Current phase: 11   Last commit: 1af9581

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
- [Phase 10] Privacy-First Weekly Leaderboard & Study Groups (`FF_SOCIAL`): additive migration `20261214000028_v2_social_leaderboard_and_groups.sql` (opt-in `show_on_leaderboard` default `false`, DB triggers enforcing 5-group/owner & member limits, `SECURITY DEFINER` scoped leaderboard function with `search_path` and zero email exposure, `ENABLE + FORCE RLS`), `SocialService` (EN+BN profanity filter, SHA-256 hashed invite codes + rate limits, milestones-only group view, report/block/teacher-admin moderation with `AuditLog`), `/student/community` bilingual mobile-first UI + desktop sidebar link behind `FF_SOCIAL`, backend & frontend tests.

## In progress
- [Phase 11] Final polish, full verification across all suites, Playwright E2E + after screenshots, Lighthouse, `npm audit`, docs/README/`.env.example`/`render.yaml`, Section 9 deliverables, and local annotated tag `v2-candidate`.

## Next
- Complete Section 9 deliverables and final plain summary.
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
- [Phase 9] Local `npx cap sync android` and Gradle debug APK build were not executed because Java JDK and Android SDK are not installed on this Windows host; `.github/workflows/android-release.yml` performs full Java 21 + Android SDK + Capacitor sync + signed APK build in CI.
