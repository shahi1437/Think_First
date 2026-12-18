# Think_First (CodeMentor AI) — Technical Viva Q&A, Known Limitations & Future Work

This guide prepares presenters for examiner questions grounded strictly in verified repository implementation and evaluation reports.

---

## 1. Architecture & Engineering Design

**Q1: Why did you choose a Modular Monolith instead of microservices?**  
**A:** Think_First has tightly coupled transactional domains (identity/RBAC, submissions, mastery Skill Graph, classroom grading, and audit logs) that benefit from single-database ACID transactions and low operational overhead on free/hobby cloud tiers. At the same time, untrusted student code execution is strictly isolated out-of-process in external sandboxes (`ResilientExecutionClient` → OnlineCompiler Cloud / Judge0 CE / isolated Piston), giving us the security boundary of distributed execution without microservice complexity. *(See `docs/architecture/ADR-001-modular-monolith.md`.)*

**Q2: How do you prevent untrusted student code from compromising your FastAPI server?**  
**A:** Student code is never passed to Python `eval()`, `exec()`, or local subprocesses inside FastAPI. All runs are routed through `ResilientExecutionClient` to external sandboxed runtimes with strict CPU time, wall-clock, memory, file-size, process, and disabled-network constraints. Learner verdicts (`wrong_answer`, `runtime_error`, `time_limit_exceeded`) never trigger provider failover — only infrastructure outages do.

**Q3: How do you enforce multi-role security across Student, Teacher, and Admin?**  
**A:** Defense in depth across three layers:
1. **Authentication:** Asymmetric Supabase JWKS JWT validation (`PyJWT`) checking signature, issuer, audience, and expiration.
2. **Application RBAC:** Database-backed `public.user_roles` dependencies on every FastAPI route plus dedicated role portals (`/login/student`, `/login/teacher`, `/login/admin`) and advisory locks on teacher invitations.
3. **Database Isolation:** All **61/61** `public.*` PostgreSQL tables enforce `ENABLE + FORCE ROW LEVEL SECURITY`, and all **5/5** `SECURITY DEFINER` functions lock explicit `search_path`.

---

## 2. AI, ML & Verified RAG

**Q4: What is your own ML model vs. the external LLM, and how did you avoid data leakage?**  
**A:** Our deployed error classifier (`ml/artifacts/error_classifier_v1.joblib`, `error-clf-v1.1.0`) is a `scikit-learn` `TF-IDF + Calibrated LinearSVC` model trained on `399` execution-validated **Python** error samples across `58` program families. We used **Nested `StratifiedGroupKFold`** grouped strictly by program family (outer `20%` unseen holdout families, `0` family leakage). The external LLM (Google Gemini `gemini-2.5-flash-lite`, or OpenAI/Ollama) only generates Socratic explanations grounded in ML diagnosis and approved RAG citations — and falls back cleanly to `deterministic_fallback` if unavailable.

**Q5: Does your ML error classifier cover all five programming languages?**  
**A:** We distinguish execution from ML classification transparently:
- **Code Execution:** Full sandboxed execution across all **5 languages** (`Python`, `JavaScript`, `C`, `C++`, `Java`) validated across all `12 × 5 = 60` private problem-language combinations.
- **Error Diagnosis:** Production ML inference covers **Python** (controlled synthetic corpus); **JavaScript, C, C++, and Java** currently use deterministic rule-based diagnostics in production. Candidate multi-language ML models exist in `ml/multilang/` (`docs/ai/multilang-ml-evaluation-report.md`), but are intentionally held back from production until real opt-in student debugging data validates real-world generalization.

**Q6: How do you stop students from prompt-injecting the AI Tutor to get the solution or alter their grades?**  
**A:** Three safeguards: (1) Prompt input sanitization escapes delimiters, strips zero-width characters, and blocks English & Bangla prompt-injection patterns; (2) RAG retrieves only Admin-approved knowledge documents (`status = 'approved'`, cosine threshold `>= 0.22`) and never indexes hidden test cases or reference solutions; (3) The AI Tutor has zero write access to grades, user roles, or Skill Graph mastery states — mastery advances only through server-verified sandbox outcomes.

