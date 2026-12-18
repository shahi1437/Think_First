# Think_First (CodeMentor AI) — V2 Baseline Codebase Inventory

- **Source Worktree:** `Think_First_Hardening` (`develop` @ `bf996e9`, branched to `v2/integration`)
- **Inventory Totals:** 42 Next.js App Router routes (40 pages + 1 route handler + 1 manifest) · 139+ FastAPI endpoints (2 root `/health/*` + `/api/v1/*`) · 24 Supabase SQL migrations · 7 `frontend/public/` files · 14 `frontend/src/lib/` files (including new `feature-flags.ts`).

---

## 1. Next.js App Router Routes (`frontend/src/app/`)

> **Shared App Router Files:** Root `layout.tsx` (`Providers`), `error.tsx`, `not-found.tsx`, `globals.css`, `favicon.ico`, `icon.svg`; portal layouts `student/layout.tsx`, `teacher/layout.tsx`, `admin/layout.tsx` (all wrap `AppShell` + `ServiceUnavailableState` + `requireAuthenticatedUser`); error/loading boundaries under `student/`, `teacher/`, `admin/`, `student/lessons/[slug]/`, `student/problems/[id]/`, `teacher/assignments/[assignmentId]/`, `teacher/classes/[courseId]/`.

### 1.1 Public, PWA & Auth Routes

| Path | Route Group / Dir | Role / Access | Main Component / Feature File |
| :--- | :--- | :--- | :--- |
| `/` | `(public)` | Public | `app/(public)/page.tsx` (`PublicNavbar`, `HeroWorkspace3DLoader`, `InstallAppButton`, `PwaInstallSection`, `PublicFooter`) |
| `/offline` | root (`offline`) | Public (PWA offline workspace) | `components/pwa/offline-workspace-client.tsx` (`OfflineWorkspaceClient`) |
| `/manifest.webmanifest` | root (`manifest.ts`) | Public (Next.js MetadataRoute) | `app/manifest.ts` (`MetadataRoute.Manifest`) |
| `/auth/callback` | `auth` (Route Handler) | Public (OAuth / Email OTP / Recovery callback) | `app/auth/callback/route.ts` |
| `/login` | `(auth)` | Public (redirects if authenticated) | `features/auth/login-form.tsx` (`LoginForm` inside `AuthPortalShell`) |
| `/login/student` | `(auth)` | Public (Student portal login) | `features/auth/login-form.tsx` (`LoginForm`) |
| `/login/teacher` | `(auth)` | Public (Teacher portal login) | `features/auth/login-form.tsx` (`LoginForm`) |
| `/login/admin` | `(auth)` | Public (Admin portal login) | `features/auth/login-form.tsx` (`LoginForm`) |
| `/register` | `(auth)` | Public | `features/auth/register-form.tsx` (`RegisterForm`) |
| `/forgot-password` | `(auth)` | Public | `features/auth/forgot-password-form.tsx` (`ForgotPasswordForm`) |
| `/reset-password` | `(auth)` | Public (password recovery session) | `features/auth/reset-password-form.tsx` (`ResetPasswordForm`) |
| `/accept-teacher-invite` | `(auth)` | Public / Authenticated (invite redemption) | `features/auth/accept-teacher-invite-client.tsx` (`AcceptTeacherInviteClient`) |

### 1.2 Student Portal Routes (`student/layout.tsx` — `student | teacher | admin`)

