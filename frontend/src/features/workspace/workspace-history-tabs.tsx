"use client";

import { CheckCircle2, History } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { VerdictBadge } from "@/components/ui/verdict-badge";
import type { CodeDiffPreview } from "@/features/workspace/workspace-types";
import { formatUtcDateTime } from "@/lib/format-date";
import type {
  RevisionResponse,
  SubmissionSummaryItem,
} from "@/types/problems";

interface SubmissionsHistoryTabProps {
  submissions: SubmissionSummaryItem[];
  loadingSubId: string | null;
  onInspectSubmission: (submissionId: string) => void;
  onCompareStarter: () => void;
}

export function SubmissionsHistoryTab({
  submissions,
  loadingSubId,
  onInspectSubmission,
  onCompareStarter,
}: SubmissionsHistoryTabProps) {
  if (submissions.length === 0) {
    return (
      <p className="py-6 text-center text-sm text-slate-500">
        No submissions yet for this problem.
      </p>
    );
  }

  return (
    <div className="space-y-4">
      <div
        data-testid="error-evolution-strip"
        className="rounded-xl border border-slate-200 bg-[#f7f8fa] p-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-semibold text-slate-800">
            Attempt Evolution ({submissions.length} run
            {submissions.length === 1 ? "" : "s"})
          </p>
          <button
            type="button"
            onClick={onCompareStarter}
            className="text-xs font-semibold text-teal-700 hover:underline"
          >
            Compare current code vs starter →
          </button>
        </div>
        <ol className="mt-2 flex flex-wrap items-center gap-2">
          {[...submissions].reverse().map((sub, idx) => (
            <li key={sub.id} className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => onInspectSubmission(sub.id)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] hover:border-teal-400"
              >
                <span className="font-semibold text-slate-500 tabular-nums">
                  #{idx + 1}
                </span>
                <VerdictBadge verdict={sub.verdict} />
                <span className="text-slate-600 tabular-nums">
                  {sub.passed_tests}/{sub.total_tests}
                </span>
              </button>
              {idx < submissions.length - 1 ? (
                <span aria-hidden="true" className="text-xs text-slate-400">
                  →
                </span>
              ) : null}
            </li>
          ))}
        </ol>
      </div>

      <ul className="divide-y divide-slate-100">
        {submissions.map((sub) => (
          <li
            key={sub.id}
            className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
          >
            <div className="flex flex-wrap items-center gap-2">
              <VerdictBadge verdict={sub.verdict} />
              <span className="font-medium text-slate-800">
                {sub.passed_tests}/{sub.total_tests} passed
              </span>
              <Badge variant="neutral">
                <span className="uppercase">{sub.submission_kind}</span>
              </Badge>
              <span className="text-slate-400">
                {formatUtcDateTime(sub.created_at)}
              </span>
            </div>
            <button
              type="button"
              disabled={loadingSubId === sub.id}
              onClick={() => onInspectSubmission(sub.id)}
              className="font-medium text-indigo-700 hover:underline disabled:opacity-50"
            >
              {loadingSubId === sub.id ? "Loading..." : "Inspect results"}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

interface RevisionsHistoryTabProps {
  revisions: RevisionResponse[];
  codeDiffPreview: CodeDiffPreview | null;
  onSelectCompareRevision: (id: string | null) => void;
  onRestoreRevision: (rev: RevisionResponse) => void;
}

export function RevisionsHistoryTab({
  revisions,
  codeDiffPreview,
  onSelectCompareRevision,
  onRestoreRevision,
}: RevisionsHistoryTabProps) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-[#f7f8fa] px-3 py-2 text-xs">
        <span className="font-medium text-slate-700">
          Code Attempt Comparison (line-by-line diff vs current editor)
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onSelectCompareRevision("__starter__")}
            className="rounded-md border border-teal-200 bg-white px-2.5 py-1 font-semibold text-teal-800 hover:bg-teal-50"
          >
            Diff vs Starter Code
          </button>
          {codeDiffPreview ? (
            <button
              type="button"
              onClick={() => onSelectCompareRevision(null)}
              className="rounded-md border border-slate-200 bg-white px-2 py-1 font-medium text-slate-600 hover:bg-slate-100"
            >
              Close diff
            </button>
          ) : null}
        </div>
      </div>

      {codeDiffPreview ? (
        <div
          data-testid="code-attempt-diff-viewer"
          aria-live="polite"
          className="space-y-2 rounded-xl border border-slate-200 bg-white p-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-slate-900">
              Comparing {codeDiffPreview.label} → Current Editor
            </span>
            <span className="font-mono text-[11px] tabular-nums">
              <span className="text-emerald-700">
                +{codeDiffPreview.diff.addedCount} added
              </span>{" "}
              ·{" "}
              <span className="text-rose-700">
                -{codeDiffPreview.diff.removedCount} removed
              </span>{" "}
              ·{" "}
              <span className="text-slate-500">
                {codeDiffPreview.diff.unchangedCount} unchanged
              </span>
            </span>
          </div>
          <pre className="max-h-64 overflow-auto rounded-lg border border-slate-200 bg-slate-950 p-3 font-mono text-[11px] leading-relaxed">
            {codeDiffPreview.diff.lines.map((ln, idx) => (
              <div
                key={`${idx}-${ln.kind}`}
                className={
                  ln.kind === "added"
                    ? "bg-emerald-950/70 text-emerald-200"
                    : ln.kind === "removed"
                      ? "bg-rose-950/70 text-rose-200"
                      : "text-slate-300"
                }
              >
                <span className="mr-2 inline-block w-3 select-none opacity-70">
                  {ln.kind === "added"
                    ? "+"
                    : ln.kind === "removed"
                      ? "-"
                      : " "}
                </span>
                {ln.text}
              </div>
            ))}
          </pre>
        </div>
      ) : null}

      {revisions.length === 0 ? (
        <p className="py-4 text-center text-sm text-slate-500">
          Autosave and manual revisions will appear here as you edit.
        </p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {revisions.map((rev) => (
            <li
              key={rev.id}
              className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
            >
              <div className="flex items-center gap-2">
                <History
                  className="h-3.5 w-3.5 text-slate-400"
                  aria-hidden="true"
                />
                <Badge variant="neutral">
                  <span className="capitalize">{rev.revision_type}</span>
                </Badge>
                <span className="font-mono text-slate-600">
                  {rev.language_slug}
                </span>
                <span className="text-slate-400 tabular-nums">
                  {formatUtcDateTime(rev.created_at)}
                </span>
              </div>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => onSelectCompareRevision(rev.id)}
                  className="font-medium text-teal-700 hover:underline"
                >
                  Compare diff
                </button>
                <button
                  type="button"
                  onClick={() => onRestoreRevision(rev)}
                  className="inline-flex items-center gap-1 font-medium text-indigo-700 hover:underline"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Restore snapshot</span>
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
