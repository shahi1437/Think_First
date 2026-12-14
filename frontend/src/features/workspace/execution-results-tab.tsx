"use client";

import { Loader2, Lock, Play, RefreshCw, WifiOff, XCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { VerdictBadge } from "@/components/ui/verdict-badge";
import type { ExecutionLifecycleState } from "@/features/workspace/workspace-types";
import type { TransferChallengeSummary } from "@/types/mentor";
import type {
  CustomRunResponse,
  ExecutionAvailability,
  SubmissionResponse,
} from "@/types/problems";

interface ExecutionResultsTabProps {
  runningKind: "run" | "submit" | null;
  executionPhase: ExecutionLifecycleState;
  isCloudExecutionActive: boolean;
  activeSubmission: SubmissionResponse | null;
  cancellingExecution: boolean;
  executionStatus: ExecutionAvailability | null;
  refreshingRunnerStatus: boolean;
  errorMessage: string | null;
  transferChallenge: TransferChallengeSummary | null;
  onCancelExecution: () => void;
  onRefreshRunnerStatus: () => void;
  onInspectSubmission: (submissionId: string) => void;
  onOpenMentor: () => void;
  onOpenTransfer: () => void;
}

export function ExecutionResultsTab({
  runningKind,
  executionPhase,
  isCloudExecutionActive,
  activeSubmission,
  cancellingExecution,
  executionStatus,
  refreshingRunnerStatus,
  errorMessage,
  transferChallenge,
  onCancelExecution,
  onRefreshRunnerStatus,
  onInspectSubmission,
  onOpenMentor,
  onOpenTransfer,
}: ExecutionResultsTabProps) {
  if (runningKind) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-indigo-200 bg-indigo-50/60 p-5 text-sm text-slate-800"
      >
        <div className="flex items-center gap-3">
          <Loader2 className="h-5 w-5 shrink-0 animate-spin text-indigo-600" />
          <div>
            <div className="flex items-center gap-2">
              <Badge
                variant={executionPhase === "running" ? "indigo" : "amber"}
              >
                {executionPhase === "running" ? "Running" : "Queued"}
              </Badge>
              <span className="font-semibold text-slate-900">
                {executionPhase === "running"
                  ? isCloudExecutionActive
                    ? "Running in OnlineCompiler Cloud sandbox"
                    : "Running in isolated Judge0 sandbox"
                  : isCloudExecutionActive
                    ? "Queued for OnlineCompiler Cloud"
                    : "Queued for local Judge0 runner"}
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-600">
              {executionPhase === "running"
                ? `Executing ${runningKind === "run" ? "public tests" : "public + hidden tests"} safely in ${isCloudExecutionActive ? "OnlineCompiler Cloud" : "Judge0"}...`
                : isCloudExecutionActive
                  ? "Waiting for the cloud execution consumer to run your code..."
                  : "Waiting for the authenticated local Judge0 runner to claim this job..."}
            </p>
          </div>
        </div>
        {activeSubmission?.status === "queued" ? (
          <button
            type="button"
            disabled={cancellingExecution}
            onClick={onCancelExecution}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{cancellingExecution ? "Cancelling..." : "Cancel"}</span>
          </button>
        ) : null}
      </div>
    );
  }

  if (executionPhase === "unavailable" && !activeSubmission) {
    return (
      <div
        role="status"
        className="rounded-lg border border-amber-200 bg-amber-50/70 p-5 text-sm text-amber-950"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <WifiOff className="h-4 w-4 text-amber-700" aria-hidden="true" />
            <Badge variant="amber">Execution Unavailable</Badge>
          </div>
          <button
            type="button"
            disabled={refreshingRunnerStatus}
            onClick={onRefreshRunnerStatus}
            className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100/60"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${refreshingRunnerStatus ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            <span>Recheck Runner</span>
          </button>
        </div>
        <p className="mt-2 text-xs text-amber-900">
          {!executionStatus?.available && executionStatus?.message ? (
            <>
              {executionStatus.message} Your code draft can still be saved as a
              revision.
            </>
          ) : errorMessage ? (
            <>
              {errorMessage} Your code draft can still be saved as a revision.
            </>
          ) : (
            <>
              Code execution is currently unavailable. Retry shortly or start{" "}
              <strong>ThinkFirst Code Runner</strong> on the host PC and click{" "}
              <strong>Run Code</strong> again. Your code draft can still be
              saved as a revision.
            </>
          )}
        </p>
      </div>
    );
  }

  if (!activeSubmission) {
    return (
      <div className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-sm text-slate-600">
        Click <strong>Run Code</strong> to execute public tests or{" "}
        <strong>Submit Code</strong> to evaluate against all public and hidden
        tests.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3.5">
        <div className="flex flex-wrap items-center gap-3">
          <Badge
            variant={
              activeSubmission.status === "completed"
                ? "emerald"
                : activeSubmission.status === "queued"
                  ? "amber"
                  : activeSubmission.status === "running"
                    ? "indigo"
                    : "rose"
            }
          >
            {activeSubmission.status === "completed"
              ? "Completed"
              : activeSubmission.status === "queued"
                ? "Queued"
                : activeSubmission.status === "running"
                  ? "Running"
                  : executionPhase === "timed_out"
                    ? "Timed Out"
                    : executionPhase === "unavailable"
                      ? "Execution Unavailable"
                      : "Execution Failed"}
          </Badge>
          <VerdictBadge verdict={activeSubmission.verdict} />
          <span className="text-sm font-semibold text-slate-900">
            {activeSubmission.passed_tests} / {activeSubmission.total_tests}{" "}
            tests passed
          </span>
          <Badge variant="neutral">
            <span className="uppercase">{activeSubmission.submission_kind}</span>
          </Badge>
          {activeSubmission.execution_provider ? (
            <Badge
              variant={
                activeSubmission.execution_provider === "onlinecompiler"
                  ? "emerald"
                  : activeSubmission.execution_provider === "piston"
                    ? "indigo"
                    : "neutral"
              }
            >
              {activeSubmission.execution_provider === "onlinecompiler"
                ? "OnlineCompiler Cloud"
                : activeSubmission.execution_provider === "piston"
                  ? "Piston Fallback"
                  : "Judge0 CE"}
            </Badge>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
          <span>
            {activeSubmission.runtime_ms != null
              ? `${activeSubmission.runtime_ms} ms`
              : "—"}
            {" · "}
            {activeSubmission.memory_kb != null
              ? `${activeSubmission.memory_kb} KB`
              : "—"}
          </span>
          {activeSubmission.status === "queued" ||
          activeSubmission.status === "running" ? (
            <button
              type="button"
              onClick={() => onInspectSubmission(activeSubmission.id)}
              className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw className="h-3 w-3" aria-hidden="true" />
              <span>Recheck Status</span>
            </button>
          ) : null}
          {activeSubmission.status === "completed" &&
          activeSubmission.verdict !== "accepted" ? (
            <button
              type="button"
              onClick={onOpenMentor}
              className="rounded-md bg-indigo-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-indigo-500"
            >
              Ask Socratic AI Mentor →
            </button>
          ) : activeSubmission.status === "completed" &&
            transferChallenge?.unlocked ? (
            <button
              type="button"
              onClick={onOpenTransfer}
              className="rounded-md bg-teal-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-teal-800"
            >
              Open Transfer Check →
            </button>
          ) : null}
        </div>
      </div>

      <div className="space-y-3">
        {activeSubmission.results.map((res) => (
          <div
            key={`${res.ordinal}-${res.name}`}
            className="rounded-lg border border-slate-200 p-3 text-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-semibold text-slate-800">
                {res.is_hidden ? (
                  <Lock className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                ) : null}
                <span>{res.name}</span>
              </div>
              <VerdictBadge verdict={res.verdict} />
            </div>

            {res.is_hidden ? (
              <p className="mt-2 text-slate-500">
                Hidden test input and expected output remain private.
              </p>
            ) : (
              <div className="mt-2.5 grid gap-2 sm:grid-cols-3">
                <div>
                  <p className="font-medium text-slate-500">Input</p>
                  <pre className="mt-1 overflow-x-auto rounded bg-slate-50 p-2 font-mono text-slate-900">
                    {res.input_data ?? ""}
                  </pre>
                </div>
                <div>
                  <p className="font-medium text-slate-500">Expected</p>
                  <pre className="mt-1 overflow-x-auto rounded bg-slate-50 p-2 font-mono text-slate-900">
                    {res.expected_output ?? ""}
                  </pre>
                </div>
                <div>
                  <p className="font-medium text-slate-500">Actual Output</p>
                  <pre className="mt-1 overflow-x-auto rounded bg-slate-50 p-2 font-mono text-slate-900">
                    {res.stdout ?? "(empty)"}
                  </pre>
                </div>
              </div>
            )}

            {res.stderr ? (
              <div className="mt-2">
                <p className="font-medium text-rose-700">
                  Runtime Error (stderr)
                </p>
                <pre className="mt-1 overflow-x-auto rounded bg-rose-50 p-2 font-mono text-rose-900">
                  {res.stderr}
                </pre>
              </div>
            ) : null}

            {res.compile_output ? (
              <div className="mt-2">
                <p className="font-medium text-amber-800">Compiler Output</p>
                <pre className="mt-1 overflow-x-auto rounded bg-amber-50 p-2 font-mono text-amber-950">
                  {res.compile_output}
                </pre>
              </div>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  );
}

interface CustomInputTabProps {
  customInputText: string;
  customExpectedText: string;
  customRunning: boolean;
  codeEmpty: boolean;
  customRunResult: CustomRunResponse | null;
  onChangeCustomInput: (next: string) => void;
  onChangeCustomExpected: (next: string) => void;
  onRunCustomInput: () => void;
}

export function CustomInputTab({
  customInputText,
  customExpectedText,
  customRunning,
  codeEmpty,
  customRunResult,
  onChangeCustomInput,
  onChangeCustomExpected,
  onRunCustomInput,
}: CustomInputTabProps) {
  return (
    <div className="space-y-4">
      <div className="grid gap-3 md:grid-cols-2">
        <div>
          <label
            htmlFor="custom-stdin-input"
            className="block text-xs font-semibold text-slate-700"
          >
            Custom Input (stdin)
          </label>
          <textarea
            id="custom-stdin-input"
            name="custom_input"
            rows={4}
            value={customInputText}
            onChange={(e) => onChangeCustomInput(e.target.value)}
            placeholder="Enter custom test input..."
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-2.5 font-mono text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
          />
        </div>
        <div>
          <label
            htmlFor="custom-expected-output"
            className="block text-xs font-semibold text-slate-700"
          >
            Expected Output (optional)
          </label>
          <textarea
            id="custom-expected-output"
            name="custom_expected_output"
            rows={4}
            value={customExpectedText}
            onChange={(e) => onChangeCustomExpected(e.target.value)}
            placeholder="Optional expected stdout to compare..."
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-2.5 font-mono text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
          />
        </div>
      </div>
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-slate-500">
          Runs your current editor code against custom stdin without modifying
          problem grading submissions.
        </p>
        <button
          type="button"
          disabled={customRunning || codeEmpty}
          onClick={onRunCustomInput}
          className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-50"
        >
          {customRunning ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <Play className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          <span>{customRunning ? "Running..." : "Run Custom Input"}</span>
        </button>
      </div>
      {customRunResult ? (
        <div
          data-testid="custom-run-output"
          className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <VerdictBadge verdict={customRunResult.verdict} />
              {customRunResult.execution_provider ? (
                <Badge
                  variant={
                    customRunResult.execution_provider === "onlinecompiler"
                      ? "emerald"
                      : customRunResult.execution_provider === "piston"
                        ? "indigo"
                        : "neutral"
                  }
                >
                  {customRunResult.execution_provider === "onlinecompiler"
                    ? "OnlineCompiler Cloud"
                    : customRunResult.execution_provider === "piston"
                      ? "Piston Fallback"
                      : "Judge0 CE"}
                </Badge>
              ) : null}
              {customRunResult.matched_expected != null ? (
                <Badge
                  variant={
                    customRunResult.matched_expected ? "emerald" : "rose"
                  }
                >
                  {customRunResult.matched_expected
                    ? "Matches Expected Output"
                    : "Output Mismatch"}
                </Badge>
              ) : null}
            </div>
            <span className="font-mono text-[11px] text-slate-600">
              {customRunResult.runtime_ms != null
                ? `${customRunResult.runtime_ms} ms`
                : "—"}
              {" · "}
              {customRunResult.memory_kb != null
                ? `${customRunResult.memory_kb} KB`
                : "—"}
            </span>
          </div>
          <div className="grid gap-2 md:grid-cols-2">
            <div>
              <p className="font-semibold text-slate-700">
                Actual Output (stdout)
              </p>
              <pre className="mt-1 overflow-x-auto rounded bg-white p-2 font-mono text-slate-900">
                {customRunResult.stdout || "(empty)"}
              </pre>
            </div>
            {customRunResult.stderr || customRunResult.compile_output ? (
              <div>
                <p className="font-semibold text-rose-700">
                  Error / Compiler Output
                </p>
                <pre className="mt-1 overflow-x-auto rounded bg-rose-50 p-2 font-mono text-rose-950">
                  {customRunResult.compile_output || customRunResult.stderr}
                </pre>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