| Path | Route Group / Dir | Role / Access | Main Component / Feature File |
| :--- | :--- | :--- | :--- |
| `/student` | `student` | `student`, `teacher`, `admin` | `features/learning/learning-dashboard-client.tsx` (`LearningDashboardClient`), `DashboardOpening`, `ProfileCompletionCard` |
| `/student/onboarding` | `student` | `student`, `teacher`, `admin` | `features/onboarding/onboarding-form.tsx` (`OnboardingForm`) |
| `/student/diagnostic` | `student` | `student`, `teacher`, `admin` (requires onboarding) | `features/learning/diagnostic-workspace.tsx` (`DiagnosticWorkspace`) |
| `/student/lessons` | `student` | `student`, `teacher`, `admin` (requires onboarding) | `app/student/lessons/page.tsx` (`LanguageSelector`, `LessonOfflineButton`, `OfflineLessonsManagerBar`) |
| `/student/lessons/[slug]` | `student` | `student`, `teacher`, `admin` (requires onboarding) | `features/learning/lesson-viewer.tsx` (`LessonViewer`) |
| `/student/problems` | `student` | `student`, `teacher`, `admin` | `features/problems/problem-bank-client.tsx` (`ProblemBankClient`) |
| `/student/problems/[id]` | `student` | `student`, `teacher`, `admin` | `features/workspace/coding-workspace.tsx` (`CodingWorkspace`) |
| `/student/dna` | `student` | `student`, `teacher`, `admin` | `features/growth/learning-dna-client.tsx` (`LearningDnaClient`) |
| `/student/daily-plan` | `student` | `student`, `teacher`, `admin` | `features/growth/daily-plan-client.tsx` (`DailyPlanClient`) |
| `/student/history` | `student` | `student`, `teacher`, `admin` | `features/growth/learning-history-client.tsx` (`LearningHistoryClient`) |
| `/student/retention` | `student` | `student`, `teacher`, `admin` | `features/growth/retention-client.tsx` (`RetentionClient`) |
| `/student/classes` | `student` | `student`, `teacher`, `admin` | `features/student-classroom/student-classes-client.tsx` (`StudentClassesClient`) |
| `/student/assignments` | `student` | `student`, `teacher`, `admin` | `features/student-classroom/student-assignments-client.tsx` (`StudentAssignmentsClient`) |
| `/student/assignments/[assignmentId]` | `student` | `student`, `teacher`, `admin` | `features/student-classroom/student-assignment-detail-client.tsx` (`StudentAssignmentDetailClient`) |
| `/student/profile` | `student` | `student` only (`allowedRoles: ["student"]`) | `features/profile/profile-editor.tsx` (`ProfileEditor`) |
| `/student/settings` | `student` | `student`, `teacher`, `admin` | `features/onboarding/onboarding-form.tsx` (`OnboardingForm`) |

### 1.3 Teacher Portal Routes (`teacher/layout.tsx` — `teacher | admin`)

| Path | Route Group / Dir | Role / Access | Main Component / Feature File |
| :--- | :--- | :--- | :--- |
| `/teacher` | `teacher` | `teacher`, `admin` | `features/teacher/teacher-dashboard-client.tsx` (`TeacherDashboardClient`), `DashboardOpening`, `ProfileCompletionCard` |
| `/teacher/classes` | `teacher` | `teacher`, `admin` | `features/teacher/teacher-classes-client.tsx` (`TeacherClassesClient`) |
| `/teacher/classes/[courseId]` | `teacher` | `teacher`, `admin` | `features/teacher/teacher-class-detail-client.tsx` (`TeacherClassDetailClient`) |
| `/teacher/assignments` | `teacher` | `teacher`, `admin` | `features/teacher/teacher-assignments-client.tsx` (`TeacherAssignmentsClient`) |
| `/teacher/assignments/[assignmentId]` | `teacher` | `teacher`, `admin` | `features/teacher/teacher-assignment-review-client.tsx` (`TeacherAssignmentReviewClient`) |
| `/teacher/profile` | `teacher` | `teacher`, `admin` | `features/profile/profile-editor.tsx` (`ProfileEditor`) |

### 1.4 Admin Portal Routes (`admin/layout.tsx` — `admin`)

| Path | Route Group / Dir | Role / Access | Main Component / Feature File |
| :--- | :--- | :--- | :--- |
| `/admin` | `admin` | `admin` | `features/admin/admin-dashboard-client.tsx` (`AdminDashboardClient`), `DashboardOpening`, `ProfileCompletionCard`, `SystemStatusCard` |
| `/admin/problems` | `admin` | `admin` | `features/admin/problem-studio.tsx` (`AdminProblemStudio`) |
| `/admin/curriculum` | `admin` | `admin` | `features/admin/curriculum-manager-client.tsx` (`CurriculumManagerClient`) |
| `/admin/diagnostics` | `admin` | `admin` | `features/admin/diagnostics-knowledge-client.tsx` (`DiagnosticsKnowledgeClient`) |
| `/admin/audit` | `admin` | `admin` | `features/admin/audit-access-client.tsx` (`AuditAccessClient`), `features/admin/teacher-management-section.tsx` (`TeacherManagementSection`) |
| `/admin/operations` | `admin` | `admin` | `features/admin/system-operations.tsx` (`SystemOperations`) |
| `/admin/security` | `admin` | `admin` | `features/admin/security-console.tsx` (`SecurityConsole`) |
| `/admin/profile` | `admin` | `admin` | `features/profile/profile-editor.tsx` (`ProfileEditor`) |

---

## 2. FastAPI Endpoints (`backend/app/api/`)

### 2.1 Health, Meta & Observability

