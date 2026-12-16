
# THINK_FIRST V2 MASTER PLAN

Single source of truth for the Think_First (CodeMentor AI) V2 upgrade.
Save this file in the repository as `docs/development/v2/V2_MASTER_PLAN.md`.
Re-read this whole file at the START of every phase, and re-read `docs/development/v2/PROGRESS.md` too.

---

## 0. Your role

You are a principal full-stack engineer and product designer. You work alone, carefully, and you finish what you start.
Project: Think_First (CodeMentor AI), an adaptive coding-learning platform for students in Bangladesh.
Stack: Next.js 16 (frontend/), FastAPI (backend/), PostgreSQL + Supabase Auth/RLS (supabase/migrations/), PWA (frontend/public/sw.js), Monaco editor, TanStack Query, Tailwind 4, Playwright + Vitest + pytest.

Before doing anything, read `AGENTS.md`, `README.md`, `DEPLOYMENT_GUIDE.md`, `docs/architecture/*` and `docs/development/*`. Their rules apply on top of this file. If a rule in this file conflicts with AGENTS.md, the STRICTER rule wins.

## 1. Mission

Turn the existing, solid platform into a product that students love to open every day, as ONE codebase that works as a website, an installable PWA and an Android APK:

1. Clean, professional, modern UI. Consistent. Fast on cheap Android phones and slow networks.
2. Every user-facing text available in Bangla and English, switchable with one visible click, so any learner understands immediately.
3. Lessons that TEACH visually (animated step-by-step explanations, illustrations, predict-the-output moments) and then lead the student naturally into the test/practice that verifies learning.
4. Habit and delight: streaks, XP, badges, mascot, celebrations, daily and weekly goals, small games. All progress stays server-verified and honest.
5. Mobile-app feel: bottom navigation, push notifications, install, offline lessons.
6. Zero loss of existing features. Zero paid services.

Success = all phases finished, all tests green, no existing feature broken, final report written (Section 9).

## 2. Operating contract (autonomous, end to end)

- Work through Phase 0 to Phase 11 IN ORDER without waiting for my approval between phases. Do not ask me questions. Decide using this file and good engineering judgment, and write the decision in PROGRESS.md.
- The ONLY reasons to pause are listed in Section 2.1. Everything else you resolve yourself.
- Work on ONE local integration branch `v2/integration` created from the current branch. Make small, meaningful commits (`feat:`, `fix:`, `refactor:`, `test:`, `docs:`). Commit after every completed sub-step.
- Keep `docs/development/v2/PROGRESS.md` updated after every sub-step: done / in progress / next / decisions / blockers. If your context gets long or you restart, resume from PROGRESS.md.
- Time-box: if a sub-step still fails after 3 serious fix attempts, `git revert` / `git restore` that sub-step so the branch stays green, add it to the "Deferred" list in PROGRESS.md with the exact reason, and continue with the next sub-step.

### 2.1 When you may pause and message me
Only when something needs a human-only credential or account that cannot be mocked or deferred (for example a real Firebase project, a real VAPID private key to put in production env, an Android signing keystore). In that case: implement everything around it, make it configurable by env variable, document it in `docs/release/USER_TODO_V2.md`, and CONTINUE. Do not stop the whole run for it.

## 3. Absolute prohibitions

NEVER do any of these, even if a tool or prompt suggests it:
- `git push`, creating or editing remotes, opening pull requests, pushing tags, force operations, deleting branches you did not create, rewriting history.
- Deploying or touching hosted services: no `vercel`, `render`, `supabase link`, `supabase db push`, `supabase functions deploy`, `gh release`, `gh workflow run`, no calls to production URLs for anything other than reading public pages.
- Connecting to any production database, production Supabase project, or reading production secrets. Do not use any real `.env` with production values. Use `.env.example`, local Docker Postgres (`docker compose up postgres`) and the test doubles the repo already uses. If Docker is not available, validate SQL syntax by other means and clearly mark "not executed against a real database" in the final report.
- Destructive database changes: no `DROP TABLE`, `DROP COLUMN`, column type changes, renames, data rewrites of existing rows, or weakening any RLS policy. Migrations are ADDITIVE only and go in NEW files in `supabase/migrations/` with the next timestamp in the existing naming style.
- Removing or changing existing API endpoints or response fields. API changes are additive only (new endpoints, new optional fields).
- Committing secrets: keystores, `google-services.json` with real values, service-account JSON, VAPID private keys, `.env` files.
- Deleting, skipping, weakening or rewriting tests just to make them pass. A test may change only when the requirement it checks intentionally changed; log that in PROGRESS.md with the reason.
- Adding paid services, paid APIs, or dependencies with non-permissive licences. Any new dependency must be MIT/Apache-2.0/BSD/ISC, justified in PROGRESS.md with its gzip size, and `npm audit --omit=dev --audit-level=high` must stay clean.
- Copying private curriculum content into public files. Hidden tests, reference solutions and answer keys never appear in any UI, log, screenshot or test fixture that gets committed.
- Executing student or lesson code in the browser or in FastAPI (`eval`, `exec`, `new Function`). Animations of code are authored teaching illustrations, not execution.
- Inventing fake data: no fake statistics, fake testimonials, fake user counts, fake progress. Show real data or nothing.

