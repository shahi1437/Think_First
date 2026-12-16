# Think_First V2 — Owner Manual TODO List

These items require human-only accounts, private credentials, native Bangla review, or physical mobile devices and therefore cannot be automated in the local repository. Everything in the codebase is already wired via environment variables so these plug in cleanly with zero code rewrites.

---

## 1. Free Web Push VAPID Keys (5 minutes)
- Run locally:
  ```bash
  cd backend
  python scripts/generate_vapid_keys.py
  ```
- Paste `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, and `VAPID_SUBJECT` into Render environment variables, and `NEXT_PUBLIC_VAPID_PUBLIC_KEY` into Vercel.
- Add `REMINDER_CRON_SECRET` (any random 32+ character string) to both Render and GitHub Actions Secrets, plus `REMINDER_ENDPOINT_URL` in GitHub Actions Secrets to activate `.github/workflows/reminders.yml`.

## 2. Optional Firebase Project for Android APK Push (FCM v1)
- Create a free Firebase project in the Firebase Console and add an Android app with package ID `com.thinkfirst.app`.
- Download `google-services.json` -> Base64-encode it into GitHub Secret `GOOGLE_SERVICES_JSON_BASE64` (never commit the file).
- Generate a Firebase Service Account JSON -> paste its single-line JSON into Render env var `FCM_SERVICE_ACCOUNT_JSON`.

## 3. Android Signing Keystore & App Links Fingerprint
- Follow `docs/mobile/ANDROID_APK.md` (or Bangla `docs/mobile/ANDROID_APK_BN.md`) to run `keytool -genkeypair` outside the Git repo and store a secure backup of `think-first-release.jks`.
- Add `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`, and `CAPACITOR_SERVER_URL` to GitHub Secrets.
- Copy the keystore's `SHA256` fingerprint into `frontend/public/.well-known/assetlinks.json` (replacing `TODO_REPLACE_WITH_RELEASE_KEYSTORE_SHA256_FINGERPRINT`) so password-reset and email-confirmation links open directly inside the Android APK.

## 4. Free Backend Pinger (Render Cold-Start Prevention)
- Add a free 10-minute HTTP GET monitor on **UptimeRobot** or **cron-job.org** targeting `https://<your-render-backend>/health/live`.

## 5. Native Bangla Copy Review
- Review `frontend/src/i18n/messages/bn.json`, `docs/i18n/GLOSSARY_BN.md`, `docs/mobile/ANDROID_APK_BN.md`, and the Bangla captions in `frontend/src/features/learning/visuals/registry.ts` with a native Bangla speaker to fine-tune tone for Bangladeshi school/university beginners.

## 6. Real-Device Verification
- Test on a real budget Android phone (Chrome PWA + signed Capacitor APK) and an iPhone (Safari Add to Home Screen) following Section 6 of `docs/release/DEPLOY_CHECKLIST_V2.md`.
- Run authenticated Lighthouse against `/student` once deployed or connected to a local Supabase Auth stack.

## 7. Optional Future Curriculum Visuals
- All 9 core visual explainers are wired to real repository `skill_slug`s in `frontend/src/features/learning/visuals/registry.ts`. To add visuals for future skill slugs, simply add a typed entry in `registry.ts` (zero changes needed in `LessonPlayer` or `LessonViewer`).

## 8. Backup, contact email and password reset
- GitHub secrets `BACKUP_DATABASE_URL` and `BACKUP_PASSPHRASE` turn on the nightly encrypted backup. Keep the passphrase outside GitHub too; without it a backup cannot be opened.
- Vercel variable `NEXT_PUBLIC_CONTACT_EMAIL` is the address shown on the privacy, terms and account deletion pages.
- Put the 6-digit recovery template in the Supabase dashboard (see `SUPABASE_EMAIL_TEMPLATES.md`) and test "Forgot password" on the live site.
