"use client";

import { Languages, Sparkles, Target, Volume2, WifiOff, Zap } from "lucide-react";
import { useState } from "react";
import { LanguageSwitch } from "@/components/language-switch";
import { useI18n } from "@/i18n/provider";
import { updateDailyGoalSetting } from "@/lib/api-client";
import { playMicroSound, useFunPreferences } from "@/lib/fun-preferences";
import { useLowData } from "@/lib/low-data";

const DAILY_GOAL_PRESETS = [
  { xp: 30, labelEn: "Casual (30 পয়েন্ট)", labelBn: "সহজ (30 পয়েন্ট)" },
  { xp: 50, labelEn: "Steady (50 পয়েন্ট)", labelBn: "নিয়মিত (50 পয়েন্ট)" },
  { xp: 100, labelEn: "Focused (100 পয়েন্ট)", labelBn: "দৃঢ় (100 পয়েন্ট)" },
] as const;

export function DevicePreferencesCard({
  accessToken,
}: {
  accessToken?: string;
} = {}) {
  const { lowData, setLowData } = useLowData();
  const { funMode, soundsEnabled, setFunMode, setSoundsEnabled } =
    useFunPreferences();
  const [dailyGoalXp, setDailyGoalXp] = useState<number>(50);
  const [goalSavedNote, setGoalSavedNote] = useState<string | null>(null);
  const {
    isBn,
    englishHints,
    banglaDigits,
    setEnglishHints,
    setBanglaDigits,
    t,
  } = useI18n();

  async function handleSelectDailyGoal(xp: number) {
    setDailyGoalXp(xp);
    setGoalSavedNote(null);
    playMicroSound("tap");
    if (!accessToken) return;
    try {
      const tz =
        typeof Intl !== "undefined"
          ? Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Dhaka"
          : "Asia/Dhaka";
      await updateDailyGoalSetting(accessToken, {
        daily_xp_target: xp,
        timezone: tz,
      });
      setGoalSavedNote(
        isBn
          ? `দৈনিক লক্ষ্য ${xp} পয়েন্ট সংরক্ষিত হয়েছে।`
          : `Daily goal saved (${xp} points).`,
      );
    } catch {
      setGoalSavedNote(
        isBn
          ? "লক্ষ্য সংরক্ষণ করা যায়নি, পরে আবার চেষ্টা করুন।"
          : "Could not save daily goal right now.",
      );
    }
  }

  return (
    <section
      aria-labelledby="device-preferences-heading"
      className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900/70"
    >
      {/* Language & Bilingual Reading Options */}
      <div className="flex flex-col gap-3 border-b border-slate-100 pb-5 dark:border-slate-800 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Languages
              className="h-4 w-4 text-indigo-600 dark:text-indigo-400"
              aria-hidden="true"
            />
            <h2
              id="device-preferences-heading"
              className="text-lg font-semibold text-slate-900 dark:text-slate-100"
            >
              {t("common.language")}{" "}
              <span className="font-bengali text-sm font-medium text-slate-500 dark:text-slate-400">
                {isBn ? "· Language" : "· ভাষা"}
              </span>
            </h2>
          </div>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            {isBn
              ? "এক ক্লিকেই পুরো অ্যাপ বাংলা অথবা ইংরেজিতে দেখুন।"
              : "Switch the entire interface between Bangla and English with one click."}
          </p>
        </div>
        <LanguageSwitch variant="surface" />
      </div>

      {/* English hints & Bangla digits toggles */}
      <div className="grid gap-4 border-b border-slate-100 pb-5 dark:border-slate-800 sm:grid-cols-2">
        <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-900">
          <div>
            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {t("common.englishHints")}
            </p>
            <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
              {t("common.englishHintsDesc")}
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={englishHints}
            aria-label="Toggle English hints"
            onClick={() => setEnglishHints(!englishHints)}
            className={`inline-flex min-h-[40px] shrink-0 items-center rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors ${
              englishHints
                ? "border-indigo-500 bg-indigo-600 text-white"
                : "border-slate-300 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            }`}
          >
            {englishHints ? t("common.on") : t("common.off")}
          </button>
        </div>

        <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-900">
          <div>
            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {t("common.banglaDigits")}
            </p>
            <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
              {t("common.banglaDigitsDesc")}
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={banglaDigits}
            aria-label="Toggle Bangla digits"
            onClick={() => setBanglaDigits(!banglaDigits)}
            className={`inline-flex min-h-[40px] shrink-0 items-center rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors ${
              banglaDigits
                ? "border-indigo-500 bg-indigo-600 text-white"
                : "border-slate-300 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            }`}
          >
            {banglaDigits ? t("common.on") : t("common.off")}
          </button>
        </div>
      </div>

      {/* Low-data mode toggle */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Zap
              className="h-4 w-4 text-indigo-600 dark:text-indigo-400"
              aria-hidden="true"
            />
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              {t("common.lowDataMode")}{" "}
              <span className="font-bengali text-sm font-medium text-slate-500 dark:text-slate-400">
                {isBn ? "· Data saver" : "· ডেটা বাঁচাও"}
              </span>
            </h3>
          </div>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            {t("common.lowDataDesc")}
          </p>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={lowData}
          aria-label="Toggle Data saver"
          onClick={() => setLowData(!lowData)}
          className={`inline-flex min-h-[48px] shrink-0 items-center gap-3 rounded-xl border px-4 py-2.5 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2 ${
            lowData
              ? "border-indigo-500 bg-indigo-600 text-white hover:bg-indigo-700"
              : "border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
          }`}
        >
          <WifiOff className="h-4 w-4" aria-hidden="true" />
          <span>{lowData ? "On · চালু" : "Off · বন্ধ"}</span>
        </button>
      </div>

      {/* Fun mode, micro sounds & daily goal size */}
      <div className="space-y-4 border-t border-slate-100 pt-5 dark:border-slate-800">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-900">
            <div>
              <p className="flex items-center gap-1.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
                <Sparkles className="h-4 w-4 text-indigo-500" aria-hidden="true" />
                {isBn ? "ফান মোড ও থিংকি" : "Fun mode & Thinky mascot"}
              </p>
              <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                {isBn
                  ? "ড্যাশবোর্ডে টানা দিন, ব্যাজ ও থিংকি মাসকট দেখান।"
                  : "Show streaks, badges, celebrations, and mascot Thinky."}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={funMode}
              aria-label="Toggle Fun mode"
              onClick={() => setFunMode(!funMode)}
              className={`inline-flex min-h-[40px] shrink-0 items-center rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors ${
                funMode
                  ? "border-indigo-500 bg-indigo-600 text-white"
                  : "border-slate-300 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              }`}
            >
              {funMode ? t("common.on") : t("common.off")}
            </button>
          </div>

          <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-900">
            <div>
              <p className="flex items-center gap-1.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
                <Volume2 className="h-4 w-4 text-indigo-500" aria-hidden="true" />
                {isBn ? "মৃদু সাউন্ড এফেক্ট" : "Micro sound effects"}
              </p>
              <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                {isBn
                  ? "সফল সমাধানে হালকা সাউন্ড (ডিফল্ট বন্ধ)।"
                  : "Subtle synthesized feedback tones (off by default)."}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={soundsEnabled}
              aria-label="Toggle Micro sounds"
              onClick={() => setSoundsEnabled(!soundsEnabled)}
              className={`inline-flex min-h-[40px] shrink-0 items-center rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors ${
                soundsEnabled
                  ? "border-indigo-500 bg-indigo-600 text-white"
                  : "border-slate-300 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              }`}
            >
              {soundsEnabled ? t("common.on") : t("common.off")}
            </button>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="flex items-center gap-1.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
                <Target className="h-4 w-4 text-indigo-500" aria-hidden="true" />
                {isBn ? "দৈনিক লক্ষ্য (পয়েন্ট)" : "Daily পয়েন্ট goal size"}
              </p>
              <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                {isBn
                  ? "প্রতিদিন কতটা অনুশীলন করতে চান বেছে নিন।"
                  : "Pick a comfortable daily verified points target."}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {DAILY_GOAL_PRESETS.map((preset) => (
                <button
                  key={preset.xp}
                  type="button"
                  aria-pressed={dailyGoalXp === preset.xp}
                  onClick={() => handleSelectDailyGoal(preset.xp)}
                  className={`min-h-[40px] rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                    dailyGoalXp === preset.xp
                      ? "border-indigo-500 bg-indigo-600 text-white"
                      : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  }`}
                >
                  {isBn ? preset.labelBn : preset.labelEn}
                </button>
              ))}
            </div>
          </div>
          {goalSavedNote && (
            <p
              role="status"
              className="mt-2 text-xs font-medium text-emerald-700 dark:text-emerald-300"
            >
              {goalSavedNote}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
