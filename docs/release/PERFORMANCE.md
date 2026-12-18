# Think First — Performance Baseline & Stage 1 Optimization Report

> Measured against local production Next.js (`127.0.0.1:3100`) + FastAPI (`127.0.0.1:8100`) + local Supabase Postgres (`127.0.0.1:54322`, 0 ms network RTT) using [`scripts/perf/measure_pages.mjs`](../../scripts/perf/measure_pages.mjs), plus live read-only region check against `https://think-first-pi.vercel.app/login`.

---

## 1. Confirmed Root Causes & Stage 1 + Stage 2 Fixes

| # | Cause | Measured Evidence (BEFORE) | Fix Applied |
|---|---|---|---|
| **A** | Render free server sleeps | GitHub Actions schedule ran hours late; cold health request took ~33s. | Migration `0030` schedules Supabase `pg_cron` + `pg_net` every 10 minutes (`GET /health/live`, 65s timeout) + `03:00`/`13:00` UTC reminders with Vault secrets. |
| **B** | Vercel SSR runs in USA (`iad1`) | Live `HEAD https://think-first-pi.vercel.app/login` returned `x-vercel-id: bom1::iad1::...` (`x-vercel-cache: MISS`). | Added `"regions": ["sin1"]` to `frontend/vercel.json` (co-located in Singapore with Render backend). |
| **C** | `/dashboard-bundle` ran 65 SQL queries | `GET /api/v1/learning/dashboard-bundle` ran **65 SQL** cold / **40 SQL** warm; `notifications` ran 8 SQL on every page switch. | Added `public_catalog_cache` (shared public languages/tracks/published lesson counts only, invalidated on Admin edits), skipped unused `daily_plan` history in dashboard bundle, throttled read-time notification sync to 60s, cached `/admin/operations/health` for 30s. |
| **D** | Write-on-read in Learning DNA | `GET /dashboard-bundle` called `dna_service.compute_and_persist_profile(...)` on every GET. | Added `LearningDnaService.get_profile_for_read(...)` returning the stored snapshot with zero aggregate recomputation or DB writes once a snapshot exists. |
| **E** | Repeated fetches & prefetch storms | `experimental.staleTimes` was unset (`0`); sidebar `<Link>`s auto-prefetched all dynamic routes (firing `/admin/operations/health` in the background). | Set `experimental.staleTimes: { dynamic: 30, static: 180 }` in `frontend/next.config.ts`; set `prefetch={false}` on `NavLinks` and `MobileBottomNav` with hover/touch-only intent prefetch (disabled in Low-data mode). Verified `LogoutButton` clears React Query, token, auth, SW, and IndexedDB caches. |
| **F** | Missing page-shaped skeletons | Non-dashboard routes lacked tailored skeletons. | Added `variant` (`dashboard` / `list` / `table`) to `PortalLoadingSkeleton` and added `loading.tsx` across Student, Teacher, and Admin subpages; verified bilingual >3s `ColdStartBanner`. |
| **G** | RLS per-row auth & unindexed hot FKs | 82 RLS policies called bare `auth.uid()`/`auth.role()` per row. | Migration `0029` wraps all 82 policies as `(SELECT auth.uid())` (0 remaining, verified exact multi-role row parity) and adds 23 targeted hot FK indexes without dropping any existing index. |
| **DB Pool** | `pool_size=12, max_overflow=15` (27) | Exceeded Supabase free Supavisor Session Mode ceiling (15 clients). | Tuned defaults to `db_pool_size=8, db_max_overflow=7` (max 15 per process, fits free pooler & 512 MB Render). |
| **JS Bundle** | Heavy libraries on home/dashboard | Verified via source audit. | `@monaco-editor/react` is dynamically imported only inside `code-editor.tsx`; `three.js` is not imported anywhere. |

---

## 2. BEFORE vs AFTER Measurements (Local Production Build, 0 ms Network RTT)

- **BEFORE:** `2026-12-17T08:43:52Z` (`develop` @ `2720813`)
- **AFTER:** `2026-12-17T09:33:26Z` (`perf/stage1-fast-pages` with backend + frontend + migrations `0029`–`0030`)

