# Think_First (CodeMentor AI) — Feature-to-Test Traceability Matrix

Date: 2026-12-18

| Domain | Feature | Primary Implementation | Automated Test Coverage | Status |
| --- | --- | --- | --- | --- |
| Public & Auth | Homepage, Navbar, Bilingual Switch | `frontend/src/components/landing/landing-content.tsx` | `phase8-landing-and-demo.test.tsx`, `role-portals-and-homepage.test.tsx` | **PASS** |
| Public & Auth | Registration, Login (3 Portals), Recovery, Multi-Tab Sync | `frontend/src/features/auth/*` | `auth-recovery-and-session.test.tsx`, `auth-recovery-and-session.spec.ts` | **PASS** |
| Public & Auth | Account Deletion & Data Export | `backend/app/services/account_deletion.py`, `account_export.py` | `account-deletion.spec.ts`, backend account deletion tests | **PASS** |
| Public & Auth | Privacy Policy, Terms & Public Verify | `frontend/src/features/policies/policy-page.tsx`, `app/(public)/verify/[code]/page.tsx` | `npm run build` + `dark-mode-and-contrast.spec.ts` | **PASS** |
| Student Portal | Dashboard, Smart Onboarding, Roadmap, Recommendations | `frontend/src/features/learning/*`, `features/onboarding/*` | `phase4-adaptive-flow.test.tsx`, `phase12-learning-completion.spec.ts` | **PASS** |
| Student Portal | Lesson Player, Visual Explainers, Offline Sync | `frontend/src/features/learning/lesson-player.tsx`, `visuals/*` | `phase5-lesson-player.test.tsx`, `pwa-universal-offline.spec.ts` | **PASS** |
| Student Portal | Problem Bank & 5-Language Coding Workspace | `frontend/src/features/workspace/coding-workspace.tsx` | `coding-workspace.test.tsx`, `multilanguage-learning.spec.ts`, `phase3-journey.spec.ts` | **PASS** |
| Student Portal | AI Mentor, Debugging Timeline & Transfer Verification | `frontend/src/features/mentor/*`, `features/verification/*` | `mentor-panel.test.tsx`, `phase5-adaptive-journey.spec.ts` | **PASS** |
| Student Portal | Learning DNA, Daily Plan, Retention, XP/Streaks/Badges | `frontend/src/features/growth/*`, `backend/app/services/growth/*` | `phase6-growth.test.tsx`, `phase6-engagement.test.tsx`, `phase6-growth-journey.spec.ts` | **PASS** |
| Student Portal | Leaderboard, Study Groups, Moderation | `backend/app/api/v1/social.py`, `frontend/src/features/social/*` | `phase10-social.test.tsx`, `safety-reports.test.tsx` | **PASS** |
| Student Portal | Notifications & Push Subscriptions | `backend/app/api/v1/notifications.py`, `frontend/public/sw.js` | `phase7-push.test.tsx`, `pwa-offline-and-sw-security.test.ts` | **PASS** |
| Teacher Portal | Classes, Invites, Roster, Assignments, Grading, Analytics | `frontend/src/features/teacher/*`, `backend/app/services/classroom/*` | `phase7-classroom-journey.spec.ts`, `teacher-management.spec.ts` | **PASS** |
| Admin Portal | Dashboard, Problem Studio, Curriculum, Diagnostics, Audit, Security | `frontend/src/features/admin/*`, `backend/app/api/v1/admin_*.py` | `phase8-admin.test.tsx`, `admin-security-console.test.tsx`, `phase8-admin-journey.spec.ts` | **PASS** |
| Stage 6.1 | `BrowserPythonRunner` (Pyodide Web Worker) | `frontend/src/features/workspace/browser-python-runner.tsx` + `coding-workspace.tsx` | `stage6-1-pyodide-runner.test.tsx`, `phase4-5-integration-and-dark-mode.test.tsx` | **PASS** |
| Stage 6.2 | `ProblemQaPanel` (Q&A, Spoilers, Report, Block) | `frontend/src/features/workspace/problem-qa-panel.tsx` + `backend/app/api/v1/problem_comments.py` | `stage6-2-problem-qa.test.tsx`, `stage6-full-ui-integration.test.tsx`, `test_stage6_2_problem_comments.py` | **PASS** |
| Stage 6.3 | `MilestoneShareCard` (Privacy-Safe PNG Share) | `frontend/src/features/growth/milestone-share-card.tsx` + `badge-shelf-and-share-card.tsx` | `stage6-3-share-card.test.tsx`, `stage6-full-ui-integration.test.tsx` | **PASS** |
| Stage 6.4 | `ExamModeBanner` & Server Exam Enforcement | `frontend/src/features/classroom/exam-mode-banner.tsx` + `backend/app/services/classroom/exam_guard.py` | `stage6-4-exam-mode.test.tsx`, `test_stage6_4_exam_mode.py` | **PASS** |
| Stage 6.5 | `CertificateCard` & Public `/verify/[code]` | `frontend/src/features/growth/certificate-card.tsx`, `student-certificates-section.tsx`, `backend/app/api/v1/certificates.py` | `stage6-5-certificates.test.tsx`, `stage6-full-ui-integration.test.tsx`, `test_stage6_5_certificates.py` | **PASS** |
| Stage 6.6 | `BanglaReadAloudButton` (Browser Bangla TTS) | `frontend/src/components/bangla-read-aloud-button.tsx` + `lesson-player.tsx` | `stage6-6-bangla-read-aloud.test.tsx`, `stage6-full-ui-integration.test.tsx` | **PASS** |
| Curriculum | 90 New Bilingual Problems (540 Test Cases) | `backend/content/stage4/batch_01..09_problems.json` | `test_stage4_batch1_problems.py`, `test_stage4_batch2_problems.py`, `test_stage4_batches_3_to_9.py` | **PASS (Validation) / BLOCKED (Live Import)** |
