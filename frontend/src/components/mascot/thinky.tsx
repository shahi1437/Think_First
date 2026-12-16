"use client";

import { Firefly } from "@/components/firefly/firefly";
import { useFunPreferences } from "@/lib/fun-preferences";
import { isFeatureEnabled } from "@/lib/feature-flags";
import { useLowData } from "@/lib/low-data";

export type ThinkyMood = "idle" | "cheer" | "think" | "oops";

interface ThinkyMascotProps {
  mood?: ThinkyMood;
  lang?: "en" | "bn";
  messageEn?: string;
  messageBn?: string;
  size?: "sm" | "md";
  compact?: boolean;
}

const DEFAULT_MESSAGES: Record<ThinkyMood, { en: string; bn: string }> = {
  idle: {
    en: "Small steps every day build real problem-solving power.",
    bn: "প্রতিদিনের ছোট ছোট অনুশীলনই আপনাকে দারুণ প্রোগ্রামার বানাবে।",
  },
  cheer: {
    en: "Awesome work! Your goal progress is verified and growing.",
    bn: "দারুণ কাজ! আপনার যাচাইকৃত অগ্রগতি এগিয়ে যাচ্ছে।",
  },
  think: {
    en: "Trace the values one line at a time before running your code.",
    bn: "কোড চালানোর আগে এক লাইন করে মানগুলো মাথায় ট্রেস করে দেখুন।",
  },
  oops: {
    en: "Bugs are clues, not failures! Read the first error line carefully.",
    bn: "বাগ মানেই শেখার সূত্র! এরর মেসেজের প্রথম লাইনটি মন দিয়ে পড়ুন।",
  },
};

export function ThinkyMascot({
  mood = "idle",
  lang = "en",
  messageEn,
  messageBn,
  size = "md",
  compact = false,
}: ThinkyMascotProps) {
  const { funMode } = useFunPreferences();
  const { lowData } = useLowData();

  if (!isFeatureEnabled("FF_MASCOT") || !funMode) {
    return null;
  }

  const isBn = lang === "bn";
  const text = isBn
    ? (messageBn ?? DEFAULT_MESSAGES[mood].bn)
    : (messageEn ?? DEFAULT_MESSAGES[mood].en);
  const dim = size === "sm" ? 48 : 60;

  return (
    <div
      data-testid="thinky-mascot"
      data-mood={mood}
      className={`flex items-center gap-3 rounded-2xl border border-indigo-200/80 bg-indigo-50/60 dark:border-indigo-900/70 dark:bg-indigo-950/40 ${
        compact ? "px-3 py-2" : "px-4 py-3"
      }`}
    >
      <Firefly
        mood={mood}
        size={dim}
        title={isBn ? "থিংকি, জোনাকি" : "Thinky the firefly"}
        className={!lowData && mood === "cheer" ? "animate-bounce" : ""}
      />

      <div className="min-w-0">
        <p className="text-[11px] font-bold tracking-wide text-indigo-700 dark:text-indigo-300">
          {isBn ? "থিংকি" : "Thinky"}
        </p>
        <p className="mt-0.5 text-xs leading-relaxed text-slate-700 dark:text-slate-200">
          {text}
        </p>
      </div>
    </div>
  );
}
