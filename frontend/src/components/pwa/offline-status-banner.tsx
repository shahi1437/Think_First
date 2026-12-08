"use client";

import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  CloudOff,
  RefreshCw,
  Wifi,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePwa } from "@/components/pwa/pwa-provider";

export function OfflineStatusBanner() {
  const {
    isOnline,
    pendingSyncCount,
    failedSyncCount,
    downloadedLessonCount,
    isSyncing,
    lastSyncNotice,
    clearSyncNotice,
    syncNow,
  } = usePwa();

  const shouldShowBar =
    !isOnline ||
    pendingSyncCount > 0 ||
    failedSyncCount > 0 ||
    Boolean(lastSyncNotice);

  if (!shouldShowBar) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className={`border-b px-4 py-2 text-xs sm:px-6 lg:px-8 ${
        !isOnline
          ? "border-amber-200 bg-amber-50 text-amber-950 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-100"
          : failedSyncCount > 0
            ? "border-rose-200 bg-rose-50 text-rose-950 dark:border-rose-800/60 dark:bg-rose-950/40 dark:text-rose-100"
            : "border-indigo-200 bg-indigo-50 text-indigo-950 dark:border-indigo-800/60 dark:bg-indigo-950/40 dark:text-indigo-100"
      }`}
    >
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {!isOnline ? (
            <>
              <CloudOff className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="font-semibold">Offline mode:</span>
              <span>
                Code execution, AI Mentor, and live grading require an internet
                connection.
              </span>
            </>
          ) : failedSyncCount > 0 ? (
            <>
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="font-semibold">
                {failedSyncCount} offline{" "}
                {failedSyncCount === 1 ? "activity" : "activities"} failed to
                sync.
              </span>
            </>
          ) : pendingSyncCount > 0 ? (
            <>
              <Wifi className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="font-semibold">
                {pendingSyncCount} pending offline{" "}
                {pendingSyncCount === 1 ? "update" : "updates"} queued for sync.
              </span>
            </>
          ) : (
            <>
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="font-medium">{lastSyncNotice}</span>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!isOnline && downloadedLessonCount > 0 ? (
            <Link
              href="/offline"
              className="inline-flex min-h-[30px] items-center gap-1 rounded-md border border-current/25 bg-white/70 px-2.5 py-1 font-semibold transition-colors hover:bg-white dark:bg-slate-900/60 dark:hover:bg-slate-900"
            >
              <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
              Open {downloadedLessonCount} downloaded{" "}
              {downloadedLessonCount === 1 ? "lesson" : "lessons"}
            </Link>
          ) : null}

          {isOnline && (pendingSyncCount > 0 || failedSyncCount > 0) ? (
            <button
              type="button"
              disabled={isSyncing}
              onClick={() => {
                void syncNow(failedSyncCount > 0);
              }}
              className="inline-flex min-h-[30px] items-center gap-1 rounded-md bg-indigo-600 px-2.5 py-1 font-semibold text-white transition-colors hover:bg-indigo-500 disabled:opacity-60"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isSyncing ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
              {isSyncing
                ? "Syncing..."
                : failedSyncCount > 0
                  ? "Retry Sync"
                  : "Sync Now"}
            </button>
          ) : null}

          {lastSyncNotice &&
          isOnline &&
          pendingSyncCount === 0 &&
          failedSyncCount === 0 ? (
            <button
              type="button"
              onClick={clearSyncNotice}
              aria-label="Dismiss sync notification"
              className="inline-flex h-7 w-7 items-center justify-center rounded-md hover:bg-black/5 dark:hover:bg-white/10"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
