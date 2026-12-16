"use client";

import {
  ArrowRight,
  CheckCircle2,
  Gift,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Firefly } from "@/components/firefly/firefly";
import { ThinkyMascot } from "@/components/mascot/thinky";
import { ConfettiBurst } from "@/components/ui/confetti-burst";
import { CountUpNumber } from "@/components/ui/count-up";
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
    ? `Daily goal reached (${engagement.today_xp} points)! Keep your ${engagement.current_streak}-day run going.`
    : engagement && engagement.current_streak > 0
      ? `${engagement.current_streak} days in a row! Complete one verified step today.`
      : "Start today’s tasks to earn verified points and start your run of days.";
  const mascotMsgBn = engagement?.daily_goal_completed
    ? `আজকের লক্ষ্য সম্পন্ন (${engagement.today_xp} পয়েন্ট)! আপনার ${engagement.current_streak} দিনের ধারা দারুণ চলছে।`
    : engagement && engagement.current_streak > 0
      ? `আপনার টানা ${engagement.current_streak} দিনের ধারা চলছে! আজ একটি ধাপ সম্পন্ন করুন।`
      : "আজকের কাজ শুরু করে যাচাইকৃত পয়েন্ট অর্জন করুন ও আপনার ধারা চালু করুন।";

  const tile =
    "tf-btn-press flex min-h-[128px] flex-col justify-between rounded-2xl p-3";

  return (
    <section
      data-testid="engagement-fun-section"
      aria-label={isBn ? "আজকের লক্ষ্য ও অনুশীলন" : "Today's goal and practice"}
      className="space-y-4"
    >
      {engagement && (
        <div className="relative space-y-2.5">
          <ConfettiBurst active={engagement.daily_goal_completed} />
          <div className="grid grid-cols-3 gap-2">
            <Link
              href="/student/daily-plan"
              onClick={() => playMicroSound("tap")}
              className={`${tile} bg-[#e6e5ff] text-[#37309c]`}
            >
              <span className="relative inline-flex h-12 w-12 items-center justify-center">
                <svg aria-hidden="true" width="48" height="48" viewBox="0 0 50 50">
                  <circle cx="25" cy="25" r="20" fill="none" stroke="#ffffff" strokeWidth="7" />
                  <circle
                    cx="25"
                    cy="25"
                    r="20"
                    fill="none"
                    stroke="#4f46e5"
                    strokeWidth="7"
                    strokeLinecap="round"
                    pathLength={100}
                    strokeDasharray={`${dailyPct} 100`}
                    opacity={dailyPct > 0 ? 1 : 0}
                    transform="rotate(-90 25 25)"
                  />
                </svg>
                {engagement.daily_goal_completed ? (
                  <CheckCircle2 className="absolute h-5 w-5" aria-hidden="true" />
                ) : null}
              </span>
              <span>
                <span className="block text-base font-bold leading-tight tabular-nums min-[380px]:text-lg">
                  <CountUpNumber value={engagement.today_xp} /> /{" "}
                  {engagement.daily_xp_target}
                  <span className="sr-only"> points</span>
                </span>
                <span className="block text-sm">
                  {isBn ? "আজকের লক্ষ্য" : "Today's Goal"}
                </span>
              </span>
            </Link>

            <div className={`${tile} bg-[#fff1bf] text-[#6b4100]`}>
              <svg aria-hidden="true" width="44" height="48" viewBox="0 0 46 50">
                <path
                  d="M24 2c2 11 17 15 17 29a18 18 0 0 1-36 0c0-8 5-12 8-17 1 5 3 7 6 8 2-6 1-13 5-20z"
                  fill={engagement.current_streak > 0 ? "#ff8a3d" : "#d9c98f"}
                />
                <path
                  d="M23 24c1 5 8 8 8 14a8 8 0 0 1-16 0c0-5 5-7 8-14z"
                  fill={engagement.current_streak > 0 ? "#ffd84d" : "#fff1bf"}
                />
              </svg>
              <span>
                <span className="block text-base font-bold leading-tight tabular-nums min-[380px]:text-lg">
                  <CountUpNumber value={engagement.current_streak} />{" "}
                  {isBn ? "দিন" : "days"}
                </span>
                <span className="block text-sm">{isBn ? "টানা শিখছ" : "in a row"}</span>
              </span>
            </div>

            <div className={`${tile} bg-[#d8f5e8] text-[#0b5d47]`}>
              <Gift className="h-11 w-11" strokeWidth={1.6} aria-hidden="true" />
              <span>
                <span className="block text-base font-bold leading-tight tabular-nums min-[380px]:text-lg">
                  {engagement.weekly_chest.weekly_xp_earned} /{" "}
                  {engagement.weekly_chest.weekly_xp_target}
                </span>
                <span className="block text-sm">{isBn ? "এ সপ্তাহে" : "this week"}</span>
              </span>
            </div>
          </div>

          <div className="rounded-2xl bg-white px-4 py-3 dark:bg-slate-900">
            <div className="flex items-center justify-between gap-3 text-sm">
              <span className="font-semibold text-slate-900 dark:text-white">
                {isBn
                  ? `লেভেল ${engagement.level.level} · ${engagement.level.title_bn}`
                  : `Level ${engagement.level.level} · ${engagement.level.title_en}`}
              </span>
              <span className="text-slate-600 dark:text-slate-300">
                <CountUpNumber
                  value={engagement.total_xp}
                  suffix={isBn ? " পয়েন্ট" : " points"}
                />
                {isBn
                  ? `, ${unlockedBadgesCount}টি ব্যাজ`
                  : `, ${unlockedBadgesCount} badges`}
              </span>
            </div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
              <div
                className="h-full rounded-full bg-indigo-600 transition-all duration-500 dark:bg-indigo-400"
                style={{ width: `${engagement.level.progress_pct}%` }}
              />
            </div>
            {engagement.freeze_available_this_week ? (
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
                {isBn
                  ? "এ সপ্তাহে ১ দিন ছুটি নিলেও টানা দিন ভাঙবে না।"
                  : "You can skip 1 day this week and keep your days in a row."}
              </p>
            ) : null}
          </div>

          <ThinkyMascot
            mood={mascotMood}
            lang={lang}
            messageEn={mascotMsgEn}
            messageBn={mascotMsgBn}
            compact
          />
        </div>
      )}

      {/* Bug of the Day + Quick Predict-the-Output Round */}
      <div className="grid gap-4 lg:grid-cols-2">
        {bugOfDay && (
          <div
            data-testid="bug-of-the-day-card"
            className="flex flex-col justify-between rounded-3xl bg-[#ffd84d] p-5 text-[#17153b]"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-xl font-bold">
                  {isBn ? "আজকের ধাঁধা" : "Today’s Puzzle"}
                </h3>
                <p className="mt-1 text-base font-semibold">{bugOfDay.title}</p>
                <p className="mt-1 line-clamp-3 text-sm leading-relaxed">
                  {bugOfDay.prompt_excerpt}
                </p>
              </div>
              {isFeatureEnabled("FF_MASCOT") ? (
                <Firefly mood={bugOfDay.already_solved ? "cheer" : "think"} size={64} />
              ) : null}
            </div>
            <div className="mt-4 flex items-center justify-between gap-3">
              <span className="text-sm font-medium capitalize">
                {bugOfDay.difficulty} · {bugOfDay.language_slug}
              </span>
              <Link
                href={bugOfDay.href}
                className="tf-btn-press inline-flex min-h-[46px] items-center gap-1.5 rounded-2xl bg-[#17153b] px-5 py-2 text-sm font-bold text-white hover:bg-[#272363]"
              >
                <span>
                  {bugOfDay.already_solved
                    ? isBn
                      ? "পেরেছ · আবার দেখো"
                      : "Solved · Review"
                    : isBn
                      ? "ধাঁধাটা ধরো"
                      : "Solve Today’s Puzzle"}
                </span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          </div>
        )}

        <div className="rounded-3xl bg-white p-4 dark:bg-slate-900">
          <div className="mb-2 flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              {isBn
                ? "আউটপুট বলো"
                : "Guess the Output · Quick Round"}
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