| Method | Full Path | Router File | Auth / Role | Brief Purpose |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/health/live` | `health.py` (root) | Public | Process liveness probe |
| `GET` | `/health/ready` | `health.py` (root) | Public | Readiness probe verifying real PostgreSQL connectivity |
| `GET` | `/api/v1/meta` | `health.py` | Public | Versioned API metadata for client connectivity checks |
| `POST` | `/api/v1/telemetry/web-vitals` | `telemetry.py` | Public | Privacy-safe aggregate Core Web Vitals ingestion (zero PII) |

### 2.2 Identity, Users & Private Profiles

| Method | Full Path | Router File | Auth / Role | Brief Purpose |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/users/me` | `users.py` | Authenticated | Return authenticated user's profile, DB-backed roles, and preferences |
| `POST` | `/api/v1/users/me/verify-portal` | `users.py` | Authenticated | Verify DB-backed role authorization for a login portal (rate-limited) |
| `POST` | `/api/v1/users/me/onboarding` | `users.py` | Authenticated | Persist onboarding inputs and compute initial entry track |
| `PATCH` | `/api/v1/users/me/preferences` | `users.py` | Authenticated | Update authenticated user's learning preferences |
| `GET` | `/api/v1/users/me/ml-consent` | `users.py` | Authenticated | Return opt-in consent state for anonymized ML debugging datasets |
| `PUT` | `/api/v1/users/me/ml-consent` | `users.py` | Authenticated | Record explicit opt-in or revocation of anonymized ML dataset consent |
| `GET` | `/api/v1/users/teacher-invitations/inspect` | `users.py` | Public (rate-limited) | Inspect a teacher invitation token prior to acceptance |
| `POST` | `/api/v1/users/me/accept-teacher-invitation` | `users.py` | Authenticated | Accept verified teacher invitation token and activate DB-backed Teacher role |
| `GET` | `/api/v1/teacher/me` | `users.py` | `teacher`, `admin` | Verify Teacher/Admin DB-backed role access |
| `GET` | `/api/v1/users/me/profile/{portal}/summary` | `profiles.py` | Authenticated + portal role | Return portal profile completion % and real student/teacher activity stats |
| `GET` | `/api/v1/users/me/profile/avatar` | `profiles.py` | Authenticated | Return owned private avatar path and signed Supabase Storage URL |
| `POST` | `/api/v1/users/me/profile/avatar` | `profiles.py` | Authenticated | Upload, WebP-optimize, persist, and audit private profile avatar (<= 2 MB) |
| `DELETE` | `/api/v1/users/me/profile/avatar` | `profiles.py` | Authenticated | Remove profile avatar and enqueue safe retired-object cleanup |
| `GET` | `/api/v1/users/me/profile/{portal}` | `profiles.py` | Authenticated + portal role | Read role-scoped private profile details (`common`, `student`, `teacher`) |
| `PATCH` | `/api/v1/users/me/profile/{portal}` | `profiles.py` | Authenticated + portal role | Update role-scoped private profile details (audited) |

### 2.3 Problems, Code Execution, Workspace & Outbound Execution Worker

