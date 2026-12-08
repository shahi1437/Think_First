import type { DailyTaskStatus } from "@/types/growth";
import type { LessonDetailView } from "@/types/learning";

const DB_NAME = "thinkfirst_offline_v1";
const DB_VERSION = 1;
const LESSONS_STORE = "downloaded_lessons";
const QUEUE_STORE = "offline_progress_queue";

export interface OfflineDownloadedLesson {
  key: string; // `${accountId}:${slug}`
  accountId: string;
  lesson_id: string;
  version_id: string;
  slug: string;
  language_slug: string;
  skill_slug: string;
  display_order: number;
  title_en: string;
  title_bn: string;
  summary_en: string;
  summary_bn: string;
  estimated_minutes: number;
  content_en_md: string;
  content_bn_md: string;
  learning_objectives: string[];
  interactive_examples: LessonDetailView["interactive_examples"];
  guided_exercise_prompt_en: string;
  guided_exercise_prompt_bn: string;
  guided_exercise_starter_code: string;
  reading_completed: boolean;
  exercise_passed: boolean;
  progress_status: LessonDetailView["progress_status"];
  downloadedAt: string;
  byteSize: number;
}

export type OfflineProgressEventType =
  | "lesson_reading_complete"
  | "daily_plan_task_status";

export interface OfflineLessonReadingPayload {
  lessonId: string;
  slug: string;
  titleEn: string;
}

export interface OfflineDailyTaskPayload {
  taskId: string;
  status: DailyTaskStatus;
  title?: string;
}

export type OfflineQueueEventStatus = "pending" | "syncing" | "failed";

export interface OfflineProgressEvent {
  eventId: string;
  accountId: string;
  dedupeKey: string;
  type: OfflineProgressEventType;
  payload: OfflineLessonReadingPayload | OfflineDailyTaskPayload;
  createdAt: string;
  updatedAt: string;
  attempts: number;
  status: OfflineQueueEventStatus;
  lastError: string | null;
  nextRetryAt: number | null;
}

export interface OfflineStorageUsage {
  downloadedBytes: number;
  downloadedCount: number;
  browserUsageBytes: number | null;
  browserQuotaBytes: number | null;
}

const OFFLINE_CHANGE_EVENT = "thinkfirst:offline-store-changed";

function notifyStoreChanged(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(OFFLINE_CHANGE_EVENT));
  }
}

export function subscribeOfflineStoreChanges(callback: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(OFFLINE_CHANGE_EVENT, callback);
  return () => window.removeEventListener(OFFLINE_CHANGE_EVENT, callback);
}

export function isIndexedDbAvailable(): boolean {
  return typeof indexedDB !== "undefined";
}

function openOfflineDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!isIndexedDbAvailable()) {
      reject(new Error("IndexedDB is not available in this browser."));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(LESSONS_STORE)) {
        const lessonStore = db.createObjectStore(LESSONS_STORE, {
          keyPath: "key",
        });
        lessonStore.createIndex("accountId", "accountId", { unique: false });
        lessonStore.createIndex("downloadedAt", "downloadedAt", {
          unique: false,
        });
      }
      if (!db.objectStoreNames.contains(QUEUE_STORE)) {
        const queueStore = db.createObjectStore(QUEUE_STORE, {
          keyPath: "eventId",
        });
        queueStore.createIndex("accountId", "accountId", { unique: false });
        queueStore.createIndex("dedupeKey", "dedupeKey", { unique: true });
        queueStore.createIndex("createdAt", "createdAt", { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error("Failed to open offline storage."));
  });
}

function runTx<T>(
  storeName: string,
  mode: IDBTransactionMode,
  executor: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return openOfflineDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(storeName, mode);
        const store = tx.objectStore(storeName);
        const req = executor(store);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () =>
          reject(req.error ?? new Error("Offline storage operation failed."));
        tx.oncomplete = () => db.close();
        tx.onabort = () => {
          db.close();
          reject(tx.error ?? new Error("Offline storage transaction aborted."));
        };
      }),
  );
}