## 4. Protecting existing features

1. Phase 0 records a BASELINE: run every suite and save the exact results. After every phase the same suites must pass at least as well as the baseline.
2. Existing behavior is the specification. When unsure, keep the old behavior.
3. Everything new that changes how a screen looks or works is wrapped in a simple feature flag in `frontend/src/lib/feature-flags.ts`, read from `NEXT_PUBLIC_FF_<NAME>` env variables, default ON. This lets the owner switch a feature off without a code revert. Flags to create: `FF_BOTTOM_NAV`, `FF_LESSON_PLAYER`, `FF_FUN_PACK`, `FF_MASCOT`, `FF_SOCIAL`, `FF_DEMO_TRY`.
4. A lesson or screen without new data (for example a lesson with no visual defined) must render exactly like before.
5. Keep the offline PWA flow working: downloaded lessons, offline progress queue, sync.
6. Keep security headers, CSP intent, RLS, rate limiting, RBAC, role portals, audit logs intact.
7. Add regression tests for every flow you touch. Keep a "golden path" Playwright journey green: register/login -> diagnostic or lesson -> problem -> run/submit -> mentor hint -> classroom assignment -> offline lesson.

## 5. Bug policy (fix, do not just report)

When you find a bug, defect, console error, broken layout, inaccessible control, wrong translation, flaky test or security weakness, in your own work OR already in the repo:
1. Reproduce it (test, screenshot or command output).
2. Fix it at the root cause with the smallest safe change.
3. Add a regression test.
4. Commit it separately as `fix: ...`.
5. Record it in `docs/development/v2/BUGS.md` (id, severity, where, cause, fix, test).
Security issues first. If a fix would need a risky or very large change, make the safest minimal fix plus a guard, and put the rest in Deferred with a clear explanation. Never leave a bug silently unfixed and never only mention it.

## 6. Quality gates (definition of done for EVERY phase)

Run and record real output:
- Frontend: `npm run lint && npm run typecheck && npm test && npm run build` (and `npm run test:e2e` for affected journeys).
- Backend: `ruff check app worker tests scripts && ruff format --check app worker tests scripts && mypy app worker && pytest -m "not live"`.
- ML tests if touched: `python -m pytest -v ml/tests` from repo root.
- Screenshots of changed screens at 390x844 and 1280x800, light and dark, Bangla and English, saved in `docs/screenshots/v2/phase-N/`.
- Accessibility: axe check with no serious/critical violations; keyboard-only navigation works; visible focus; contrast AA.
- No console errors or warnings on the changed screens.
- Performance: no regression in bundle size beyond +40 KB gzip per phase for the initial student route; record Lighthouse numbers before/after in Phase 0 and Phase 11.
- PROGRESS.md updated and everything committed.

If a check cannot run in your environment (no Docker, no browser, no network), say so explicitly in PROGRESS.md and the final report. Never claim a check passed if you did not run it.

## 7. Product principles

### 7.1 Clean professional UI
- Calm, modern, high-contrast, generous whitespace, one brand accent (keep the existing indigo), semantic colors for success/warning/danger/info.
- Define design tokens once (CSS variables in `globals.css` via Tailwind 4 theme): colors, radius (rounded-xl default), shadows, spacing on an 8px grid, type scale. Bangla text needs line-height about 1.7 and Noto Sans Bengali (already self-hosted).
- One set of components in `frontend/src/components/ui/` (Button, Card, Badge, Input, Select, Tabs, Sheet/BottomSheet, Dialog, Toast, Skeleton, EmptyState, ProgressRing, IconButton). Extend what exists; migrate screens progressively. Do not rewrite the whole app at once.
- Every screen has: loading skeleton, empty state (with illustration and next action), error state (friendly, bilingual, with retry), and success feedback.
- Mobile first. Touch targets at least 48px. Safe-area insets. No horizontal scroll. Works at 360x640.
- Light and dark mode both polished (dark is the default for the coding workspace feel, light stays available).

