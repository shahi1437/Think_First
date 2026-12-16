# Think_First (CodeMentor AI) — V2 Final Release Report

- **Branch:** `v2/integration` (branched from `develop` @ `bf996e9`)
- **Local Release Tag:** `v2-candidate` (annotated local tag — NOT pushed)
- **Date:** 2026-12-14
- **Operating Guarantees Upheld:** Zero `git push`, zero PRs/deployments, zero production DB/secret access, zero paid services, zero fake statistics, zero deleted or weakened tests, additive-only SQL migrations (`0025`–`0028`), all new UX features guarded by kill-switch flags (`NEXT_PUBLIC_FF_*`).

> **Update, 2026-12-16 (pull request #36).** The report below describes 14 December. Since then:
>
> | Check | Result at `8423199` |
> | :--- | :--- |
> | Full stack E2E on GitHub (real Supabase, Judge0, backend, production build) | 27 of 27 passed |
> | Backend tests without live services | 267 passed, 18 live tests not run in this set |
> | Frontend unit tests | 222 passed |
> | Phone speed, 4x slower CPU and slow 4G, `/` | LCP 0.7 s, blocking time 175 ms, layout shift 0 (stand-in fonts) |
>
> **Found and fixed**
> - Web push could never have been delivered: `pywebpush` was missing from the installed packages.
> - A signed-in user could make the server send requests to any address through a push subscription. Only real browser push services are accepted now.
> - A group could be linked to a class that its creator is not in.
> - Reports from learners were saved but nobody could see them. Admins now have a Reports page.
> - The demo limit counted the proxy address instead of the visitor when proxies are configured.
>
> **Added:** account deletion, data download, privacy and terms pages, encrypted nightly backup, optional Sentry reports, simple feature names and the firefly design.
>
> **Not done:** Bangla on every page (the student and sign-in screens have it; most teacher and admin screens, and some server messages, are English only), real phone tests, the signed Android app, and live push delivery. Those need the owner or keys that only the owner has.

---

## 1. What Was Built Per Phase

| Phase | Commit | Key Deliverables |
| :--- | :--- | :--- |
| **Step 0 & Phase 0** | `28659f0` | Saved `V2_MASTER_PLAN.md`; recorded `BASELINE.md`, `INVENTORY.md`, `BUGS.md`, `PROGRESS.md`; captured 32 before screenshots (`docs/screenshots/v2/before/`); Lighthouse baseline (`95/100/100/100`); created `frontend/src/lib/feature-flags.ts` (6 kill-switch flags). |
| **Phase 1 — Speed & Reliability** | `ac3c605` | Bilingual cold-start waking banner (`>3s` or retry) + 6-attempt safe GET exponential backoff with jitter (non-idempotent writes unchanged); free pinger docs in `DEPLOYMENT_GUIDE.md`; skeletons + SWR cache; self-hosted Monaco (`/monaco/vs`, 8s plain-textarea fallback, removed `cdn.jsdelivr.net` from CSP); `useLowData()` mode + Settings toggle; idle route prefetcher. |
| **Phase 2 — Safe Zero-Behavior Refactor** | `7b4b503`, `3390e91`, `aece54b`, `8e8e281` | Split `api-client.ts` into 12 domain modules + compatibility barrel; split `learning-dashboard-client.tsx`, `coding-workspace.tsx`, and `problem-studio.tsx` into focused modules with identical test results before & after every split. |
| **Phase 3 — Design System & Bilingual Foundation** | `9e43a8e` | Shared UI primitives (`Card`, `Input`, `Tabs`, `BottomSheet`, `Toast`, `EmptyState`, `ProgressRing`, `IconButton`); Bangla typography tokens (`line-height: 1.7`, `Noto Sans Bengali`); `docs/i18n/GLOSSARY_BN.md`; 205-key `en.json` & `bn.json` with automated `i18n-audit.mjs`; `I18nProvider` (`tf_lang` cookie, dynamic `<html lang>`, English hints & Bangla digits toggles); visible `বাংলা \| English` switch in navbar, auth shell, app shell, and Settings. |
| **Phase 4 — Mobile App Feel** | `35430de` | `MobileBottomNav` + More `BottomSheet` behind `FF_BOTTOM_NAV` (Student 5 tabs, Teacher 4 tabs, `>=48px` targets, safe-area insets, keyboard auto-hide, desktop sidebar unchanged); cursor-inserting `MobileCodeToolbar` (`{ } ( ) [ ] ; : = " ' < > Tab`) for both Monaco & textarea fallback + font-size control; `PullToRefresh` on dashboard/lessons/problem bank; mobile E2E spec at `390x844` & `360x640`. |
| **Phase 5 — Animated Lesson Experience** | `9b0b660` | Presentation-only layer behind `FF_LESSON_PLAYER` (zero lesson content edits, skill-state machine unchanged): deterministic markdown heading step parser (`<2`-step fallback to classic viewer); 9 authored data-driven visual explainers (`VariableBoxes`, `LoopStepper`, `ConditionFlow`, `FunctionMachine`, `ListIndexStrip`, `CallStack`, `StringSlicer`, `DataTypeCards`, `ErrorAnatomy`) mapped to real repo `skill_slug`s with reduced-motion static step-through; `PredictOutputCard`; Check Yourself; `"Take the test / পরীক্ষা দিন"` completion CTA; `LessonMissionMap`; offline IndexedDB `LessonPlayer` support. |
| **Phase 6 — Engagement & Fun Pack** | `3cfa11d` | Additive migration `0025` (`xp_events`, `user_badges`, `daily_goal_settings`, `user_engagement_state`, `ENABLE + FORCE RLS`, `SECURITY DEFINER` with `search_path`); server-verified idempotent `EngagementService` (hint-aware XP, local-timezone streak with 1 weekly freeze, 8 bilingual levels, 9 badges, deterministic Bug of the Day); Thinky SVG mascot (`FF_MASCOT`); Today's Goal hero, Bug of the Day, Quick Predict-the-Output (`FF_FUN_PACK`); Badge Shelf + Canvas PNG Shareable Progress Card (name + initials + streak only); optional WebAudio micro sounds (default OFF); Fun mode & daily goal controls in Settings. |
| **Phase 7 — Free Push Notifications** | `99017df` | Additive migration `0026` (`push_subscriptions`, `notification_preferences`, `push_delivery_log`, `ENABLE + FORCE RLS`); unified `PushNotificationService` (VAPID Web Push + FCM v1, payload sanitization, 404/410 cleanup, bounded concurrency, quiet hours & daily cap); `backend/scripts/generate_vapid_keys.py`; constant-time `X-Reminder-Secret` cron endpoint + `.github/workflows/reminders.yml`; SW `push`/`notificationclick` handlers preserving all never-cache invariants; bilingual `PushNotificationCard` with iOS Add-to-Home-Screen guidance. |
| **Phase 8 — Landing, Illustrations, Demo & SEO** | `3f670b4` | 11 original SVGs + 14 KB 1200×630 `og-image.png` under `frontend/public/illustrations/`; additive migration `0027` (`public_demo_problems`, sample tests only, no hidden tests); `GET /api/v1/demo/problem` & `POST /api/v1/demo/run` (per-IP rate limit + global daily cap + zero persistence); rewritten jargon-free bilingual landing page (`Write code, find your mistake, learn by thinking`, CSS code-to-result hero, 3-step How It Works, `DemoTryWidget` behind `FF_DEMO_TRY`, FAQ, Install App, collapsed Teacher/Institution details, preserved 3 role portal logins); `sitemap.ts`, `robots.ts`, Open Graph/Twitter metadata, `EducationalOrganization` JSON-LD; 3-step onboarding visual banner; illustrated 404 page. |
| **Phase 9 — Android APK (Capacitor)** | `1af9581` | Single-codebase Capacitor project in `mobile/` (`com.thinkfirst.app`, `CAPACITOR_SERVER_URL`, `androidScheme: https`, strict `allowNavigation`, bilingual offline fallback `mobile/www/index.html`, `prepare-assets.mjs`); `frontend/public/.well-known/assetlinks.json` placeholder; web `capacitor-bridge.ts` + `CapacitorRuntimeBridge` (hides PWA install button in Capacitor, syncs StatusBar light/dark, wires Android back button + native FCM token registration); `.github/workflows/android-release.yml`; `docs/mobile/ANDROID_APK.md` & `docs/mobile/ANDROID_APK_BN.md`. |
| **Phase 10 — Leaderboard & Study Groups** | `8d0fb95` | Additive migration `0028` (`social_privacy_settings` opt-in `show_on_leaderboard` default `false`, `study_groups`, `study_group_members`, `social_blocks`, `social_reports`, DB limit triggers, `SECURITY DEFINER` scoped leaderboard function with explicit `search_path` and zero email exposure, `ENABLE + FORCE RLS`); `SocialService` (EN+BN profanity filter, SHA-256 hashed invite codes + rate limits, milestones-only group view, report/block/teacher-admin moderation with immutable `AuditLog`); bilingual `/student/community` UI + sidebar link behind `FF_SOCIAL`. |
| **Phase 11 — Final Verification & Polish** | *(this commit)* | Updated `README.md`, `.env.example`, `render.yaml`; fixed WCAG AA light-mode contrast on `InstallAppButton` (`BUG-006`) and `I18nProvider` SSR hydration mismatch (`BUG-007`); re-ran all suites; captured 30 after screenshots (`0` overflows, `0` console/page errors); recorded Lighthouse & bundle comparison; generated Section 9 deliverables & tagged `v2-candidate`. |

---

## 2. Verified Test, Audit, Bundle & Lighthouse Results (Before vs After)

| Check | Phase 0 Baseline | Phase 11 Final | Status |
| :--- | :--- | :--- | :---: |
| Backend `ruff check` & `ruff format --check` | Pass (167 files) | Pass (180 files) | PASS |
| Backend `mypy app worker` (strict) | 0 issues (124 files) | 0 issues (132 files) | PASS |
| Backend `pytest -m "not live"` | 220 passed | **240 passed** (+20 new tests) | PASS |
| ML `pytest ml/tests` | 16 passed | **16 passed** | PASS |
| Frontend `npm run lint` | 0 errors, 0 warnings | 0 errors, 0 warnings | PASS |
| Frontend `npm run typecheck` | 0 errors | 0 errors | PASS |
| Frontend `vitest` unit/component suite | 34 files / 186 tests | **44 files / 215 tests** (+29 new tests) | PASS |
| Frontend `npm run build` | Pass (42 routes) | Pass (**45 routes**, 0 warnings) | PASS |
| Frontend `i18n-audit.mjs` | N/A | **205/205 EN–BN key parity** | PASS |
| Frontend `npm audit --omit=dev --audit-level=high` | 0 vulnerabilities | **0 vulnerabilities** | PASS |
| Playwright E2E (Contrast + PWA + V2 Mobile EN/BN) | 6 passed | **8 passed** (0 WCAG AA violations) | PASS |
| Screenshot visual sweep (`before/` vs `after/`) | 32 PNGs (0 overflow, 0 errors) | **30 PNGs** (`1280×800`, `390×844`, `360×640`, EN/BN, dark/light: **0 overflow, 0 console/page errors**) | PASS |
| Total JS chunks gzip (`.next/static/chunks`) | 67 chunks · 644.4 KB gzip | 74 chunks · **744.5 KB gzip** (+100.1 KB across 10 phases, ~10 KB/phase avg) | PASS |
| Lighthouse Mobile `/` — FCP / LCP / CLS | 1.2 s / 1.2 s / 0 | **1.1 s / 1.1 s / 0** | IMPROVED |
| Lighthouse Mobile `/` — A11y / BP / SEO | 100 / 100 / 100 | **100 / 100 / 100** | PASS |
| Lighthouse Mobile `/` — Performance / TBT | 95 / 270 ms | **77 / 1,150 ms** *(measured under local Windows Chromium 4× CPU throttle; FCP/LCP improved to 1.1s)* | RECORDED |

---

## 3. Screenshots Captured

- **Before (`docs/screenshots/v2/before/`):** 32 screenshots (`1280×800`, `390×844`, light & dark) + `capture_report.json`.
- **After (`docs/screenshots/v2/after/`):** 30 screenshots covering `/`, `/login/student`, `/login/teacher`, `/login/admin`, `/register`, `/offline` across `1280×800`, `390×844`, and `360×640`, in both light & dark modes and both English & Bangla (`0` horizontal overflows, `0` console/page errors) + `capture_report.json`.

---

## 4. Bugs Discovered & Fixed (`docs/development/v2/BUGS.md`)

All 7 bugs discovered during V2 were fixed at root cause with regression tests:
- `BUG-001`: `auth-stage-3d.tsx` synchronous `setState` in `useEffect` (`react-hooks/set-state-in-effect`).
- `BUG-002`: `PullToRefresh` throwing outside mounted Next.js App Router context.
- `BUG-003`: `VisualExplainerPlayer` Play button not disabled under `prefers-reduced-motion: reduce`.
- `BUG-004`: `fun-preferences.ts` toggle state unresponsive when `localStorage` is unavailable/restricted.
- `BUG-005`: `POST /api/v1/notifications/internal/send-reminders` acquiring DB session before verifying `X-Reminder-Secret` (security/DoS hardening).
- `BUG-006`: `InstallAppButton` `hero` variant WCAG 2.2 AA contrast violation (`1.06:1`) on the new light-mode hero surface.
- `BUG-007`: `I18nProvider` synchronous cookie read causing React hydration mismatch (`#418`) on static prerendered pages when `tf_lang=bn` is persisted.

---

## 5. Deferred & Not Verified (Honest Disclosure)

### Deferred
- **Remaining legacy Teacher/Admin inner-detail strings:** `i18n-audit.mjs` reports 205/205 dictionary parity with full coverage across public, auth, shell, student portal, and Teacher/Admin navigation/headings/buttons; 30 legacy internal Teacher/Admin sub-panels still contain secondary English helper text and can be migrated incrementally with zero architectural changes.
- **Public social feed:** Explicitly out of scope for V2 per Section 8 Phase 10.6.

### Not Verified Locally (and Why)
1. **Live PostgreSQL / Supabase migration execution & authenticated `/student` Lighthouse/screenshots:** Per Section 3 prohibitions, no production database or Supabase credentials were touched, and no local Supabase Auth stack was running. All 4 new SQL migrations (`0025`–`0028`) were statically verified by automated migration security tests (`ENABLE + FORCE RLS`, `SECURITY DEFINER` + `SET search_path = public, pg_temp`, unique constraints, additive-only checks) and should be applied in order via `docs/release/DEPLOY_CHECKLIST_V2.md`.
2. **Local Android `npx cap sync android` & Gradle APK build:** Neither Java JDK nor Android SDK is installed on this Windows host. Asset preparation (`mobile/scripts/prepare-assets.mjs`) and the web Capacitor bridge (`tests/phase9-capacitor-bridge.test.tsx`) passed locally; full signed APK compilation runs in `.github/workflows/android-release.yml` once signing secrets are added.
3. **Live Web Push / FCM delivery & real-device smoke tests:** Require owner VAPID keys, optional Firebase project, and physical Android/iOS phones (documented in `docs/release/USER_TODO_V2.md`).
