<div align="center">

# CodeMentor AI (`Think_First`)

**Think First. Code Better.**

*An AI-assisted adaptive programming, debugging, and classroom learning platform engineered as a security-hardened modular monolith with isolated 5-language execution and Universal PWA offline learning.*

[![CI](https://github.com/shahi1437/Think_First/actions/workflows/ci.yml/badge.svg?branch=develop)](https://github.com/shahi1437/Think_First/actions/workflows/ci.yml)
[![Next.js](https://img.shields.io/badge/Next.js-16.4-000000?logo=nextdotjs&logoColor=white)](frontend/package.json)
[![FastAPI](https://img.shields.io/badge/FastAPI-0.115+-009688?logo=fastapi&logoColor=white)](backend/pyproject.toml)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-17%20%2B%20pgvector-4169E1?logo=postgresql&logoColor=white)](docker-compose.yml)
[![Supabase](https://img.shields.io/badge/Supabase-Auth%20%26%20RLS-3FCF8E?logo=supabase&logoColor=white)](supabase/migrations/)
[![PWA](https://img.shields.io/badge/PWA-Offline%20Ready-5A0FC8)](frontend/next.config.ts)

[Live Demo](https://think-first-pi.vercel.app) · [Repository](https://github.com/shahi1437/Think_First) · [Backend Health](https://codementor-ai-backend-6sbr.onrender.com/health/ready) · [Deployment Guide](DEPLOYMENT_GUIDE.md)

</div>

---

**Contents:** [Overview](#project-overview) · [Features](#key-features) · [How It Works](#how-it-works) · [Roles](#user-roles-and-permissions) · [Stack](#technology-stack) · [Architecture](#system-architecture) · [Structure](#project-structure) · [Setup](#installation-and-local-setup) · [Env](#environment-variables) · [Testing](#testing-and-quality-assurance) · [PWA](#pwa-and-offline-capabilities) · [Deployment](#deployment-architecture) · [Security](#security-and-access-control) · [Screenshots](#screenshots-and-preview) · [Docs](#documentation) · [Contributing](#contributing)

---

## Project Overview

**CodeMentor AI (`Think_First`)** helps learners build genuine algorithmic and debugging mastery instead of copy-pasting complete AI-generated solutions.

- **Problem Solved:** Generic coding chatbots give away answers without verifying comprehension, while traditional judges return cryptic errors without pedagogical guidance.
- **Solution:** Combines real sandboxed code execution, error diagnosis, approved-only `pgvector` RAG citations, a bounded Socratic AI tutor, unseen transfer challenges, and 24-hour spaced retention checks.
- **Target Users:** Self-paced programming beginners, university CS students (English & Bangla support), instructors managing coding classrooms, and curriculum administrators.

## Key Features

- **🧠 AI Programming Mentor:** Bounded Socratic tutor with 3 progressive hint levels, zero hints on independent transfer challenges, and live LLM support (`Gemini`, `OpenAI`, `Ollama`) with automatic `deterministic_fallback`.
- **🔎 Smart Error Detection:** Deployed `scikit-learn` (`TF-IDF + Calibrated LinearSVC`) classifier trained on an execution-validated **Python** corpus (`error_classifier_v1.joblib`) with low-confidence uncertainty flags; non-Python languages use deterministic rule-based diagnostics in production while candidate multi-language ML pipelines remain offline in `ml/multilang/`.
- **🎯 Adaptive Learning System:** 4 learner tracks, 8-domain adaptive diagnostic, bilingual (EN/BN) lessons, Adaptive Daily Plan, Learning DNA, and 24-hour spaced retention checks.
- **💻 Interactive Code Editor:** Monaco Editor workspace with custom input runs, sample/hidden test separation, code revision history, and debugging timeline replay.
- **🌐 Five Programming Languages:** Sandboxed compilation and execution for **Python 3, JavaScript (Node.js), C, C++, and Java** via a 3-tier execution router.
- **📈 Skill Graph & Progress:** Prerequisite-aware Skill Graph distinguishing reading (`introduced`), guided execution (`guided`), independent transfer (`verified_independent`), and delayed recall (`retained`).
- **🏫 Teacher & Admin Dashboards:** Classrooms with hashed invite codes, version-pinned assignments, auditable grading, misconception analytics, curriculum/RAG governance, and immutable audit logs.
- **📱 PWA, Android APK & Offline Learning:** Installable cross-platform Universal PWA + Capacitor Android APK wrapper (`mobile/`), mobile bottom navigation, code symbol bar, Low-data mode, IndexedDB offline lesson player, free opt-in Web Push / FCM reminders, and strict public-only Service Worker caching.
- **✨ V2 Bilingual & Visual Learning:** Full one-click Bangla/English (`বাংলা | English`) switch with English programming hints, animated step-card Lesson Player with 9 authored visual explainers, Predict-the-Output checks, server-verified XP/streaks/weekly freeze/badges, Thinky mascot, Bug of the Day, public no-account demo, and opt-in privacy-first weekly leaderboard & study groups (each toggleable via `NEXT_PUBLIC_FF_*`).

## How It Works

```text
Adaptive Diagnostic ──▶ Personalized Track & Bilingual Lessons ──▶ 5-Language Practice (Monaco + Sandbox)
        ▲                                                                          │
        │                                                                          ▼
24h Spaced Retention ◀── Unseen Transfer Verification (0 Hints) ◀── ML Diagnosis + Verified RAG + Socratic AI
```

1. **Assessment:** An 8-domain diagnostic evaluates baseline skill using MCQs and sandboxed coding tasks.
2. **Learning:** Learners study track-aligned bilingual lessons and guided exercises.
3. **Practice:** Code runs in isolated sandboxes across Python, JavaScript, C, C++, or Java against sample and hidden tests.
4. **AI Guidance:** Failures trigger error diagnosis, approved RAG citations, and progressive Socratic prompts.
5. **Progress Tracking:** Independent transfer challenges and 24-hour spaced retention update the Skill Graph and Learning DNA.

## User Roles and Permissions

| Role | Portal | Core Capabilities |
| :--- | :--- | :--- |
| **Student** | `/student/*` | Adaptive dashboard, bilingual lessons, offline library, 5-language coding workspace, AI Mentor, transfer & retention checks, classes, assignments, notifications, profile. |
| **Teacher** | `/teacher/*` | Class & hashed invite code management, roster approval, version-pinned assignments, submission review, auditable grading & revision requests, class analytics, announcements. |
| **Admin** | `/admin/*` | Platform overview, problem/lesson/diagnostic authoring & sandbox validation, RAG corpus approval, teacher invite & role management, execution/operations health, audit logs. |

## Technology Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | Next.js `16.4.6` (App Router, Turbopack), React `19.3.1`, TypeScript `5.8`, Tailwind CSS `4.3`, TanStack Query `5`, Zod `4`, React Hook Form, Monaco Editor |
| **Backend** | FastAPI (`>=0.115`), Uvicorn, Pydantic v2, SQLAlchemy `2.x` (async), `asyncpg`, `httpx`, `PyJWT[crypto]`, Pillow, `structlog` |
| **Database** | PostgreSQL `17` + `pgvector` (`0.8.7`), Supabase Auth (JWKS), Supabase Storage (private avatars), Row-Level Security (`ENABLE + FORCE RLS`) |
| **AI / ML** | `scikit-learn`, `joblib`, `pandas`, `numpy`, 256-dim `pgvector` RAG, configurable Google Gemini / OpenAI / Ollama |
| **Code Execution** | `ResilientExecutionClient`: OnlineCompiler.io Cloud (primary), Judge0 CE `1.13.1` (Isolate sandbox / worker queue), optional isolated Piston v2 |
| **Infrastructure** | Vercel (Frontend), Render Docker (Backend via `render.yaml`), Supabase Cloud, Docker Compose, GitHub Actions CI & uptime monitor |

## System Architecture

```mermaid
flowchart TB
    Client["Browser / Installed PWA (Service Worker + IndexedDB)"] -->|HTTPS| Next["Next.js 16 App Router (Vercel)"]
    Client -->|HTTPS + Bearer JWT| API["FastAPI Modular Monolith (Render Docker)"]
    Next -->|SSR API Calls| API
    API -->|JWKS Auth| Auth["Supabase Auth"]
    API -->|Async SQL + RLS| PG["PostgreSQL 17 + pgvector (Supabase)"]
    API -->|Signed URLs| Storage["Supabase Storage (Private Avatars)"]
    API -->|ML + Approved RAG| AI["scikit-learn Classifier + LLM (Gemini / OpenAI / Ollama)"]
    API -->|3-Tier Failover| Exec["Sandboxed Execution (OnlineCompiler / Judge0 CE / Isolated Piston)"]
```

## Project Structure

```text
Think_First/
├── frontend/               # Next.js 16 App Router, Monaco workspace, PWA (public/sw.js), Vitest & Playwright E2E
├── backend/                # FastAPI API v1, domain services, repositories, integrations, worker, scripts & pytest
├── ml/                     # Python ML training/eval, multilang candidate pipelines, RAG evaluators & tests
├── supabase/               # Authoritative sequential SQL migrations (0001–0028) & dev seeds
├── mobile/                 # Capacitor Android APK wrapper sharing the single SSR web codebase
├── infrastructure/         # Backend, Frontend & Judge0 cgroup-v2 Dockerfiles + optional Piston config
├── docs/                   # ADRs (001–009), AI/ML/RAG reports, capstone deck/scripts, screenshots & runbooks
├── .github/workflows/      # CI verification & 30-min synthetic production health monitor
├── docker-compose.yml      # Local PostgreSQL + pgvector, API, frontend & Judge0 execution profile
├── render.yaml             # Production Render backend blueprint
└── DEPLOYMENT_GUIDE.md     # End-to-end cloud deployment & operations runbook
```

## Installation and Local Setup

**Prerequisites:** Node.js `22.x`, Python `>= 3.12, < 3.15`, Docker Desktop, and a Supabase project (local or cloud) for Auth/Storage.

```bash
git clone https://github.com/shahi1437/Think_First.git && cd Think_First
cp .env.example .env
docker compose up -d postgres                             # Add `--profile execution` for local Judge0 CE

cd backend && python -m venv .venv                        # Windows: .venv\Scripts\Activate.ps1 | Unix: source .venv/bin/activate
pip install -e ".[dev]" && uvicorn app.main:app --reload --port 8000

cd ../frontend && npm install && npm run dev              # New terminal: opens http://localhost:3000
```

Apply SQL migrations under `supabase/migrations/` in lexical order (`npx supabase db push`). Verify `http://localhost:8000/health/ready` and `http://localhost:8000/docs`.

## Environment Variables

Configure `backend/.env` and `frontend/.env.local` from [`.env.example`](.env.example) and [`render.yaml`](render.yaml). Never commit secrets or private curriculum bundles (`*.local.json`).

| Category | Key Variables | Purpose |
| :--- | :--- | :--- |
| **Core & Database** | `APP_ENV`, `DATABASE_URL`, `CORS_ORIGINS`, `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_API_BASE_URL` | Runtime mode, async Postgres DSN, CORS allowlist, public URLs |
| **Supabase Auth & Storage** | `SUPABASE_URL`, `SUPABASE_JWT_AUDIENCE`, `SUPABASE_SERVICE_ROLE_KEY`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | JWKS JWT verification, browser auth client, server-only avatar signing |
| **Code Execution** | `ONLINECOMPILER_ENABLED`, `ONLINECOMPILER_API_KEY`, `JUDGE0_AUTH_MODE`, `JUDGE0_BASE_URL`, `JUDGE0_AUTH_TOKEN`, `EXECUTION_WORKER_TOKEN`, `PISTON_ENABLED` | 3-tier sandboxed execution routing and quota/isolation controls |
| **AI / ML / RAG** | `LLM_PROVIDER`, `LLM_MODEL`, `LLM_API_KEY`, `LLM_BASE_URL`, `ML_MODEL_ARTIFACT_PATH`, `RAG_SIMILARITY_THRESHOLD` | Live LLM (`gemini`/`openai`/`ollama`/`none`), classifier path, RAG gate |
| **Security & Guards** | `RATE_LIMIT_ENABLED`, `MAX_REQUEST_BODY_BYTES`, `TRUSTED_PROXY_CIDRS`, `TRUSTED_PROXY_HOPS` | Sliding-window rate limits, 2 MiB payload cap, reverse-proxy IP rules |

## Testing and Quality Assurance

```bash
cd backend && ruff check app worker tests scripts && ruff format --check app worker tests scripts && mypy app worker && pytest -m "not live"
python -m pytest -v ml/tests                              # Run from repository root
cd frontend && npm run lint && npm run typecheck && npm test && npm run build && npm run test:e2e
```

## PWA and Offline Capabilities

- **Installation:** Desktop (Windows Chrome/Edge, macOS Safari/Chrome) and mobile (Android Chrome `beforeinstallprompt`, iOS Safari Add to Home Screen) with icons in `frontend/public/icons/`.
- **Supported Offline:** Public shell, `/offline` fallback, user-downloaded bilingual lessons in IndexedDB, and queued offline progress events syncing idempotently on reconnect.
- **Limitations & Privacy:** Code execution, AI Tutor, live diagnostics, and login require internet access; authenticated portals and `/api/*` enforce `Cache-Control: no-store` and are never cached by `sw.js`.

## Deployment Architecture

| Service | Platform | Notes |
| :--- | :--- | :--- |
| **Frontend** | Vercel | Deployed from `develop` (`frontend/` root), Node `22.x`, strict CSP in [`frontend/next.config.ts`](frontend/next.config.ts). |
| **Backend** | Render | Docker Web Service via [`render.yaml`](render.yaml), `/health/ready` probe, GZip & `Server-Timing`. |
| **Database & Auth** | Supabase Cloud | PostgreSQL 17 + `pgvector`, JWKS Auth, private Storage bucket, 28 sequential SQL migrations. |
| **Code Execution** | OnlineCompiler / Judge0 | OnlineCompiler.io Cloud primary; optional Judge0 CE (`worker_queue` or VPS) and isolated Piston fallback. |

## Security and Access Control

- **Auth & RBAC:** Asymmetric Supabase JWKS JWT validation (`PyJWT`), dedicated role portals, database-backed RBAC, and advisory-locked teacher invitations.
- **Database RLS:** All 61 `public.*` tables enforce `ENABLE + FORCE ROW LEVEL SECURITY`; `SECURITY DEFINER` functions lock explicit `search_path`.
- **Execution & Assessment Isolation:** Untrusted code never runs in FastAPI (`eval`/`exec` prohibited). Hidden tests, reference solutions, and answer keys remain server-side; private bundles (`backend/protected_content/*.local.json`) are git-ignored.
- **HTTP, AI & Privacy:** Strict production CSP (no `'unsafe-eval'`, `upgrade-insecure-requests`), HSTS, `X-Frame-Options: DENY`, rate limits, EN/BN prompt-injection filters, recursive log scrubbing, and signed avatar URLs.

## Screenshots and Preview

| Student Dashboard (5 Languages & EN/BN) | Smart Adaptive Problem Bank |
| :---: | :---: |
| ![Student Dashboard](docs/screenshots/01-student-dashboard.png) | ![Adaptive Problem Bank](docs/screenshots/02-adaptive-problem-bank.png) |
| **Evidence-Based Learning DNA** | **Teacher Dashboard & Classroom Analytics** |
| ![Learning DNA](docs/screenshots/03-learning-dna-skill-profile.png) | ![Teacher Dashboard](docs/screenshots/04-teacher-dashboard.png) |
| **Admin Studio & Live Operations Telemetry** | **Mobile PWA Interface (`390×844`)** |
| ![Admin Dashboard](docs/screenshots/05-admin-dashboard.png) | ![Mobile PWA](docs/screenshots/06-mobile-pwa-interface.png) |

## Documentation

| Topic | Documents |
| :--- | :--- |
| **Architecture & DB** | [ADRs 001–009](docs/architecture/ADR-001-modular-monolith.md) · [Auth & RLS](docs/architecture/ADR-003-auth-jwks-and-rls.md) · [Execution](docs/architecture/ADR-004-judge0-and-problem-governance.md) · [ER Diagrams](docs/capstone/ARCHITECTURE_AND_ER_DIAGRAMS.md) · OpenAPI `/docs` |
| **Deployment & Ops** | [Deployment Guide](DEPLOYMENT_GUIDE.md) · [Monitoring & Release Runbook](docs/production-monitoring-and-release-runbook.md) · [Prod Verification Report](docs/release/PRODUCTION_VERIFICATION_REPORT.md) · [Backup & Recovery](docs/operations/BACKUP_AND_RECOVERY.md) |
| **AI / ML & Security** | [Python ML Eval](docs/ai/ml-evaluation-report.md) · [Multi-Lang ML Eval](docs/ai/multilang-ml-evaluation-report.md) · [RAG Eval](docs/ai/rag-evaluation-report.md) · [Security Audit](docs/release/PHASE10_SECURITY_AUDIT.md) |
| **V2 Release & Mobile** | [V2 Final Report](docs/release/V2_FINAL_REPORT.md) · [V2 Deploy Checklist](docs/release/DEPLOY_CHECKLIST_V2.md) · [Owner TODO](docs/release/USER_TODO_V2.md) · [Android APK Guide (EN)](docs/mobile/ANDROID_APK.md) · [APK Guide (BN)](docs/mobile/ANDROID_APK_BN.md) |
| **Capstone & Viva** | [10-Slide Presentation](docs/capstone/Think_First_Capstone_Presentation.pptx) · [5–7 Min Demo Script](docs/capstone/LIVE_DEMO_SCRIPT_5_TO_7_MIN.md) · [Viva Q&A & Limitations](docs/capstone/VIVA_QA_AND_LIMITATIONS.md) |

## Contributing

Branch from `develop`, keep secrets and `*.local.json` bundles out of Git, run backend/ML/frontend verification locally, and open a Pull Request targeting `develop`.

## Project Information

- **Repository:** [https://github.com/shahi1437/Think_First](https://github.com/shahi1437/Think_First) · **Live App:** [https://think-first-pi.vercel.app](https://think-first-pi.vercel.app) · **Maintainer:** [@shahi1437](https://github.com/shahi1437)
