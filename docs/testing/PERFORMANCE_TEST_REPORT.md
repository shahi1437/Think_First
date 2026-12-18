# Think_First (CodeMentor AI) — Performance & Reliability Test Report

Date: 2026-12-18
Environment: Local isolated FastAPI (`uvicorn`, 1 worker, `--log-level warning`) on `127.0.0.1:18002` + live read-only production probes.

---

## 1. Controlled Load, Stress & Spike Test (10 / 50 / 100 / 200 Concurrent Users)

Command:
```powershell
python scripts/perf/load_test_local.py --base-url http://127.0.0.1:18002 --tiers 10,50,100,200
```

| Concurrency Tier | Total Requests | Wall Time | Throughput (RPS) | Average (ms) | Median p50 (ms) | p95 (ms) | p99 (ms) | Error Rate | HTTP Statuses | Result |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- | --- |
| **10 users** | 40 | 0.57 s | 70.4 | 95.9 ms | 76.9 ms | 206.4 ms | 275.9 ms | **0.0%** | `{200: 40}` | **PASS** |
| **50 users** | 200 | 5.72 s | 34.9 | 1,152.3 ms | 721.5 ms | 3,358.8 ms | 4,528.0 ms | **0.0%** | `{200: 200}` | **PASS** |
| **100 users** | 400 | 13.46 s | 29.7 | 2,868.7 ms | 2,152.2 ms | 9,013.9 ms | 10,731.9 ms | **0.0%** | `{200: 400}` | **PASS** |
| **200 users** | 800 | 11.76 s | 68.0 | 2,151.4 ms | 1,346.3 ms | 6,085.7 ms | 7,341.3 ms | **0.0%** | `{200: 800}` | **PASS** |

- **Total Requests Served:** **1,440 / 1,440 HTTP 200 (0.0% error rate)** across all 4 tiers.
- **Process Memory:** Single Uvicorn worker remained well below Render's 512 MB free-tier memory limit.
- **Bottleneck Observation:** On a single Python event-loop worker under 100–200 simultaneous HTTP keep-alive bursts, queuing increases p95 latency to 6–9s while maintaining 0% errors. `db_pool_size=8` + `db_max_overflow=7` fits Supabase's free pooler safely without connection exhaustion.

---

## 2. Reliability & Recovery Verification

| Check | Result | Status |
| --- | --- | --- |
| Cold-start retry & bilingual "server waking up" banner | Verified in `cold-start-resilience.test.tsx` & `api-client-cold-start.test.ts` (up to 6 safe GET retries with exponential backoff + jitter) | **PASS** |
| Encrypted DB backup & isolated restore | `pg_dump` AES-256-CBC (`291 KB`) -> decrypt -> restore into `codementor_restore` (`78/78` tables) | **PASS** |
| Live Vercel Serverless Region | `https://think-first-pi.vercel.app/login/student` returned `x-vercel-id: bom1::sin1` (Singapore, co-located with Render) | **PASS** |
| Live Render Health & DB Readiness | `/health/live` HTTP `200` (`1.6s`), `/health/ready` HTTP `200` (`1.2s`, `database: "ok"`) | **PASS** |
| Multi-hour Endurance Soak Test | Not run in single session | **NOT RUN** |
