"use client";

import {
  CheckCircle2,
  CloudOff,
  Download,
  HardDrive,
  Loader2,
  RefreshCw,
  Trash2,
  Wifi,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { usePwa } from "@/components/pwa/pwa-provider";
import { fetchLessonDetail } from "@/lib/api-client";
import {
  extractAccountIdFromToken,
  formatBytes,
  getDownloadedLesson,
  getOfflineStorageUsage,
  isIndexedDbAvailable,
  listDownloadedLessons,
  removeDownloadedLesson,
  saveDownloadedLesson,
  subscribeOfflineStoreChanges,
  type OfflineStorageUsage,
} from "@/lib/pwa/offline-store";
import type { LessonDetailView } from "@/types/learning";

interface LessonOfflineButtonProps {
  accessToken: string;
  slug: string;
  lessonDetail?: LessonDetailView;
  compact?: boolean;
}

export function LessonOfflineButton({
  accessToken,
  slug,
  lessonDetail,
  compact = false,
}: LessonOfflineButtonProps) {
  const accountId = extractAccountIdFromToken(accessToken);
  const [downloaded, setDownloaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [supported, setSupported] = useState(true);

  const checkStatus = useCallback(async () => {
    if (!isIndexedDbAvailable()) {
      setSupported(false);
      return;
    }
    if (!accountId) return;
    try {
      const existing = await getDownloadedLesson(accountId, slug);
      setDownloaded(Boolean(existing));
    } catch {
      setSupported(false);
    }
  }, [accountId, slug]);

  useEffect(() => {
    let active = true;
    const run = async () => {
      if (!active) return;
      await checkStatus();
    };
    void Promise.resolve().then(run);
    const unsubscribe = subscribeOfflineStoreChanges(() => {
      void run();
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [checkStatus]);

  if (!supported || !accountId) {
    return null;
  }

  async function handleToggle() {
    if (!accountId) return;
    setErrorMsg(null);
    setBusy(true);
    try {
      if (downloaded) {
        await removeDownloadedLesson(accountId, slug);
        setDownloaded(false);
      } else {
        const detail =
          lessonDetail ?? (await fetchLessonDetail(accessToken, slug));
        await saveDownloadedLesson(accountId, detail);
        setDownloaded(true);
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Unable to update offline download.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="inline-flex flex-col items-start gap-1">
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          void handleToggle();
        }}
        data-testid={`lesson-offline-btn-${slug}`}
        className={`inline-flex items-center justify-center gap-1.5 rounded-xl border font-semibold transition-colors disabled:opacity-60 ${
          compact ? "min-h-[38px] px-3 py-1.5 text-xs" : "min-h-[40px] px-3.5 py-2 text-xs sm:text-sm"
        } ${
          downloaded
            ? "border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800/70 dark:bg-emerald-950/40 dark:text-emerald-200"
            : "border-slate-200 bg-white text-slate-700 hover:border-indigo-300 hover:bg-indigo-50/60 hover:text-indigo-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
        }`}
      >
        {busy ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
        ) : downloaded ? (
          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
        ) : (
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
        )}
        <span>
          {busy
            ? downloaded
              ? "Removing..."
              : "Downloading..."
            : downloaded
              ? "Saved Offline · Remove"
              : "Download for Offline"}
        </span>
      </button>
      {errorMsg ? (
        <p role="alert" className="text-[11px] text-rose-600 dark:text-rose-400">
          {errorMsg}
        </p>
      ) : null}
    </div>
  );
}

interface OfflineLessonsManagerBarProps {
  accessToken: string;
}

export function OfflineLessonsManagerBar({
  accessToken,
}: OfflineLessonsManagerBarProps) {
  const accountId = extractAccountIdFromToken(accessToken);
  const { isOnline, pendingSyncCount, failedSyncCount, isSyncing, syncNow } =
    usePwa();
  const [usage, setUsage] = useState<OfflineStorageUsage | null>(null);
  const [downloadedSlugs, setDownloadedSlugs] = useState<string[]>([]);

  const refresh = useCallback(async () => {
    if (!isIndexedDbAvailable() || !accountId) return;
    try {
      const [stats, lessons] = await Promise.all([
        getOfflineStorageUsage(accountId),
        listDownloadedLessons(accountId),
      ]);
      setUsage(stats);
      setDownloadedSlugs(lessons.map((l) => l.slug));
    } catch {
      // Ignore storage lookup errors
    }
  }, [accountId]);

  useEffect(() => {
    let active = true;
    const run = async () => {
      if (!active) return;
      await refresh();
    };
    void Promise.resolve().then(run);
    const unsubscribe = subscribeOfflineStoreChanges(() => {
      void run();
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [refresh]);

  if (!accountId) return null;

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-5 py-3.5 text-xs shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:text-sm">
      <div className="flex flex-wrap items-center gap-3">
        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${
            isOnline
              ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300"
              : "bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-200"
          }`}
        >
          {isOnline ? (
            <Wifi className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <CloudOff className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          {isOnline ? "Online" : "Offline"}
        </span>

        <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
          <HardDrive className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
          <span>
            <strong>{downloadedSlugs.length}</strong>{" "}
            {downloadedSlugs.length === 1 ? "lesson" : "lessons"} saved offline
            {usage && usage.downloadedBytes > 0
              ? ` (${formatBytes(usage.downloadedBytes)})`
              : ""}
          </span>
        </span>

        {pendingSyncCount > 0 || failedSyncCount > 0 ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-medium text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300">
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
            {pendingSyncCount + failedSyncCount} pending sync
          </span>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {isOnline && (pendingSyncCount > 0 || failedSyncCount > 0) ? (
          <button
            type="button"
            disabled={isSyncing}
            onClick={() => {
              void syncNow(failedSyncCount > 0);
            }}
            className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-indigo-500 disabled:opacity-60"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${isSyncing ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            {isSyncing ? "Syncing..." : "Sync Pending"}
          </button>
        ) : null}

        <Link
          href="/offline"
          className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
        >
          Open Offline Library
        </Link>
      </div>
    </div>
  );
}
