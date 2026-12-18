# Think_First (CodeMentor AI) — Performance Hardening Report

**Branch:** `perf/think-first-complete-hardening` (branched from `origin/develop` @ `0a3fa65`)  
**Date:** 2026-12-08  
**Scope:** Backend SQLAlchemy 2.x Async N+1 Elimination, PostgreSQL Index Optimization, Intelligent HTTP/TTL/TanStack Caching, Image/Asset Hardening, Optimistic UI Concurrency, Frontend/Backend Runtime Performance, and PWA/Offline Stability.

---

## 1. Executive Summary

A full-stack performance, database, caching, asset, and runtime audit was executed against the actual `Think_First` codebase. Verified bottlenecks were fixed with additive, backward-compatible changes while preserving Supabase JWT verification, database-backed RBAC, PostgreSQL RLS, hidden test-case isolation, and all existing functionality.

---

## 2. Verified N+1 Query Eliminations (Before vs. After)

| # | Area / Method | Root Cause Discovered | Fix Implemented | Query Count Before | Query Count After |
|---|---|---|---|---|---|
| 1 | `SkillGraphService.sync_phase3_and_phase4_evidence` (`backend/app/services/learning/skill_graph.py`) | Looped over up to 25 `VerificationAttempt` rows calling `get_submission_by_id` (2 SQL w/ `selectinload`), `get_verification_link_by_id` (1 SQL), and `get_student_skill_state` (1 SQL) on every dashboard/skill-graph read. | Added `MentorRepository.list_verified_independent_attempts_with_context()` (single SQL JOIN filtering `outcome='verified_independent'` and language) and preloaded `list_student_skill_states()` once into memory. | `1 + 4N` (up to **101** queries at `N=25`) | **2** queries (`O(1)`) |
| 2 | `NotificationService._sync_teacher_notifications` (`backend/app/services/notifications/service.py`) | Iterated every teacher assignment calling `list_submissions_for_assignment()` (4 SQL each including `attempts`, `grade`, `feedback_entries`) even though only `submitted`/`resubmitted` status & latest verdict were needed. | Added `ClassroomRepository.list_pending_grading_submissions_for_assignments()` (single outerjoin query on `latest_attempt_id` filtered to `status IN ('submitted','resubmitted')`). | `4 + 4N` (**84** queries at `N=20` assignments) | **3** queries (`O(1)`) |
| 3 | `RetentionVerificationService.get_retention_overview` & `sync_schedules_for_student` (`backend/app/services/growth/retention_service.py`) | Looped over schedules calling `get_published_problem()` (3 SQL per schedule incl. unused `test_cases`) and promoted overdue schedules row-by-row (`UPDATE` + `COMMIT` + `REFRESH` each). | Added `ProblemRepository.get_published_problems_by_ids(..., include_test_cases=False)` and `GrowthRepository.bulk_mark_retention_schedules_due()` (single bulk `UPDATE`). | `3N` reads + `N` updates (**40** queries at `N=10`) | **2** reads + **1** bulk `UPDATE` (`O(1)`) |
| 4 | `AdaptiveRecommendationService` (`get_dashboard`, `compute_recommendations`) & `LearningJourneyService._load_problems_and_transfers` | Called `get_latest_verification_attempt()` inside per-problem loops (up to 20 candidate problems) even though `list_latest_verification_attempts_by_links()` already existed. | Wired all 3 loops to `MentorRepository.list_latest_verification_attempts_by_links()`. | `N` per-problem queries (up to **20**) | **1** batched query (`O(1)`) |
| 5 | `AssignmentService._validate_approved_problems` (`backend/app/services/classroom/assignment_service.py`) | Called `get_published_problem()` (3 SQL incl. `variants` & `test_cases`) per linked problem during assignment create/update. | Batched validation via `get_published_problems_by_ids(..., include_variants=False, include_test_cases=False)`. | `3N` (**18** queries for 6 problems) | **1** query (`O(1)`) |
| 6 | `DiagnosticAssessmentService.list_my_sessions` (`backend/app/services/learning/diagnostics_service.py`) | Called `get_diagnostic_question_with_answer()` (2 SQL incl. private `answer_key` immediately discarded) per in-progress session. | Added `LearningRepository.list_diagnostic_questions_by_ids()` (single batched public query without answer keys) and passed preloaded map into `_build_session_view()`. | `2N` queries (+ private key over-fetch) | **1** batched public query (`O(1)`) |
| 7 | `RagKnowledgeService.list_documents` (`backend/app/services/mentor/rag_service.py`) | `list_knowledge_documents()` ran `selectinload(KnowledgeDocument.chunks)` loading full chunk markdown + 256-dim `vector(256)` embeddings solely to compute `len(doc.chunks)`. | Added `MentorRepository.list_knowledge_documents_with_chunk_counts()` (`LEFT OUTER JOIN` + `COUNT(KnowledgeChunk.id)`), and offloaded CPU-bound chunking/embedding in `seed_approved_corpus`/`create_or_update_document` via `asyncio.to_thread`. | 2 queries transferring full embeddings & markdown | **1** aggregate query (no vector payload) |
| 8 | `ExecutionQueueRepository.sweep_expired_and_stale_jobs` (`backend/app/repositories/execution_queue.py`) | Issued per-job `UPDATE execution_workers` and per-job `UPDATE submissions` inside expired/stale sweep loops (up to 100 jobs). | Aggregated decrements per distinct `worker_id` and batched requeued submission status updates into 1 `WHERE id IN (...)` `UPDATE`. | Up to `2N` updates per sweep | `O(distinct_workers) + 1` updates |
| 9 | `GET /api/v1/admin/operations/health` (`backend/app/api/v1/admin_overview.py`) | Opened 3 separate DB sessions executing `get_online_workers_summary()` 3 times concurrently (`_probe_judge0`, `_probe_piston`, `_probe_worker_summary`). | Shared a single `asyncio.create_task(_probe_worker_summary())` across all 3 consumers. | 3 DB sessions / 6 queries | **1** DB session / **2** queries |

