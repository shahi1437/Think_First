# Think_First V2 Deployment Checklist

Follow these steps in order when you are ready to ship `v2/integration` to production. Nothing has been pushed, deployed, or applied to any hosted service during development.

---

## 1. Review the Local Diff & Tag

```bash
git status
git log --oneline develop..v2/integration
git diff --stat develop..v2/integration
git show v2-candidate --stat
```

Verify that:
- No `.env`, `.env.local`, `.jks`, `google-services.json`, or `*.local.json` files appear in `git diff --name-only develop..v2/integration`.
- All 4 new SQL migrations (`0025` through `0028`) are strictly additive.

---

## 2. Back Up Production Database & Apply Additive Migrations in Order

**Order matters.** Render and Vercel deploy from `develop`. Apply the migrations BEFORE merging, or the new code will run on the old database. The current live version was tested against a database that already has 0025-0028 and keeps working.

The Supabase free plan has no automatic backups. Take one yourself with `pg_dump` and check that it restores before you touch the database.

Apply the 4 new additive migrations in exact lexical order (via Supabase SQL Editor or `npx supabase db push` after linking):

| Order | Migration File | Purpose | Safe Rollback Note (if ever needed) |
| :---: | :--- | :--- | :--- |
| 1 | `supabase/migrations/20261214000025_v2_engagement_xp_streaks_badges.sql` | Adds `xp_events`, `user_badges`, `daily_goal_settings`, `user_engagement_state` + `record_verified_xp_event()` (`ENABLE + FORCE RLS`) | Disable `NEXT_PUBLIC_FF_FUN_PACK=false` first; old app ignores these tables completely. Only drop tables if reverting permanently after backup. |
| 2 | `supabase/migrations/20261214000026_v2_push_subscriptions.sql` | Adds `push_subscriptions`, `notification_preferences`, `push_delivery_log` (`ENABLE + FORCE RLS`) | Zero impact on existing notifications; omit VAPID env vars to keep push dormant. |
| 3 | `supabase/migrations/20261214000027_v2_public_demo_problem.sql` | Adds `public_demo_problems` (sample tests only, no hidden tests, `ENABLE + FORCE RLS`) | Disable `NEXT_PUBLIC_FF_DEMO_TRY=false`; table is isolated from real curriculum. |
| 4 | `supabase/migrations/20261214000028_v2_social_leaderboard_and_groups.sql` | Adds `social_privacy_settings` (default `false`), `study_groups`, `study_group_members`, `social_blocks`, `social_reports`, triggers & `get_weekly_scoped_leaderboard()` | Disable `NEXT_PUBLIC_FF_SOCIAL=false`; zero modification to existing tables. |

---

## 3. Configure New Environment Variables

### Backend (Render — see `render.yaml`)
- `VAPID_PUBLIC_KEY` & `VAPID_PRIVATE_KEY` (generate locally with `python backend/scripts/generate_vapid_keys.py` — never commit private key)
- `VAPID_SUBJECT` (e.g. `https://think-first-pi.vercel.app`)
- `FCM_SERVICE_ACCOUNT_JSON` *(optional, for Android APK push via Firebase Cloud Messaging v1)*
- `REMINDER_CRON_SECRET` (random 32+ char secret for `.github/workflows/reminders.yml`)
- `PUSH_DAILY_MAX_PER_USER=3`
- `SENTRY_DSN` *(optional)*: error reports on the Sentry free plan. Names, emails, code and request bodies are removed before sending.
- `DEMO_IP_RATE_LIMIT_PER_10M=5`
- `DEMO_GLOBAL_DAILY_CAP=150`

### Frontend (Vercel)
- `NEXT_PUBLIC_CONTACT_EMAIL`: the address shown on the privacy, terms and account deletion pages
- `NEXT_PUBLIC_VAPID_PUBLIC_KEY` (same public key as backend `VAPID_PUBLIC_KEY`)
- Feature kill-switches (all default ON if omitted — set any to `"false"` to turn a feature off. Next.js fixes these values at build time, so redeploy in Vercel after changing one. Flags only hide screens; they do not protect the backend from a missing migration):
  - `NEXT_PUBLIC_FF_BOTTOM_NAV=true`
  - `NEXT_PUBLIC_FF_LESSON_PLAYER=true`
  - `NEXT_PUBLIC_FF_FUN_PACK=true`
  - `NEXT_PUBLIC_FF_MASCOT=true`
  - `NEXT_PUBLIC_FF_SOCIAL=true`
  - `NEXT_PUBLIC_FF_DEMO_TRY=true`

### GitHub Repository Secrets (for Free Scheduled Reminders & Signed Android APK)
- `BACKUP_DATABASE_URL` (Supabase > Connect > Session pooler) and `BACKUP_PASSPHRASE` (20+ characters, also kept somewhere safe outside GitHub) for the nightly encrypted backup in `.github/workflows/database-backup.yml`. To open one: `gpg --decrypt FILE.dump.gpg > backup.dump`, then `pg_restore` into an empty database.
- `REMINDER_ENDPOINT_URL` = `https://<your-render-backend>/api/v1/notifications/internal/send-reminders`
- `REMINDER_CRON_SECRET` = same secret set on Render
- Android APK secrets (see `docs/mobile/ANDROID_APK.md`): `CAPACITOR_SERVER_URL`, `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`, optional `GOOGLE_SERVICES_JSON_BASE64`.

---

## 4. Merge, Push & Deploy

1. Merge `v2/integration` into `develop` (or open a PR after pushing `v2/integration`).
2. Push to GitHub; confirm Render deploys the backend and `/health/ready` returns `200 OK`.
3. Confirm Vercel builds and deploys `frontend/` (self-hosted Monaco assets copy automatically during `prebuild`).

---

## 5. Set Up the Free Backend Keep-Awake Pinger

To avoid Render free-tier cold starts for students:
1. Create a free monitor on **UptimeRobot** or **cron-job.org**.
2. Point an HTTP GET monitor to `https://<your-render-backend>/health/live` every **10 minutes**.
3. Verify it returns `200 OK` (`{"status":"alive"}`). See `DEPLOYMENT_GUIDE.md` for details.

---

## 6. Post-Deploy Smoke Tests on Real Devices

- [ ] **Desktop Browser:** Switch `বাংলা | English` on `/`, run the Public Demo problem (`#try-demo`), confirm zero console errors, verify `/sitemap.xml` and `/robots.txt`.
- [ ] **Android Chrome (PWA):** Visit `/`, tap **Install app**, log in as Student, verify bottom navigation tabs + More sheet, open a lesson to test the animated step player + visual explainer + Predict-the-Output, open a problem to test the mobile symbol bar (`{ } ( ) [ ] ;`), download a lesson and switch to Airplane Mode to confirm offline reading + sync on reconnect.
- [ ] **iPhone Safari:** Tap Share → **Add to Home Screen**, launch standalone app, verify safe-area insets and iOS push guidance in `/student/settings`.
- [ ] **Android Signed APK:** Tag a release (`v2.0.0`), download `app-release.apk` from GitHub Releases, install on an Android phone, verify `Install app` button is hidden inside Capacitor, back button works cleanly, and status bar matches light/dark theme.
- [ ] **Privacy Check:** Open `/student/community`, confirm `Show me on the weekly leaderboard` defaults to **Off**, and verify emails never appear anywhere in the API payload or UI.