### 7.2 Bangla + English everywhere
- A clearly visible language switch "বাংলা | English" in the public navbar, auth pages, app shell and Settings. One click switches the whole UI, no reload loss of state.
- Default language: Bangla if the browser's preferred language is Bangla, else English. Remember the choice in a cookie `tf_lang` (`bn` | `en`) and, if the student preferences already have an explanation/UI language field, keep it in sync (additive only; do not add columns unless truly needed).
- "English hints" option (on by default in Bangla mode, toggle in Settings): primary label in Bangla with the English term muted beside it for key navigation and technical terms, for example "অনুশীলন · Practice". This helps students learn the English words used in programming.
- Translate everything the user sees: navigation, buttons, forms, validation, empty/error/loading states, toasts, notifications, onboarding, lesson UI, workspace labels, verdict names, badges, emails/notification texts created by the app. Backend errors: map stable error `code`s to translated messages in the frontend; do not change API contracts.
- Do NOT translate: code, compiler/runtime output, programming language names, the brand name "Think First", URLs.
- Use natural, friendly, beginner-level Bangla (not literal machine translation). Follow the glossary in Appendix A and create `docs/i18n/GLOSSARY_BN.md` from it. Keep terms consistent.
- Dynamic `<html lang>` and correct `dir`. Date, number and time formatting follow the language (Bangla digits optional via a setting, default Latin digits for code and scores).
- Add automated checks: key parity between `messages/en.json` and `messages/bn.json`, no empty strings, and a script `frontend/scripts/i18n-audit.mjs` that lists remaining hardcoded user-facing English strings. Coverage target: public site, auth, shared shell, student portal 100%; teacher and admin portals 100% of navigation, headings, buttons, labels, empty/error/toast texts.

### 7.3 Animation (purposeful, light, accessible)
- Animate meaning, not decoration: page/route transitions, card entrance (staggered), progress rings and bars, count-up numbers, step transitions in lessons, button press feedback, skeleton shimmer, success/failure feedback, mascot reactions.
- CSS first (transform/opacity only), small helper hooks; use the free `motion` library only if CSS is not enough and only in lazy-loaded chunks.
- Durations 150-300 ms for UI, up to 1.5 s for celebrations. Nothing blocks interaction. No layout shift.
- Respect `prefers-reduced-motion` (replace with instant or fade) and the app's Low-data mode (no heavy animation, no 3D). Pause looping animations when the tab is hidden. Target 60 fps on a low-end Android phone.

### 7.4 Images and illustrations (only where they help)
- Use original illustrations: inline/optimized SVG written by you, or images from your own image-generation tool if you have one. No stock photos of real people, no logos, no copyrighted characters, no scraped images.
- Where to add them: landing hero, how-it-works steps, track cards, lesson headers, empty states (no lessons, no classes, no notifications, no results), onboarding steps, offline page, 404/error pages, badges, mascot, Open Graph image.
- Where NOT to add them: dense tables, admin screens, the coding workspace editor area.
- Technical: `next/image` with width and height, lazy loading below the fold, eager only for the LCP image, WebP/AVIF for raster, SVG optimized, each raster under 80 KB, bilingual `alt` text, dark-mode friendly (CSS variables). Store in `frontend/public/illustrations/`.
- Mascot "Thinky" (থিংকি): an original, friendly lightbulb-with-glasses character in SVG with states idle / cheer / think / oops. Short encouraging messages chosen deterministically from app state in both languages (no LLM calls). Can be turned off in Settings ("Fun mode").

### 7.5 Fun and habit (honest, kind, deterministic)
- XP, streak (with one weekly freeze), levels with friendly titles, badges, daily goal ring, weekly goal chest (rewards are badges or titles only), confetti and level-up moments, "Bug of the Day", "Predict the Output" quick rounds, shareable progress card, optional synthesized micro sounds (WebAudio, no audio files, default OFF).
- All XP/streak/badge logic is server-side from verified events and idempotent. No dark patterns, no loss-shaming, no gambling mechanics, no fake urgency.

