# Stage 3 Report — Authenticated E2E, Visual Audit & Feature-Flag Rollout

Generated against live local stack (`http://127.0.0.1:8100` FastAPI + `http://localhost:3100` Next.js production build + local Supabase `:54321`/`:54322` + Judge0 `:2359` + Piston `:2000`).

## 1. Per-File Playwright E2E Results (All 19 Specs)

| Spec File | Status | Notes / Evidence |
| :--- | :--- | :--- |
| `dark-mode-and-contrast.spec.ts` (2 tests) | **PASS** | 2/2 passed (WCAG 2.2 AA light & dark, desktop & mobile, reload persistence) |
| `authenticated-portals-dark-mode.spec.ts` | **PASS** | Fixed `BUG-013` (3 contrast items); **0 WCAG violations across all 48 Student/Teacher/Admin routes** |
| `pwa-universal-offline.spec.ts` (4 tests) | **PASS** | 4/4 passed (manifest, SW security, offline lessons, sync) |
| `v2-mobile-and-bilingual.spec.ts` (2 tests) | **PASS** | 2/2 passed (390×844 & 360×640 mobile, bilingual switch) |
| `v2-authenticated-student.spec.ts` (2 tests, **NEW**) | **PASS** | 2/2 passed: Lesson Player, Take the test, Judge0 solve -> real XP/streak/badges, Bug of the Day, Leaderboard opt-in/out, Study Group create/join/report/leave, Push card, Language reload persistence, Offline lesson, & `360x640`/`390x844` touch Bottom Nav + More sheet |
| `role-portals-security.spec.ts` | **PASS** | Fixed `BUG-014` (visible desktop `Sign out`); full RBAC & RLS isolation passed |
| `phase10-roles-and-portals.spec.ts` | **PASS** | Fixed `BUG-014`; Student/Teacher/Admin role isolation & Admin Teacher promotion passed |
| `phase3-journey.spec.ts` | **PASS** | Fixed `BUG-016` (removed overriding `aria-label`); updated V1 landing H1 assertion to V2 Phase 8 headline |
| `phase4-adaptive-learning-flow.spec.ts` (2 tests) | **PASS** | 2/2 passed (updated to step through V2 `LessonPlayer` to reach `Mark Reading Complete`) |
| `phase4-intelligent-journey.spec.ts` | **PASS** | Scoped in-panel `"বাংলা"` toggle to `Explanation language` group; live Judge0 + ML + pgvector RAG + Bangla Gemini + Transfer passed |
| `phase5-adaptive-journey.spec.ts` | **PASS** | Scoped in-panel `"English"` toggle + V2 `LessonPlayer` step-through; live 8-domain diagnostic + Judge0 + Skill Graph passed |
| `phase6-growth-journey.spec.ts` | **PASS** | Scoped Learning DNA language toggle + V2 `LessonPlayer` step-through; Learning DNA, Daily Plan, History & Retention passed |
| `auth-recovery-and-session.spec.ts` | **ENV-BLOCKED (partial)** | Login portals, error distinctions, logout, Back button, stale cookie cleanup, multi-tab sync all passed; failed at line 316 because local Supabase Docker Mailpit recovery email template sends a reset link without a 6-digit OTP token |
| `multilanguage-learning.spec.ts` | **FAIL (`BUG-015` SSR race)** | Hit Next.js 16.4.6 / React 19.2 300ms `$RC` hidden `<div hidden id="S:1">` strict-mode collision under fast local `next start` |
| `phase7-classroom-journey.spec.ts` | **FAIL (`BUG-015` SSR race)** | Same React 19.2 `$RC` hidden `<div hidden id="S:1">` strict-mode collision on `/student/assignments/[id]` |
| `phase8-admin-journey.spec.ts` | **FAIL (`BUG-015` SSR race)** | Same React 19.2 `$RC` hidden `<div hidden id="S:1">` strict-mode collision on `/admin/problems` |
| `phase12-learning-completion.spec.ts` | **FAIL (`BUG-015` SSR race)** | Same React 19.2 `$RC` hidden `<div hidden id="S:1">` strict-mode collision on `/student/problems` |
| `redesign-features.spec.ts` | **FAIL (`BUG-015` SSR race)** | Passed V2 homepage, Teacher Announcement -> Student Notification Center, Verified Progress; hit React 19.2 `$RC` hidden `S:1` strict-mode collision on `/student/history` |
| `teacher-management.spec.ts` | **FAIL (`BUG-015` SSR race)** | Same React 19.2 `$RC` hidden `<div hidden id="S:1">` strict-mode collision on `/admin/audit` |

## 2. Visual Audit (`docs/screenshots/v2/stage3/`)
- Captured **104 authenticated screenshots** across all 26 `/student/*`, `/teacher/*`, and `/admin/*` pages (`360x640` & `1280x800`, EN & BN, light & dark), plus 56 re-captured onboarded student screenshots with real verified XP & badges.
- **0 horizontal overflows (>4px)**, **0 broken images**, **0 console/page errors**.
- **3 visual bugs found by human-eye PNG inspection and fixed:**
  1. `BUG-017`: `PublicNavbar` right-hand `Menu` button clipped at `360px` -> fixed.
  2. `BUG-018`: `AppShell` `LanguageSwitch` `inline-flex` overrode `hidden sm:inline-flex`, clipping the right-hand Profile Avatar at `360px` -> fixed & re-verified visually.
  3. `BUG-019`: `Admin Overview` `onlinecompiler_cloud` + `unavailable` badge overflowed its card border -> fixed & re-verified visually.
- **Noted for Stage 6 (Bangla completion):** Teacher dashboard and some student problem-bank helper copy still render English in Bangla mode (scheduled for Stage 6).

## 3. Feature-Flag Kill-Switch Verification & Recommended Production Rollout

Every V2 flag was verified OFF individually via both Vitest component tests (`frontend/tests/stage3-feature-flags-killswitch.test.tsx`) AND full `next build` + `next start` live HTTP checks.

| Feature Flag (`NEXT_PUBLIC_FF_*`) | Tested OFF (Build + Runtime) | Recommended Initial Production Value | Safe Enable Order & Rollout Reason |
| :--- | :--- | :--- | :--- |
| `FF_BOTTOM_NAV` | **VERIFIED** | **OFF** on initial deploy -> **Enable 1st** | Pure UI navigation shell on mobile (`<768px`); zero DB dependency; easy instant rollback. |
| `FF_LESSON_PLAYER` | **VERIFIED** | **OFF** on initial deploy -> **Enable 2nd** | Presentation layer over existing lessons with automatic classic fallback; zero DB writes changed. |
| `FF_FUN_PACK` | **VERIFIED** | **OFF** on initial deploy -> **Enable 3rd** | Requires migrations `0025` live on production Supabase; verified idempotent XP/streaks/badges. |
| `FF_MASCOT` | **VERIFIED** | **OFF** on initial deploy -> **Enable 3rd** (with `FF_FUN_PACK`) | Zero-LLM deterministic SVG companion; safe toggle independent of XP engine. |
| `FF_DEMO_TRY` | **VERIFIED** | **OFF** on initial deploy -> **Enable 4th** | Uses shared execution quota (`OnlineCompiler`/Judge0); monitor `DEMO_GLOBAL_DAILY_CAP` & IP rate limits after enabling. |
| `FF_SOCIAL` | **VERIFIED** | **OFF** on initial deploy -> **Enable 5th** | Requires migrations `0028` + privacy/moderation monitoring; opt-in default `false` protects privacy. |
