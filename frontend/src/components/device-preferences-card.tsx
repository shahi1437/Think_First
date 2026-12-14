"use client";

import { WifiOff, Zap } from "lucide-react";
import { useLowData } from "@/lib/low-data";

export function DevicePreferencesCard() {
  const { lowData, setLowData } = useLowData();

  return (
    <section
      aria-labelledby="device-preferences-heading"
      className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900/70"
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Zap
              className="h-4 w-4 text-indigo-600 dark:text-indigo-400"
              aria-hidden="true"
            />
            <h2
              id="device-preferences-heading"
              className="text-lg font-semibold text-slate-900 dark:text-slate-100"
            >
              Low-data mode{" "}
              <span className="font-bengali text-sm font-medium text-slate-500 dark:text-slate-400">
                · লো-ডেটা মোড
              </span>
            </h2>
          </div>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Disables 3D hero previews, heavy animations, idle route prefetching,
            and large decorative illustrations to save mobile data and stay fast
            on slower connections.
          </p>
          <p className="font-bengali text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            মোবাইল ডেটা বাঁচাতে এবং কম গতির নেটওয়ার্কে দ্রুত চালানোর জন্য ৩ডি
            অ্যানিমেশন ও ভারী ছবি বন্ধ রাখে।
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
