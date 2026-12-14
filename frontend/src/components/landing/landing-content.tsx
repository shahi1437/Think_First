"use client";

import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  Code2,
  GraduationCap,
  ShieldCheck,
  Sparkles,
  Users,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";
import { DemoTryWidget } from "@/components/landing/demo-try-widget";
import { PublicFooter } from "@/components/public-footer";
import { PublicNavbar } from "@/components/public-navbar";
import { InstallAppButton } from "@/components/pwa/install-app-button";
import { PwaInstallSection } from "@/components/pwa/pwa-install-section";
import { useI18n } from "@/i18n/provider";
import { useLowData } from "@/lib/low-data";

const HOW_IT_WORKS = [
  {
    step: "1",
    img: "/illustrations/step-learn.svg",
    titleEn: "See how code works visually",
    titleBn: "ভিজ্যুয়াল ধাপে কোড বুঝুন",
    descEn:
      "Step-by-step animated cards show variables, loops, and conditions before you write a single line.",
    descBn:
      "ভ্যারিয়েবল, লুপ ও শর্ত কীভাবে কাজ করে তা ধাপে ধাপে অ্যানিমেশনে দেখে শিখুন।",
    altEn: "Visual step-by-step coding lesson card illustration",
    altBn: "ভিজ্যুয়াল ধাপে ধাপে কোডিং পাঠের চিত্র",
  },
  {
    step: "2",
    img: "/illustrations/step-debug.svg",
    titleEn: "Write code & find your mistake",
    titleBn: "কোড লিখুন ও ভুল ধরুন",
    descEn:
      "Run real Python, JavaScript, C, C++, or Java code and get bilingual Socratic hints — never spoon-fed answers.",
    descBn:
      "আসল পাইথন, জাভাস্ক্রিপ্ট, C, C++ বা Java কোড চালিয়ে বাংলা ও ইংরেজিতে গাইডেড ইঙ্গিত পান।",
    altEn: "Code debugging with helpful error highlight illustration",
    altBn: "কোড ডিবাগিং ও ভুল শনাক্তকরণের চিত্র",
  },
  {
    step: "3",
    img: "/illustrations/step-verify.svg",
    titleEn: "Prove you truly learned it",
    titleBn: "পরীক্ষায় নিজের দক্ষতা প্রমাণ করুন",
    descEn:
      "Fresh transfer problems and 24-hour retention checks verify real understanding, not memorization.",
    descBn:
      "নতুন সমস্যায় পরীক্ষা ও ২৪ ঘণ্টা পরের স্মরণ পরীক্ষার মাধ্যমে আসল শেখা যাচাই করুন।",
    altEn: "Verified green checkmark completion card illustration",
    altBn: "যাচাইকৃত সফলতার চিত্র",
  },
] as const;

const FAQ_ITEMS = [
  {
    qEn: "Is Think First really free?",
    qBn: "Think First কি সত্যিই সম্পূর্ণ ফ্রি?",
    aEn: "Yes. Lessons, practice problems, code runner, AI Socratic hints, and classroom tools are 100% free for students and teachers.",
    aBn: "হ্যাঁ। পাঠ, অনুশীলন সমস্যা, কোড রানার, এআই ইঙ্গিত এবং ক্লাসরুম সুবিধা সবকিছুই শিক্ষার্থী ও শিক্ষকদের জন্য সম্পূর্ণ বিনামূল্যে।",
  },
  {
    qEn: "Which programming languages are supported?",
    qBn: "কোন কোন প্রোগ্রামিং ভাষা শেখা যাবে?",
    aEn: "Python 3, JavaScript, C, C++, and Java — each with real sandbox test verification.",
    aBn: "Python 3, JavaScript, C, C++ এবং Java — প্রতিটির জন্যই রয়েছে রিয়েল স্যান্ডবক্স টেস্ট যাচাইকরণ।",
  },
  {
    qEn: "Does it work well on a budget Android phone?",
    qBn: "সাধারণ অ্যান্ড্রয়েড ফোনে কি ভালো চলবে?",
    aEn: "Yes. It is designed mobile-first with bottom navigation, a code symbol bar, Low-data mode, and an installable app experience.",
    aBn: "হ্যাঁ। এটি মোবাইল-ফার্স্ট ডিজাইনে তৈরি — বটম নেভিগেশন, কোড সিম্বল বার, লো-ডেটা মোড ও ইনস্টলযোগ্য অ্যাপ সুবিধাসহ।",
  },
  {
    qEn: "Can I study offline without internet?",
    qBn: "ইন্টারনেট ছাড়া অফলাইনে পড়া যাবে?",
    aEn: "Yes. Download lessons ahead of time to read them offline; your reading progress syncs automatically when you reconnect.",
    aBn: "হ্যাঁ। আগেই পাঠ ডাউনলোড করে রাখলে অফলাইনে পড়তে পারবেন এবং ইন্টারনেট এলে অগ্রগতি স্বয়ংক্রিয়ভাবে সিঙ্ক হবে।",
  },
] as const;