All N+1 fixes are guarded by automated query-count regression tests in `backend/tests/test_performance_n_plus_one_and_caching.py`.

---

## 3. PostgreSQL Index Optimization

An exhaustive inventory of all 22 existing migrations (`20261120000001`–`20261206000022`) confirmed existing index coverage and identified 12 genuine missing composite, foreign-key, and partial indexes.

**Additive Migration Added:** `supabase/migrations/20261208000023_performance_n_plus_one_and_query_indexes.sql`

| Index Name | Table & Columns | Predicate | Justification | Write / Storage Cost |
|---|---|---|---|---|
| `idx_execution_jobs_worker_completed` | `execution_jobs (claimed_by_worker_id, completed_at DESC)` | `WHERE status = 'completed' AND claimed_by_worker_id IS NOT NULL` | Eliminates seq-scan on every worker heartbeat (`get_worker_last_completed_job_at`). | Low (partial index on completed worker jobs only) |
| `idx_submissions_student_problem_created` | `submissions (student_id, problem_id, created_at DESC)` | — | Accelerates student submission history & Mentor latest submission resolution. | Moderate (write-once append table) |
| `idx_hint_events_session_created` | `hint_events (session_id, created_at DESC)` | — | Covers missing FK (`ON DELETE CASCADE`) + `count_hints_used_for_problem`. | Low |
| `idx_audit_logs_target_type_id_created` | `audit_logs (target_type, target_id, created_at ASC, id ASC)` | — | Accelerates teacher invitation audit timeline lookup (`list_audit_events_for_target`). | Low (append-only audit log) |
| `idx_profiles_avatar_url` | `profiles (avatar_url)` | `WHERE avatar_url IS NOT NULL` | Eliminates full `profiles` seq-scans during avatar cleanup verification. | Very low (partial index; rare profile updates) |
| `idx_profile_avatar_cleanup_user` | `profile_avatar_cleanup_queue (user_id, retry_after)` | — | Accelerates per-user pending cleanup checks. | Very low (small transient queue) |
| `idx_assignment_problem_links_problem` | `assignment_problem_links (problem_id, assignment_id)` | — | Missing FK (`ON DELETE RESTRICT`) + `count_assigned_courses_for_problem`. | Very low (teacher authoring writes only) |
| `idx_assignment_problem_links_version` | `assignment_problem_links (problem_version_id, assignment_id)` | — | Missing FK (`ON DELETE RESTRICT`) + pinned assignment authorization check. | Very low |
| `idx_submissions_created_at_verdict` | `submissions (created_at DESC, verdict, language_slug)` | — | Accelerates 24h / 7d time-window aggregates in Admin Operations Health. | Moderate (narrow covering B-tree) |
| `idx_error_diagnoses_created_at` | `error_diagnoses (created_at DESC)` | — | Eliminates seq-scan for 24h error diagnosis volume metric. | Low (narrow single-column B-tree) |
| `idx_user_notifications_recipient_unread_partial` | `user_notifications (recipient_user_id, created_at DESC)` | `WHERE is_read = FALSE` | Accelerates role-agnostic unread listing & `mark_all_read`. | Very low (partial index shrinks as items are read) |
| `idx_verification_attempts_student_verified` | `verification_attempts (student_id, created_at DESC)` | `WHERE outcome = 'verified_independent'` | Accelerates batched Skill Graph sync & classroom transfer counts. | Very low (partial index) |