| Method | Full Path | Router File | Auth / Role | Brief Purpose |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/languages` | `problems.py` | Authenticated | List enabled execution languages from platform language registry |
| `GET` | `/api/v1/problems` | `problems.py` | Authenticated | Search/filter published programming & debugging problems with adaptive signals |
| `GET` | `/api/v1/problems/{problem_id}` | `problems.py` | Authenticated | Return published problem statement, starter code, and public test cases only |
| `POST` | `/api/v1/submissions` | `submissions.py` | Authenticated | Execute public tests (`run`) or full public + hidden tests (`submit`) |
| `POST` | `/api/v1/submissions/custom-run` | `submissions.py` | Authenticated | Run student code against custom stdin + optional expected output |
| `GET` | `/api/v1/submissions` | `submissions.py` | Authenticated | List authenticated user's own submission history |
| `GET` | `/api/v1/submissions/{submission_id}` | `submissions.py` | Authenticated (owner or `admin`) | Fetch a single submission's sanitized execution results |
| `POST` | `/api/v1/submissions/{submission_id}/cancel` | `submissions.py` | Authenticated | Cancel a queued execution job before worker execution starts |
| `PUT` | `/api/v1/workspace/revisions` | `submissions.py` | Authenticated | Autosave or manually checkpoint code & debugging notes |
| `GET` | `/api/v1/workspace/revisions` | `submissions.py` | Authenticated | List recent code revisions for a problem version |
| `GET` | `/api/v1/execution/status` | `execution_worker.py` | Authenticated | Return non-sensitive live code execution availability |
| `GET` | `/api/v1/internal/execution-worker/status` | `execution_worker.py` | Execution Worker | Read-only availability probe for runner control scripts |
| `POST` | `/api/v1/internal/execution-worker/heartbeat` | `execution_worker.py` | Execution Worker | Register/refresh local Judge0 runner online heartbeat |
| `POST` | `/api/v1/internal/execution-worker/claim` | `execution_worker.py` | Execution Worker | Atomically claim next pending execution job (`FOR UPDATE SKIP LOCKED`) |
| `POST` | `/api/v1/internal/execution-worker/jobs/{job_id}/result` | `execution_worker.py` | Execution Worker | Persist verified Judge0 execution outcomes for a leased job |
| `POST` | `/api/v1/internal/execution-worker/jobs/{job_id}/release` | `execution_worker.py` | Execution Worker | Release an in-flight leased job on graceful worker shutdown |
| `POST` | `/api/v1/internal/execution-worker/jobs/{job_id}/renew` | `execution_worker.py` | Execution Worker | Renew active job lease & worker heartbeat during multi-test runs |
| `POST` | `/api/v1/internal/execution-worker/offline` | `execution_worker.py` | Execution Worker | Mark execution worker offline on graceful stop |

### 2.4 Socratic AI Mentor, ML Diagnosis & Transfer Verification

| Method | Full Path | Router File | Auth / Role | Brief Purpose |
| :--- | :--- | :--- | :--- | :--- |
| `POST` | `/api/v1/mentor/sessions` | `mentor.py` | Authenticated | Create or resume a bounded Socratic mentor session for a problem |
| `GET` | `/api/v1/mentor/sessions/{session_id}` | `mentor.py` | Authenticated (owner) | Fetch mentor session state, turns, citations, and hint usage |
| `POST` | `/api/v1/mentor/sessions/{session_id}/turns` | `mentor.py` | Authenticated (owner) | Submit a student turn / hint request to Socratic mentor state machine |
| `POST` | `/api/v1/mentor/diagnose/{submission_id}` | `mentor.py` | Authenticated (owner) | Run own ML error classifier on a failed submission |
| `GET` | `/api/v1/verifications/problem/{source_problem_id}` | `verifications.py` | Authenticated | Inspect linked unseen transfer challenge & unlock state |
| `POST` | `/api/v1/verifications/{verification_link_id}/attempts` | `verifications.py` | Authenticated | Submit independent transfer attempt (0 hints, real sandbox execution) |
| `GET` | `/api/v1/verifications/attempts` | `verifications.py` | Authenticated | List authenticated student's transfer verification attempts |
| `GET` | `/api/v1/learning/events` | `verifications.py` | Authenticated | List authenticated student's persisted learning events |

### 2.5 Adaptive Learning, Tracks, Lessons, Diagnostics & Skill Graph

| Method | Full Path | Router File | Auth / Role | Brief Purpose |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/learning/languages` | `learning.py` | Authenticated | List learning languages with per-language student progress overview |
| `POST` | `/api/v1/learning/languages/select` | `learning.py` | Authenticated | Switch active learning language |
| `GET` | `/api/v1/learning/journey` | `learning.py` | Authenticated | Return structured learning journey state across stages |
| `GET` | `/api/v1/learning/dashboard` | `learning.py` | Authenticated | Return adaptive student learning dashboard data |
| `GET` | `/api/v1/learning/dashboard-bundle` | `learning.py` | Authenticated | Return consolidated student dashboard bundle (reduces client round-trips) |
| `GET` | `/api/v1/learning/tracks` | `learning.py` | Authenticated | List learning tracks and student track enrollment/recommendation status |
| `POST` | `/api/v1/learning/tracks/select` | `learning.py` | Authenticated | Manually select student's active learning track |
| `GET` | `/api/v1/learning/lessons` | `learning.py` | Authenticated | List published bilingual lessons with student progress |
| `GET` | `/api/v1/learning/lessons/{slug}` | `learning.py` | Authenticated | Return published lesson content (`en`/`bn`), examples, and guided exercise |
| `POST` | `/api/v1/learning/lessons/{lesson_id}/reading` | `learning.py` | Authenticated | Mark lesson reading complete (idempotent; supports offline sync `eventId`) |
| `POST` | `/api/v1/learning/lessons/{lesson_id}/exercise/run` | `learning.py` | Authenticated | Run guided lesson exercise in execution sandbox & update completion |
| `POST` | `/api/v1/learning/diagnostics/sessions` | `learning.py` | Authenticated | Start an adaptive 8-domain diagnostic assessment session |
| `GET` | `/api/v1/learning/diagnostics/sessions` | `learning.py` | Authenticated | List student's diagnostic sessions |
| `GET` | `/api/v1/learning/diagnostics/sessions/{session_id}` | `learning.py` | Authenticated (owner) | Fetch diagnostic session state, next question, or domain results |
| `POST` | `/api/v1/learning/diagnostics/sessions/{session_id}/answers` | `learning.py` | Authenticated (owner) | Submit diagnostic answer (MCQ/code) and adaptively update queue & Skill Graph |
| `GET` | `/api/v1/learning/skill-graph` | `learning.py` | Authenticated | Return prerequisite-aware Skill Graph nodes, edges, and student mastery states |
| `GET` | `/api/v1/learning/recommendations` | `learning.py` | Authenticated | Return deterministic explainable next-step learning recommendations |