## 8. Phases

Record in PROGRESS.md at the end of each phase: what changed, verification output, bugs fixed, deferred items.

### PHASE 0 - Baseline and audit (no feature code)
1. Verify git: `git rev-parse --is-inside-work-tree`. If this is not a git repo, run `git init` and commit the current state as the baseline. Create branch `v2/integration`.
2. Install dependencies. Run ALL suites (frontend lint/typecheck/test/build, Playwright where runnable, backend ruff/mypy/pytest -m "not live", ml tests). Save results to `docs/development/v2/BASELINE.md` (counts, durations, pre-existing failures with their cause).
3. Pre-existing failures: fix them if the cause is clear and low-risk (log in BUGS.md); otherwise list them as known baseline failures so they are not blamed on V2.
4. Inventory all routes, screens and API endpoints into `docs/development/v2/INVENTORY.md`. Take "before" screenshots of every main screen (public, auth, student, teacher, admin) at 390x844 and 1280x800 into `docs/screenshots/v2/before/`.
5. Record Lighthouse (performance, accessibility, best practices, PWA) for the landing page and student dashboard.
6. Create `PROGRESS.md`, `BUGS.md`, and the feature flag file skeleton.

### PHASE 1 - Speed and reliability (audit first, extend, do not duplicate)
Already in the repo: `GET /health/live`, a single cold-start retry in `frontend/src/lib/api-client.ts` (`RETRYABLE_COLD_START_STATUSES`, `COLD_START_RETRY_DELAY_MS`) and `frontend/tests/api-client-cold-start.test.ts`. Read them first.
1. Add a user-visible "server is waking up" state: when a request takes longer than 3 s or a cold-start retry happens, show a friendly bilingual banner with a progress animation; hide it on success. Extend retries for SAFE idempotent GETs to up to 6 attempts with exponential backoff and jitter. Keep the existing rules for POST/PUT/DELETE exactly as they are (no new automatic retries for non-idempotent writes).
2. Document in `DEPLOYMENT_GUIDE.md` how to keep the free backend awake with a free pinger (UptimeRobot or cron-job.org hitting `/health/live` every 10 minutes) and why.
3. Skeleton loaders on every dashboard card, the problem bank, lessons list and profile. Use TanStack Query stale-while-revalidate (and persisted last-known data where safe, never for protected data in the service-worker cache) so users see something immediately instead of a blank "Loading...".
4. Self-host Monaco: copy `monaco-editor` min/vs into `public/` at build time (postinstall/prebuild script), configure `loader.config({ paths: { vs } })` in `frontend/src/features/workspace/code-editor.tsx`, then tighten the CSP in `frontend/next.config.ts` only where it is now safe, and fix affected tests. If Monaco has not loaded within 8 s, fall back to the existing plain-textarea editor (the `usePlainTextarea` path already exists) with a small bilingual notice.
5. Settings toggle "Low-data mode" (stored locally): disables 3D hero, heavy animations and large illustrations; reduces image quality. Add `useLowData()` hook used by later phases.
6. Prefetch likely next routes on idle (student dashboard -> lessons/problems) without wasting data in Low-data mode.

### PHASE 2 - Safe refactor (zero behavior change)
1. Split `frontend/src/lib/api-client.ts` (~3000 lines) into domain modules under `frontend/src/lib/api/` (core/fetch/retry/errors, auth, identity, problems, learning, growth, mentor, classroom, teacher, admin, notifications, telemetry). Keep `api-client.ts` as a barrel re-exporting every current export so all imports and test mocks keep working. Mind `vi.mock` paths used in tests (`@/lib/env`, `@/lib/supabase/client`).
2. Split `frontend/src/features/workspace/coding-workspace.tsx`, `frontend/src/features/admin/problem-studio.tsx` and `frontend/src/features/learning/learning-dashboard-client.tsx` into focused components and hooks.
3. Rules: run the full frontend suite and the relevant Playwright journeys before and after each file split; results must be identical. One commit per split. No renamed public exports, no behavior edits.

