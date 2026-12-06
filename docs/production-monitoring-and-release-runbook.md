# Think_First — Production Monitoring, Assessment Security & Release Runbook

## 1. Backend Observability & Render Monitoring

### Active Telemetry Signals
- **`Server-Timing` Header:** Every FastAPI response emits `Server-Timing: app;dur=<ms>` (exposed via CORS `Access-Control-Expose-Headers`) and `X-Request-ID`.
- **Structured JSON Logs (`structlog`):**
  - `http_request` — `method`, `path`, `status_code`, `duration_ms`, `request_id`.
  - `slow_http_request` — emitted as `WARNING` whenever `duration_ms >= SLOW_REQUEST_THRESHOLD_MS` (`2500ms` default).
  - `web_vital_recorded` — privacy-safe aggregate Core Web Vitals (`metric`, `value`, `rating`, normalized `route` template with UUIDs stripped; zero PII/tokens/user IDs) received at `POST /api/v1/telemetry/web-vitals`.
  - `unhandled_exception` — logged with recursive post-`format_exc_info` secret/DSN/JWT/signed-URL redaction.
- **Health Endpoints:**
  - Liveness: `GET https://codementor-ai-backend-6sbr.onrender.com/health/live` (HTTP `200`).
  - Readiness: `GET https://codementor-ai-backend-6sbr.onrender.com/health/ready` (HTTP `200`, `database: "ok"`).
  - Cloud Execution Readiness (authenticated): `GET /api/v1/execution/status`.

### Recommended Render Alerting & Log Drain Rules
| Metric / Event | Threshold | Action |
|---|---|---|
| `/health/ready` non-200 | >= 2 consecutive checks (60s) | Inspect Render logs & Supabase connection pool (`pool_timeout=10`, `command_timeout=30s`). |
| `slow_http_request` rate | > 5% of requests over 5m | Check Singapore↔Tokyo Supabase latency or query plans; verify migration `0022` indexes are active. |
| HTTP 5xx rate | > 1% over 5m | Inspect `unhandled_exception` logs by `request_id`. |
| `web_vital_recorded` p75 | `LCP > 2500ms`, `INP > 200ms`, `CLS > 0.1` | Inspect specific normalized `route` in Render log stream / log drain. |
| Cloud Execution Quota | `cloud_quota_remaining < 10,000` | Review `public.cloud_execution_monthly_usage` and per-student rate limits. |
| Horizontal Scaling (`numInstances >= 2`) | Before scaling > 1 instance | Replace `InMemorySlidingWindowRateLimiter` with Redis/Upstash and set `TRUSTED_PROXY_CIDRS` + `TRUSTED_PROXY_CLIENT_IP_HEADER`. |

---

## 2. Public Assessment Content Archival Plan (Owner-Approved Only)

Verified live production audit (`vsmrwfoqqjvomtjpypyv`):
- **Active Public Demo Problems:** `6` (`sum-of-even-numbers`, `word-frequency-counter`, `debug-range-sum-off-by-one`, `debug-max-negative-init`, `transfer-step-range-sum`, `transfer-min-temperature`); `private_published: 0`.
- **Active Public Demo Diagnostics:** `18` (`diag-*` slugs from `supabase/seed/003`); `private_published_diagnostics: 36`.
- **Verified Local Protected Bundle:** `backend/protected_content/phase8_curriculum.local.json` (git-ignored, schema-valid: **12 private problems**, **8 private diagnostics**, **16 lessons**, **6 RAG docs**, zero overlap with public demo slugs).

### Safe Execution Sequence (Do NOT run without fresh backup & approval)
1. **Fresh Pre-Change Backup (outside Git):**
   `pg_dump "$DATABASE_URL" --schema=public --no-owner --no-privileges > prod_pre_archival_backup.sql`
2. **Import & Validate Protected Curriculum Bundle (uses OnlineCompiler Cloud or Judge0):**
   `cd backend && python -m scripts.import_curriculum_bundle protected_content/phase8_curriculum.local.json`
3. **Re-run Read-Only Audit (verify `private_published >= 12` and `private_published_diagnostics >= 36`):**
   `cd backend && python -m scripts.prepare_production_content --mode audit`
4. **Archive Compromised Public Demo Items (preserves historical student submissions & grades; soft-archives problems and diagnostics only):**
   `cd backend && python -m scripts.prepare_production_content --mode archive-compromised-demo`

---

## 3. Migration `0022` & Rollback Plan

- **Migration:** `supabase/migrations/20261206000022_performance_composite_indexes.sql` (11 additive `CREATE INDEX IF NOT EXISTS` statements; zero table/RLS mutations).
- **Previous Known-Good Baseline:** `develop` `92551ce68f3b7205085570591dc51c69a692fcb8` · Vercel `4GdZg6E7ysuEneSJX6VBLJStnF6V` · Render `dep-dcao9167bikc73a303g0`.
- **Instant Rollback:** Promote Vercel `4GdZg6E7ysuEneSJX6VBLJStnF6V` and Render `dep-dcao9167bikc73a303g0`, or `git revert -m 1 <merge_sha>` on `develop`. Any index from `0022` can be dropped non-destructively via `DROP INDEX IF EXISTS <name>`.