### 2.6 Longitudinal Growth (Learning DNA, Daily Plan, History, Retention & Timelines)

| Method | Full Path | Router File | Auth / Role | Brief Purpose |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/growth/learning-dna` | `growth.py` | `student`, `teacher`, `admin` | Compute & persist evidence-based 6-dimension Learning DNA profile |
| `GET` | `/api/v1/growth/daily-plan` | `growth.py` | `student`, `teacher`, `admin` | Return today's active Adaptive Daily Learning Plan + history |
| `POST` | `/api/v1/growth/daily-plan/regenerate` | `growth.py` | `student`, `teacher`, `admin` | Regenerate today's daily plan, archiving prior active version |
| `PATCH` | `/api/v1/growth/daily-plan/tasks/{task_id}` | `growth.py` | `student`, `teacher`, `admin` | Update a daily plan task's completion status (used by offline sync too) |
| `GET` | `/api/v1/growth/history` | `growth.py` | `student`, `teacher`, `admin` | Searchable, filterable persistent longitudinal learning timeline |
| `GET` | `/api/v1/growth/retention` | `growth.py` | `student`, `teacher`, `admin` | Sync eligible spaced retention schedules & return due/upcoming checks |
| `POST` | `/api/v1/growth/retention/{schedule_id}/attempts` | `growth.py` | `student`, `teacher`, `admin` | Run sandbox retention verification enforcing `>= 24h` retention invariant |
| `GET` | `/api/v1/growth/debugging-timeline` | `growth.py` | `student`, `teacher`, `admin` | Return chronological per-problem AI Debugging Timelines |
| `GET` | `/api/v1/growth/verified-progress` | `growth.py` | `student`, `teacher`, `admin` | Return execution-verified progress strictly separated from estimates |

### 2.7 Notifications, Student Classrooms & Teacher Portal

| Method | Full Path | Router File | Auth / Role | Brief Purpose |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/notifications` | `notifications.py` | `student`, `teacher`, `admin` | List role-scoped in-app notifications with unread badge count |
| `PATCH` | `/api/v1/notifications/{notification_id}/read` | `notifications.py` | `student`, `teacher`, `admin` | Mark a single owned notification as read |
| `POST` | `/api/v1/notifications/read-all` | `notifications.py` | `student`, `teacher`, `admin` | Mark all unread notifications for the authenticated user as read |
| `POST` | `/api/v1/teacher/classes/{course_id}/announcements` | `notifications.py` | `teacher`, `admin` | Broadcast a teacher announcement to active enrolled students |
| `GET` | `/api/v1/student/classes` | `student_classroom.py` | `student`, `teacher`, `admin` | List classes where student has active or pending membership |
| `POST` | `/api/v1/student/classes/join` | `student_classroom.py` | `student`, `teacher`, `admin` | Join a class via hashed invitation code (rate-limited) |
| `POST` | `/api/v1/student/classes/{course_id}/leave` | `student_classroom.py` | `student`, `teacher`, `admin` | Leave an enrolled class if class policy permits |
| `GET` | `/api/v1/student/assignments` | `student_classroom.py` | `student`, `teacher`, `admin` | List published assignments across active enrolled classes |
| `GET` | `/api/v1/student/assignments/{assignment_id}` | `student_classroom.py` | `student`, `teacher`, `admin` | Inspect assignment details, pinned problems, attempts, released grade & feedback |
| `POST` | `/api/v1/student/assignments/{assignment_id}/submit` | `student_classroom.py` | `student`, `teacher`, `admin` | Execute code & record assignment attempt with server-enforced policy |
| `GET` | `/api/v1/teacher/dashboard` | `teacher.py` | `teacher`, `admin` | Aggregated Teacher Dashboard across authorized classes |
| `GET` | `/api/v1/teacher/classes` | `teacher.py` | `teacher`, `admin` | List classes taught by authenticated teacher |
| `POST` | `/api/v1/teacher/classes` | `teacher.py` | `teacher`, `admin` | Create a new class with an initial high-entropy invitation code |
| `GET` | `/api/v1/teacher/classes/{course_id}` | `teacher.py` | `teacher`, `admin` | Inspect class details, invites, roster, assignments & class analytics |
| `GET` | `/api/v1/teacher/classes/{course_id}/students/{student_id}/performance` | `teacher.py` | `teacher`, `admin` | Drill down into an enrolled student's performance in the class |
| `PATCH` | `/api/v1/teacher/classes/{course_id}` | `teacher.py` | `teacher`, `admin` | Edit class metadata and enrollment policy |
| `POST` | `/api/v1/teacher/classes/{course_id}/archive` | `teacher.py` | `teacher`, `admin` | Archive or restore a class without losing historic records |
| `POST` | `/api/v1/teacher/classes/{course_id}/invitations` | `teacher.py` | `teacher`, `admin` | Generate a new high-entropy class invitation code |
| `POST` | `/api/v1/teacher/classes/{course_id}/invitations/{invitation_id}/revoke` | `teacher.py` | `teacher`, `admin` | Revoke an active class invitation code |
| `PATCH` | `/api/v1/teacher/classes/{course_id}/memberships/{membership_id}` | `teacher.py` | `teacher`, `admin` | Approve a pending student or remove a student from roster |
| `GET` | `/api/v1/teacher/assignments` | `teacher.py` | `teacher`, `admin` | List assignments across teacher's authorized classes |
| `POST` | `/api/v1/teacher/assignments` | `teacher.py` | `teacher`, `admin` | Create draft/published assignment pinned to Admin-approved problem versions |
| `GET` | `/api/v1/teacher/assignments/{assignment_id}` | `teacher.py` | `teacher`, `admin` | Inspect assignment metadata, pinned problems, submissions, grades & audit logs |
| `PATCH` | `/api/v1/teacher/assignments/{assignment_id}` | `teacher.py` | `teacher`, `admin` | Edit an unpublished draft assignment |
| `POST` | `/api/v1/teacher/assignments/{assignment_id}/publish` | `teacher.py` | `teacher`, `admin` | Publish a draft assignment to enrolled students |
| `POST` | `/api/v1/teacher/assignments/{assignment_id}/archive` | `teacher.py` | `teacher`, `admin` | Archive an assignment safely while retaining historical submissions/grades |
| `POST` | `/api/v1/teacher/submissions/{submission_id}/grade` | `teacher.py` | `teacher`, `admin` | Save draft grade, publish grade, or request revision (immutable audit trail) |