const HERO_FRAMES = [
  {
    badgeEn: "1. Spot the bug",
    badgeBn: "১. ভুলটি খুঁজুন",
    line: "for i in range(1, n):",
    statusEn: "Missing last number (N=5 → got 10)",
    statusBn: "শেষ সংখ্যাটি বাদ পড়েছে (N=5 → আউটপুট 10)",
    tone: "amber" as const,
  },
  {
    badgeEn: "2. Think & fix",
    badgeBn: "২. ভাবুন ও ঠিক করুন",
    line: "for i in range(1, n + 1):",
    statusEn: "Includes N inside range()",
    statusBn: "range()-এর ভেতর N অন্তর্ভুক্ত করা হলো",
    tone: "indigo" as const,
  },
  {
    badgeEn: "3. Verified!",
    badgeBn: "৩. যাচাইকৃত সঠিক!",
    line: "Output: 15  ✓  All tests passed",
    statusEn: "Skill verified · +30 XP earned",
    statusBn: "দক্ষতা যাচাইকৃত · +30 XP অর্জিত",
    tone: "emerald" as const,
  },
] as const;

export function LandingContent() {
  const { isBn } = useI18n();
  const { lowData } = useLowData();
  const [heroFrameIdx, setHeroFrameIdx] = useState(0);

  useEffect(() => {
    if (lowData) return;
    if (
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }
    const timer = window.setInterval(() => {
      if (!document.hidden) {
        setHeroFrameIdx((prev) => (prev + 1) % HERO_FRAMES.length);
      }
    }, 2600);
    return () => window.clearInterval(timer);
  }, [lowData]);

  const activeFrame = HERO_FRAMES[heroFrameIdx];

  return (
    <div className="min-h-screen bg-[#f8fafc] text-slate-900 dark:bg-[#070b14] dark:text-slate-100">
      <PublicNavbar />

      <main className="mx-auto max-w-6xl space-y-16 px-4 py-10 sm:px-6 lg:px-8 lg:py-16">
        {/* Hero */}
        <section className="grid items-center gap-10 lg:grid-cols-12">
          <div className="space-y-6 lg:col-span-7">
            <span className="inline-flex items-center gap-2 rounded-full border border-indigo-200 bg-indigo-50 px-3.5 py-1.5 text-xs font-bold text-indigo-800 dark:border-indigo-800/80 dark:bg-indigo-950/60 dark:text-indigo-200">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              {isBn
                ? "বাংলা ও ইংরেজিতে ফ্রি কোডিং শেখার প্ল্যাটফর্ম"
                : "Free Bilingual Coding Platform · বাংলা & English"}
            </span>

            <h1 className="text-4xl font-extrabold tracking-tight text-slate-950 dark:text-white sm:text-5xl">
              {isBn
                ? "কোড লিখুন, ভুল ধরুন, বুঝে শিখুন"
                : "Write code, find your mistake, learn by thinking"}
            </h1>

            <p className="max-w-2xl text-base leading-relaxed text-slate-600 dark:text-slate-300 sm:text-lg">
              {isBn
                ? "মুখস্থ নয় — ভিজ্যুয়াল ধাপে ধাপে পাঠ, আসল কোড রানার এবং বাংলা-ইংরেজি এআই ইঙ্গিতের মাধ্যমে নিজেই সমস্যা সমাধান করতে শিখুন।"
                : "Learn programming the honest way: animated visual lessons, real sandbox tests in 5 languages, and bilingual Socratic hints that help you debug without giving away the answer."}
            </p>

            <div className="flex flex-wrap items-center gap-3">
              <Link
                href="/register"
                className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-indigo-600 px-6 py-3 text-sm font-bold text-white shadow-sm hover:bg-indigo-700"
              >
                <span>
                  {isBn ? "বিনামূল্যে শেখা শুরু করুন" : "Start Learning Free"}
                </span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
              <a
                href="#try-demo"
                className="inline-flex min-h-[48px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
              >
                <Code2 className="h-4 w-4 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
                <span>{isBn ? "আগে ১টি সমস্যা চেষ্টা করুন" : "Try 1 Problem Now"}</span>
              </a>
              <InstallAppButton />
            </div>

            <div className="flex flex-wrap items-center gap-4 pt-1 text-xs font-medium text-slate-600 dark:text-slate-400">
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                {isBn ? "১০০% ফ্রি" : "100% Free"}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                Python · JS · C · C++ · Java
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                {isBn ? "অফলাইন পাঠ ও অ্যান্ড্রয়েড ফ্রেন্ডলি" : "Offline lessons & phone-ready"}
              </span>
            </div>
          </div>

          {/* Subtle CSS Animated Code-to-Result Hero Card */}
          <div className="lg:col-span-5">
            <div className="rounded-3xl border border-slate-200 bg-slate-950 p-5 text-slate-100 shadow-lg dark:border-slate-800">
              <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                <div className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-rose-400" />
                  <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
                  <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" />
                </div>
                <span className="font-mono text-xs text-slate-400">
                  think_first_demo.py
                </span>
              </div>

              <div className="mt-4 space-y-3">
                <span
                  className={`inline-flex rounded-full px-3 py-1 text-xs font-bold ${
                    activeFrame.tone === "emerald"
                      ? "bg-emerald-500/20 text-emerald-300"
                      : activeFrame.tone === "amber"
                        ? "bg-amber-500/20 text-amber-300"
                        : "bg-indigo-500/25 text-indigo-200"
                  }`}
                >
                  {isBn ? activeFrame.badgeBn : activeFrame.badgeEn}
                </span>

                <pre className="overflow-x-auto rounded-2xl border border-slate-800 bg-slate-900/90 p-4 font-mono text-sm text-teal-300 transition-all duration-300">
                  {activeFrame.line}
                </pre>

                <p className="text-xs font-medium text-slate-300">
                  {isBn ? activeFrame.statusBn : activeFrame.statusEn}
                </p>

                <div className="flex items-center gap-2 pt-1">
                  {HERO_FRAMES.map((frame, i) => (
                    <button
                      key={frame.badgeEn}
                      type="button"
                      onClick={() => setHeroFrameIdx(i)}
                      aria-label={frame.badgeEn}
                      className={`h-2 flex-1 rounded-full transition-all ${
                        i === heroFrameIdx
                          ? "bg-indigo-400"
                          : "bg-slate-700 hover:bg-slate-600"
                      }`}
                    />
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 3-Step How It Works with Original Illustrations */}
        <section aria-labelledby="how-it-works-heading" className="space-y-6">
          <div className="text-center">
            <h2
              id="how-it-works-heading"
              className="text-2xl font-bold text-slate-950 dark:text-white sm:text-3xl"
            >
              {isBn ? "কীভাবে শিখবেন — মাত্র ৩টি ধাপে" : "How it works in 3 simple steps"}
            </h2>
          </div>

          <div className="grid gap-6 md:grid-cols-3">
            {HOW_IT_WORKS.map((item) => (
              <article
                key={item.step}
                className="flex flex-col rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-indigo-300 dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="overflow-hidden rounded-xl bg-slate-50 dark:bg-slate-950">
                  <Image
                    src={item.img}
                    alt={isBn ? item.altBn : item.altEn}
                    width={240}
                    height={160}
                    className="h-auto w-full object-cover"
                  />
                </div>
                <span className="mt-4 inline-flex h-7 w-7 items-center justify-center rounded-full bg-indigo-600 text-xs font-bold text-white">
                  {item.step}
                </span>
                <h3 className="mt-2 text-lg font-bold text-slate-950 dark:text-white">
                  {isBn ? item.titleBn : item.titleEn}
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                  {isBn ? item.descBn : item.descEn}
                </p>
              </article>
            ))}
          </div>
        </section>

        {/* Try One Problem Without an Account (behind FF_DEMO_TRY) */}
        <DemoTryWidget />

        {/* Dedicated Role Portals (preserves Student, Teacher, Admin login isolation) */}
        <section aria-labelledby="portals-heading" className="space-y-4">
          <h2
            id="portals-heading"
            className="text-center text-2xl font-bold text-slate-950 dark:text-white"
          >
            {isBn ? "আপনার পোর্টাল বেছে নিন" : "Choose your portal"}
          </h2>
          <div className="grid gap-4 md:grid-cols-3">
            <div className="flex flex-col justify-between rounded-2xl border border-indigo-200 bg-white p-5 shadow-sm dark:border-indigo-900 dark:bg-slate-900">
              <div>
                <GraduationCap className="h-6 w-6 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
                <h3 className="mt-3 text-base font-bold text-slate-950 dark:text-white">
                  {isBn ? "শিক্ষার্থী · Students" : "Students"}
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                  {isBn
                    ? "ভিজ্যুয়াল পাঠ, সমস্যা ভান্ডার, এআই মেন্টর, স্ট্রিক ও ক্লাস অ্যাসাইনমেন্ট।"
                    : "Visual lessons, problem bank, AI hints, streaks, and classroom assignments."}
                </p>
              </div>
              <Link
                href="/login/student"
                className="mt-4 inline-flex min-h-[44px] items-center justify-center rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold tracking-wide text-white hover:bg-indigo-700"
              >
                STUDENT LOGIN
              </Link>
            </div>

            <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
              <div>
                <Users className="h-6 w-6 text-teal-600 dark:text-teal-400" aria-hidden="true" />
                <h3 className="mt-3 text-base font-bold text-slate-950 dark:text-white">
                  {isBn ? "শিক্ষক · Teachers" : "Teachers"}
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                  {isBn
                    ? "ক্লাস তৈরি, ইনভাইট কোড, অ্যাসাইনমেন্ট ও স্বয়ংক্রিয় টেস্ট ফলাফল দেখুন।"
                    : "Manage classes, invite codes, assignments, and verified grading."}
                </p>
              </div>
              <Link
                href="/login/teacher"
                className="mt-4 inline-flex min-h-[44px] items-center justify-center rounded-xl border border-slate-300 bg-slate-900 px-4 py-2 text-xs font-bold tracking-wide text-white hover:bg-slate-800 dark:border-slate-700 dark:bg-white dark:text-slate-950 dark:hover:bg-slate-100"
              >
                TEACHER LOGIN
              </Link>
            </div>

            <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
              <div>
                <ShieldCheck className="h-6 w-6 text-slate-700 dark:text-slate-300" aria-hidden="true" />
                <h3 className="mt-3 text-base font-bold text-slate-950 dark:text-white">
                  {isBn ? "অ্যাডমিন · Admins" : "Admins"}
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                  {isBn
                    ? "কারিকুলাম যাচাই, নিরাপত্তা নিয়ন্ত্রণ এবং অডিট লগ পরিচালনা।"
                    : "Curriculum governance, role controls, and system audit logs."}
                </p>
              </div>
              <Link
                href="/login/admin"
                className="mt-4 inline-flex min-h-[44px] items-center justify-center rounded-xl border border-slate-300 bg-slate-100 px-4 py-2 text-xs font-bold tracking-wide text-slate-900 hover:bg-slate-200 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                ADMIN LOGIN
              </Link>
            </div>
          </div>
        </section>

        {/* FAQ */}
        <section aria-labelledby="faq-heading" className="mx-auto max-w-4xl space-y-4">
          <h2
            id="faq-heading"
            className="text-center text-2xl font-bold text-slate-950 dark:text-white"
          >
            {isBn ? "সাধারণ জিজ্ঞাসা · FAQ" : "Frequently Asked Questions"}
          </h2>
          <div className="space-y-3">
            {FAQ_ITEMS.map((item) => (
              <details
                key={item.qEn}
                className="group rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
              >
                <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-sm font-bold text-slate-950 dark:text-white">
                  <span>{isBn ? item.qBn : item.qEn}</span>
                  <ChevronDown
                    className="h-4 w-4 shrink-0 text-slate-500 transition-transform group-open:rotate-180"
                    aria-hidden="true"
                  />
                </summary>
                <p className="mt-2.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                  {isBn ? item.aBn : item.aEn}
                </p>
              </details>
            ))}
          </div>
        </section>

        {/* Install App Section */}
        <PwaInstallSection />

        {/* Collapsed For Teachers & Institutions Technical Details */}
        <section className="mx-auto max-w-4xl">
          <details className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-sm font-bold text-slate-900 dark:text-slate-100">
              <span>
                {isBn
                  ? "শিক্ষক ও প্রতিষ্ঠানের জন্য প্রযুক্তিগত বিবরণ"
                  : "For teachers and institutions (technical overview)"}
              </span>
              <ChevronDown className="h-4 w-4 text-slate-500" aria-hidden="true" />
            </summary>
            <div className="mt-3 space-y-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              <p>
                {isBn
                  ? "• প্রতিটি প্রোগ্রাম আইসোলেটেড স্যান্ডবক্সে পাবলিক ও হিডেন টেস্টের বিরুদ্ধে যাচাই হয়; হিডেন টেস্ট কখনো শিক্ষার্থীর ব্রাউজারে পাঠানো হয় না।"
                  : "• Every submission executes inside an isolated sandbox against public and server-only hidden tests; hidden test cases and reference solutions never leave the backend."}
              </p>
              <p>
                {isBn
                  ? "• সক্রিয় দক্ষতা যাচাই (Learning DNA), নতুন সমস্যায় পরীক্ষা (Transfer Check) এবং ২৪ ঘণ্টা পরের স্মরণ পরীক্ষা (Retention Check) রোল-ভিত্তিক RLS নিরাপত্তা ও অডিট লগ দ্বারা সুরক্ষিত।"
                  : "• Mastery verification uses adaptive diagnostics, independent transfer tasks, and 24-hour spaced retention checks backed by PostgreSQL Row-Level Security and immutable audit logs."}
              </p>
            </div>
          </details>
        </section>
      </main>

      <PublicFooter />
    </div>
  );
}
