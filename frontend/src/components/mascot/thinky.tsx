"use client";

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
  const dim = size === "sm" ? 44 : 56;

  const glowColor =
    mood === "cheer"
      ? "#10b981"
      : mood === "oops"
        ? "#f59e0b"
        : mood === "think"
          ? "#6366f1"
          : "#818cf8";

  return (
    <div
      data-testid="thinky-mascot"
      data-mood={mood}
      className={`flex items-center gap-3 rounded-2xl border border-indigo-200/80 bg-indigo-50/60 dark:border-indigo-900/70 dark:bg-indigo-950/40 ${
        compact ? "px-3 py-2" : "px-4 py-3"
      }`}
    >
      <svg
        width={dim}
        height={dim}
        viewBox="0 0 64 64"
        fill="none"
        role="img"
        aria-label={isBn ? "থিংকি মাসকট" : "Thinky mascot"}
        className={`shrink-0 ${!lowData && mood === "cheer" ? "animate-bounce" : ""}`}
      >
        {/* Warm aura */}
        <circle cx="32" cy="28" r="24" fill={glowColor} fillOpacity="0.16" />
        {/* Lightbulb body */}
        <path
          d="M32 8C21.5 8 14 15.6 14 25.4C14 31.5 17.2 36.8 22 40V44C22 45.7 23.3 47 25 47H39C40.7 47 42 45.7 42 44V40C46.8 36.8 50 31.5 50 25.4C50 15.6 42.5 8 32 8Z"
          fill="#FEF3C7"
          stroke="#4F46E5"
          strokeWidth="2.5"
        />
        {/* Screw base */}
        <rect x="24" y="47" width="16" height="4" rx="2" fill="#6366F1" />
        <rect x="26" y="52" width="12" height="4" rx="2" fill="#4338CA" />
        {/* Glasses frames */}
        <circle
          cx="24.5"
          cy="25"
          r="5.5"
          fill="#FFFFFF"
          stroke="#1E1B4B"
          strokeWidth="2.2"
        />
        <circle
          cx="39.5"
          cy="25"
          r="5.5"
          fill="#FFFFFF"
          stroke="#1E1B4B"
          strokeWidth="2.2"
        />
        <line
          x1="30"
          y1="25"
          x2="34"
          y2="25"
          stroke="#1E1B4B"
          strokeWidth="2.2"
        />
        {/* Pupils */}
        <circle
          cx={mood === "think" ? "26" : "24.5"}
          cy={mood === "think" ? "23.5" : "25"}
          r="2"
          fill="#1E1B4B"
        />
        <circle
          cx={mood === "think" ? "41" : "39.5"}
          cy={mood === "think" ? "23.5" : "25"}
          r="2"
          fill="#1E1B4B"
        />
        {/* Expression */}
        {mood === "cheer" && (
          <path
            d="M26 34C28 38.5 36 38.5 38 34"
            stroke="#059669"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
        )}
        {mood === "idle" && (
          <path
            d="M27 34.5C29.5 37 34.5 37 37 34.5"
            stroke="#4338CA"
            strokeWidth="2.3"
            strokeLinecap="round"
          />
        )}
        {mood === "think" && (
          <line
            x1="28"
            y1="35.5"
            x2="36"
            y2="34.5"
            stroke="#4338CA"
            strokeWidth="2.3"
            strokeLinecap="round"
          />
        )}
        {mood === "oops" && (
          <circle
            cx="32"
            cy="35.5"
            r="2.6"
            stroke="#D97706"
            strokeWidth="2.2"
            fill="none"
          />
        )}
      </svg>

      <div className="min-w-0">
        <p className="text-[11px] font-bold tracking-wide text-indigo-700 dark:text-indigo-300">
          {isBn ? "থিংকি · Thinky" : "Thinky"}
        </p>
        <p className="mt-0.5 text-xs leading-relaxed text-slate-700 dark:text-slate-200">
          {text}
        </p>
      </div>
    </div>
  );
}