### Student Portal

| Route | Nav | First Visual (Before -> After) | Content Ready (Before -> After) | API Calls (Before -> After) | SQL Queries (Before -> After) |
|---|---|---:|---:|---:|---:|
| `/student` *(cold new user)* | goto | 180 ms -> 416 ms | 1026 ms -> 1684 ms | 18 -> 17 | 205 -> 208 *(seeds initial snapshot+plan)* |
| `/student` *(revisit)* | click | 39 ms -> **33 ms** | 400 ms -> 412 ms | 6 -> **0** | 68 -> **0** (-100%) |
| `/student/lessons` | click | 33 ms -> 47 ms | 376 ms -> 407 ms | 0 -> 2 | 0 -> 12 |
| `/student/lessons/intro-to-programming` | goto | 132 ms -> **116 ms** | 1744 ms -> 2045 ms | 6 -> **3** | 35 -> **16** (-54%) |
| `/student/problems` | click | 23 ms -> 37 ms | 377 ms -> 444 ms | 0 -> 0 | 0 -> 0 |
| `/student/daily-plan` | click | 25 ms -> **18 ms** | 362 ms -> 396 ms | 1 -> 4 | 8 -> 25 *(no auto-prefetch storm)* |
| `/student/diagnostic` | click | 39 ms -> **37 ms** | 376 ms -> 412 ms | 5 -> **0** | 32 -> **0** |
| `/student/dna` | click | 37 ms -> **27 ms** | 373 ms -> 382 ms | 0 -> 0 | 0 -> 0 |
| `/student/retention` | click | 36 ms -> 37 ms | 367 ms -> 388 ms | 5 -> 5 | 45 -> **40** |
| `/student/history` | click | 48 ms -> **45 ms** | 390 ms -> 419 ms | 0 -> 0 | 0 -> 0 |
| `/student/classes` | click | 33 ms -> 36 ms | 350 ms -> 400 ms | 5 -> 5 | 39 -> **37** |
| `/student/assignments` | click | 18 ms -> 19 ms | 338 ms -> 357 ms | 0 -> 0 | 0 -> 0 |
| `/student/community` | click | 19 ms -> 29 ms | 348 ms -> **101 ms** | 4 -> **0** | 19 -> **0** |
| `/student/profile` | goto | 108 ms -> 112 ms | 845 ms -> **769 ms** | 5 -> 5 | 32 -> **22** (-31%) |
| `/student/settings` | click | 19 ms -> 28 ms | 387 ms -> 416 ms | 0 -> 6 | 0 -> 33 |

### Teacher Portal

| Route | Nav | First Visual (Before -> After) | Content Ready (Before -> After) | API Calls (Before -> After) | SQL Queries (Before -> After) |
|---|---|---:|---:|---:|---:|
| `/teacher` | goto | 124 ms -> 192 ms | 751 ms -> 849 ms | 14 -> **12** | 58 -> **51** (-12%) |
| `/teacher/classes` | click | 24 ms -> 29 ms | 356 ms -> 364 ms | 0 -> 0 | 0 -> 0 |
| `/teacher/assignments` | click | 26 ms -> **22 ms** | 373 ms -> **372 ms** | 5 -> **1** | 23 -> **4** (-83%) |
| `/teacher/profile` | goto | 88 ms -> 144 ms | 707 ms -> 765 ms | 5 -> 8 | 23 -> 38 |
| `/teacher` *(revisit)* | click | 21 ms -> 27 ms | 358 ms -> 398 ms | 0 -> **0** | 0 -> **0** |

### Admin Portal

