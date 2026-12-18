"use client";

import { useTx } from "@/i18n/phrases";
import {
  ArrowLeft,
  Bug,
  CheckCircle2,
  Clock,
  Code2,
  RefreshCw,
  Wifi,
  WifiOff,
} from "lucide-react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import type {
  BottomTab,
  DebuggingStepItem,
  MobileTab,
} from "@/features/workspace/workspace-types";
import type { TransferChallengeSummary } from "@/types/mentor";
import type {
  ExecutionAvailability,
  StudentProblemDetail,
} from "@/types/problems";

interface WorkspaceHeaderProps {
  problem: StudentProblemDetail;
  isDebugging: boolean;
  executionStatus: ExecutionAvailability | null;
  refreshingRunnerStatus: boolean;
  onRefreshRunnerStatus: () => void;
  hasAcceptedSubmit: boolean;
  transferChallenge: TransferChallengeSummary | null;
  debuggingSteps: DebuggingStepItem[];
  mobileTab: MobileTab;
  onSelectMobileTab: (tab: MobileTab, syncBottomTab?: BottomTab) => void;
  onOpenTransferVerify: () => void;
}

export function WorkspaceHeader({
  problem,
  isDebugging,
  executionStatus,
  refreshingRunnerStatus,
  onRefreshRunnerStatus,
  hasAcceptedSubmit,
  transferChallenge,
  debuggingSteps,
  mobileTab,
  onSelectMobileTab,
  onOpenTransferVerify,
}: WorkspaceHeaderProps) {
  const tx = useTx();
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-5 py-3.5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center gap-3">
          <Link
            href="/student/problems"
            className="tf-btn-press inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>{tx("Problems")}</span>
          </Link>

          <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100 sm:text-xl">
            {problem.title}
          </h1>

          <Badge variant={isDebugging ? "indigo" : "teal"}>
            {isDebugging ? (
              <Bug className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Code2 className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span className="capitalize">{tx(problem.mode)}{" "}{tx("Mode")}</span>
          </Badge>
          <Badge variant="neutral">
            <span className="capitalize">{tx(problem.difficulty)}</span>
          </Badge>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-sm text-slate-600 dark:text-slate-300">
          {executionStatus ? (
            <div className="flex items-center gap-1.5">
              <Badge
                variant={executionStatus.available ? "emerald" : "rose"}
              >
                {executionStatus.available ? (
                  <Wifi className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>
                  {executionStatus.available
                    ? executionStatus.pc_independent
                      ? tx("Cloud Runner Online")
                      : tx("Runner Online")
                    : tx("Execution Unavailable")}
                </span>
              </Badge>
              {!executionStatus.available ? (
                <button
                  type="button"
                  disabled={refreshingRunnerStatus}
                  onClick={onRefreshRunnerStatus}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                  title={tx("Recheck code execution availability")}
                >
                  <RefreshCw
                    className={`h-3 w-3 ${refreshingRunnerStatus ? "animate-spin" : ""}`}
                    aria-hidden="true"
                  />
                  <span>{tx("Recheck")}</span>
                </button>
              ) : null}
            </div>
          ) : null}
          <div className="flex items-center gap-1.5">
            <Clock className="h-4 w-4" aria-hidden="true" />
            <span>{tx("Limit:")}{" "}{problem.time_limit_ms / 1000}s ·{" "}
              {Math.round(problem.memory_limit_kb / 1024)} MB
            </span>
          </div>
        </div>
      </div>

      {hasAcceptedSubmit ? (
        <div
          role="status"
          className="tf-celebrate-pop flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/80 px-5 py-3.5 text-sm text-emerald-950 dark:border-emerald-800/70 dark:bg-emerald-950/50 dark:text-emerald-100"
        >
          <div className="flex items-center gap-2.5">
            <CheckCircle2
              className="h-5 w-5 shrink-0 text-emerald-700 dark:text-emerald-400"
              aria-hidden="true"
            />
            <div>
              <p className="font-bold">{tx("Accepted! Your solution works.")}</p>
              <p className="text-emerald-900 dark:text-emerald-200">
                {transferChallenge?.unlocked &&
                transferChallenge.latest_attempt?.outcome !==
                  "verified_independent"
                  ? tx("Your Solo Challenge is now unlocked — solve it with zero hints to show you can do it alone.")
                  : tx("Your progress and Skill Map have been updated. Ready for your next learning step?")}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {transferChallenge?.unlocked &&
            transferChallenge.latest_attempt?.outcome !==
              "verified_independent" ? (
              <button
                type="button"
                onClick={onOpenTransferVerify}
                className="tf-btn-press inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-600"
              >
                <span>{tx("Open Solo Challenge →")}</span>
              </button>
            ) : null}
            <Link
              href="/student"
              className="tf-btn-press inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-500"
            >
              <span>{tx("Continue Learning →")}</span>
            </Link>
          </div>
        </div>
      ) : null}

      {isDebugging ? (
        <nav
          aria-label={tx("Debugging workflow steps")}
          className="flex flex-wrap items-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50/60 px-4 py-2.5 dark:border-indigo-800/70 dark:bg-indigo-950/40"
        >
          {debuggingSteps.map((step, idx) => (
            <div key={step.label} className="flex items-center gap-1.5 text-xs">
              <span
                className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-semibold ${
                  step.done
                    ? "bg-indigo-600 text-white"
                    : "border border-indigo-300 bg-white text-indigo-700 dark:border-indigo-700 dark:bg-slate-900 dark:text-indigo-300"
                }`}
              >
                {idx + 1}
              </span>
              <span
                className={
                  step.done
                    ? "font-semibold text-indigo-950 dark:text-indigo-100"
                    : "text-indigo-800/80 dark:text-indigo-300/90"
                }
              >
                {tx(step.label)}
              </span>
              {idx < debuggingSteps.length - 1 ? (
                <span className="mx-1 text-indigo-300 dark:text-indigo-600" aria-hidden="true">
                  →
                </span>
              ) : null}
            </div>
          ))}
        </nav>
      ) : null}

      <div
        role="tablist"
        aria-label={tx("Workspace panels")}
        className="grid grid-cols-5 gap-1 rounded-xl border border-slate-200 bg-white p-1 dark:border-slate-800 dark:bg-slate-900 lg:hidden"
      >
        {(
          [
            ["problem", "Problem"],
            ["editor", "Editor"],
            ["results", "Results"],
            ["mentor", "AI Helper"],
            ["verify", "Solo"],
          ] as const
        ).map(([tabKey, label]) => (
          <button
            key={tabKey}
            type="button"
            role="tab"
            aria-selected={mobileTab === tabKey}
            onClick={() => {
              const sync =
                tabKey === "results" || tabKey === "mentor" || tabKey === "verify"
                  ? tabKey
                  : undefined;
              onSelectMobileTab(tabKey, sync);
            }}
            className={`truncate rounded-lg px-1.5 py-2 text-[11px] font-semibold transition sm:text-xs ${
              mobileTab === tabKey
                ? "bg-indigo-600 text-white"
                : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
            }`}
          >
            {tx(label)}
          </button>
        ))}
      </div>
    </>
  );
}