**Documented Existing Redundant Indexes (NOT dropped to preserve additive safety):**
- `idx_mentor_turns_session` (duplicates `uq_mentor_turns_session_idx`)
- `idx_assignment_problem_links_assignment` (duplicates `UNIQUE (assignment_id, ordinal)`)
- `idx_user_roles_user_id` (prefix of `uq_user_roles_user_role`)
- `idx_knowledge_chunks_doc` (prefix of `uq_knowledge_chunks_doc_idx`)

**Live `EXPLAIN ANALYZE` Status:** `BLOCKED` in this local environment because Docker Desktop / local PostgreSQL daemon is not running (`npipe:////./pipe/dockerDesktopLinuxEngine` unavailable) and production databases are intentionally never modified directly. Migration syntax, idempotency (`IF NOT EXISTS`), transactional safety (`BEGIN; ... COMMIT;`), RLS preservation, and zero duplicate names were automatically verified in `test_index_migration_is_additive_idempotent_and_non_duplicate`.

---

## 4. Intelligent Caching & Account-Switching Isolation

- **Backend Safe Private HTTP Caching (`backend/app/api/v1/problems.py`, `backend/app/api/v1/health.py`, `backend/app/services/problems/service.py`):**
  - `GET /health/live` & `GET /health/ready`: Explicitly set `Cache-Control: no-store` so intermediate proxies never cache readiness status.
  - `GET /api/v1/languages`: Added 300s process-local TTL cache for `ProblemRepository` reads (automatically invalidated in `sync_languages_from_judge0` via `invalidate_languages_cache()`), plus `Cache-Control: private, max-age=300, must-revalidate`, `Vary: Authorization`, and deterministic weak `ETag` with `304 Not Modified` support.
  - `GET /api/v1/problems/{problem_id}`: Added `Cache-Control: private, max-age=120, must-revalidate`, `Vary: Authorization`, and version-keyed `ETag` (`W/"problem-{problem_id}-{version_id}"`) with `304 Not Modified`.
  - All user-private endpoints (`/api/v1/users/me*`, submissions, grades, notifications, teacher/admin endpoints) strictly remain `Cache-Control: no-store`.
- **Frontend TanStack Query & Fetch Deduplication:**
  - `ProblemBankClient` (`frontend/src/features/problems/problem-bank-client.tsx`): Scoped `["problems", ...]` `queryKey` with `accountId` and `activeLanguageSlug` to prevent cross-account/cross-language cache bleed.
  - `LanguageSelector` & `CodingWorkspace`: Invalidate `["problems"]` on language switch and accepted problem submission.
  - `api-client.ts`: Enhanced `browserGetInFlight` to share in-flight GET responses with callers that pass `AbortSignal` (via per-caller `attachAbortRace`), eliminating duplicate parallel `GET /api/v1/users/me/profile/avatar` calls between `ProfileAvatar` and `ProfileEditor`.
- **Cross-Account Offline Isolation Fix (`login-form.tsx`, `offline-store.ts`):**
  - Added `pruneOfflineStoreForAccount(user.id)` and `clearServiceWorkerRuntimeCache()` to `finishVerifiedLogin()` so switching accounts without explicit sign-out never leaks a prior user's IndexedDB downloaded lessons or sync queue.

---

## 5. Image, Asset & Runtime Optimizations

- `ProfileAvatar` (`frontend/src/components/profile-avatar.tsx`): Added explicit `width={36} height={36} decoding="async"` for intrinsic layout sizing and off-main-thread decoding.
- `AppShell` (`frontend/src/components/app-shell.tsx`): Replaced `key={accessToken}` with `key={user.id}` on `<ProfileAvatar>` to eliminate avatar remount flicker on JWT rotation.
- `ProfileEditor` (`frontend/src/features/profile/profile-editor.tsx`): Replaced CSS `backgroundImage` header avatar with an `<img>` carrying explicit `width={56} height={56} decoding="async"`, `alt`, and `onError` initials fallback.
- `CodeEditor` (`frontend/src/features/workspace/code-editor.tsx`): Extracted static `MONACO_OPTIONS` to module scope to prevent object re-allocation on every keystroke.
- `CodingWorkspace` (`frontend/src/features/workspace/coding-workspace.tsx`): Wrapped `computeLineDiff` input in `useDeferredValue(code)` and added duplicate-submit execution guard (`if (runningKind !== null) return;`).
- `ProblemBankClient`, `LearningDashboardClient`, `ThemeProvider`: Memoized derived counts (`useMemo`) and context value.
- `frontend/public/sw.js`: Added bounded `STATIC_CACHE` eviction (`MAX_STATIC_CACHE_ENTRIES = 120`) to prevent unbounded `/_next/static/*` cache growth across deployments.