function generateEventId(): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID();
  }
  return `evt-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

export function extractAccountIdFromToken(accessToken?: string | null): string | null {
  if (!accessToken) return null;
  try {
    const parts = accessToken.split(".");
    if (parts.length < 2) return null;
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
    const decoded = JSON.parse(atob(padded)) as { sub?: unknown };
    return typeof decoded.sub === "string" && decoded.sub.length > 0
      ? decoded.sub
      : null;
  } catch {
    return null;
  }
}

export async function saveDownloadedLesson(
  accountId: string,
  lesson: LessonDetailView,
): Promise<OfflineDownloadedLesson> {
  // Store strictly published educational reading content (zero tokens, zero private profiles/PII)
  const sanitized: Omit<OfflineDownloadedLesson, "byteSize"> = {
    key: `${accountId}:${lesson.slug}`,
    accountId,
    lesson_id: lesson.lesson_id,
    version_id: lesson.version_id,
    slug: lesson.slug,
    language_slug: lesson.language_slug ?? "python",
    skill_slug: lesson.skill_slug,
    display_order: lesson.display_order,
    title_en: lesson.title_en,
    title_bn: lesson.title_bn,
    summary_en: lesson.summary_en,
    summary_bn: lesson.summary_bn,
    estimated_minutes: lesson.estimated_minutes,
    content_en_md: lesson.content_en_md,
    content_bn_md: lesson.content_bn_md,
    learning_objectives: [...lesson.learning_objectives],
    interactive_examples: lesson.interactive_examples.map((ex) => ({ ...ex })),
    guided_exercise_prompt_en: lesson.guided_exercise.prompt_en,
    guided_exercise_prompt_bn: lesson.guided_exercise.prompt_bn,
    guided_exercise_starter_code: lesson.guided_exercise.starter_code,
    reading_completed: lesson.reading_completed,
    exercise_passed: lesson.exercise_passed,
    progress_status: lesson.progress_status,
    downloadedAt: new Date().toISOString(),
  };

  const byteSize = new TextEncoder().encode(JSON.stringify(sanitized)).length;
  const record: OfflineDownloadedLesson = { ...sanitized, byteSize };
  await runTx(LESSONS_STORE, "readwrite", (store) => store.put(record));
  notifyStoreChanged();
  return record;
}

export async function getDownloadedLesson(
  accountId: string,
  slug: string,
): Promise<OfflineDownloadedLesson | null> {
  if (!isIndexedDbAvailable()) return null;
  const result = await runTx<OfflineDownloadedLesson | undefined>(
    LESSONS_STORE,
    "readonly",
    (store) => store.get(`${accountId}:${slug}`),
  );
  return result ?? null;
}

export async function listDownloadedLessons(
  accountId?: string | null,
): Promise<OfflineDownloadedLesson[]> {
  if (!isIndexedDbAvailable()) return [];
  const rows = await runTx<OfflineDownloadedLesson[]>(
    LESSONS_STORE,
    "readonly",
    (store) => {
      if (accountId) {
        return store.index("accountId").getAll(accountId);
      }
      return store.getAll();
    },
  );
  return rows.sort((a, b) => a.display_order - b.display_order);
}

export async function removeDownloadedLesson(
  accountId: string,
  slug: string,
): Promise<void> {
  if (!isIndexedDbAvailable()) return;
  await runTx(LESSONS_STORE, "readwrite", (store) =>
    store.delete(`${accountId}:${slug}`),
  );
  notifyStoreChanged();
}

export async function markDownloadedLessonReadingLocally(
  accountId: string,
  slug: string,
): Promise<void> {
  if (!isIndexedDbAvailable()) return;
  const existing = await getDownloadedLesson(accountId, slug);
  if (!existing) return;
  const updated: OfflineDownloadedLesson = {
    ...existing,
    reading_completed: true,
    progress_status:
      existing.progress_status === "completed" ? "completed" : "in_progress",
  };
  await runTx(LESSONS_STORE, "readwrite", (store) => store.put(updated));
  notifyStoreChanged();
}

export async function enqueueOfflineProgressEvent(params: {
  accountId: string;
  type: OfflineProgressEventType;
  dedupeKey: string;
  payload: OfflineLessonReadingPayload | OfflineDailyTaskPayload;
}): Promise<OfflineProgressEvent> {
  const db = await openOfflineDb();
  const now = new Date().toISOString();

  return new Promise<OfflineProgressEvent>((resolve, reject) => {
    const tx = db.transaction(QUEUE_STORE, "readwrite");
    const store = tx.objectStore(QUEUE_STORE);
    const dedupeIndex = store.index("dedupeKey");
    const lookup = dedupeIndex.get(params.dedupeKey);

    lookup.onsuccess = () => {
      const existing = lookup.result as OfflineProgressEvent | undefined;
      if (existing) {
        // Deduplicate / coalesce in-place while preserving original eventId & ordering
        const updated: OfflineProgressEvent = {
          ...existing,
          payload: params.payload,
          updatedAt: now,
          status: "pending",
          lastError: null,
          nextRetryAt: null,
        };
        const putReq = store.put(updated);
        putReq.onsuccess = () => resolve(updated);
        putReq.onerror = () =>
          reject(putReq.error ?? new Error("Failed to update queued event."));
        return;
      }

      const created: OfflineProgressEvent = {
        eventId: generateEventId(),
        accountId: params.accountId,
        dedupeKey: params.dedupeKey,
        type: params.type,
        payload: params.payload,
        createdAt: now,
        updatedAt: now,
        attempts: 0,
        status: "pending",
        lastError: null,
        nextRetryAt: null,
      };
      const addReq = store.add(created);
      addReq.onsuccess = () => resolve(created);
      addReq.onerror = () =>
        reject(addReq.error ?? new Error("Failed to enqueue offline event."));
    };

    lookup.onerror = () =>
      reject(lookup.error ?? new Error("Failed to inspect offline queue."));
    tx.oncomplete = () => {
      db.close();
      notifyStoreChanged();
    };
    tx.onabort = () => {
      db.close();
      reject(tx.error ?? new Error("Offline queue transaction aborted."));
    };
  });
}

export async function listOfflineProgressEvents(
  accountId?: string | null,
): Promise<OfflineProgressEvent[]> {
  if (!isIndexedDbAvailable()) return [];
  const rows = await runTx<OfflineProgressEvent[]>(
    QUEUE_STORE,
    "readonly",
    (store) => {
      if (accountId) {
        return store.index("accountId").getAll(accountId);
      }
      return store.getAll();
    },
  );
  return rows.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export async function updateOfflineProgressEvent(
  event: OfflineProgressEvent,
): Promise<void> {
  if (!isIndexedDbAvailable()) return;
  await runTx(QUEUE_STORE, "readwrite", (store) => store.put(event));
  notifyStoreChanged();
}

export async function removeOfflineProgressEvent(eventId: string): Promise<void> {
  if (!isIndexedDbAvailable()) return;
  await runTx(QUEUE_STORE, "readwrite", (store) => store.delete(eventId));
  notifyStoreChanged();
}

export async function getOfflineStorageUsage(
  accountId?: string | null,
): Promise<OfflineStorageUsage> {
  const lessons = await listDownloadedLessons(accountId);
  const downloadedBytes = lessons.reduce((acc, item) => acc + item.byteSize, 0);

  let browserUsageBytes: number | null = null;
  let browserQuotaBytes: number | null = null;
  if (
    typeof navigator !== "undefined" &&
    navigator.storage &&
    typeof navigator.storage.estimate === "function"
  ) {
    try {
      const estimate = await navigator.storage.estimate();
      browserUsageBytes =
        typeof estimate.usage === "number" ? estimate.usage : null;
      browserQuotaBytes =
        typeof estimate.quota === "number" ? estimate.quota : null;
    } catch {
      // Ignore storage estimate failures on restricted browsers
    }
  }

  return {
    downloadedBytes,
    downloadedCount: lessons.length,
    browserUsageBytes,
    browserQuotaBytes,
  };
}

/**
 * Security invariant: When a user logs in on a shared browser without first signing out
 * the previous account, remove any offline lessons or queued sync events owned by other accounts
 * while preserving the newly authenticated user's own offline items.
 */
export async function pruneOfflineStoreForAccount(
  activeAccountId: string,
): Promise<void> {
  if (!activeAccountId || !isIndexedDbAvailable()) return;
  try {
    const db = await openOfflineDb();
    let pruned = false;
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([LESSONS_STORE, QUEUE_STORE], "readwrite");
      const lessonsStore = tx.objectStore(LESSONS_STORE);
      const queueStore = tx.objectStore(QUEUE_STORE);

      const lessonCursorReq = lessonsStore.openCursor();
      lessonCursorReq.onsuccess = () => {
        const cursor = lessonCursorReq.result;
        if (!cursor) return;
        const val = cursor.value as OfflineDownloadedLesson;
        if (val.accountId !== activeAccountId) {
          cursor.delete();
          pruned = true;
        }
        cursor.continue();
      };

      const queueCursorReq = queueStore.openCursor();
      queueCursorReq.onsuccess = () => {
        const cursor = queueCursorReq.result;
        if (!cursor) return;
        const val = cursor.value as OfflineProgressEvent;
        if (val.accountId !== activeAccountId) {
          cursor.delete();
          pruned = true;
        }
        cursor.continue();
      };

      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onabort = () => {
        db.close();
        reject(tx.error ?? new Error("Failed to prune offline storage."));
      };
    });
    if (pruned) {
      notifyStoreChanged();
    }
  } catch {
    // Best-effort account isolation during login
  }
}

/**
 * Security invariant: On logout or session expiry, remove user-scoped offline
 * downloads and queued learning events so shared devices never leak prior account state.
 */
export async function clearOfflineStoreForLogout(): Promise<void> {
  if (!isIndexedDbAvailable()) return;
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([LESSONS_STORE, QUEUE_STORE], "readwrite");
      tx.objectStore(LESSONS_STORE).clear();
      tx.objectStore(QUEUE_STORE).clear();
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onabort = () => {
        db.close();
        reject(tx.error ?? new Error("Failed to clear offline storage."));
      };
    });
    notifyStoreChanged();
  } catch {
    // Best-effort cleanup during logout
  }
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