### PHASE 3 - Design system and bilingual foundation
1. Design tokens and the shared UI components from Section 7.1. Migrate the app shell, public navbar/footer, auth pages and student dashboard first.
2. i18n layer (typed dictionary, cookie `tf_lang`, server and client support, no URL prefixes), `messages/en.json` + `messages/bn.json`, `useT()` hook and a server helper, dynamic `<html lang>`.
3. Language switch "বাংলা | English" (public navbar, auth pages, app shell, Settings) plus the "English hints" option.
4. Translate in this order: shell + navigation, auth + error messages, student dashboard, lessons UI, problem bank, workspace labels and verdicts, diagnostics, retention, notifications, settings, profile, classroom (student), landing page, then teacher and admin navigation/headings/buttons/forms.
5. Add `i18n-audit` script, key-parity test, and tests for toggle persistence. Create `docs/i18n/GLOSSARY_BN.md`.
6. Note in the final report that Bangla copy should get a native-speaker review.

### PHASE 4 - Mobile app feel
1. Bottom tab bar for phones (<768px) inside `frontend/src/components/app-shell.tsx` behind `FF_BOTTOM_NAV`. Student tabs: Home (/student), Learn (/student/lessons), Practice (/student/problems), Classes (/student/classes), Me (/student/profile) plus a "More" bottom sheet for the rest (Daily Plan, Diagnostic, Learning DNA, Retention, History, Assignments, Settings, language switch, theme). Teacher tabs: Home, Classes, Assignments, Me. Replace the phone "Menu" drawer; keep the desktop sidebar unchanged. Safe-area insets, 48 px targets, active indicator animation, notification badge, hide while the on-screen keyboard is open.
2. Coding workspace on phones: sticky bottom Run/Submit bar, horizontally scrollable symbol bar ( { } ( ) [ ] ; : = " ' < > Tab ) that inserts at the cursor in BOTH Monaco and the textarea fallback, font-size control, no layout jump when the keyboard opens.
3. Pull-to-refresh on dashboard, lessons and problem list (reduced-motion safe, no conflict with the editor).
4. Page transitions and tap feedback. Smooth skeleton-to-content transitions.
5. Playwright tests at 390x844 and 360x640; screenshots saved.

### PHASE 5 - Animated lesson experience (the core of learning)
Facts about the existing code: `LessonDetailView` has `content_en_md`, `content_bn_md`, `learning_objectives`, `interactive_examples` (title, code, input_data, expected_output, explanation_en, explanation_bn), `guided_exercise`, `skill_slug`, `track_slugs`, `estimated_minutes`, `progress_status`, `reading_completed`, `exercise_passed`. The viewer is `frontend/src/features/learning/lesson-viewer.tsx`. Offline lessons live in IndexedDB. This phase is a PRESENTATION layer: do not edit or duplicate lesson content in the repo or database, and keep the skill-state machine (introduced -> guided -> verified_independent -> retained) exactly as is. Everything is behind `FF_LESSON_PLAYER`; with the flag off or with unparseable content, the old viewer is used.

5.1 Lesson Player: turn the long page into step cards. Deterministic parser splits the markdown by headings into steps (fallback to the current full page if fewer than 2 steps or parse errors). Progress dots and a progress bar, next/back buttons, keyboard arrows, swipe on mobile, animated transitions, remaining read time, "learning objectives" opening card, and the language switch respected inside the lesson. Reading completion still calls the existing `markLessonReadingComplete` only when the learner finishes the last step.
5.2 Visual explainers library in `frontend/src/features/learning/visuals/` (typed, data-driven, bilingual captions, play/pause/step/speed controls, reduced-motion = static step-through):
- VariableBoxes (memory boxes showing assignment and reassignment)
- LoopStepper (highlight current code line, iteration counter, variable table changing step by step)
- ConditionFlow (animated if/else flowchart taking one branch)
- FunctionMachine (input -> function -> output)
- ListIndexStrip (array cells with indices, highlights off-by-one and boundaries)
- CallStack (for recursion, push/pop animation)
- StringSlicer, DataTypeCards, ErrorAnatomy (reading a Python/JS/C error message line by line)
Each visual is authored teaching content with a small "Illustration / চিত্র" label. They never execute code. Choose which visual appears for which lesson through a typed registry keyed by `skill_slug` (inspect the real skill slugs in the seed data and the code, map the concepts that exist, skip those that do not). Lessons with no mapping render text only, as before. Adding a new visual later must only need one new data file.
5.3 Predict the Output: use each lesson's existing `interactive_examples` (code + expected_output). The learner predicts first (free-text, compared after normalizing whitespace), then the existing "Run" shows the real result, then the bilingual explanation reveals. No new answer keys, no hidden tests.
5.4 Check yourself: after the final step show 3 short checks built only from existing lesson content (objectives and predict-the-output examples). If a lesson has too little content, show fewer. Wrong answers get gentle explanation, never penalties.
5.5 From learning to testing: a completion screen with an animated summary and ONE clear primary button leading to the next verified step recommended by the existing journey/recommendation logic (guided exercise -> practice problem -> transfer check -> later retention check). Label it "Take the test / পরীক্ষা দিন" where it truly starts verification. Animate the real skill-state change from the skill graph data after verified progress. Do not invent states.
5.6 Lessons list: a "mission map" per learner track (path of nodes with animated progress, completed / current / locked reflecting real `prerequisites_met` and `progress_status`), with illustrations on track headers.
5.7 Works offline: the player must work for downloaded lessons from IndexedDB and queue progress events exactly like today. Add tests.
5.8 Tests: parser (headings, code blocks, empty, malformed), each visual's state logic, reduced-motion behavior, flag off = old viewer, offline mode, Bangla and English content selection, a11y (keyboard and screen reader announcements for step changes).

### PHASE 6 - Engagement and Fun Pack (server-verified)
Backend:
- New migration: `xp_events` (unique per user + source_type + source_id, idempotent), `user_badges`, `daily_goal_settings`, `user_engagement_state` if needed. RLS ENABLE + FORCE, own rows only, `SECURITY DEFINER` functions with explicit `search_path`.
- `backend/app/services/growth/engagement_service.py`: XP only from server-verified events (accepted submission, completed lesson reading + guided exercise, passed transfer check, passed 24h retention check). Fewer XP when hints were used, most for zero-hint transfer solves. Streak from distinct active days in the user's timezone (default Asia/Dhaka) with one freeze per week. Levels with friendly titles in both languages. Badges: First Run, First Fix, 3/7/30-day streak, Lesson Explorer, Transfer Master, Retention Keeper, Bug Hunter.
- Endpoints: `GET /api/v1/growth/engagement`, `PUT /api/v1/growth/daily-goal`, `GET /api/v1/growth/bug-of-the-day` (deterministic by date from problems the student is already eligible for; never exposes hidden tests).
- Tests: same source cannot award XP twice, timezone midnight edge cases, freeze logic, RLS, rate limits.
Frontend (behind `FF_FUN_PACK` and `FF_MASCOT`):
- Dashboard hero card "Today's goal": progress ring, streak flame, level bar, next best action linking to the daily plan.
- Mascot Thinky with state-based bilingual messages; badge shelf on the profile; badge-unlock and level-up moments; confetti (tiny custom canvas/CSS, no heavy library); count-up numbers.
- Bug of the Day card, Predict-the-Output quick round (from lesson examples), weekly goal chest, shareable progress card (canvas to PNG, name + avatar + streak only, Web Share API for WhatsApp/Facebook), optional synthesized sounds (default OFF).
- Settings: Fun mode on/off, sounds on/off, daily goal size. Respect Low-data and reduced-motion.

### PHASE 7 - Free push notifications
1. Migration `push_subscriptions` (user_id, platform 'web' | 'fcm', endpoint or token, keys, created_at, last_seen_at, revoked_at), RLS own rows, unique per endpoint/token. Preferences: opt-in per category and quiet hours (additive).
2. Backend: `POST/DELETE /api/v1/notifications/push-subscriptions`. Web Push via `pywebpush` with VAPID env variables (`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`), plus a script `backend/scripts/generate_vapid_keys.py`. An FCM v1 sender behind the same interface, chosen by platform, configured by env (service-account JSON from env). Hook into the existing notifications service best-effort: no sensitive content in payloads, remove subscriptions on 404/410, never block the request, bounded concurrency.
3. Reminders without paid infrastructure: protected `POST /api/v1/notifications/internal/send-reminders` (secret header, constant-time compare) for streak-at-risk, retention-check-due and assignment-deadline reminders, called by a scheduled GitHub Actions workflow `.github/workflows/reminders.yml` (inactive until the owner adds secrets; document it). Respect opt-in, quiet hours, and send at most N per day per user.
4. Frontend: `push` and `notificationclick` handlers in `frontend/public/sw.js` WITHOUT weakening the never-cache rules (update the SW security test accordingly). Ask for permission only after the first successful solve or from a Settings toggle, never on first load. On iOS Safari show "Add to Home Screen first" guidance (bilingual). Notification texts in the user's language.
5. Tests for subscription CRUD, RLS, quiet hours, payload safety, 410 cleanup, reminder endpoint auth.

### PHASE 8 - Landing page, illustrations, demo
1. Rewrite `frontend/src/app/(public)/page.tsx` in simple, jargon-free bilingual copy: benefit-first headline ("Write code, find your mistake, learn by thinking"), 3-step how-it-works with illustrations, real screenshots from `docs/screenshots`, FAQ (Is it free? Which languages? Does it work on my phone? Offline?), one clear primary CTA, the install-app section, and a collapsed "For teachers and institutions" section holding the technical details. Portal logins live in the navbar. Scroll-reveal animations with IntersectionObserver, a subtle animated code-to-result hero illustration (CSS), real numbers only or none.
2. Illustration set per Section 7.4 including empty states, track covers, badges, offline/404/error pages, onboarding steps, mascot, and an Open Graph image (1200x630).
3. "Try one problem without an account" behind `FF_DEMO_TRY`: a dedicated public demo problem flagged in the database (sample tests only, no hidden tests, never a real curriculum problem), through the existing execution router, strict per-IP rate limiting, a global daily cap protecting the free OnlineCompiler monthly quota, no persistence of submitted code, then a gentle "Create an account to save progress" prompt.
4. SEO/share: metadata, Open Graph and Twitter cards, sitemap, robots, structured data (Course/EducationalOrganization only with real facts).
5. Onboarding polish for new students: 3 short animated steps (choose language, choose track, set daily goal) before the first lesson.

### PHASE 9 - Android APK with Capacitor (keep ONE codebase)
Do NOT static-export (SSR and cookie auth). Do not change the auth flow. No Google sign-in (blocked in WebViews).
1. Create `mobile/` with a Capacitor project: appId `com.thinkfirst.app`, appName "Think First", `server.url` from an env variable pointing to the production site, `androidScheme: https`, `allowNavigation` limited to the app domain and Supabase, an offline fallback page in `mobile/www` (bilingual).
2. Plugins: `@capacitor/app` (deep links), `splash-screen`, `status-bar`, `network`, `push-notifications` (FCM, wired to the push_subscriptions API with platform 'fcm'). Generate icons/splash from `frontend/public/icons/icon-512x512.png` with `@capacitor/assets` (use the maskable icon for the adaptive icon).
3. Android App Links for password-reset and email-confirmation links; placeholder `frontend/public/.well-known/assetlinks.json` with a clear TODO for the signing SHA-256.
4. Web side: detect Capacitor to hide the "Install app" prompt and use native push instead of Web Push. Handle the Android back button and status bar colors in light/dark.
5. CI: `.github/workflows/android-release.yml` that builds a signed release APK on a version tag and attaches it to a GitHub Release using GitHub Secrets (keystore base64, passwords). Never commit a keystore.
6. Write `docs/mobile/ANDROID_APK.md` in very simple English with exact steps: install Android Studio, create the keystore, add the secrets, run the workflow, test on a real phone, and how users install the APK (allow unknown sources). Also a short Bangla version `docs/mobile/ANDROID_APK_BN.md`.
7. If an Android SDK is available, run `npx cap sync` and a debug build and record the result; if not, say so. Do not fake it.

### PHASE 10 - Leaderboard and study groups (privacy-first, behind FF_SOCIAL)
1. Weekly XP leaderboard scoped to the student's class and friends. Opt-in only (`show_on_leaderboard`, default false). Display name and avatar only, never email or private profile fields. Weekly reset, computed server-side with RLS-safe functions with explicit `search_path`.
2. Study groups with hashed invite codes (reuse the classroom invite-code pattern and its rate limits), group page showing members' milestones only (streaks, badges, counts), never code or hidden-test results. Member and group limits enforced in the database.
3. Safety: report button, block user, teacher/admin moderation for class-linked groups, audit-log entries for moderation, creation rate limits, EN + BN profanity filter for names and titles.
4. Bilingual, mobile-first, dark-mode safe, linked from the More sheet.
5. Tests for privacy (opted-out users never appear), RLS, invite-code rate limits, moderation, block behavior.
6. A public feed is out of scope for V2.

### PHASE 11 - Final polish, verification and report
1. Consistency sweep: spacing, typography, icons, empty/error states, copy, translations, animations on every main screen in both languages and both themes.
2. Re-run everything: all suites, Playwright at 390x844 and 360x640 in light and dark and in both languages, Lighthouse (performance, accessibility, best practices, PWA) on the landing page and the student dashboard, axe checks, i18n audit, `npm audit`, backend dependency audit if available.
3. Compare against BASELINE.md: nothing that passed before may fail now.
4. Update `README.md`, docs, `.env.example` and `render.yaml` (new env variables only, no secrets) and capture new screenshots into `docs/screenshots/v2/after/` and refresh the README screenshots.
5. Write the final deliverables (Section 9).

## 9. Final deliverables (all committed on `v2/integration`)

- `docs/release/V2_FINAL_REPORT.md`: what was built per phase, before/after screenshots list, real test/Lighthouse results, bugs found and fixed (from BUGS.md), Deferred items with reasons, known limitations, and anything not verified (and why).
- `docs/release/DEPLOY_CHECKLIST_V2.md`: exact manual steps for the owner to review the diff, push, apply migrations in order (with a backup/rollback note for each), set new env variables, deploy frontend/backend, set up the free pinger, and smoke-test on a real phone (Android Chrome PWA, iPhone Add to Home Screen, the APK).
- `docs/release/USER_TODO_V2.md`: only-the-owner tasks (Firebase project, VAPID keys in production env, keystore and GitHub Secrets, Bangla copy review, real device tests, content additions for more lesson visuals).
- `docs/development/v2/BUGS.md`, `PROGRESS.md`, `BASELINE.md`, `INVENTORY.md`.
- A local annotated git tag `v2-candidate` (NOT pushed) and a clean `git log --oneline` summary.
Finish by giving me a short, plain summary: what is done, what is deferred, what I must do manually.

---

## Appendix A - Bangla glossary (use consistently; extend in docs/i18n/GLOSSARY_BN.md)

| English | Bangla |
| --- | --- |
| Home | হোম |
| Learn / Lessons | শিখুন / পাঠ |
| Practice | অনুশীলন |
| Problem | সমস্যা |
| Problem Bank | সমস্যা ভান্ডার |
| Classes | ক্লাস |
| Assignments | অ্যাসাইনমেন্ট |
| Daily Plan | আজকের পরিকল্পনা |
| Diagnostic | দক্ষতা যাচাই |
| Learning DNA | শেখার প্রোফাইল (Learning DNA) |
| Retention check | স্মরণ পরীক্ষা |
| Transfer check | নতুন সমস্যায় পরীক্ষা |
| History | ইতিহাস |
| Settings | সেটিংস |
| Profile | প্রোফাইল |
| Notifications | বিজ্ঞপ্তি |
| Run | চালান |
| Submit | জমা দিন |
| Hint | ইঙ্গিত |
| AI Mentor | এআই মেন্টর |
| Test case | টেস্ট কেস |
| Accepted / Wrong answer | সঠিক / ভুল উত্তর |
| Runtime error / Compile error | রানটাইম ত্রুটি / কম্পাইল ত্রুটি |
| Time limit exceeded | সময়সীমা পার |
| Streak | টানা দিন |
| XP | XP (পয়েন্ট) |
| Level | লেভেল |
| Badge | ব্যাজ |
| Leaderboard | লিডারবোর্ড |
| Study group | স্টাডি গ্রুপ |
| Daily goal | দৈনিক লক্ষ্য |
| Login / Register / Logout | লগইন / নিবন্ধন / লগআউট |
| Install app | অ্যাপ ইনস্টল করুন |
| Offline | অফলাইন |
| Dark mode / Light mode | ডার্ক মোড / লাইট মোড |
| Beginner / Intermediate / Advanced | শুরুর স্তর / মাঝারি / উন্নত |
| Next / Back / Retry | পরের ধাপ / আগের ধাপ / আবার চেষ্টা করুন |
| Take the test | পরীক্ষা দিন |
| Mascot Thinky | থিংকি |

## Appendix B - PROGRESS.md template

```
# V2 Progress
Current phase: N   Last commit: <hash>
## Done
- [Phase 0] ...
## In progress
- ...
## Next
- ...
## Decisions
- <date> <decision> because <reason>
## Deferred (with reason)
- ...
## Not verified (and why)
- ...
```

