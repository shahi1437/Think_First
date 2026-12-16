"use client";

import { useTx } from "@/i18n/phrases";
import type { MobileTab } from "@/features/workspace/workspace-types";
import type { StudentProblemDetail } from "@/types/problems";

interface ProblemStatementPaneProps {
  problem: StudentProblemDetail;
  isDebugging: boolean;
  debuggingPrompt?: string | null;
  mobileTab: MobileTab;
  predictionText: string;
  explanationText: string;
  onChangePrediction: (next: string) => void;
  onChangeExplanation: (next: string) => void;
}

export function ProblemStatementPane({
  problem,
  isDebugging,
  debuggingPrompt,
  mobileTab,
  predictionText,
  explanationText,
  onChangePrediction,
  onChangeExplanation,
}: ProblemStatementPaneProps) {
  const tx = useTx();
  return (
    <section
      aria-label={tx("Problem specification")}
      className={`min-w-0 space-y-5 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5 lg:col-span-5 ${
        mobileTab === "problem" ? "block" : "hidden lg:block"
      }`}
    >
      <div className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-500">{tx("Problem Statement")}</h2>
        <div className="whitespace-pre-line text-sm leading-relaxed text-slate-800">
          {problem.statement_md}
        </div>
      </div>

      {problem.learning_objectives.length > 0 ? (
        <div className="space-y-2 border-t border-slate-100 pt-4">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">{tx("Learning Objectives")}</h3>
          <ul className="list-disc space-y-1 pl-5 text-sm text-slate-700">
            {problem.learning_objectives.map((obj) => (
              <li key={obj}>{obj}</li>
            ))}
          </ul>
        </div>
      ) : null}

      {problem.examples.length > 0 ? (
        <div className="space-y-3 border-t border-slate-100 pt-4">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">{tx("Examples")}</h3>
          {problem.examples.map((ex, idx) => (
            <div
              key={idx}
              className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs"
            >
              <div className="grid gap-2 sm:grid-cols-2">
                <div>
                  <p className="font-semibold text-slate-600">{tx("Input")}</p>
                  <pre className="mt-1 overflow-x-auto rounded bg-white p-2 font-mono text-slate-900">
                    {ex.input}
                  </pre>
                </div>
                <div>
                  <p className="font-semibold text-slate-600">{tx("Output")}</p>
                  <pre className="mt-1 overflow-x-auto rounded bg-white p-2 font-mono text-slate-900">
                    {ex.output}
                  </pre>
                </div>
              </div>
              {ex.explanation ? (
                <p className="mt-2 text-slate-600">{ex.explanation}</p>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}

      <div className="border-t border-slate-100 pt-4">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">{tx("Test Suite Coverage")}</h3>
        <p className="mt-1 text-xs text-slate-600">
          <strong>{problem.public_test_cases.length}</strong>{" "}{tx("public tests run on")}{" "}<em>{tx("Run Code")}</em>;{" "}
          <strong>
            {problem.public_test_cases.length + problem.hidden_test_count}
          </strong>{" "}{tx("total tests (")}{problem.hidden_test_count}{" "}{tx("hidden) run on")}{" "}
          <em>{tx("Submit Code")}</em>.
        </p>
      </div>

      {isDebugging ? (
        <div className="space-y-4 rounded-xl border border-indigo-200 bg-indigo-50/40 p-4">
          <div>
            <label
              htmlFor="workspace-output-prediction"
              className="block text-sm font-semibold text-indigo-950"
            >{tx("Step 2 — Predict Output Before Running")}</label>
            {debuggingPrompt ? (
              <p className="mt-1 text-xs text-indigo-900">{debuggingPrompt}</p>
            ) : null}
            <textarea
              id="workspace-output-prediction"
              name="predictionText"
              rows={2}
              value={predictionText}
              onChange={(e) => onChangePrediction(e.target.value)}
              placeholder={tx("Write what you expect the buggy code to output and why...")}
              className="mt-2 w-full rounded-lg border border-indigo-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-indigo-600 focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="workspace-bug-explanation"
              className="block text-sm font-semibold text-indigo-950"
            >{tx("Step 5 — Explain the Root Cause")}</label>
            <textarea
              id="workspace-bug-explanation"
              name="explanationText"
              rows={3}
              value={explanationText}
              onChange={(e) => onChangeExplanation(e.target.value)}
              placeholder={tx("After running and investigating the mismatch, explain why the bug happened and how your fix resolves it...")}
              className="mt-2 w-full rounded-lg border border-indigo-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-indigo-600 focus:outline-none"
            />
          </div>

          <p className="text-[11px] text-slate-600">{tx("Your prediction, explanation, and test results are saved as structured learning evidence for Phase 4 AI guidance.")}</p>
        </div>
      ) : null}
    </section>
  );
}