---

## 6. Optimistic UI Hardening

All optimistic interactions apply strictly to safe, reversible state; code submissions, grades, assessments, and admin RBAC actions remain backend-authoritative.

- `NotificationCenter`: Added per-item `pendingIds` concurrency guard, functional per-item rollback on failure (preserving sibling optimistic updates), visible `role="alert"` error feedback, and busy-state disabling.
- `DailyPlanClient`: Replaced single `updatingTaskId` with `updatingTaskIds: Set<string>` and functional per-task rollback so concurrent task toggles cannot clobber each other; added duplicate-click guard on plan regeneration.
- `LanguageSelector`: Enabled immediate optimistic tab switch with exact rollback + error alert on failure and `["problems"]` query invalidation on success.
- `LearningDashboardClient`: Added immediate optimistic learning-track switch with duplicate-click guard and rollback on failure.

---

## 7. Automated Verification & Build Evidence

| Suite | Command | Result | Details |
|---|---|---|---|
| Backend Lint | `ruff check .` | **PASS** | 0 errors |
| Backend Format | `ruff format --check .` | **PASS** | 167/167 files formatted |
| Backend Static Typing | `mypy app` (`strict = true`) | **PASS** | 0 issues across 120 source files |
| Backend Unit & Integration | `pytest -p no:cacheprovider -m "not live" -q` | **PASS** | **217 passed**, 16 deselected (`live`) (baseline: 210 passed -> +7 new regression tests) |
| ML Pipeline | `pytest -p no:cacheprovider ml/tests -q` | **PASS** | **16 passed** |
| Frontend ESLint | `npm run lint` | **PASS** | 0 errors |
| Frontend TypeScript | `npm run typecheck` | **PASS** | 0 errors |
| Frontend Vitest | `npm test` | **PASS** | **30 test files, 163 tests passed** (baseline: 156 passed -> +7 new tests) |
| Frontend Production Build | `npm run build` | **PASS** | Next.js 16.4.6 (Turbopack) compiled in `1.75s`, TypeScript in `4.2s`, static prerender in `507ms` |
| Frontend E2E Dark Mode & WCAG Contrast | `npx playwright test tests/e2e/dark-mode-and-contrast.spec.ts` | **PASS** | **2 passed** (`49.1s`) — 0 WCAG 2.2 AA violations across 8 routes (Light + Dark, Desktop + Mobile), zero pre-hydration flash |
| Frontend E2E Universal PWA & Offline | `npx playwright test tests/e2e/pwa-universal-offline.spec.ts` | **PASS** | **4 passed** (`28.7s`) — manifest, SW headers, no-private-cache fallback, 7 responsive viewports, IndexedDB offline persistence, Safari install guides |
| Live DB / `EXPLAIN ANALYZE` / Live E2E (`@pytest.mark.live`) | Requires local Docker/Supabase & Judge0 | **BLOCKED** | Docker daemon not running locally (`npipe:////./pipe/dockerDesktopLinuxEngine`); production DB intentionally untouched |

---

## 8. Remaining Limitations & Follow-Up Opportunities

1. **Live PostgreSQL `EXPLAIN ANALYZE`:** Execute `supabase/migrations/20261208000023_performance_n_plus_one_and_query_indexes.sql` against a staging Supabase PostgreSQL 17 instance and verify index-only/index scans via `EXPLAIN (ANALYZE, BUFFERS)`.
2. **Outbound HTTP Connection Pooling:** Creating shared `httpx.AsyncClient` pools inside FastAPI lifespan (`backend/app/main.py`) for Judge0/OnlineCompiler/Supabase Storage remains a clean future latency optimization.
3. **Learning DNA SQL Aggregation:** `LearningDnaService` still fetches bounded per-student evidence lists in Python; moving summary counts to SQL `COUNT(*) FILTER (...)` can further reduce memory footprint for power users with thousands of submissions.
