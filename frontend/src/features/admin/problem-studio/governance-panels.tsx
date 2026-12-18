"use client";

import { useTx } from "@/i18n/staff-phrases";
import {
  Archive,
  Clock,
  FlaskConical,
  GitCompare,
  Loader2,
  Rocket,
  Send,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { statusVariant } from "@/features/admin/problem-studio/types";
import { formatUtcDateTime } from "@/lib/format-date";
import type {
  AdminProblemDetail,
  AdminProblemVersionsResponse,
  AdminValidationReport,
} from "@/types/problems";

interface GovernanceActionBarProps {
  selectedId: string | null;
  selectedDetail: AdminProblemDetail | null;
  busyAction: string | null;
  showRejectBox: boolean;
  rejectNotes: string;
  showVersions: boolean;
  versionsData: AdminProblemVersionsResponse | null;
  validationReport: AdminValidationReport | null;
  onSaveDraft: () => void;
  onValidate: () => void;
  onSubmitForReview: () => void;
  onApprove: () => void;
  onToggleRejectBox: () => void;
  onChangeRejectNotes: (value: string) => void;
  onCancelReject: () => void;
  onConfirmReject: () => void;
  onPublish: () => void;
  onToggleVersions: () => void;
  onCloseVersions: () => void;
  onArchive: () => void;
}

export function GovernanceActionBar({
  selectedId,
  selectedDetail,
  busyAction,
  showRejectBox,
  rejectNotes,
  showVersions,
  versionsData,
  validationReport,
  onSaveDraft,
  onValidate,
  onSubmitForReview,
  onApprove,
  onToggleRejectBox,
  onChangeRejectNotes,
  onCancelReject,
  onConfirmReject,
  onPublish,
  onToggleVersions,
  onCloseVersions,
  onArchive,
}: GovernanceActionBarProps) {
  const tx = useTx();
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-base font-semibold text-slate-900">
            {selectedDetail
              ? `Editing v${selectedDetail.version_number}`
              : tx("Create New Problem Draft")}
          </h2>
          {selectedDetail ? (
            <>
              <Badge variant={statusVariant[selectedDetail.status]}>
                <span className="capitalize">{selectedDetail.status}</span>
              </Badge>
              {selectedDetail.assigned_courses_count > 0 ? (
                <Badge variant="indigo">
                  {selectedDetail.assigned_courses_count}{" "}{tx("course(s) pinned")}</Badge>
              ) : null}
            </>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={onSaveDraft}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
          >
            {busyAction === "save" ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : null}
            <span>{tx("Save Draft")}</span>
          </button>

          <button
            type="button"
            disabled={!selectedId || busyAction !== null}
            onClick={onValidate}
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
          >
            {busyAction === "validate" ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <FlaskConical className="h-3.5 w-3.5" />
            )}
            <span>{tx("Validate via Judge0")}</span>
          </button>

          <button
            type="button"
            disabled={
              !selectedDetail ||
              selectedDetail.status !== "validated" ||
              busyAction !== null
            }
            onClick={onSubmitForReview}
            className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" />
            <span>{tx("Submit Review")}</span>
          </button>

          <button
            type="button"
            disabled={
              !selectedDetail ||
              !["validated", "in_review"].includes(selectedDetail.status) ||
              busyAction !== null
            }
            onClick={onApprove}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>{tx("Approve")}</span>
          </button>

          <button
            type="button"
            disabled={
              !selectedDetail ||
              !["validated", "in_review", "approved"].includes(
                selectedDetail.status,
              ) ||
              busyAction !== null
            }
            onClick={onToggleRejectBox}
            className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-800 hover:bg-rose-100 disabled:opacity-50"
          >
            <XCircle className="h-3.5 w-3.5" />
            <span>{tx("Reject")}</span>
          </button>

          <button
            type="button"
            disabled={
              !selectedDetail ||
              !["validated", "approved"].includes(selectedDetail.status) ||
              busyAction !== null
            }
            onClick={onPublish}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
          >
            <Rocket className="h-3.5 w-3.5" />
            <span>{tx("Publish")}</span>
          </button>

          {selectedId ? (
            <>
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={onToggleVersions}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <GitCompare className="h-3.5 w-3.5" />
                <span>{tx("Versions")}</span>
              </button>
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={onArchive}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                <Archive className="h-3.5 w-3.5" />
                <span>{tx("Archive")}</span>
              </button>
            </>
          ) : null}
        </div>
      </div>

      {showRejectBox ? (
        <div className="space-y-2 rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs">
          <label
            htmlFor="problem-reject-notes"
            className="block font-semibold text-rose-900"
          >{tx("Reviewer Rejection Feedback (returns version to draft)")}</label>
          <textarea
            id="problem-reject-notes"
            name="rejectNotes"
            rows={2}
            value={rejectNotes}
            onChange={(e) => onChangeRejectNotes(e.target.value)}
            placeholder={tx("Explain what needs correction (min 5 chars)...")}
            className="w-full rounded-lg border border-rose-300 bg-white p-2 text-xs"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={onCancelReject}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1 font-semibold"
            >{tx("Cancel")}</button>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={onConfirmReject}
              className="rounded-lg bg-rose-600 px-3 py-1 font-semibold text-white"
            >{tx("Confirm Rejection")}</button>
          </div>
        </div>
      ) : null}

      {showVersions && versionsData ? (
        <div className="space-y-2 rounded-xl border border-indigo-200 bg-indigo-50/40 p-4 text-xs">
          <div className="flex items-center justify-between">
            <p className="font-bold text-indigo-950">{tx("Version History —")}{" "}{versionsData.slug} (
              {versionsData.versions.length}{" "}{tx("versions)")}</p>
            <button
              type="button"
              onClick={onCloseVersions}
              className="font-semibold text-indigo-700 hover:underline"
            >{tx("Close")}</button>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            {versionsData.versions.map((v) => (
              <div
                key={v.version_id}
                className="rounded-lg border border-indigo-200 bg-white p-3"
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono font-bold text-slate-900">
                    v{v.version_number}
                  </span>
                  <Badge variant={statusVariant[v.status]}>
                    {v.is_current_published ? tx("LIVE PUBLISHED") : v.status}
                  </Badge>
                </div>
                <p className="mt-1 font-semibold text-slate-900">{v.title}</p>
                <p className="mt-0.5 text-[11px] text-slate-600">
                  {v.difficulty} · {v.test_case_count}{" "}{tx("tests (")}{v.hidden_test_count}{" "}{tx("hidden) ·")}{" "}{v.time_limit_ms}ms
                </p>
                {v.reviews.length > 0 ? (
                  <p className="mt-1 text-[11px] text-slate-500">{tx("Latest review:")}{" "}{v.reviews[0].action} — {v.reviews[0].notes}
                  </p>
                ) : null}
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {validationReport ? (
        <div
          className={`rounded-xl border p-4 text-xs ${
            validationReport.passed
              ? "border-emerald-200 bg-emerald-50 text-emerald-950"
              : "border-rose-200 bg-rose-50 text-rose-950"
          }`}
        >
          <p className="font-semibold">{tx("Judge0 Validation Report:")}{" "}
            {validationReport.passed ? "PASSED" : "FAILED"}
          </p>
          {validationReport.quality_warnings.map((w) => (
            <p key={w} className="mt-1 text-amber-800">{tx("⚠ Quality Warning:")}{" "}{w}
            </p>
          ))}
          {validationReport.variant_results.map((vr) => (
            <div key={vr.language_slug} className="mt-2 space-y-1">
              <p>
                <strong className="uppercase">{vr.language_slug}</strong>{" "}{tx("· Syntax Check:")}{" "}{vr.syntax_ok ? "OK" : tx("Failed")}{" "}{tx("· Reference passed")}{" "}{vr.reference_passed}/{vr.total_tests}{" "}{tx("tests")}{vr.max_runtime_ms ? ` · Max ${vr.max_runtime_ms}ms` : ""}
                {vr.buggy_starter_tested
                  ? ` · Buggy starter failed as expected: ${vr.buggy_starter_failed_as_expected ? "Yes" : "No"} (${vr.observed_buggy_failure_category ?? "none"})`
                  : ""}
              </p>
              {vr.errors.map((errLine) => (
                <p key={errLine} className="text-rose-700">
                  • {errLine}
                </p>
              ))}
            </div>
          ))}
        </div>
      ) : null}
    </>
  );
}

export function ReviewAuditTrail({
  selectedDetail,
}: {
  selectedDetail: AdminProblemDetail | null;
}) {
  const tx = useTx();
  if (!selectedDetail || selectedDetail.reviews.length === 0) {
    return null;
  }

  return (
    <div className="space-y-2 border-t border-slate-100 pt-4 text-xs">
      <h3 className="flex items-center gap-1.5 font-semibold uppercase tracking-wider text-slate-600">
        <Clock className="h-3.5 w-3.5" />
        <span>{tx("Content Review Trail (v")}{selectedDetail.version_number})</span>
      </h3>
      <div className="space-y-1.5">
        {selectedDetail.reviews.map((r) => (
          <div
            key={r.id}
            className="flex flex-wrap items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-2"
          >
            <span>
              <strong className="capitalize">{r.action}</strong>: {r.notes}
            </span>
            <span className="text-[11px] text-slate-500">
              {formatUtcDateTime(r.created_at)}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
