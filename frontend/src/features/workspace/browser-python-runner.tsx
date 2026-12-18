"use client";

import { Cpu, Loader2, Play } from "lucide-react";
import { useState } from "react";
import { useI18n } from "@/i18n/provider";
import {
  runPythonInBrowser,
  type BrowserPythonRunResult,
  type WorkerFactory,
} from "@/lib/pyodide/runner";

interface BrowserPythonRunnerProps {
  code: string;
  stdin?: string;
  languageSlug: string;
  timeoutMs?: number;
  workerFactory?: WorkerFactory;
  onResult?: (result: BrowserPythonRunResult) => void;
}

export function BrowserPythonRunner({
  code,
  stdin = "",
  languageSlug,
  timeoutMs = 4_000,
  workerFactory,
  onResult,
}: BrowserPythonRunnerProps) {
  const { locale } = useI18n();
  const isBn = locale === "bn";
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<BrowserPythonRunResult | null>(null);

  if (languageSlug !== "python") {
    return null;
  }

  async function handleBrowserRun() {
    setRunning(true);
    try {
      const res = await runPythonInBrowser(
        { code, stdin, timeoutMs },
        workerFactory,
      );
      setResult(res);
      onResult?.(res);
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-900/60">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          disabled={running || !code.trim()}
          onClick={() => void handleBrowserRun()}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-indigo-500 disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
        >
          {running ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Play className="h-4 w-4" aria-hidden="true" />
          )}
          <span>
            {isBn
              ? running
                ? "ব্রাউজারে চলছে..."
                : "ব্রাউজারে চালান (অনুশীলন)"
              : running
                ? "Running in browser..."
                : "Run in Browser (Practice)"}
          </span>
        </button>

        <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-400">
          <Cpu className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>
            {isBn
              ? "অফিশিয়াল জমা (Submit) সবসময় সার্ভারে যাচাই হয়"
              : "Official Submit always grades on the server"}
          </span>
        </span>
      </div>

      {result ? (
        <div
          role="status"
          aria-live="polite"
          className="mt-3 space-y-1.5 rounded-lg border border-slate-200 bg-white p-2.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
        >
          <div className="flex items-center justify-between text-[11px] font-sans">
            <span
              className={
                result.ok
                  ? "font-semibold text-emerald-700 dark:text-emerald-400"
                  : "font-semibold text-rose-700 dark:text-rose-400"
              }
            >
              {result.timedOut
                ? isBn
                  ? "সময়সীমা শেষ (Time Limit Exceeded)"
                  : "Time Limit Exceeded"
                : result.ok
                  ? isBn
                    ? "ব্রাউজারে রান সফল"
                    : "Browser Run Completed"
                  : isBn
                    ? "রানটাইম ত্রুটি"
                    : "Runtime Error"}
            </span>
            <span className="text-slate-500 dark:text-slate-400">
              {result.durationMs} ms
            </span>
          </div>
          {result.stdout ? (
            <pre className="max-h-40 overflow-auto whitespace-pre-wrap text-slate-900 dark:text-slate-100">
              {result.stdout}
            </pre>
          ) : null}
          {result.stderr ? (
            <pre className="max-h-40 overflow-auto whitespace-pre-wrap text-rose-700 dark:text-rose-300">
              {result.stderr}
            </pre>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
