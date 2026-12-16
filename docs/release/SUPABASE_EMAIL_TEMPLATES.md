# Supabase email templates (hosted project)

`supabase/config.toml` only sets up the local stack. The live project keeps its own templates in the dashboard, and the app needs a 6-digit code in the password reset email.

## যা করতে হবে
1. Supabase Dashboard খুলে আপনার project-এ যান।
2. **Authentication → Emails → Templates → Reset password** খুলুন।
3. Subject: `Your Think First password reset code`
4. Body-তে `supabase/templates/recovery.html` ফাইলের পুরো লেখা বসান। `{{ .Token }}` অংশটা হুবহু রাখতে হবে, এটাই ৬ সংখ্যার কোড।
5. Email provider-এর সেটিংসে **Email OTP Length** `6` আছে কি না দেখুন, তারপর Save করুন।
6. Live সাইটে নিজের account দিয়ে **Forgot password** চেপে দেখুন ইমেইলে কোড আসে কি না।
