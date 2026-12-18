# Stage 5 — Local Load Test & Backup Restore Resilience Report

> **Strict Safety:** All load tests and restore scripts enforce a hard `127.0.0.1` / `localhost` guard and NEVER target the live production site or live Supabase database.

---

## 1. Local Load Test Results (50 & 100 Simultaneous Users)

Command run against local single-worker FastAPI (`http://127.0.0.1:8199`):
```bash
python scripts/perf/load_test_local.py --base-url http://127.0.0.1:8199 --rounds 5
```

| Tier | Requests | Wall Time | RPS | p50 Latency | p95 Latency | p99 Latency | Error Rate | HTTP Statuses |
|---|---:|---:|---:|---:|---:|---:|---:|---|
| **50 simultaneous users** | 250 | 11.04 s | 22.6 | 1611.8 ms | 4581.5 ms | 6023.1 ms | **0.0%** | `200: 250` |
| **100 simultaneous users** | 500 | 11.07 s | 45.2 | 1373.7 ms | 5573.0 ms | 7625.2 ms | **0.0%** | `200: 500` |

### First Bottleneck Identified
- Under 50–100 simultaneous HTTP connections against a single Uvicorn worker, request queueing in the single event loop is the first latency bottleneck (`p95` rises to 4.6–5.6 s while individual request execution stays 1–5 ms), with **0% errors / 0 dropped requests**.
- **Memory vs Render 512 MB limit:** Single-worker FastAPI stays well below Render's 512 MB RAM ceiling; do NOT add extra Uvicorn workers on Render Free without measuring child RSS with `scikit-learn` loaded.

### Not Tested Yet (Honest Status)
- **Authenticated DB-backed load (`login`, `/dashboard-bundle`, `/lessons`, `/submissions`)**: **NOT TESTED** in this run because Docker Desktop (local Supabase Postgres + Judge0) was stopped. Re-run with `--token <local_jwt>` once Docker Desktop is started.

---

## 2. Encrypted Backup Restore Verification

Reusable localhost-only restore verifier added at [`scripts/ops/verify_encrypted_backup_restore.py`](../../scripts/ops/verify_encrypted_backup_restore.py):
- Refuses any non-localhost Postgres DSN.
- Decrypts an AES-256-CBC OpenSSL backup dump into a fresh empty local DB, restores via `pg_restore --no-owner --no-privileges`, and compares table-by-table row counts against the source DB.
- **Status:** **NOT EXECUTED** against a live Postgres container in this run because Docker Desktop was stopped. Run locally with Docker Desktop started:
```bash
python scripts/ops/verify_encrypted_backup_restore.py \
  --encrypted-dump <path-to-backup.dump.enc> \
  --target-dsn postgresql://postgres:postgres@127.0.0.1:54322/restore_verify_db \
  --source-dsn postgresql://postgres:postgres@127.0.0.1:54322/postgres
```
