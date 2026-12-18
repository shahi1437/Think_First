import {
  ApiClientError,
  markLessonReadingComplete,
  updateDailyPlanTaskStatus,
} from "@/lib/api-client";
import { isSupabaseConfigured } from "@/lib/env";
import {
  extractAccountIdFromToken,
  listOfflineProgressEvents,
  markDownloadedLessonReadingLocally,
  removeOfflineProgressEvent,
  updateOfflineProgressEvent,
  type OfflineDailyTaskPayload,
  type OfflineLessonReadingPayload,
  type OfflineProgressEvent,
} from "@/lib/pwa/offline-store";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

export interface OfflineSyncResult {
  syncedCount: number;
  failedCount: number;
  remainingCount: number;
  skippedReason?: "offline" | "unauthenticated" | "in_progress";
}

const MAX_BACKOFF_MS = 5 * 60 * 1000;
let activeSyncPromise: Promise<OfflineSyncResult> | null = null;

function computeNextRetryAt(attempts: number): number {
  const delay = Math.min(2_000 * 2 ** Math.min(attempts, 6), MAX_BACKOFF_MS);
  return Date.now() + delay;
}

function isPermanentClientError(err: unknown): boolean {
  if (!(err instanceof ApiClientError)) return false;
  return (
    err.status === 400 ||
    err.status === 403 ||
    err.status === 404 ||
    err.status === 409 ||
    err.status === 422
  );
}

export async function requestBackgroundSync(): Promise<boolean> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
    return false;
  }
  try {
    const registration = (await navigator.serviceWorker.ready) as ServiceWorkerRegistration & {
      sync?: { register: (tag: string) => Promise<void> };
    };
    if (registration.sync && typeof registration.sync.register === "function") {
      await registration.sync.register("thinkfirst-offline-sync");
      return true;
    }
  } catch {
    // Background Sync unsupported or denied; online-event fallback handles retries
  }
  return false;
}

export async function flushOfflineProgressQueue(options?: {
  accessToken?: string;
  forceRetryFailed?: boolean;
}): Promise<OfflineSyncResult> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    const existing = await listOfflineProgressEvents();
    return {
      syncedCount: 0,
      failedCount: existing.filter((e) => e.status === "failed").length,
      remainingCount: existing.length,
      skippedReason: "offline",
    };
  }

  if (activeSyncPromise) {
    return activeSyncPromise;
  }

  activeSyncPromise = (async (): Promise<OfflineSyncResult> => {
    let token = options?.accessToken ?? null;
    if (!token && isSupabaseConfigured()) {
      try {
        const supabase = createSupabaseBrowserClient();
        const { data } = await supabase.auth.getSession();
        token = data.session?.access_token ?? null;
      } catch {
        token = null;
      }
    }

    const currentAccountId = extractAccountIdFromToken(token);
    if (!token || !currentAccountId) {
      const existing = await listOfflineProgressEvents();
      return {
        syncedCount: 0,
        failedCount: existing.filter((e) => e.status === "failed").length,
        remainingCount: existing.length,
        skippedReason: "unauthenticated",
      };
    }

    const events = await listOfflineProgressEvents(currentAccountId);
    const now = Date.now();
    let syncedCount = 0;

    for (const event of events) {
      if (event.accountId !== currentAccountId) {
        continue;
      }
      if (event.status === "failed" && !options?.forceRetryFailed) {
        continue;
      }
      if (
        !options?.forceRetryFailed &&
        event.nextRetryAt !== null &&
        event.nextRetryAt > now
      ) {
        continue;
      }

      const syncingEvent: OfflineProgressEvent = {
        ...event,
        status: "syncing",
        updatedAt: new Date().toISOString(),
      };
      await updateOfflineProgressEvent(syncingEvent);

      try {
        if (event.type === "lesson_reading_complete") {
          const payload = event.payload as OfflineLessonReadingPayload;
          await markLessonReadingComplete(
            token,
            payload.lessonId,
            undefined,
            event.eventId,
          );
          await markDownloadedLessonReadingLocally(
            currentAccountId,
            payload.slug,
          );
        } else if (event.type === "daily_plan_task_status") {
          const payload = event.payload as OfflineDailyTaskPayload;
          await updateDailyPlanTaskStatus(
            token,
            payload.taskId,
            payload.status,
          );
        }

        // Confirmed by server -> safely clean up from queue
        await removeOfflineProgressEvent(event.eventId);
        syncedCount += 1;
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : "Failed to synchronize offline progress.";
        const permanent = isPermanentClientError(err);
        const nextAttempts = event.attempts + 1;

        await updateOfflineProgressEvent({
          ...event,
          attempts: nextAttempts,
          status: permanent || nextAttempts >= 5 ? "failed" : "pending",
          lastError: message,
          nextRetryAt: permanent ? null : computeNextRetryAt(nextAttempts),
          updatedAt: new Date().toISOString(),
        });
      }
    }

    const remaining = await listOfflineProgressEvents(currentAccountId);
    return {
      syncedCount,
      failedCount: remaining.filter((e) => e.status === "failed").length,
      remainingCount: remaining.length,
    };
  })().finally(() => {
    activeSyncPromise = null;
  });

  return activeSyncPromise;
}
