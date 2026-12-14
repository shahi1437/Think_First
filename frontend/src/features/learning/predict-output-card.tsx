"use client";

import { CheckCircle2, Eye, HelpCircle } from "lucide-react";
import { useState } from "react";
import { normalizeOutputForComparison } from "@/features/learning/lesson-parser";

export interface LessonInteractiveExample {
  title: string;
  code: string;
  input_data: string;
  expected_output: string;
  explanation_en: string;
  explanation_bn: string;
}

interface PredictOutputCardProps {
  example: LessonInteractiveExample;
  lang: "en" | "bn";
  index?: number;
}

export function PredictOutputCard({
  example,
  lang,
  index = 0,
}: PredictOutputCardProps) {
  const isBn = lang === "bn";
  const [prediction, setPrediction] = useState("");
  const [revealed, setRevealed] = useState(false);

  const normalizedPred = normalizeOutputForComparison(prediction);
  const normalizedExpected = normalizeOutputForComparison(
    example.expected_output,
  );
  const isExactMatch =
    revealed &&
    normalizedPred.length > 0 &&
    normalizedPred === normalizedExpected;

  return (
    <div
      data-testid={`predict-output-card-${index}`}
      className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/90 p-4 text-xs dark:border-slate-700 dark:bg-slate-900/70"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 font-semibold text-indigo-700 dark:text-indigo-300">
          <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
          <span>
            {isBn ? "আউটপুট অনুমান করুন · Predict the Output" : "Predict the Output"}
          </span>
        </span>
        <span className="font-semibold text-slate-900 dark:text-white">
          {example.title}
        </span>
      </div>

      <pre className="overflow-x-auto rounded-lg bg-slate-950 p-3 font-mono text-xs leading-relaxed text-slate-100">
        {example.code}
      </pre>

      {example.input_data ? (
        <div>
          <span className="font-medium text-slate-500 dark:text-slate-400">
            {isBn ? "ইনপুট (Input):" : "Input:"}
          </span>
          <pre className="mt-1 rounded-lg bg-white p-2 font-mono text-slate-800 dark:bg-slate-950 dark:text-slate-200">
            {example.input_data}
          </pre>
        </div>
      ) : null}

      <div className="space-y-2">
        <label
          htmlFor={`predict-input-${index}`}
          className="block font-medium text-slate-700 dark:text-slate-200"
        >
          {isBn
            ? "প্রথমে ভাবুন — এই কোড কী আউটপুট দেবে?"
            : "Think first — what will this code print?"}
        </label>
        <textarea
          id={`predict-input-${index}`}
          rows={2}
          value={prediction}
          onChange={(e) => setPrediction(e.target.value)}
          placeholder={
            isBn
              ? "আপনার অনুমান এখানে লিখুন..."
              : "Type your predicted output here..."
          }
          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
        />
        <button
          type="button"
          onClick={() => setRevealed(true)}
          className="tf-btn-press inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500"
        >
          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
          <span>
            {revealed
              ? isBn
                ? "আবার যাচাই করুন"
                : "Re-check Prediction"
              : isBn
                ? "ফলাফল ও ব্যাখ্যা দেখুন"
                : "Check & Reveal Output"}
          </span>
        </button>
      </div>

      {revealed ? (
        <div
          role="status"
          aria-live="polite"
          className={`space-y-2 rounded-xl border p-3 ${
            isExactMatch
              ? "border-emerald-300 bg-emerald-50 text-emerald-950 dark:border-emerald-500/40 dark:bg-emerald-950/50 dark:text-emerald-100"
              : "border-indigo-200 bg-white text-slate-800 dark:border-indigo-500/30 dark:bg-slate-950 dark:text-slate-200"
          }`}
        >
          <div className="flex items-center gap-1.5 font-semibold">
            {isExactMatch ? (
              <>
                <CheckCircle2
                  className="h-4 w-4 text-emerald-600 dark:text-emerald-400"
                  aria-hidden="true"
                />
                <span>
                  {isBn
                    ? "দারুণ! আপনার অনুমান একদম সঠিক হয়েছে।"
                    : "Spot on! Your prediction matches the exact output."}
                </span>
              </>
            ) : (
              <span>
                {isBn
                  ? "কোনো সমস্যা নেই — আসল আউটপুট ও ব্যাখ্যা দেখে নিন:"
                  : "Good try — compare with the actual output and explanation:"}
              </span>
            )}
          </div>
          <div>
            <span className="font-medium opacity-75">
              {isBn ? "প্রত্যাশিত আউটপুট:" : "Expected Output:"}
            </span>
            <pre className="mt-1 rounded bg-slate-100 p-2 font-mono text-slate-900 dark:bg-slate-900 dark:text-slate-100">
              {example.expected_output}
            </pre>
          </div>
          <p className="leading-relaxed">
            {isBn ? example.explanation_bn : example.explanation_en}
          </p>
        </div>
      ) : null}
    </div>
  );
}
