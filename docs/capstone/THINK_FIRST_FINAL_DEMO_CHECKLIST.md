# Think_First (CodeMentor AI) — Final Academic Demonstration Checklist

**Target Duration:** 10–15 Minutes  
**Verified Release Branch:** `release/think-first-final-completion`  
**Demo Readiness Status:** Ready for live university demonstration (local Docker Supabase + Judge0 + Piston + FastAPI + Next.js, or deployed staging environment).

---

## 1. Pre-Demonstration Environment Checklist (15 Minutes Before Demo)

- [ ] **Infrastructure Running:**
  - Local Supabase stack active (`127.0.0.1:54321` Auth/PostgREST/Storage, `127.0.0.1:54322` PostgreSQL 17.12 with migrations `000001`–`000023` applied).
  - Judge0 CE server & worker active (`127.0.0.1:2359`) and Piston fallback active (`127.0.0.1:2000`).
- [ ] **Backend & Frontend Servers Running:**
  - FastAPI healthy (`GET http://127.0.0.1:8100/health/ready` returns `200 OK`, `database: ok`).
  - Next.js production server running (`http://localhost:3100`).
- [ ] **Demo Accounts Prepared (Isolated Demo Environment — Never Display Passwords on Projector):**
  - One Student demo account (onboarding completed, enrolled in a demo course).
  - One Teacher demo account (with at least 1 active course and 1 published debugging assignment).
  - One Admin demo account (authoritative `admin` role in `public.user_roles`).
- [ ] **Browser Ready:**
  - Clean Chrome profile (no personal bookmarks/extensions), bookmarks bar set to `/`, `/login/student`, `/login/teacher`, `/login/admin`.
  - Pre-check Dark Mode toggle (`Switch to dark theme` / `Switch to light theme`) and offline DevTools toggle for the PWA demo segment.

---

## 2. Recommended 12-Minute Live Demonstration Sequence

### Segment 1 — Landing Page, Multi-Role Architecture & Theme Fidelity (1.5 min)
1. Open `/` in Light Mode, highlight the three dedicated role portals (**Student**, **Teacher**, **Admin**) and the 5-language interactive workspace preview.
2. Click the **Theme Toggle** button in the top navigation bar to switch cleanly to **Dark Mode**; reload the page to demonstrate zero flash-of-wrong-theme and WCAG 2.2 AA contrast.

### Segment 2 — Student Portal: Debugging, Live Sandbox & Socratic AI Mentor (4 min)
1. Sign in as **Student** via `/login/student` → show the Student Dashboard (`/student`) and 5-language switcher (`Python`, `JavaScript`, `C`, `C++`, `Java` with independent per-language progress).
2. Open **Problem Bank** (`/student/problems`) → highlight adaptive weak-concept recommendations and multi-language badges.
3. Open **`Debug: Inclusive Range Sum`** (`/student/problems/<id>`):
   - Toggle **Light ↔ Dark Mode** to show real-time **Monaco Editor `vs` ↔ `vs-dark`** theme synchronization.
   - Click **Run Code** on the buggy starter code → show real **Judge0 CE** execution (`Wrong Answer`), preserving hidden test case privacy.
   - Open **AI Mentor** → show ML error diagnosis (`loop_boundary_error`), RAG conceptual citation, progressive Socratic hint (never leaking full working code), and **English / বাংলা** bilingual switching.
   - Fix `range(a, b)` → `range(a, b + 1)` and click **Submit Code** → show full `Accepted` verdict.

### Segment 3 — Evidence-Based Learning DNA, Skill Graph & Daily Plan (2 min)
1. Open **Learning DNA** (`/student/dna`) → highlight deterministic, evidence-gated competency bands (*Unobserved → Emerging → Developing → Verified*) backed by our single-query SQL `COUNT(*) FILTER` aggregation (**15.25x faster**, `5.82 ms`).
2. Open **Daily Learning Plan** (`/student/daily-plan`) and **Retention** (`/student/retention`) → explain that 24-hour spaced retention checks unlock only after independent verified mastery (never fabricated).

