"use client";

import { ArrowRight, CheckCircle2, Play, RotateCcw, XCircle } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { useI18n } from "@/i18n/provider";
import { publicEnv } from "@/lib/env";
import { isFeatureEnabled } from "@/lib/feature-flags";

const STARTER_CODE = `n = int(input().strip())
total = 0
for i in range(1, n):
    total += i
print(total)
`;

interface DemoOutcome {
  name: string;
  passed: boolean;
  expected_output: string;
  actual_output: string;
  stderr: string | null;
}

interface DemoResult {
  passed_all: boolean;
  passed_count: number;
  total_count: number;
  outcomes: DemoOutcome[];
}

export function DemoTryWidget() {
  const { isBn } = useI18n();
  const [code, setCode] = useState(STARTER_CODE);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<DemoResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!isFeatureEnabled("FF_DEMO_TRY")) return null;

  async function handleRunDemo() {
    if (running) return;
    setRunning(true);
    setError(null);
    try {
      const res = await fetch(
        `${publicEnv.NEXT_PUBLIC_API_BASE_URL}/api/v1/demo/run`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ source_code: code }),
        },
      );
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as {
          message?: string;
        } | null;
        throw new Error(
          body?.message ||
            (isBn
              ? "ডেমো রানার এখন ব্যস্ত। ফ্রি অ্যাকাউন্ট খুলে অনুশীলন করুন।"
              : "Demo runner is busy right now. Create a free account to practice anytime."),
        );
      }
      const data = (await res.json()) as DemoResult;
      setResult(data);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : isBn
            ? "কোড চালানো যায়নি।"
            : "Could not run demo code.",
      );
    } finally {
      setRunning(false);
    }
  }

  return (
    <section
      id="try-demo"
      data-testid="demo-try-widget"
      aria-labelledby="demo-try-heading"
      className="mx-auto max-w-5xl rounded-3xl border border-indigo-200/80 bg-white p-6 shadow-sm dark:border-indigo-900/70 dark:bg-slate-900/90 sm:p-8"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="inline-flex rounded-full bg-indigo-100 px-3 py-1 text-xs font-bold text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200">
            {isBn
              ? "অ্যাকাউন্ট ছাড়াই চেষ্টা করুন · Free Demo"
              : "Try Without an Account"}
          </span>
          <h2
            id="demo-try-heading"
            className="mt-2 text-xl font-bold text-slate-950 dark:text-white sm:text-2xl"
          >
            {isBn
              ? "লুপের ভুল ঠিক করুন: ১ থেকে N পর্যন্ত যোগফল"
              : "Fix the Loop: Sum from 1 to N"}
          </h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
            {isBn
              ? "এই পাইথন কোডটি ১ থেকে N পর্যন্ত যোগ করার কথা (N=5 হলে 15), কিন্তু range()-এ একটি ছোট ভুল আছে। খুঁজে ঠিক করে চালান!"
              : "This Python program should add 1 + 2 + ... + N (for N=5, output 15), but there is an off-by-one bug in range(). Spot and fix it!"}
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setCode(STARTER_CODE);
            setResult(null);
            setError(null);
          }}
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{isBn ? "রিসেট" : "Reset"}</span>
        </button>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-5">
        <div className="lg:col-span-3">
          <label htmlFor="demo-code-editor" className="sr-only">
            {isBn ? "ডেমো পাইথন কোড" : "Demo Python code"}
          </label>
          <textarea
            id="demo-code-editor"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            rows={7}
            spellCheck={false}
            className="w-full rounded-2xl border border-slate-700 bg-slate-950 p-4 font-mono text-sm leading-relaxed text-emerald-300 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
          />
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {isBn
                ? "শুধুমাত্র স্যাম্পল টেস্ট · কোনো কোড সংরক্ষণ করা হয় না"
                : "Sample tests only · Demo code is never saved"}
            </p>
            <button
              type="button"
              disabled={running}
              onClick={handleRunDemo}
              className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-60"
            >
              <Play className="h-4 w-4" aria-hidden="true" />
              <span>
                {running
                  ? isBn
                    ? "চালানো হচ্ছে..."
                    : "Running..."
                  : isBn
                    ? "কোড চালান"
                    : "Run Sample Tests"}
              </span>
            </button>
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950 lg:col-span-2">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              {isBn ? "টেস্ট ফলাফল" : "Sample Test Results"}
            </p>
            {!result && !error && (
              <p className="mt-3 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                {isBn
                  ? "“কোড চালান” বোতামে চাপলে আপনার কোড ২টি স্যাম্পল টেস্টে যাচাই হবে।"
                  : "Click Run Sample Tests to check your fix against Sample 1 (N=5 → 15) and Sample 2 (N=1 → 1)."}
              </p>
            )}
            {error && (
              <p
                role="alert"
                className="mt-3 rounded-xl bg-amber-50 p-3 text-xs font-medium text-amber-900 dark:bg-amber-950/50 dark:text-amber-200"
              >
                {error}
              </p>
            )}
            {result && (
              <div className="mt-3 space-y-2">
                {result.outcomes.map((o) => (
                  <div
                    key={o.name}
                    className={`rounded-xl border p-2.5 text-xs ${
                      o.passed
                        ? "border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200"
                        : "border-rose-200 bg-rose-50 text-rose-900 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-200"
                    }`}
                  >
                    <div className="flex items-center gap-1.5 font-bold">
                      {o.passed ? (
                        <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <XCircle className="h-4 w-4" aria-hidden="true" />
                      )}
                      <span>{o.name}</span>
                    </div>
                    <p className="mt-1 font-mono text-[11px]">
                      Expected: {o.expected_output} · Got:{" "}
                      {o.actual_output || "(empty)"}
                    </p>
                    {o.stderr && (
                      <p className="mt-1 font-mono text-[11px] opacity-90">
                        {o.stderr}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {(result || error) && (
            <Link
              href="/register"
              className="mt-4 inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
            >
              <span>
                {isBn
                  ? "অগ্রগতি সংরক্ষণ করতে ফ্রি অ্যাকাউন্ট খুলুন"
                  : "Create a free account to save progress"}
              </span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          )}
        </div>
      </div>
    </section>
  );
}
