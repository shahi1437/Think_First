# Think First অ্যান্ড্রয়েড APK তৈরি ও ইনস্টল নির্দেশিকা

Think First একই কোডবেস থেকে ওয়েবসাইট, PWA এবং Capacitor (`mobile/`) ব্যবহার করে অ্যান্ড্রয়েড APK তৈরি করে। Play Store অ্যাকাউন্ট ছাড়াই শিক্ষার্থীদের APK দেওয়া যাবে।

> **সতর্কতা:** কখনোই `.jks` কীস্টোর ফাইল বা `google-services.json` গিটে কমিট করবেন না।

## ১. সাইনিং কীস্টোর তৈরি (একবারই করতে হবে)

নিজের কম্পিউটারে (রিপোজিটরির বাইরে) নিচের কমান্ড চালান:

```bash
keytool -genkeypair -v -keystore think-first-release.jks -alias thinkfirst -keyalg RSA -keysize 2048 -validity 10000
```

পাসওয়ার্ড এবং ফাইলটি নিরাপদে ব্যাকআপ রাখুন। এরপর `SHA256` ফিঙ্গারপ্রিন্ট বের করে `frontend/public/.well-known/assetlinks.json` ফাইলে বসান।

## ২. GitHub Secrets যোগ করা

GitHub রিপোজিটরির **Settings → Secrets and variables → Actions**-এ নিচের সিক্রেটগুলো যোগ করুন:
- `ANDROID_KEYSTORE_BASE64` — কীস্টোর ফাইলের Base64 টেক্সট
- `ANDROID_KEYSTORE_PASSWORD` — কীস্টোর পাসওয়ার্ড
- *(ঐচ্ছিক)* `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`, `CAPACITOR_SERVER_URL` — শুধু `thinkfirst`, একই পাসওয়ার্ড আর লাইভ সাইটের ঠিকানা থেকে আলাদা হলে
- `GOOGLE_SERVICES_JSON_BASE64` — *(ঐচ্ছিক)* FCM পুশ নোটিফিকেশনের জন্য Firebase ফাইল

## ৩. APK তৈরি করা

`v2.0.0` ধরনের একটি ভার্সন ট্যাগ পুশ করলেই `.github/workflows/android-release.yml` স্বয়ংক্রিয়ভাবে সাইন করা `think-first.apk` তৈরি করে GitHub Release-এ যুক্ত করে দেবে।

## ৪. শিক্ষার্থীরা ফোনে যেভাবে ইনস্টল করবে

1. GitHub Release লিংক থেকে `think-first.apk` ডাউনলোড করুন।
2. ফাইলটিতে ট্যাপ করুন।
3. অনুমতি চাইলে **Settings → Allow from this source** চালু করুন।
4. **Install** চাপুন এবং হোম স্ক্রিন থেকে **Think First** ওপেন করুন।
