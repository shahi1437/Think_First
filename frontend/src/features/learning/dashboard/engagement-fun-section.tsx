"use client";

import {
  ArrowRight,
  Bug,
  CheckCircle2,
  Flame,
  Gift,
  ShieldCheck,
  Sparkles,
  Trophy,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ThinkyMascot } from "@/components/mascot/thinky";
import { ConfettiBurst } from "@/components/ui/confetti-burst";
import { CountUpNumber } from "@/components/ui/count-up";
import { ProgressRing } from "@/components/ui/empty-state";
import {
  PredictOutputCard,
  type LessonInteractiveExample,
} from "@/features/learning/predict-output-card";
import {
  fetchBugOfTheDay,
  fetchEngagementOverview,
} from "@/lib/api-client";
import { isFeatureEnabled } from "@/lib/feature-flags";
import { playMicroSound, useFunPreferences } from "@/lib/fun-preferences";
import type { BugOfTheDayView, EngagementOverviewView } from "@/types/growth";

const QUICK_PREDICT_ROUNDS: LessonInteractiveExample[] = [
  {
    title: "Loop Sum Quick Round",
    code: "total = 0\nfor x in [2, 4, 6]:\n    total += x\nprint(total)",
    input_data: "",
    expected_output: "12",
    explanation_en: "2 + 4 + 6 accumulates into total = 12.",
    explanation_bn: "২ + ৪ + ৬ যোগ হয়ে total এর মান ১২ হয়।",
  },
  {
    title: "Condition Branch Quick Round",
    code: "score = 72\nif score >= 80:\n    print('A')\nelif score >= 60:\n    print('B')\nelse:\n    print('C')",
    input_data: "",
    expected_output: "B",
    explanation_en: "72 is below 80, so the elif score >= 60 branch prints B.",
    explanation_bn: "৭২ সংখ্যাটি ৮০-এর কম কিন্তু ৬০-এর বেশি, তাই B প্রিন্ট হয়।",
  },
  {
    title: "List Index Quick Round",
    code: "nums = [10, 20, 30, 40]\nprint(nums[-1])",
    input_data: "",
    expected_output: "40",
    explanation_en: "Index -1 returns the last element of a Python list, which is 40.",
    explanation_bn: "পাইথন লিস্টে -1 ইনডেক্স সবসময় শেষ উপাদান (40) ফেরত দেয়।",
  },
];

interface EngagementFunSectionProps {
  accessToken: string;
  lang: "en" | "bn";
  languageSlug?: string;
  initialEngagement?: EngagementOverviewView | null;
  initialBugOfDay?: BugOfTheDayView | null;
}