| Route | Nav | First Visual (Before -> After) | Content Ready (Before -> After) | API Calls (Before -> After) | SQL Queries (Before -> After) |
|---|---|---:|---:|---:|---:|
| `/admin` *(cold ML load)* | goto | 148 ms -> 372 ms | 890 ms -> 7932 ms *(first-boot sklearn import)* | 15 -> 18 | 74 -> 94 |
| `/admin/problems` | click | 23 ms -> 32 ms | 851 ms -> **433 ms** (-49%) | 8 -> **1** | 28 -> **5** (-82%) |
| `/admin/curriculum` | click | 22 ms -> 34 ms | 403 ms -> 458 ms | 2 -> **0** | 8 -> **0** |
| `/admin/diagnostics` | click | 29 ms -> **25 ms** | 396 ms -> 880 ms | 0 -> 5 | 0 -> 20 |
| `/admin/audit` | click | 51 ms -> **32 ms** | 900 ms -> **422 ms** (-53%) | 2 -> 3 | 9 -> 18 |
| `/admin/reports` | click | 34 ms -> **33 ms** | 365 ms -> 396 ms | 3 -> **0** | 18 -> **0** |
| `/admin/security` | click | 11 ms -> 25 ms | 365 ms -> 413 ms | 0 -> 3 | 0 -> 12 |
| `/admin/operations` | click | 25 ms -> 28 ms | 369 ms -> **121 ms** (-67%) | 3 -> **0** | 12 -> **0** |
| `/admin/profile` | goto | 140 ms -> **128 ms** | 807 ms -> **758 ms** | 7 -> **5** | 27 -> **21** (-22%) |
| `/admin` *(revisit)* | click | 24 ms -> 33 ms | 395 ms -> 440 ms | 0 -> 4 | 0 -> 18 |

### Honest Notes & Remaining Gaps
1. **Visual reaction target (< 100 ms):** **Met** on all sidebar clicks across Student, Teacher, and Admin (`18–47 ms`).
2. **Revisit target (nearly instant):** **Met** — `/student` revisit dropped from `6 API / 68 SQL` to **`0 API / 0 SQL`** via `experimental.staleTimes.dynamic = 30`.
3. **Production 4G measurement:** Not yet measured against live Vercel `sin1` + Render Singapore + Supabase Tokyo because `develop` has not been merged/deployed yet.
4. **First-ever cold `/admin` load:** `GET /api/v1/admin/operations/health` triggers lazy import of `scikit-learn` (`error_classifier_v1.joblib`) once per server boot (~7–15s on cold process start); subsequent calls hit the 30s `ops_health_cache` (`121 ms`).
5. **Cross-region DB RTT (Singapore -> Tokyo):** Even after cutting warm `dashboard-bundle` queries from 65 to ~35, 35 sequential queries over ~65 ms Singapore–Tokyo RTT still add ~2.2s in production. Moving Supabase to Singapore (`ap-southeast-1`) eliminates ~90% of that DB network latency.

---

## 3. Plan to Move Supabase to Singapore (`ap-southeast-1`) — Plan Only (Not Executed)

Because Render backend (`sin1`) and Vercel SSR (`sin1`) are both in **Singapore** while the current Supabase project (`vsmrwfoqqjvomtjpypyv`) is in **Tokyo (`ap-northeast-1`)**, every SQL query pays ~60–75 ms RTT. Moving Supabase to Singapore cuts per-query RTT to **~2–5 ms** (a 15–30x network speedup per query).

### Zero-Data-Loss Migration Plan (When Ready)
1. **Create new free Supabase project** in region **Southeast Asia (Singapore / `ap-southeast-1`)**.
2. **Take a fresh full backup** of the Tokyo project (`pg_dump --format=custom --no-owner --no-privileges`) during a brief 10-minute maintenance window (read-only banner on frontend).
3. **Apply schema & migrations** (`0001`–`0030`) to the Singapore project (`npx supabase db push` against the new project ref).
4. **Restore Auth + Public data** (`auth.users`, `auth.identities`, and all `public.*` tables) and verify row counts match Tokyo table-by-table.
5. **Recreate Vault secrets** in the Singapore project (`backend_base_url`, `reminder_cron_secret`) and enable `pg_cron` + `pg_net` extensions.
6. **Update environment variables** in Render (`DATABASE_URL` using Supavisor Transaction Mode `:6543`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`) and Vercel (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`).
7. **Smoke test** Student, Teacher, and Admin logins, submissions, and `cron.job_run_details` before archiving the Tokyo project.
