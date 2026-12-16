"use client";

import { useEffect, useState } from "react";
import { adminControlClass } from "@/features/admin/admin-console";
import {
  closeStudyGroup,
  fetchSocialReports,
  resolveSocialReport,
} from "@/lib/api/social";
import { formatUtcDateTime } from "@/lib/format-date";
import type { SocialReportView } from "@/types/social";

const FILTERS = [
  { status: "open", label: "Waiting" },
  { status: "reviewed", label: "Handled" },
  { status: "dismissed", label: "Dismissed" },
] as const;

type Feed = SocialReportView[] | "loading" | "error";

export function SafetyReports({ accessToken }: { accessToken: string }) {
  const [status, setStatus] = useState<SocialReportView["status"]>("open");
  const [feed, setFeed] = useState<Feed>("loading");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let current = true;
    fetchSocialReports(accessToken, status).then(
      (reports) => current && setFeed(reports),
      () => current && setFeed("error"),
    );
    return () => {
      current = false;
    };
  }, [accessToken, status]);

  async function finish(
    report: SocialReportView,
    result: "reviewed" | "dismissed",
    closeGroup = false,
  ) {
    setBusyId(report.id);
    setFailed(false);
    try {
      if (closeGroup && report.group_id) {
        await closeStudyGroup(accessToken, report.group_id, report.reason);
      }
      await resolveSocialReport(accessToken, report.id, result);
      setFeed((now) =>
        Array.isArray(now) ? now.filter((item) => item.id !== report.id) : now,
      );
    } catch {
      setFailed(true);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-2xl font-bold tracking-tight text-slate-950 sm:text-3xl dark:text-slate-50">
          Reports
        </h1>
        <p className="mt-2 max-w-[68ch] text-sm text-slate-600 dark:text-slate-300">
          Names and groups that learners reported. Nothing changes until you
          decide.
        </p>
      </header>

      <div role="group" aria-label="Show reports" className="flex flex-wrap gap-2">
        {FILTERS.map((filter) => (
          <button
            key={filter.status}
            type="button"
            aria-pressed={status === filter.status}
            disabled={busyId !== null}
            onClick={() => {
              if (status === filter.status) return;
              setFeed("loading");
              setStatus(filter.status);
            }}
            className={`${adminControlClass} aria-pressed:border-indigo-600 aria-pressed:text-indigo-700 dark:aria-pressed:border-indigo-400 dark:aria-pressed:text-indigo-300`}
          >
            {filter.label}
          </button>
        ))}
      </div>

      {failed && (
        <p role="alert" className="text-sm text-rose-700 dark:text-rose-300">
          The change was not saved. Please try again.
        </p>
      )}
      {feed === "loading" && <p role="status">Loading reports…</p>}
      {feed === "error" && (
        <p role="alert" className="text-sm text-rose-700 dark:text-rose-300">
          Reports could not be loaded. Refresh the page to try again.
        </p>
      )}
      {Array.isArray(feed) && feed.length === 0 && (
        <p className="text-sm text-slate-600 dark:text-slate-300">
          No reports here.
        </p>
      )}
      {Array.isArray(feed) && feed.length > 0 && (
        <ul className="space-y-3">
          {feed.map((report) => (
            <li
              key={report.id}
              className="space-y-2 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
            >
              <h2 className="font-semibold wrap-anywhere text-slate-950 dark:text-slate-50">
                {report.group_name
                  ? `Group: ${report.group_name}`
                  : report.target_user_name
                    ? `Person: ${report.target_user_name}`
                    : "No longer exists"}
              </h2>
              <p className="text-sm wrap-anywhere text-slate-700 dark:text-slate-200">
                {report.reason}
              </p>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                Reported by {report.reporter_name},{" "}
                {formatUtcDateTime(report.created_at)}
              </p>
              {report.status === "open" && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {report.group_id && (
                    <button
                      type="button"
                      disabled={busyId !== null}
                      onClick={() => void finish(report, "reviewed", true)}
                      className={adminControlClass}
                    >
                      Close this group
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busyId !== null}
                    onClick={() => void finish(report, "reviewed")}
                    className={adminControlClass}
                  >
                    Mark as handled
                  </button>
                  <button
                    type="button"
                    disabled={busyId !== null}
                    onClick={() => void finish(report, "dismissed")}
                    className={adminControlClass}
                  >
                    Dismiss
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
