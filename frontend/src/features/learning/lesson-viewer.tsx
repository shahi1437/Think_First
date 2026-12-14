"use client";

import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  BookCheck,
  CheckCircle2,
  Clock,
  Loader2,
  Play,
  RotateCcw,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { parseLessonSteps } from "@/features/learning/lesson-parser";
import { LessonPlayer } from "@/features/learning/lesson-player";
import { LessonOfflineButton } from "@/features/learning/offline-lesson-controls";
import { CodeEditor } from "@/features/workspace/code-editor";
import { useI18n } from "@/i18n/provider";
import { isFeatureEnabled } from "@/lib/feature-flags";
import {
  BackendUnavailableError,
  markLessonReadingComplete,
  runLessonGuidedExercise,
} from "@/lib/api-client";
import {
  getLanguageDisplayName,
  getMonacoLanguageForSlug,
} from "@/lib/languages";
import {
  enqueueOfflineProgressEvent,
  extractAccountIdFromToken,
  isIndexedDbAvailable,
  markDownloadedLessonReadingLocally,
} from "@/lib/pwa/offline-store";
import { requestBackgroundSync } from "@/lib/pwa/sync-engine";
import type {
  LessonDetailView,
  LessonExerciseRunResponse,
} from "@/types/learning";

interface LessonViewerProps {
  accessToken: string;
  initialLesson: LessonDetailView;
  initialLanguage?: "en" | "bn";
  usePlainEditor?: boolean;
  onMarkReading?: (lessonId: string) => Promise<LessonDetailView>;
  onRunExercise?: (
    lessonId: string,
    code: string,
  ) => Promise<LessonExerciseRunResponse>;
}

