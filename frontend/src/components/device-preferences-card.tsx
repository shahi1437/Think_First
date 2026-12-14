"use client";

import { Languages, WifiOff, Zap } from "lucide-react";
import { LanguageSwitch } from "@/components/language-switch";
import { useI18n } from "@/i18n/provider";
import { useLowData } from "@/lib/low-data";

export function DevicePreferencesCard() {
  const { lowData, setLowData } = useLowData();
  const {
    isBn,
    englishHints,
    banglaDigits,
    setEnglishHints,
    setBanglaDigits,
    t,
  } = useI18n();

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
                {isBn ? "· Low-data mode" : "· লো-ডেটা মোড"}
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
          aria-label="Toggle Low-data mode"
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
    </section>
  );
}
