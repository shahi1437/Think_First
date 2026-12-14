"use client";

import {
  AlertTriangle,
  ArrowLeft,
  BookCheck,
  BookOpen,
  CheckCircle2,
  Clock,
  CloudOff,
  HardDrive,
  Home,
  RefreshCw,
  Trash2,
  Wifi,
  WifiOff,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { usePwa } from "@/components/pwa/pwa-provider";
import { parseLessonSteps } from "@/features/learning/lesson-parser";
import { LessonPlayer } from "@/features/learning/lesson-player";
import { isFeatureEnabled } from "@/lib/feature-flags";
import {
  enqueueOfflineProgressEvent,
  formatBytes,
  getOfflineStorageUsage,
  listDownloadedLessons,
  listOfflineProgressEvents,
  markDownloadedLessonReadingLocally,
  removeDownloadedLesson,
  removeOfflineProgressEvent,
  subscribeOfflineStoreChanges,
  type OfflineDownloadedLesson,
  type OfflineProgressEvent,
  type OfflineStorageUsage,
} from "@/lib/pwa/offline-store";
import { requestBackgroundSync } from "@/lib/pwa/sync-engine";

export function OfflineWorkspaceClient() {
  const { isOnline, isSyncing, syncNow, lastSyncNotice } = usePwa();
  const [lessons, setLessons] = useState<OfflineDownloadedLesson[]>([]);
  const [events, setEvents] = useState<OfflineProgressEvent[]>([]);
  const [usage, setUsage] = useState<OfflineStorageUsage | null>(null);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [lang, setLang] = useState<"en" | "bn">("en");
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    try {
      const [downloaded, queued, stats] = await Promise.all([
        listDownloadedLessons(),
        listOfflineProgressEvents(),
        getOfflineStorageUsage(),
      ]);
      setLessons(downloaded);
      setEvents(queued);
      setUsage(stats);
    } catch {
      // IndexedDB unavailable
    }
  }, []);

  useEffect(() => {
    let active = true;
    const run = async () => {
      if (!active) return;
      await loadData();
    };
    void Promise.resolve().then(run);
    const unsubscribe = subscribeOfflineStoreChanges(() => {
      void run();
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [loadData]);

  const selectedLesson =
    lessons.find((lesson) => lesson.key === selectedKey) ?? null;

  async function handleRemoveLesson(lesson: OfflineDownloadedLesson) {
    await removeDownloadedLesson(lesson.accountId, lesson.slug);
    if (selectedKey === lesson.key) {
      setSelectedKey(null);
    }
    setFeedback(`Removed "${lesson.title_en}" from offline storage.`);
  }

  async function handleOfflineMarkReading(lesson: OfflineDownloadedLesson) {
    await enqueueOfflineProgressEvent({
      accountId: lesson.accountId,
      type: "lesson_reading_complete",
      dedupeKey: `${lesson.accountId}:lesson_reading:${lesson.lesson_id}`,
      payload: {
        lessonId: lesson.lesson_id,
        slug: lesson.slug,
        titleEn: lesson.title_en,
      },
    });
    await markDownloadedLessonReadingLocally(lesson.accountId, lesson.slug);
    await requestBackgroundSync();
    if (isOnline) {
      await syncNow(false);
    }
    setFeedback(
      isOnline
        ? `Synced reading progress for "${lesson.title_en}".`
        : `Saved reading completion for "${lesson.title_en}" to the offline sync queue.`,
    );
  }

  async function handleDismissFailedEvent(eventId: string) {
    await removeOfflineProgressEvent(eventId);
    setFeedback("Dismissed failed synchronization item.");
  }

  const isBn = lang === "bn";

  if (selectedLesson) {
    return (
      <div className="space-y-5" lang={lang}>
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => setSelectedKey(null)}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Back to Offline Library
            </button>
            <h1 className="text-xl font-bold text-slate-950 dark:text-white sm:text-2xl">
              {isBn ? selectedLesson.title_bn : selectedLesson.title_en}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 dark:text-slate-400">
              <Clock className="h-3.5 w-3.5" aria-hidden="true" />
              {selectedLesson.estimated_minutes} min
            </span>
            <div
              role="group"
              aria-label="Offline lesson language"
              className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1 text-xs dark:border-slate-700 dark:bg-slate-800"
            >
              <button
                type="button"
                onClick={() => setLang("en")}
                aria-pressed={lang === "en"}
                className={`rounded-lg px-3 py-1 font-semibold ${
                  lang === "en"
                    ? "bg-indigo-600 text-white"
                    : "text-slate-600 dark:text-slate-300"
                }`}
              >
                English
              </button>
              <button
                type="button"
                onClick={() => setLang("bn")}
                aria-pressed={lang === "bn"}
                className={`rounded-lg px-3 py-1 font-semibold ${
                  lang === "bn"
                    ? "bg-indigo-600 text-white"
                    : "text-slate-600 dark:text-slate-300"
                }`}
              >
                বাংলা
              </button>
            </div>
          </div>
        </div>

        {isFeatureEnabled("FF_LESSON_PLAYER") &&
        parseLessonSteps(
          isBn ? selectedLesson.content_bn_md : selectedLesson.content_en_md,
        ).useStepPlayer ? (
          <div className="space-y-4">
            <LessonPlayer
              skillSlug={selectedLesson.skill_slug}
              contentEnMd={selectedLesson.content_en_md}
              contentBnMd={selectedLesson.content_bn_md}
              learningObjectives={selectedLesson.learning_objectives}
              interactiveExamples={selectedLesson.interactive_examples}
              estimatedMinutes={selectedLesson.estimated_minutes}
              lang={lang}
              readingCompleted={selectedLesson.reading_completed}
              onCompleteReading={() => handleOfflineMarkReading(selectedLesson)}
              offlineMode
            />
            <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-4 text-xs text-amber-950 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-100">
              <p className="font-semibold">Guided Exercise (Requires Internet)</p>
              <p className="mt-1 leading-relaxed">
                {isBn
                  ? selectedLesson.guided_exercise_prompt_bn
                  : selectedLesson.guided_exercise_prompt_en}
              </p>
              <p className="mt-2 text-[11px] opacity-90">
                Reconnect to execute and verify this exercise in the isolated
                Think_First sandbox.
              </p>
            </div>
          </div>
        ) : (
        <article className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="whitespace-pre-line text-base leading-relaxed text-slate-800 dark:text-slate-200">
            {isBn ? selectedLesson.content_bn_md : selectedLesson.content_en_md}
          </div>

          {selectedLesson.learning_objectives.length > 0 ? (
            <div className="border-t border-slate-200 pt-4 dark:border-slate-800">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Learning Objectives
              </h2>
              <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm text-slate-700 dark:text-slate-300">
                {selectedLesson.learning_objectives.map((objective) => (
                  <li key={objective}>{objective}</li>
                ))}
              </ul>
            </div>
          ) : null}

          {selectedLesson.interactive_examples.length > 0 ? (
            <div className="space-y-3 border-t border-slate-200 pt-4 dark:border-slate-800">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Worked Examples
              </h2>
              {selectedLesson.interactive_examples.map((example, idx) => (
                <div
                  key={`${example.title}-${idx}`}
                  className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs dark:border-slate-800 dark:bg-slate-950/60"
                >
                  <p className="font-semibold text-slate-900 dark:text-white">
                    {example.title}
                  </p>
                  <pre className="mt-2 overflow-x-auto rounded-lg bg-slate-950 p-3 font-mono text-slate-100">
                    {example.code}
                  </pre>
                  <p className="mt-2 text-slate-700 dark:text-slate-300">
                    {isBn ? example.explanation_bn : example.explanation_en}
                  </p>
                </div>
              ))}
            </div>
          ) : null}

          <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-4 text-xs text-amber-950 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-100">
            <p className="font-semibold">Guided Exercise (Requires Internet)</p>
            <p className="mt-1 leading-relaxed">
              {isBn
                ? selectedLesson.guided_exercise_prompt_bn
                : selectedLesson.guided_exercise_prompt_en}
            </p>
            <p className="mt-2 text-[11px] opacity-90">
              Reconnect to execute and verify this exercise in the isolated
              Think_First sandbox.
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4 dark:border-slate-800">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Marking reading complete offline queues an idempotent progress
              event that synchronizes automatically once you reconnect.
            </p>
            <button
              type="button"
              disabled={selectedLesson.reading_completed}
              onClick={() => {
                void handleOfflineMarkReading(selectedLesson);
              }}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-indigo-500 disabled:bg-emerald-600 disabled:opacity-80"
            >
              <BookCheck className="h-4 w-4" aria-hidden="true" />
              {selectedLesson.reading_completed
                ? "Reading Marked Complete"
                : "Mark Reading Complete (Offline Sync)"}
            </button>
          </div>
        </article>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Connection Status Card */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-7">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${
                isOnline
                  ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                  : "bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-200"
              }`}
            >
              {isOnline ? (
                <Wifi className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {isOnline ? "Connection Restored" : "Currently Offline"}
            </span>
            <h1 className="text-2xl font-bold tracking-tight text-slate-950 dark:text-white sm:text-3xl">
              {isOnline
                ? "Think_First Offline Library & Sync"
                : "You Are Offline — Think_First"}
            </h1>
            <p className="max-w-2xl text-sm leading-relaxed text-slate-600 dark:text-slate-300">
              {isOnline
                ? "You are back online. Any queued offline reading activity can be synced safely below, or return directly to your portal."
                : "Protected portals, sandbox code execution, AI Mentor, and live grading require an internet connection. Your downloaded lessons below remain readable offline."}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/"
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              <Home className="h-4 w-4" aria-hidden="true" />
              Home
            </Link>
            {isOnline ? (
              <Link
                href="/student/lessons"
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-indigo-500"
              >
                <BookOpen className="h-4 w-4" aria-hidden="true" />
                Open Lessons Portal
              </Link>
            ) : null}
          </div>
        </div>

        {feedback || lastSyncNotice ? (
          <p
            role="status"
            aria-live="polite"
            className="mt-4 rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-xs font-medium text-indigo-900 dark:border-indigo-800/60 dark:bg-indigo-950/50 dark:text-indigo-200"
          >
            {feedback || lastSyncNotice}
          </p>
        ) : null}
      </div>

      {/* Offline vs Online Feature Matrix */}
      <div className="grid gap-4 md:grid-cols-2">
        <section className="rounded-2xl border border-emerald-200/80 bg-emerald-50/40 p-5 dark:border-emerald-900/60 dark:bg-emerald-950/20">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-emerald-900 dark:text-emerald-200">
            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
            Available Offline
          </h2>
          <ul className="mt-2.5 space-y-1.5 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
            <li>• Reading explicitly downloaded bilingual lessons & worked examples</li>
            <li>• Marking downloaded lesson reading complete (queued safely for sync)</li>
            <li>• Viewing storage usage and pending synchronization status</li>
          </ul>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
            <CloudOff className="h-4 w-4 text-amber-600 dark:text-amber-400" aria-hidden="true" />
            Requires Internet Connection
          </h2>
          <ul className="mt-2.5 space-y-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
            <li>• Isolated code execution (Python, JavaScript, C, C++, Java)</li>
            <li>• AI Mentor Socratic guidance, RAG lookup, and ML error diagnosis</li>
            <li>• Login, registration, private profiles, classrooms, and live grading</li>
          </ul>
        </section>
      </div>

      {/* Pending Offline Synchronization Queue */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-950 dark:text-white">
              Pending Synchronization Queue ({events.length})
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Offline learning progress is stored locally with unique idempotent
              IDs and never silently deleted if a retry fails.
            </p>
          </div>
          {events.length > 0 ? (
            <button
              type="button"
              disabled={!isOnline || isSyncing}
              onClick={() => {
                void syncNow(true);
              }}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-indigo-500 disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isSyncing ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
              {isSyncing ? "Syncing..." : "Sync Now"}
            </button>
          ) : null}
        </div>

        {events.length === 0 ? (
          <p className="mt-4 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
            All eligible offline learning activities are synchronized.
          </p>
        ) : (
          <ul className="mt-4 space-y-2.5">
            {events.map((evt) => (
              <li
                key={evt.eventId}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs dark:border-slate-800 dark:bg-slate-950/50"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-slate-900 dark:text-white">
                      {evt.type === "lesson_reading_complete"
                        ? `Lesson reading: ${(evt.payload as { titleEn?: string }).titleEn || "Lesson"}`
                        : `Daily plan task update`}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                        evt.status === "failed"
                          ? "bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-200"
                          : "bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-200"
                      }`}
                    >
                      {evt.status}
                    </span>
                  </div>
                  {evt.lastError ? (
                    <p className="flex items-center gap-1 text-rose-600 dark:text-rose-400">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      {evt.lastError}
                    </p>
                  ) : null}
                </div>

                {evt.status === "failed" ? (
                  <button
                    type="button"
                    onClick={() => {
                      void handleDismissFailedEvent(evt.eventId);
                    }}
                    className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Dismiss
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Downloaded Lessons Library */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-950 dark:text-white">
              Downloaded Lessons ({lessons.length})
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Only lessons you explicitly downloaded are stored on this device.
              Signing out automatically clears device-local offline data.
            </p>
          </div>
          {usage ? (
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
              <HardDrive className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
              {formatBytes(usage.downloadedBytes)} stored
              {usage.browserQuotaBytes
                ? ` · ${formatBytes(usage.browserQuotaBytes)} browser quota`
                : ""}
            </span>
          ) : null}
        </div>

        {lessons.length === 0 ? (
          <div className="mt-4 rounded-xl border border-dashed border-slate-300 p-6 text-center dark:border-slate-700">
            <BookOpen
              className="mx-auto h-7 w-7 text-slate-400"
              aria-hidden="true"
            />
            <p className="mt-2 text-sm font-medium text-slate-700 dark:text-slate-200">
              No lessons downloaded yet
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              While online, open Student → Lessons and click &ldquo;Download for
              Offline&rdquo; on any lesson you want to study without internet.
            </p>
          </div>
        ) : (
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            {lessons.map((lesson) => (
              <article
                key={lesson.key}
                className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/50"
              >
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    <span>
                      Lesson {lesson.display_order} · {lesson.language_slug}
                    </span>
                    <span>{formatBytes(lesson.byteSize)}</span>
                  </div>
                  <h3 className="mt-2 text-base font-bold text-slate-950 dark:text-white">
                    {lesson.title_en}
                  </h3>
                  <p className="mt-0.5 text-xs font-medium text-indigo-700 dark:text-indigo-300">
                    {lesson.title_bn}
                  </p>
                  <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                    {lesson.summary_en}
                  </p>
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => setSelectedKey(lesson.key)}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-indigo-500"
                  >
                    <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                    Read Offline
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      void handleRemoveLesson(lesson);
                    }}
                    className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Remove
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
