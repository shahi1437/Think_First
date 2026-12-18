# Feature names

People see the simple names. Code, routes, API, database, thesis and AI reports keep the technical names.

## Student

| Technical name | English | Bangla |
|---|---|---|
| Dashboard | Home | হোম |
| Daily Plan | Today's Tasks | আজকের কাজ |
| Lessons (navigation tab) | Learn | শেখা |
| Learning Track | Learning Path | শেখার পথ |
| Problem Bank | Practice | অনুশীলন |
| Diagnostic | Level Test | লেভেল টেস্ট |
| Readiness Check | Quick Check | ছোট যাচাই |
| Learning DNA | My Skills | আমার দক্ষতা |
| Skill Graph | Skill Map | দক্ষতার ম্যাপ |
| Retention | Quick Review | ঝালাই |
| Learning History | Past Work | আগের কাজ |
| Socratic AI Mentor | AI Helper | AI সহকারী |
| ML Error Diagnosis | What Went Wrong | ভুলটা কোথায় |
| Transfer Check / Independent Transfer | Solo Challenge | একা চেষ্টা |
| AI Debugging Timeline | How You Fixed It | যেভাবে ঠিক করলে |
| Offline Library | Saved Lessons | সেভ করা লেসন |
| Classes | My Classes | আমার ক্লাস |
| Assignments | Assignments | অ্যাসাইনমেন্ট |

## V2 features

| Technical name | English | Bangla |
|---|---|---|
| Community | Groups | দল |
| Study Group | Study Group | পড়ার দল |
| Leaderboard | Top Learners | সেরা তালিকা |
| XP | Points | পয়েন্ট |
| Streak | Days in a Row | টানা দিন |
| Weekly Freeze | Day Off | ছুটির দিন |
| Bug of the Day | Today's Puzzle | আজকের ধাঁধা |
| Predict the Output | Guess the Output | আউটপুট বলো |
| Check Yourself | Try It Yourself | নিজে দেখো |
| Lesson Mission Map | Lesson Map | লেসনের ম্যাপ |
| Low-data Mode | Data Saver | ডেটা বাঁচাও |

## Teacher and admin

| Technical name | English | Bangla |
|---|---|---|
| Problem Studio | Create Problems | সমস্যা তৈরি |
| Curriculum & Lessons | Manage Lessons | লেসন সাজাও |
| Diagnostics & RAG | Tests & AI Sources | টেস্ট ও AI-এর তথ্যসূত্র |
| Users & Audit | Users & Activity Log | ইউজার ও কাজের রেকর্ড |
| Security & Sessions | Security & Logins | নিরাপত্তা ও লগইন |
| System Operations | System Status | সিস্টেমের অবস্থা |

## Rules

- Navigation names live in `frontend/src/i18n/messages/{en,bn}.json`.
- Do not show Judge0, sandbox, RAG, pgvector or raw reason codes on student pages. Admin pages may.
- The AI Helper must always say when it used built-in hints instead of a live AI model.