### Segment 4 — Teacher Portal: Classroom Governance, Assignments & Analytics (2 min)
1. Sign out (automatically clears client/offline caches) and sign in via `/login/teacher`.
2. Show **Teacher Dashboard** (`/teacher`) — live classroom KPIs, Judge0 verdict trends, ML misconception summaries, and **English / বাংলা** toggle.
3. Open **My Classes** (`/teacher/classes`) & **Assignments** (`/teacher/assignments`) — show rate-limited join codes (`CM-XXXXX-XXXXX`), version-pinned immutable assignments, and submission grading/feedback audit trail.

### Segment 5 — Admin Control Center, Security & Operations Telemetry (1.5 min)
1. Sign out and sign in via `/login/admin`.
2. Show **Admin Control Center** (`/admin`) — live database counts, real-time infrastructure health probes (`postgresql`, `ml_classifier`, `judge0`, `piston_fallback`, `socratic_llm`), and cloud failover status.
3. Briefly open **Problem Studio** (`/admin/problems`) and **Users & Audit** (`/admin/audit`) — emphasize draft → Judge0 validation → review → publish governance and PostgreSQL RLS enforcement across all 61 tables.

### Segment 6 — Universal PWA & Offline Resilience (1 min)
1. Open `/offline` or toggle browser **Offline** in DevTools → demonstrate offline lesson reading (English/বাংলা), IndexedDB sync queue persistence across reloads, and strict zero-private-API caching security.

---

## 3. Genuine Verified Demonstration Screenshots (Sanitized)

All screenshots below were captured directly from the live authenticated Next.js + FastAPI + PostgreSQL 17 + Judge0 stack using synthetic demo accounts (`Amina Rahman`, `Prof. Karim Hasan`, `Dr. Nadia Sultana`) with zero real student PII, passwords, or tokens exposed.

### Student Portal — Problem Bank (Dark & Light Mode)
![Student Problem Bank — Dark Mode](screenshots/02-student-problem-bank-dark.png)
![Student Problem Bank — Light Mode](screenshots/02-student-problem-bank-light.png)

### Student Portal — Monaco Code Editor (`vs-dark` / `vs`) & Live Judge0 Workspace
![Student Monaco Workspace — Dark Mode](screenshots/03-student-monaco-workspace-dark.png)
![Student Monaco Workspace — Light Mode](screenshots/03-student-monaco-workspace-light.png)

### Student Portal — Evidence-Based Learning DNA (Dark & Light Mode)
![Student Learning DNA — Dark Mode](screenshots/04-student-learning-dna-dark.png)
![Student Learning DNA — Light Mode](screenshots/04-student-learning-dna-light.png)

### Teacher Portal — Classroom Analytics Dashboard (Dark & Light Mode)
![Teacher Dashboard — Dark Mode](screenshots/05-teacher-dashboard-dark.png)
![Teacher Dashboard — Light Mode](screenshots/05-teacher-dashboard-light.png)

### Admin Portal — Operations & Live Telemetry Control Center (Dark & Light Mode)
![Admin Dashboard — Dark Mode](screenshots/06-admin-dashboard-dark.png)
![Admin Dashboard — Light Mode](screenshots/06-admin-dashboard-light.png)

---

## 4. Fallback Plan During Live Demo
- If conference/university Wi-Fi blocks outbound Gemini API requests or Gemini experiences a transient `503`, **do not panic** — CodeMentor AI automatically switches to its **Deterministic Bilingual Socratic Fallback** and explicitly labels the provider badge honestly, which is itself a strong resilience talking point.
- If local Docker containers slow down, the captured genuine screenshots in `docs/capstone/screenshots/` and the recorded test evidence in `docs/release/THINK_FIRST_FINAL_TEST_EVIDENCE.md` provide complete visual and quantitative verification.
