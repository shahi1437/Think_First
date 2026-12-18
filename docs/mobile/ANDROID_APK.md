# Building & Installing the Think First Android APK

Think First uses **one codebase** for the website, the installable PWA, and the Android APK via Capacitor (`mobile/`). You do **not** need a Google Play developer account to distribute the signed APK to students.

> **Important:** Never commit your `.jks` keystore file or `google-services.json` into Git!

---

## Step 1: Install Android Studio (optional for local testing)

1. Download **Android Studio** from [developer.android.com/studio](https://developer.android.com/studio) (free).
2. During setup, install the **Android SDK** and **Android SDK Platform-Tools**.
3. Verify Java 21 is available (`java -version`).

---

## Step 2: Create your Android signing keystore (one time)

Run this command on your own computer (outside the Git repository, e.g. in your Documents folder):

```bash
keytool -genkeypair -v -keystore think-first-release.jks -alias thinkfirst -keyalg RSA -keysize 2048 -validity 10000
```

- Remember your **keystore password** and **key password**, and keep a safe backup of `think-first-release.jks` (if you lose it, you cannot update an already-installed APK).
- Print your SHA-256 fingerprint (needed for Android App Links):

```bash
keytool -list -v -keystore think-first-release.jks -alias thinkfirst
```

Copy the `SHA256:` value and paste it into `frontend/public/.well-known/assetlinks.json` (replacing `TODO_REPLACE_WITH_RELEASE_KEYSTORE_SHA256_FINGERPRINT`).

---

## Step 3: Add GitHub Secrets for automatic APK builds

Encode your keystore to Base64:
- **PowerShell (Windows):** `[Convert]::ToBase64String([IO.File]::ReadAllBytes("think-first-release.jks")) | Set-Clipboard`
- **macOS / Linux:** `base64 -w 0 think-first-release.jks`

In your GitHub repository → **Settings → Secrets and variables → Actions**, add:

| Secret Name | Value |
| :--- | :--- |
| `CAPACITOR_SERVER_URL` | Your production HTTPS site URL (e.g. `https://thinkfirst.vercel.app`) |
| `ANDROID_KEYSTORE_BASE64` | Base64 string of `think-first-release.jks` |
| `ANDROID_KEYSTORE_PASSWORD` | Password you chose for the keystore |
| `ANDROID_KEY_ALIAS` | `thinkfirst` |
| `ANDROID_KEY_PASSWORD` | Password you chose for the key |
| `GOOGLE_SERVICES_JSON_BASE64` | *(Optional, for FCM push)* Base64 of Firebase `google-services.json` |

---

## Step 4: Build a signed Release APK via GitHub Actions

1. Push a version tag like `v2.0.0` (or trigger **Android Signed Release APK** manually from the GitHub Actions tab).
2. GitHub Actions automatically builds `app-release.apk` and attaches it to the GitHub Release!

### Optional: Test locally on a real Android phone

```bash
cd mobile
npm install
CAPACITOR_SERVER_URL=https://your-production-url.vercel.app npm run prepare:assets
npx cap add android
npm run assets:generate
CAPACITOR_SERVER_URL=https://your-production-url.vercel.app npm run sync
npm run open:android
```

Plug in your Android phone with **USB Debugging** enabled and press **Run** in Android Studio.

---

## Step 5: How students install the APK

1. Download `app-release.apk` from the GitHub Release link on the phone.
2. Tap the downloaded file.
3. If Android asks, tap **Settings → Allow from this source** (install unknown apps) for Chrome/Files.
4. Tap **Install** and open **Think First** from the home screen!
