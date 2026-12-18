"use client";

import { CloudCog } from "lucide-react";
import { useSyncExternalStore } from "react";
import {
  getColdStartSnapshot,
  subscribeColdStart,
  type ColdStartSnapshot,
} from "@/lib/api/cold-start-store";

const SERVER_SNAPSHOT: ColdStartSnapshot = {
  isWaking: false,
  attempt: 1,
  maxAttempts: 1,
  activeCount: 0,
};

export function ColdStartBanner() {
  const state = useSyncExternalStore(
    subscribeColdStart,
    getColdStartSnapshot,
    () => SERVER_SNAPSHOT,
  );

  if (!state.isWaking) {
    return null;
  }

  const showAttempts = state.maxAttempts > 1 && state.attempt > 1;
  const progressPct = showAttempts
    ? Math.min(95, Math.round((state.attempt / state.maxAttempts) * 100))
    : 45;

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="cold-start-banner"
      className="fixed inset-x-0 top-0 z-50 border-b border-indigo-200/80 bg-indigo-50/95 px-4 py-2.5 text-indigo-950 shadow-sm backdrop-blur-md dark:border-indigo-500/30 dark:bg-[#111b33]/95 dark:text-indigo-100"
    >
      <div className="mx-auto flex max-w-5xl flex-col gap-1.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2.5 text-xs sm:text-sm">
          <CloudCog
            className="h-4 w-4 shrink-0 text-indigo-600 motion-safe:animate-spin dark:text-indigo-300"
            aria-hidden="true"
          />
          <p className="leading-snug">
            <span className="font-semibold">
              Server is waking up — hang tight, this usually takes a few seconds.
            </span>{" "}
            <span className="font-bengali text-indigo-800 dark:text-indigo-200">
              সার্ভার চালু হচ্ছে, অনুগ্রহ করে কয়েক সেকেন্ড অপেক্ষা করুন।
            </span>
          </p>
        </div>
        {showAttempts ? (
          <span className="shrink-0 rounded-full bg-indigo-100 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-indigo-800 dark:bg-indigo-500/20 dark:text-indigo-200">
            Attempt {state.attempt}/{state.maxAttempts}
          </span>
        ) : null}
      </div>
      <div
        className="mx-auto mt-1.5 h-1 max-w-5xl overflow-hidden rounded-full bg-indigo-200/70 dark:bg-indigo-950"
        aria-hidden="true"
      >
        <div
          className="h-full rounded-full bg-indigo-600 transition-[width] duration-300 ease-out motion-safe:animate-pulse dark:bg-indigo-400"
          style={{ width: `${progressPct}%` }}
        />
      </div>
    </div>
  );
}