---

## 3. Assessment Security, Performance & PWA

**Q7: Why were the original public seed problems archived in production?**  
**A:** Because public GitHub seed files (`supabase/seed/001`–`003`) are readable in public Git history, their hidden tests and diagnostic answer keys cannot remain confidential in production. We imported a git-ignored private curriculum bundle (`12` private problems × `5` languages = `60` combinations, `8` new private diagnostics, `16` lessons, `6` RAG docs), verified all items via sandbox execution, and safely soft-archived all `6` public demo problems and `18` public demo diagnostics while preserving 100% of historical student submissions (`26`) and diagnostic responses (`15`).

**Q8: How does the Universal PWA work offline without leaking private student data?**  
**A:** `frontend/public/sw.js` caches only public shell assets (`/`, `/offline`, `/manifest.webmanifest`, static chunks/icons) and explicitly refuses to cache `/student/*`, `/teacher/*`, `/admin/*`, `/api/*`, `/auth/*`, or `/login/*` (which also return `Cache-Control: no-store`). Offline lessons and queued progress events live in browser IndexedDB and synchronize idempotently upon reconnection; logout clears user-scoped offline state.

**Q9: What concrete performance optimizations did you implement and measure?**  
**A:** Consolidated execution quota queries (`8 → 1` SQL query), consolidated Admin Overview aggregates (`10 → 5` SQL queries, cutting live Render warm latency from `2,130 ms` to `1,269 ms`, `-40.4%`), batched notification sync upserts (`N → 1` bulk upsert), added `11` composite/partial PostgreSQL indexes (migration `0022`), enabled FastAPI `GZipMiddleware` + `Server-Timing`, self-hosted `Noto Sans Bengali`, throttled 3D `pointermove` handlers with `requestAnimationFrame`, and added privacy-safe Web Vitals telemetry (`POST /api/v1/telemetry/web-vitals`).

---

## 4. Known Limitations (Honest Assessment)

1. **Synthetic ML Training Provenance:** The deployed Python classifier (`error-clf-v1.1.0`) was trained on execution-validated controlled-synthetic mutations (`python_errors_v1`), not yet on real-world classroom submissions.
2. **Non-Python ML Models Held as Offline Candidates:** JavaScript, C, C++, and Java use deterministic rule-based error diagnosis in production until consent-gated student data validates `ml/multilang/` candidates.
3. **Free-Tier Hosting Constraints:** Render free tier sleeps after inactivity (~20–35s cold start) and connects from `singapore` to Supabase `ap-northeast-1` (Tokyo), adding cross-region RTT on multi-query first-load endpoints.
4. **Single-Instance Rate Limiter:** The in-memory sliding-window rate limiter is verified sufficient for the current `numInstances = 1` Render deployment, but must migrate to Redis/Upstash before horizontal scaling (`>= 2` instances).
5. **Physical Mobile Hardware & Non-Chromium Browsers:** Automated PWA verification ran in Chromium, native Google Chrome, and Microsoft Edge (desktop & `390×844` mobile emulation); physical iOS/Android hardware installation and Firefox/WebKit Playwright runs require manual verification.
6. **Formal User Study Pending:** Classroom usability evaluation protocols and informed consent forms are prepared (`docs/capstone/USER_TESTING_AND_CONSENT.md`), pending formal institutional user study execution.

---

## 5. Future Work

1. **Consent-Gated ML Retraining:** Collect real opt-in student debugging traces via `ml/tools/export_consented_student_dataset.py` + human review (`validate_and_label.py`) to validate and promote Python and multi-language ML models.
2. **Distributed Rate Limiting & Regional Co-Location:** Introduce Redis/Upstash rate limiting and co-located database/compute regions when scaling beyond free-tier single-instance traffic.
3. **Expanded Bilingual Curriculum:** Author intermediate and advanced Bangla/English guided lessons and multi-language diagnostic coding items across JS, C, C++, and Java.
4. **Physical-Device & Classroom Field Study:** Conduct an IRB/department-approved user study comparing learning transfer and retention outcomes against baseline coding tools.