export function EngagementFunSection({
  accessToken,
  lang,
  languageSlug,
  initialEngagement = null,
  initialBugOfDay = null,
}: EngagementFunSectionProps) {
  const { funMode } = useFunPreferences();
  const [engagement, setEngagement] = useState<EngagementOverviewView | null>(
    initialEngagement,
  );
  const [bugOfDay, setBugOfDay] = useState<BugOfTheDayView | null>(
    initialBugOfDay,
  );
  const [roundIdx, setRoundIdx] = useState(0);

  const enabled = isFeatureEnabled("FF_FUN_PACK") && funMode;

  useEffect(() => {
    if (!enabled || !accessToken) return;
    let active = true;
    if (!initialEngagement) {
      fetchEngagementOverview(accessToken)
        .then((data) => {
          if (active) setEngagement(data);
        })
        .catch(() => {
          // Non-blocking enrichment; dashboard core never fails if offline
        });
    }
    if (!initialBugOfDay) {
      fetchBugOfTheDay(accessToken, languageSlug)
        .then((data) => {
          if (active) setBugOfDay(data);
        })
        .catch(() => {
          // Optional card when no published problems exist yet
        });
    }
    return () => {
      active = false;
    };
  }, [accessToken, enabled, initialEngagement, initialBugOfDay, languageSlug]);

  if (!enabled) return null;

  const isBn = lang === "bn";
  const dailyPct = engagement
    ? Math.min(
        100,
        Math.round(
          (engagement.today_xp / Math.max(1, engagement.daily_xp_target)) *
            100,
        ),
      )
    : 0;
  const unlockedBadgesCount = engagement
    ? engagement.badges.filter((b) => b.unlocked).length
    : 0;

  const mascotMood = engagement?.daily_goal_completed
    ? "cheer"
    : engagement && engagement.current_streak > 0
      ? "idle"
      : "think";

  const mascotMsgEn = engagement?.daily_goal_completed
    ? `Daily goal reached (${engagement.today_xp} XP)! Keep your ${engagement.current_streak}-day streak shining.`
    : engagement && engagement.current_streak > 0
      ? `You're on a ${engagement.current_streak}-day streak! Complete one verified step today.`
      : "Start today's daily plan to earn verified XP and ignite your streak.";
  const mascotMsgBn = engagement?.daily_goal_completed
    ? `আজকের লক্ষ্য সম্পন্ন (${engagement.today_xp} XP)! আপনার ${engagement.current_streak} দিনের ধারা দারুণ চলছে।`
    : engagement && engagement.current_streak > 0
      ? `আপনার টানা ${engagement.current_streak} দিনের ধারা চলছে! আজ একটি ধাপ সম্পন্ন করুন।`
      : "আজকের পরিকল্পনা শুরু করে যাচাইকৃত XP অর্জন করুন ও আপনার ধারা চালু করুন।";

  return (
    <section
      data-testid="engagement-fun-section"
      aria-label={isBn ? "আজকের লক্ষ্য ও অনুশীলন" : "Today's goal and practice"}
      className="space-y-4"
    >
      {/* Today's Goal Hero Card */}
      {engagement && (
        <div className="relative overflow-hidden rounded-2xl border border-indigo-200/80 bg-white p-5 shadow-sm dark:border-indigo-900/70 dark:bg-slate-900">
          <ConfettiBurst active={engagement.daily_goal_completed} />

          <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex items-center gap-4">
              <ProgressRing value={dailyPct} size={74} strokeWidth={7} />
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1 rounded-full bg-indigo-100 px-2.5 py-0.5 text-xs font-bold text-indigo-800 dark:bg-indigo-900/60 dark:text-indigo-200">
                    <Sparkles className="h-3 w-3" aria-hidden="true" />
                    {isBn ? "আজকের লক্ষ্য" : "Today's Goal"}
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-bold text-amber-900 dark:bg-amber-950/60 dark:text-amber-300">
                    <Flame className="h-3.5 w-3.5" aria-hidden="true" />
                    <CountUpNumber value={engagement.current_streak} />{" "}
                    {isBn ? "দিন টানা" : "day streak"}
                  </span>
                  {engagement.freeze_available_this_week && (
                    <span
                      title={
                        isBn
                          ? "সপ্তাহে ১টি স্ট্রিক ফ্রিজ সুরক্ষা সক্রিয়"
                          : "1 weekly streak freeze ready"
                      }
                      className="inline-flex items-center gap-1 rounded-full bg-teal-50 px-2 py-0.5 text-[11px] font-semibold text-teal-800 dark:bg-teal-950/60 dark:text-teal-300"
                    >
                      <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                      {isBn ? "ফ্রিজ প্রস্তুত" : "Freeze ready"}
                    </span>
                  )}
                </div>

                <p className="mt-2 text-lg font-bold text-slate-950 dark:text-white">
                  <CountUpNumber value={engagement.today_xp} /> /{" "}
                  {engagement.daily_xp_target} XP
                  {engagement.daily_goal_completed && (
                    <CheckCircle2
                      className="ml-1.5 inline h-5 w-5 text-emerald-600"
                      aria-hidden="true"
                    />
                  )}
                </p>

                {/* Level Progress Bar */}
                <div className="mt-1.5 flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                  <Trophy
                    className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400"
                    aria-hidden="true"
                  />
                  <span className="font-semibold">
                    {isBn
                      ? `লেভেল ${engagement.level.level} · ${engagement.level.title_bn}`
                      : `Level ${engagement.level.level} · ${engagement.level.title_en}`}
                  </span>
                  <span aria-hidden="true" className="text-slate-600 dark:text-slate-400">·</span>
                  <span>
                    <CountUpNumber value={engagement.total_xp} suffix=" XP" />
                  </span>
                </div>
                <div className="mt-1.5 h-2 w-56 max-w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                  <div
                    className="h-full rounded-full bg-indigo-600 transition-all duration-500"
                    style={{ width: `${engagement.level.progress_pct}%` }}
                  />
                </div>
              </div>
            </div>

            {/* Weekly Chest + Primary CTA */}
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-950">
                <div className="flex items-center gap-1.5 font-bold text-slate-800 dark:text-slate-100">
                  <Gift
                    className="h-4 w-4 text-amber-600 dark:text-amber-400"
                    aria-hidden="true"
                  />
                  <span>{isBn ? "সাপ্তাহিক লক্ষ্য বক্স" : "Weekly Goal Chest"}</span>
                </div>
                <p className="mt-0.5 text-slate-600 dark:text-slate-400">
                  {engagement.weekly_chest.weekly_xp_earned} /{" "}
                  {engagement.weekly_chest.weekly_xp_target} XP ·{" "}
                  {engagement.weekly_chest.unlocked
                    ? isBn
                      ? engagement.weekly_chest.reward_title_bn
                      : engagement.weekly_chest.reward_title_en
                    : isBn
                      ? `${unlockedBadgesCount}টি ব্যাজ অর্জিত`
                      : `${unlockedBadgesCount} badges unlocked`}
                </p>
              </div>

              <Link
                href="/student/daily-plan"
                onClick={() => playMicroSound("tap")}
                className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700"
              >
                <span>{isBn ? "আজকের পরিকল্পনা" : "Open Daily Plan"}</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          </div>

          <div className="mt-4">
            <ThinkyMascot
              mood={mascotMood}
              lang={lang}
              messageEn={mascotMsgEn}
              messageBn={mascotMsgBn}
              compact
            />
          </div>
        </div>
      )}

      {/* Bug of the Day + Quick Predict-the-Output Round */}
      <div className="grid gap-4 lg:grid-cols-2">
        {bugOfDay && (
          <div
            data-testid="bug-of-the-day-card"
            className="flex flex-col justify-between rounded-2xl border border-amber-200/80 bg-amber-50/40 p-5 dark:border-amber-900/60 dark:bg-amber-950/20"
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-bold text-amber-900 dark:bg-amber-900/60 dark:text-amber-200">
                  <Bug className="h-3.5 w-3.5" aria-hidden="true" />
                  {isBn ? "আজকের বাগ · Bug of the Day" : "Bug of the Day"}
                </span>
                <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                  {bugOfDay.date_key}
                </span>
              </div>
              <h3 className="mt-2.5 text-base font-bold text-slate-950 dark:text-white">
                {bugOfDay.title}
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                {bugOfDay.prompt_excerpt}
              </p>
            </div>
            <div className="mt-4 flex items-center justify-between gap-3">
              <span className="rounded-lg bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 ring-1 ring-slate-200 dark:bg-slate-900 dark:text-slate-200 dark:ring-slate-700">
                {bugOfDay.difficulty} · {bugOfDay.language_slug}
              </span>
              <Link
                href={bugOfDay.href}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-amber-800 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-900 dark:bg-amber-400 dark:text-slate-950 dark:hover:bg-amber-300"
              >
                <span>
                  {bugOfDay.already_solved
                    ? isBn
                      ? "সমাধান করা হয়েছে · দেখুন"
                      : "Solved · Review"
                    : isBn
                      ? "বাগটি ঠিক করুন"
                      : "Fix Today's Bug"}
                </span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </div>
          </div>
        )}

        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-2 flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              {isBn
                ? "দ্রুত আউটপুট অনুমান · Quick Round"
                : "Predict the Output · Quick Round"}
            </h3>
            <button
              type="button"
              onClick={() =>
                setRoundIdx((prev) => (prev + 1) % QUICK_PREDICT_ROUNDS.length)
              }
              className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-indigo-700 hover:bg-indigo-50 dark:border-slate-700 dark:text-indigo-300 dark:hover:bg-slate-800"
            >
              {isBn ? "পরের প্রশ্ন" : "Next round"}
            </button>
          </div>
          <PredictOutputCard
            key={roundIdx}
            example={QUICK_PREDICT_ROUNDS[roundIdx]}
            lang={lang}
          />
        </div>
      </div>
    </section>
  );
}