export function LessonViewer({
  accessToken,
  initialLesson,
  initialLanguage = "en",
  usePlainEditor = false,
  onMarkReading,
  onRunExercise,
}: LessonViewerProps) {
  const router = useRouter();
  const { locale: globalLocale, setLocale: setGlobalLocale } = useI18n();
  const [lesson, setLesson] = useState<LessonDetailView>(initialLesson);
  const [localLangOverride, setLocalLangOverride] = useState<"en" | "bn" | null>(
    initialLanguage === "bn" ? "bn" : null,
  );
  const lang = localLangOverride ?? globalLocale;
  const setLang = (next: "en" | "bn") => {
    setLocalLangOverride(next);
    setGlobalLocale(next);
  };
  const guidedExerciseRef = useRef<HTMLElement | null>(null);
  const [code, setCode] = useState<string>(
    initialLesson.last_code ?? initialLesson.guided_exercise.starter_code,
  );
  const [markingRead, setMarkingRead] = useState(false);
  const [running, setRunning] = useState(false);
  const [runResult, setRunResult] = useState<LessonExerciseRunResponse | null>(
    null,
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [offlineQueuedMsg, setOfflineQueuedMsg] = useState<string | null>(null);

  const isBn = lang === "bn";
  const exerciseLanguageSlug =
    lesson.guided_exercise.language_slug || lesson.language_slug || "python";
  const exerciseLanguageLabel = getLanguageDisplayName(exerciseLanguageSlug);
  const monacoLanguage = getMonacoLanguageForSlug(exerciseLanguageSlug);

  async function queueReadingOffline(): Promise<boolean> {
    const accountId = extractAccountIdFromToken(accessToken);
    if (!accountId || !isIndexedDbAvailable()) {
      return false;
    }
    await enqueueOfflineProgressEvent({
      accountId,
      type: "lesson_reading_complete",
      dedupeKey: `${accountId}:lesson_reading:${lesson.lesson_id}`,
      payload: {
        lessonId: lesson.lesson_id,
        slug: lesson.slug,
        titleEn: lesson.title_en,
      },
    });
    await markDownloadedLessonReadingLocally(accountId, lesson.slug);
    await requestBackgroundSync();
    setLesson((prev) => ({
      ...prev,
      reading_completed: true,
      progress_status:
        prev.progress_status === "completed" ? "completed" : "in_progress",
    }));
    setOfflineQueuedMsg(
      isBn
        ? "অফলাইনে সংরক্ষিত হয়েছে — ইন্টারনেটে পুনরায় যুক্ত হলে স্বয়ংক্রিয়ভাবে সিঙ্ক হবে।"
        : "Saved offline — reading completion will sync automatically when you reconnect.",
    );
    return true;
  }

  async function handleMarkReading() {
    setErrorMsg(null);
    setOfflineQueuedMsg(null);
    setMarkingRead(true);
    const previousLesson = lesson;
    try {
      if (
        !onMarkReading &&
        typeof navigator !== "undefined" &&
        navigator.onLine === false
      ) {
        const queued = await queueReadingOffline();
        if (queued) return;
      }

      // Optimistic reading state update with exact snapshot rollback on failure
      setLesson((prev) => ({
        ...prev,
        reading_completed: true,
        progress_status:
          prev.progress_status === "completed" ? "completed" : "in_progress",
      }));

      const updated = onMarkReading
        ? await onMarkReading(lesson.lesson_id)
        : await markLessonReadingComplete(accessToken, lesson.lesson_id);
      setLesson(updated);
      router.refresh();
    } catch (err) {
      if (
        !onMarkReading &&
        (err instanceof BackendUnavailableError ||
          (typeof navigator !== "undefined" && navigator.onLine === false))
      ) {
        const queued = await queueReadingOffline();
        if (queued) return;
      }
      setLesson(previousLesson);
      setErrorMsg(
        err instanceof Error ? err.message : "Could not save reading progress.",
      );
    } finally {
      setMarkingRead(false);
    }
  }

  async function handleRunExercise() {
    setErrorMsg(null);
    if (
      !onRunExercise &&
      typeof navigator !== "undefined" &&
      navigator.onLine === false
    ) {
      setErrorMsg(
        isBn
          ? "কোড রান করার জন্য ইন্টারনেট সংযোগ প্রয়োজন। আপনি অফলাইনে লেসনটি পড়া চালিয়ে যেতে পারেন।"
          : "Code execution requires an internet connection. You can continue studying this lesson offline.",
      );
      return;
    }
    setRunning(true);
    try {
      const res = onRunExercise
        ? await onRunExercise(lesson.lesson_id, code)
        : await runLessonGuidedExercise(accessToken, lesson.lesson_id, code);
      setRunResult(res);
      setLesson((prev) => ({
        ...prev,
        reading_completed: true,
        exercise_passed: prev.exercise_passed || res.exercise_passed,
        progress_status: res.progress_status,
        exercise_attempts: prev.exercise_attempts + 1,
        last_verdict: res.verdict,
      }));
      router.refresh();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Guided exercise execution failed on sandbox.",
      );
    } finally {
      setRunning(false);
    }
  }

  const lessonSteps = [
    {
      num: 1,
      label: isBn ? "ধারণা বোঝা" : "Understand Concept",
      done: lesson.reading_completed || lesson.exercise_passed,
      active: !lesson.reading_completed && !lesson.exercise_passed,
    },
    {
      num: 2,
      label: isBn ? "পড়া সম্পন্ন" : "Mark Reading",
      done: lesson.reading_completed,
      active: !lesson.reading_completed,
    },
    {
      num: 3,
      label: isBn ? "কোড অনুশীলন" : "Run Guided Code",
      done: lesson.exercise_passed,
      active: lesson.reading_completed && !lesson.exercise_passed,
    },
    {
      num: 4,
      label: isBn ? "লেসন পাস ও পরবর্তী ধাপ" : "Pass & Advance",
      done: lesson.progress_status === "completed",
      active: lesson.progress_status === "completed",
    },
  ];

  return (
    <div className="tf-animate-enter space-y-5 overflow-x-hidden" lang={lang}>
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-5 py-4 shadow-sm">
        <div className="flex flex-wrap items-center gap-3">
          <Link
            href="/student/lessons"
            className="tf-btn-press inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Lessons</span>
          </Link>
          <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">
            {isBn ? lesson.title_bn : lesson.title_en}
          </h1>
          <Badge
            variant={
              lesson.progress_status === "completed"
                ? "emerald"
                : lesson.reading_completed
                  ? "indigo"
                  : "neutral"
            }
          >
            <span className="capitalize">
              {lesson.progress_status.replaceAll("_", " ")}
            </span>
          </Badge>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <LessonOfflineButton
            accessToken={accessToken}
            slug={lesson.slug}
            lessonDetail={lesson}
            compact
          />
          <span className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600">
            <Clock className="h-4 w-4" aria-hidden="true" />
            <span>{lesson.estimated_minutes} min</span>
          </span>
          <div
            role="group"
            aria-label="Lesson language"
            className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1 text-sm"
          >
            <button
              type="button"
              onClick={() => setLang("en")}
              aria-pressed={lang === "en"}
              className={`rounded-lg px-3 py-1 font-semibold transition ${
                lang === "en"
                  ? "bg-indigo-600 text-white"
                  : "text-slate-600 hover:bg-slate-200/70"
              }`}
            >
              English
            </button>
            <button
              type="button"
              onClick={() => setLang("bn")}
              aria-pressed={lang === "bn"}
              className={`rounded-lg px-3 py-1 font-semibold transition ${
                lang === "bn"
                  ? "bg-indigo-600 text-white"
                  : "text-slate-600 hover:bg-slate-200/70"
              }`}
            >
              বাংলা
            </button>
          </div>
        </div>
      </div>

      {/* 4-Step Guided Lesson Progress Strip */}
      <ol
        aria-label="Guided lesson steps"
        className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4"
      >
        {lessonSteps.map((step) => (
          <li
            key={step.num}
            className={`flex items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-sm font-semibold transition ${
              step.done
                ? "border-emerald-200 bg-emerald-50/70 text-emerald-950"
                : step.active
                  ? "border-indigo-300 bg-indigo-50/60 text-indigo-950"
                  : "border-slate-200 bg-white text-slate-500"
            }`}
          >
            <span
              className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                step.done
                  ? "bg-emerald-600 text-white"
                  : step.active
                    ? "bg-indigo-600 text-white"
                    : "bg-slate-200 text-slate-600"
              }`}
            >
              {step.done ? "✓" : step.num}
            </span>
            <span className="truncate">{step.label}</span>
          </li>
        ))}
      </ol>

      {/* Main Split: Concept & Interactive Examples vs Real Judge0 Guided Exercise */}
      <div className="grid gap-5 lg:grid-cols-12">
        {/* Left: Step-Card Lesson Player (behind FF_LESSON_PLAYER) or Classic Full-Page View */}
        {isFeatureEnabled("FF_LESSON_PLAYER") &&
        parseLessonSteps(isBn ? lesson.content_bn_md : lesson.content_en_md)
          .useStepPlayer ? (
          <div className="min-w-0 space-y-4 lg:col-span-6">
            <LessonPlayer
              skillSlug={lesson.skill_slug}
              contentEnMd={lesson.content_en_md}
              contentBnMd={lesson.content_bn_md}
              learningObjectives={lesson.learning_objectives}
              interactiveExamples={lesson.interactive_examples}
              estimatedMinutes={lesson.estimated_minutes}
              lang={lang}
              readingCompleted={lesson.reading_completed}
              markingRead={markingRead}
              onCompleteReading={handleMarkReading}
              onStartTest={() => {
                guidedExerciseRef.current?.scrollIntoView({
                  behavior: "smooth",
                  block: "start",
                });
              }}
            />
            {offlineQueuedMsg ? (
              <p
                role="status"
                aria-live="polite"
                className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs font-medium text-amber-900"
              >
                {offlineQueuedMsg}
              </p>
            ) : null}
          </div>
        ) : (
        <article className="min-w-0 space-y-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm lg:col-span-6">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-indigo-700">
              {isBn ? "ধারণা ও ব্যাখ্যা" : "Concept Explanation"}
            </p>
            <div className="mt-3 whitespace-pre-line text-base leading-relaxed text-slate-800 sm:text-[17px]">
              {isBn ? lesson.content_bn_md : lesson.content_en_md}
            </div>
          </div>

          {lesson.learning_objectives.length > 0 ? (
            <div className="border-t border-slate-100 pt-4">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Learning Objectives
              </h2>
              <ul className="mt-2.5 list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-slate-700 sm:text-[15px]">
                {lesson.learning_objectives.map((obj) => (
                  <li key={obj}>{obj}</li>
                ))}
              </ul>
            </div>
          ) : null}

          {lesson.interactive_examples.length > 0 ? (
            <div className="space-y-3 border-t border-slate-100 pt-4">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                {isBn ? "ইন্টারঅ্যাক্টিভ উদাহরণ" : "Interactive Worked Examples"}
              </h2>
              {lesson.interactive_examples.map((ex, idx) => (
                <div
                  key={idx}
                  className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs"
                >
                  <p className="font-semibold text-slate-900">{ex.title}</p>
                  <pre className="mt-2 overflow-x-auto rounded-lg bg-slate-900 p-3 font-mono text-slate-100">
                    {ex.code}
                  </pre>
                  <div className="mt-2 grid gap-2 sm:grid-cols-2">
                    <div>
                      <span className="font-medium text-slate-500">Input:</span>
                      <pre className="mt-0.5 rounded bg-white p-2 font-mono text-slate-800">
                        {ex.input_data || "(none)"}
                      </pre>
                    </div>
                    <div>
                      <span className="font-medium text-slate-500">
                        Expected Output:
                      </span>
                      <pre className="mt-0.5 rounded bg-white p-2 font-mono text-slate-800">
                        {ex.expected_output}
                      </pre>
                    </div>
                  </div>
                  <p className="mt-2 text-slate-700">
                    {isBn ? ex.explanation_bn : ex.explanation_en}
                  </p>
                </div>
              ))}
            </div>
          ) : null}

          {offlineQueuedMsg ? (
            <p
              role="status"
              aria-live="polite"
              className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs font-medium text-amber-900"
            >
              {offlineQueuedMsg}
            </p>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4">
            <p className="text-[11px] text-slate-500">
              {isBn
                ? "পড়া শেষ করলে Skill Graph-এ 'Introduced' হিসেবে সংরক্ষিত হবে; সম্পূর্ণ করতে ডানপাশের Judge0 অনুশীলন পাস করো।"
                : "Marking reading complete records 'Introduced' only—pass the Judge0 guided exercise to complete this lesson."}
            </p>
            <button
              type="button"
              disabled={markingRead || lesson.reading_completed}
              onClick={() => {
                void handleMarkReading();
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-800 transition hover:bg-indigo-100 disabled:opacity-60"
            >
              {markingRead ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <BookCheck className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>
                {lesson.reading_completed
                  ? "Reading Completed"
                  : "Mark Reading Complete"}
              </span>
            </button>
          </div>
        </article>
        )}

        {/* Right: Guided Practice Exercise + Real Judge0 Execution */}
        <section
          ref={guidedExerciseRef}
          aria-label="Guided Judge0 practice"
          className="min-w-0 space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-6"
        >
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-slate-900">
                {isBn
                  ? "নির্দেশিত প্র্যাকটিস (বিচ্ছিন্ন স্যান্ডবক্স এক্সিকিউশন)"
                  : "Guided Exercise (Isolated Sandbox Execution)"}
              </h2>
              <Badge variant="teal">Skill: {lesson.skill_slug}</Badge>
            </div>
            <p className="text-xs leading-relaxed text-slate-700">
              {isBn
                ? lesson.guided_exercise.prompt_bn
                : lesson.guided_exercise.prompt_en}
            </p>
          </div>

          <div className="overflow-hidden rounded-xl border border-slate-200">
            <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-900 px-3.5 py-2 text-xs text-white">
              <span className="font-semibold">
                {exerciseLanguageLabel} Guided Practice
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCode(lesson.guided_exercise.starter_code)}
                  className="inline-flex items-center gap-1 rounded border border-slate-700 px-2 py-1 text-slate-300 hover:bg-slate-800"
                >
                  <RotateCcw className="h-3 w-3" aria-hidden="true" />
                  <span>Reset</span>
                </button>
                <button
                  type="button"
                  disabled={running || !code.trim()}
                  onClick={() => {
                    void handleRunExercise();
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3 py-1 font-semibold text-white hover:bg-teal-500 disabled:opacity-60"
                >
                  {running ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>{running ? "Running Sandbox..." : "Run Guided Exercise"}</span>
                </button>
              </div>
            </div>
            <CodeEditor
              language={monacoLanguage}
              value={code}
              onChange={setCode}
              usePlainTextarea={usePlainEditor}
            />
          </div>

          {errorMsg ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-900"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              <span>{errorMsg}</span>
            </div>
          ) : null}

          {runResult ? (
            <div
              role="status"
              className={`space-y-3 rounded-xl border p-4 text-xs ${runResult.exercise_passed
                ? "border-emerald-300 bg-emerald-50/70"
                : "border-amber-200 bg-amber-50/70"
                }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-bold text-slate-900">
                  <CheckCircle2
                    className={`h-4 w-4 ${runResult.exercise_passed
                      ? "text-emerald-700"
                      : "text-amber-700"
                      }`}
                  />
                  <span>
                    {runResult.exercise_passed
                      ? "Lesson Completed! Guided Exercise Passed"
                      : `Not Passed Yet (${runResult.verdict})`}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge
                    variant={runResult.exercise_passed ? "emerald" : "amber"}
                  >
                    {runResult.passed_tests} / {runResult.total_tests} tests · Skill:{" "}
                    {runResult.skill_state_after}
                  </Badge>
                  {runResult.execution_provider ? (
                    <Badge
                      variant={
                        runResult.execution_provider === "onlinecompiler"
                          ? "emerald"
                          : runResult.execution_provider === "piston"
                            ? "indigo"
                            : "neutral"
                      }
                    >
                      {runResult.execution_provider === "onlinecompiler"
                        ? "Engine: OnlineCompiler Cloud"
                        : runResult.execution_provider === "piston"
                          ? "Engine: Piston Fallback"
                          : "Engine: Judge0 CE"}
                    </Badge>
                  ) : null}
                </div>
              </div>

              <div className="space-y-2">
                {runResult.case_results.map((cr, idx) => (
                  <div
                    key={idx}
                    className="rounded-lg border border-slate-200 bg-white p-2.5"
                  >
                    <div className="flex items-center justify-between font-semibold">
                      <span>{cr.name}</span>
                      <Badge variant={cr.passed ? "emerald" : "rose"}>
                        {cr.verdict}
                      </Badge>
                    </div>
                    <div className="mt-1.5 grid gap-2 sm:grid-cols-2">
                      <div>
                        <span className="text-[11px] text-slate-500">
                          Expected:
                        </span>
                        <pre className="rounded bg-slate-50 p-1.5 font-mono text-slate-800">
                          {cr.expected_output}
                        </pre>
                      </div>
                      <div>
                        <span className="text-[11px] text-slate-500">
                          Actual:
                        </span>
                        <pre className="rounded bg-slate-50 p-1.5 font-mono text-slate-800">
                          {cr.actual_output ?? "(empty)"}
                        </pre>
                      </div>
                    </div>
                    {cr.stderr ? (
                      <pre className="mt-1.5 overflow-x-auto rounded bg-rose-50 p-1.5 font-mono text-rose-900">
                        {cr.stderr}
                      </pre>
                    ) : null}
                    {cr.compile_output ? (
                      <div className="mt-1.5">
                        <span className="text-[11px] font-medium text-amber-800">
                          Compiler Output:
                        </span>
                        <pre className="mt-0.5 overflow-x-auto rounded bg-amber-50 p-1.5 font-mono text-amber-950">
                          {cr.compile_output}
                        </pre>
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>

              {runResult.exercise_passed ? (
                <div className="tf-celebrate-pop space-y-2.5 border-t border-emerald-200 pt-3">
                  {runResult.next_recommended_action ? (
                    <div className="rounded-xl border border-emerald-200 bg-white p-3.5">
                      <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700">
                        {isBn ? "পরবর্তী প্রস্তাবিত ধাপ" : "Next Recommended Activity"}
                      </p>
                      <p className="mt-1 text-sm font-bold text-slate-900">
                        {isBn
                          ? runResult.next_recommended_action.title_bn
                          : runResult.next_recommended_action.title_en}
                      </p>
                      <p className="mt-0.5 text-sm text-slate-600">
                        {isBn
                          ? runResult.next_recommended_action.reason_bn
                          : runResult.next_recommended_action.reason_en}
                      </p>
                      <div className="mt-3 flex flex-wrap gap-2">
                        <Link
                          href={runResult.next_recommended_action.href}
                          data-testid="lesson-next-activity-cta"
                          className="tf-btn-press inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-500"
                        >
                          <span>
                            {isBn
                              ? runResult.next_recommended_action.cta_label_bn
                              : runResult.next_recommended_action.cta_label_en}
                          </span>
                          <ArrowRight className="h-4 w-4" aria-hidden="true" />
                        </Link>
                        <Link
                          href="/student/lessons"
                          className="tf-btn-press inline-flex min-h-[42px] items-center rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          {isBn ? "সব লেসনে ফিরুন" : "Back to Lessons"}
                        </Link>
                      </div>
                    </div>
                  ) : null}
                  <div className="flex flex-wrap gap-2">
                    <Link
                      href="/student"
                      className="tf-btn-press inline-flex min-h-[40px] items-center rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-500"
                    >
                      View Updated Skill Graph &amp; Next Recommendation →
                    </Link>
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}
        </section>
      </div>
    </div>
  );
}