### 2.8 Admin Studio, Governance, Operations & Security (`admin` only)

| Method | Full Path | Router File | Auth / Role | Brief Purpose |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/admin/overview` | `admin_overview.py` | `admin` | Real DB metrics, review queue, curriculum coverage & audit summary |
| `GET` | `/api/v1/admin/operations/health` | `admin_overview.py` | `admin` | Live PostgreSQL, ML artifact, OnlineCompiler/Judge0/Piston & LLM readiness |
| `GET` | `/api/v1/admin/audit-logs` | `admin_overview.py` | `admin` | List immutable admin/content/auth audit events with actor resolution |
| `GET` | `/api/v1/admin/users` | `admin_users.py` | `admin` | List users and their DB-backed roles |
| `POST` | `/api/v1/admin/users/{user_id}/roles` | `admin_users.py` | `admin` | Grant a role to a user (audited) |
| `DELETE` | `/api/v1/admin/users/{user_id}/roles/{role}` | `admin_users.py` | `admin` | Revoke a role (last-admin protected, audited) |
| `GET` | `/api/v1/admin/teachers` | `admin_users.py` | `admin` | List active teachers and pending/historical teacher invitations |
| `GET` | `/api/v1/admin/teachers/lookup` | `admin_users.py` | `admin` | Check whether an email is an active teacher, existing user, or pending invite |
| `POST` | `/api/v1/admin/teachers/invitations` | `admin_users.py` | `admin` | Create secure pending Teacher Invitation |
| `POST` | `/api/v1/admin/teachers/invitations/{invitation_id}/resend` | `admin_users.py` | `admin` | Rotate token and resend/extend pending or expired Teacher Invitation |
| `DELETE` | `/api/v1/admin/teachers/invitations/{invitation_id}` | `admin_users.py` | `admin` | Revoke a pending Teacher Invitation |
| `POST` | `/api/v1/admin/languages/sync` | `admin_problems.py` | `admin` | Fetch live Judge0 language IDs and sync platform language registry |
| `GET` | `/api/v1/admin/problems` | `admin_problems.py` | `admin` | List all problems across draft, validated, approved, published, archived states |
| `POST` | `/api/v1/admin/problems` | `admin_problems.py` | `admin` | Author a new draft problem with variants, private reference solution & tests |
| `GET` | `/api/v1/admin/problems/{problem_id}` | `admin_problems.py` | `admin` | Inspect latest version including hidden tests & private reference solutions |
| `PATCH` | `/api/v1/admin/problems/{problem_id}` | `admin_problems.py` | `admin` | Update draft or branch a new draft version if latest is already published |
| `POST` | `/api/v1/admin/problems/{problem_id}/validate` | `admin_problems.py` | `admin` | Validate reference solutions (& buggy starter code) via real sandbox execution |
| `POST` | `/api/v1/admin/problems/{problem_id}/approve` | `admin_problems.py` | `admin` | Record human review approval on a validated problem version |
| `POST` | `/api/v1/admin/problems/{problem_id}/publish` | `admin_problems.py` | `admin` | Publish validated/approved problem version to Student Problem Bank |
| `POST` | `/api/v1/admin/problems/{problem_id}/submit-review` | `admin_problems.py` | `admin` | Move validated problem version into human review queue |
| `POST` | `/api/v1/admin/problems/{problem_id}/reject` | `admin_problems.py` | `admin` | Reject candidate version back to draft with mandatory reviewer feedback |
| `POST` | `/api/v1/admin/problems/{problem_id}/archive` | `admin_problems.py` | `admin` | Archive problem from discovery while keeping pinned assignment versions |
| `GET` | `/api/v1/admin/problems/{problem_id}/versions` | `admin_problems.py` | `admin` | Return immutable version history & reviews for side-by-side comparison |
| `GET` | `/api/v1/admin/learning/tracks` | `admin_learning.py` | `admin` | List learning tracks for admin management |
| `PATCH` | `/api/v1/admin/learning/tracks/{track_slug}` | `admin_learning.py` | `admin` | Update track metadata/configuration |
| `GET` | `/api/v1/admin/learning/lessons` | `admin_learning.py` | `admin` | List all lessons across draft/published/archived states |
| `GET` | `/api/v1/admin/learning/lessons/{lesson_id}` | `admin_learning.py` | `admin` | Inspect full admin lesson details & exercise tests |
| `POST` | `/api/v1/admin/learning/lessons` | `admin_learning.py` | `admin` | Create or version a bilingual lesson |
| `PATCH` | `/api/v1/admin/learning/lessons/{lesson_id}/status` | `admin_learning.py` | `admin` | Transition lesson lifecycle status |
| `POST` | `/api/v1/admin/learning/lessons/{lesson_id}/validate-exercise` | `admin_learning.py` | `admin` | Validate lesson guided exercise via sandbox execution |
| `GET` | `/api/v1/admin/learning/diagnostic-questions` | `admin_learning.py` | `admin` | List all diagnostic questions including private answer keys |
| `POST` | `/api/v1/admin/learning/diagnostic-questions` | `admin_learning.py` | `admin` | Author a new diagnostic question & answer key |
| `PATCH` | `/api/v1/admin/learning/diagnostic-questions/{question_id}` | `admin_learning.py` | `admin` | Update diagnostic question metadata/prompt/answers |
| `PATCH` | `/api/v1/admin/learning/diagnostic-questions/{question_id}/status` | `admin_learning.py` | `admin` | Transition diagnostic question lifecycle status |
| `POST` | `/api/v1/admin/learning/diagnostic-questions/{question_id}/validate` | `admin_learning.py` | `admin` | Validate coding diagnostic question via sandbox execution |
| `POST` | `/api/v1/admin/learning/import-bundle` | `admin_learning.py` | `admin` | Import & validate protected curriculum bundle |
| `GET` | `/api/v1/admin/knowledge` | `admin_knowledge.py` | `admin` | List RAG knowledge documents & chunk counts |
| `POST` | `/api/v1/admin/knowledge` | `admin_knowledge.py` | `admin` | Create/update RAG knowledge document & re-embed `pgvector` chunks |
| `POST` | `/api/v1/admin/knowledge/seed` | `admin_knowledge.py` | `admin` | Seed approved Python RAG knowledge corpus |
| `PATCH` | `/api/v1/admin/knowledge/{document_id}/status` | `admin_knowledge.py` | `admin` | Approve/reject/archive RAG knowledge document |
| `POST` | `/api/v1/admin/knowledge/search` | `admin_knowledge.py` | `admin` | Debug similarity search against approved `pgvector` chunks |

---

## 3. Supabase SQL Migrations (`supabase/migrations/`)

| # | Exact Filename (Chronological Order) |
| :--- | :--- |
| 01 | `20261120000001_identity_roles_and_audit.sql` |
| 02 | `20261120000002_problems_and_execution.sql` |
| 03 | `20261120000003_ai_mentor_rag_and_verification.sql` |
| 04 | `20261120000004_learning_tracks_lessons_diagnostics_skill_graph.sql` |
| 05 | `20261120000005_learning_dna_daily_plan_history_retention.sql` |
| 06 | `20261120000006_classrooms_assignments_grading.sql` |
| 07 | `20261120000007_admin_studio_curriculum_governance.sql` |
| 08 | `20261120000008_phase9_performance_indexes.sql` |
| 09 | `20261122000009_multilanguage_learning_and_execution.sql` |
| 10 | `20261123000010_execution_worker_queue.sql` |
| 11 | `20261127000011_in_app_notifications.sql` |
| 12 | `20261129000012_harden_rls_security_definer_and_constraints.sql` |
| 13 | `20261129000013_validate_hardened_constraints.sql` |
| 14 | `20261202000014_python38_compatible_starter_code.sql` |
| 15 | `20261203000015_onlinecompiler_cloud_execution_and_quota.sql` |
| 16 | `20261203000016_validate_onlinecompiler_provider_constraints.sql` |
| 17 | `20261203000017_multilanguage_512mb_problem_memory_limit.sql` |
| 18 | `20261205000018_private_profile_details.sql` |
| 19 | `20261205000019_private_profile_avatar_security.sql` |
| 20 | `20261205000020_profile_avatar_cleanup_queue.sql` |
| 21 | `20261205000021_enqueue_deleted_profile_avatar.sql` |
| 22 | `20261206000022_performance_composite_indexes.sql` |
| 23 | `20261208000023_performance_n_plus_one_and_query_indexes.sql` |
| 24 | `20261208000024_admin_security_state.sql` |

> Next V2 additive migration timestamps start at `20261214000025_<slug>.sql`.

---

## 4. `frontend/public/` & `frontend/src/lib/` Inventory

### 4.1 `frontend/public/` (+ Dynamic App Manifest)

| File Path | Size | Role / Notes |
| :--- | :--- | :--- |
| `frontend/public/sw.js` | 10,227 B | Universal PWA Service Worker (`tf-pwa-shell-v1`, `tf-pwa-static-v1`); precaches `/offline`, `/manifest.webmanifest`, icons & `/offline` chunks; strictly never caches cross-origin, auth/protected routes, `Authorization` headers, `next-action`, `Set-Cookie`, or `no-store`/`private` responses; relays `thinkfirst-offline-sync` |
| `frontend/public/favicon.ico` | 177 B | Legacy browser favicon |
| `frontend/public/icons/apple-touch-icon.png` | 5,442 B | iOS Home Screen icon |
| `frontend/public/icons/icon-192x192.png` | 9,626 B | Standard 192×192 PWA & shortcut icon |
| `frontend/public/icons/icon-512x512.png` | 25,254 B | Standard 512×512 PWA icon |
| `frontend/public/icons/icon-maskable-512x512.png` | 13,312 B | Maskable 512×512 Android adaptive PWA icon |
| `frontend/public/.gitkeep` | 2 B | Directory placeholder |
| `frontend/src/app/manifest.ts` | 81 lines | Dynamic Next.js Web App Manifest served at `/manifest.webmanifest` |

### 4.2 `frontend/src/lib/` Key Files

| File Path | Lines | Key Exports & Purpose |
| :--- | :--- | :--- |
| `frontend/src/lib/api-client.ts` | 3,046 | 127 exports: centralized Zod-validated REST client, cold-start retries, GET deduplication, 401 token refresh |
| `frontend/src/lib/env.ts` | 42 | CSP-safe Zod v4 (`jitless: true`), `publicEnv`, `normalizeBaseUrl`, `isSupabaseConfigured` |
| `frontend/src/lib/feature-flags.ts` | 46 | V2 feature flags (`FF_BOTTOM_NAV`, `FF_LESSON_PLAYER`, `FF_FUN_PACK`, `FF_MASCOT`, `FF_SOCIAL`, `FF_DEMO_TRY`) |
| `frontend/src/lib/pwa/offline-store.ts` | 491 | Account-scoped IndexedDB (`thinkfirst_offline_v1`) downloaded lessons & offline progress queue |
| `frontend/src/lib/pwa/sync-engine.ts` | 185 | Serialized idempotent queue flush + Background Sync registration |
| `frontend/src/lib/pwa/platform.ts` | 210 | Standalone mode & OS/browser-aware PWA install instructions |
| `frontend/src/lib/auth/server-guard.ts` | 110 | React `cache()`-deduplicated RSC guard `requireAuthenticatedUser` |
| `frontend/src/lib/auth/roles.ts` | 176 | Role priority & open-redirect-safe path helpers |
| `frontend/src/lib/auth/auth-helpers.ts` | 241 | Callback URLs, OTP error formatting, cross-tab logout broadcast |
| `frontend/src/lib/supabase/client.ts` | 15 | Browser Supabase client |
| `frontend/src/lib/supabase/server.ts` | 32 | Server Supabase client |
| `frontend/src/lib/languages.ts` | 79 | 5-language metadata & Monaco language mapping |
| `frontend/src/lib/code-diff.ts` | 130 | Workspace revision line diff |
| `frontend/src/lib/format-date.ts` | 59 | Deterministic UTC date/time formatters |
