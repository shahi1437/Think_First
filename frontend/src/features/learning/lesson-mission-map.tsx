"use client";

import {
  ArrowRight,
  CheckCircle2,
  Clock,
  Lock,
  Map as MapIcon,
  LayoutGrid,
  PlayCircle,
} from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { LessonOfflineButton } from "@/features/learning/offline-lesson-controls";
import { useT } from "@/i18n/provider";
import { isFeatureEnabled } from "@/lib/feature-flags";
import type { LessonSummaryView } from "@/types/learning";

interface LessonMissionMapProps {
  lessons: LessonSummaryView[];
  accessToken: string;
  activeLanguageLabel: string;
}

export function LessonMissionMap({
  lessons,
  accessToken,
  activeLanguageLabel,
}: LessonMissionMapProps) {
  const { isBn, t } = useT();
  const [viewMode, setViewMode] = useState<"map" | "grid">(
    isFeatureEnabled("FF_LESSON_PLAYER") ? "map" : "grid",
  );

  const firstActiveIndex = lessons.findIndex(
    (l) => l.progress_status !== "completed" && l.prerequisites_met,
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <svg
            width="28"
            height="28"
            viewBox="0 0 28 28"
            fill="none"
            aria-hidden="true"
            className="shrink-0"
          >
            <rect width="28" height="28" rx="8" className="fill-indigo-600/15" />
            <path
              d="M7 20C9.5 16 12 16 14 13C16 10 18.5 10 21 7"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              className="text-indigo-600 dark:text-indigo-400"
            />
            <circle cx="7" cy="20" r="2.5" className="fill-emerald-500" />
            <circle cx="14" cy="13" r="2.5" className="fill-indigo-500" />
            <circle cx="21" cy="7" r="2.5" className="fill-teal-500" />
          </svg>
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              {t("lessons.missionMap")} · {activeLanguageLabel}
            </h2>
          </div>
        </div>

        <div
          role="group"
          aria-label="Lesson view layout"
          className="inline-flex rounded-xl border border-slate-200 bg-slate-100/80 p-0.5 text-xs dark:border-slate-700 dark:bg-slate-800"
        >
          <button
            type="button"
            onClick={() => setViewMode("map")}
            aria-pressed={viewMode === "map"}
            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 font-semibold ${
              viewMode === "map"
                ? "bg-white text-indigo-700 shadow-xs dark:bg-indigo-600 dark:text-white"
                : "text-slate-600 dark:text-slate-300"
            }`}
          >
            <MapIcon className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{isBn ? "লেসনের ম্যাপ" : "Lesson Map"}</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode("grid")}
            aria-pressed={viewMode === "grid"}
            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 font-semibold ${
              viewMode === "grid"
                ? "bg-white text-indigo-700 shadow-xs dark:bg-indigo-600 dark:text-white"
                : "text-slate-600 dark:text-slate-300"
            }`}
          >
            <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{isBn ? "কার্ড তালিকা" : "Cards"}</span>
          </button>
        </div>
      </div>

      {viewMode === "map" ? (
        <ol
          data-testid="lesson-mission-map"
          className="relative space-y-4 before:absolute before:top-6 before:bottom-6 before:left-5 before:w-0.5 before:bg-slate-200 dark:before:bg-slate-800"
        >
          {lessons.map((lesson, idx) => {
            const isCompleted = lesson.progress_status === "completed";
            const isLocked = !lesson.prerequisites_met && !isCompleted;
            const isCurrent = idx === firstActiveIndex;

            return (
              <li
                key={lesson.lesson_id}
                className="relative flex items-start gap-4 pl-1"
              >
                <div
                  aria-hidden="true"
                  className={`relative z-10 mt-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-2 font-mono text-xs font-bold transition-transform ${
                    isCompleted
                      ? "border-emerald-500 bg-emerald-500 text-white"
                      : isCurrent
                        ? "border-indigo-600 bg-indigo-600 text-white ring-4 ring-indigo-500/20"
                        : isLocked
                          ? "border-slate-300 bg-slate-100 text-slate-400 dark:border-slate-700 dark:bg-slate-900"
                          : "border-indigo-300 bg-white text-indigo-700 dark:border-indigo-500/50 dark:bg-slate-900 dark:text-indigo-300"
                  }`}
                >
                  {isCompleted ? (
                    <CheckCircle2 className="h-4 w-4" />
                  ) : isLocked ? (
                    <Lock className="h-3.5 w-3.5" />
                  ) : isCurrent ? (
                    <PlayCircle className="h-4 w-4" />
                  ) : (
                    lesson.display_order
                  )}
                </div>

                <article
                  className={`tf-card-interactive flex-1 rounded-2xl border p-4 shadow-xs transition sm:p-5 ${
                    isCurrent
                      ? "border-indigo-400 bg-indigo-50/40 dark:border-indigo-500/60 dark:bg-indigo-950/20"
                      : isLocked
                        ? "border-slate-200/80 bg-slate-50/60 opacity-80 dark:border-slate-800 dark:bg-slate-900/50"
                        : "border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge
                        variant={
                          isCompleted
                            ? "emerald"
                            : isCurrent
                              ? "indigo"
                              : isLocked
                                ? "neutral"
                                : "teal"
                        }
                      >
                        {isCompleted
                          ? t("lessons.completed")
                          : isCurrent
                            ? t("lessons.current")
                            : isLocked
                              ? t("lessons.locked")
                              : `${isBn ? "পাঠ" : "Lesson"} ${lesson.display_order}`}
                      </Badge>
                      <Badge variant="teal">{lesson.skill_slug}</Badge>
                    </div>
                    <span className="inline-flex items-center gap-1 text-xs text-slate-600 dark:text-slate-300">
                      <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                      {lesson.estimated_minutes} min
                    </span>
                  </div>

                  <h3 className="mt-2 text-base font-bold text-slate-950 dark:text-white">
                    {isBn ? lesson.title_bn : lesson.title_en}
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                    {isBn ? lesson.summary_bn : lesson.summary_en}
                  </p>

                  <div className="mt-3.5 flex flex-wrap items-center gap-2">
                    <Link
                      href={`/student/lessons/${lesson.slug}`}
                      className={`tf-btn-press inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition ${
                        isCurrent
                          ? "bg-indigo-600 text-white hover:bg-indigo-500"
                          : "bg-[#0b1221] text-white hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700"
                      }`}
                    >
                      <span>
                        {isCompleted
                          ? isBn
                            ? "পুনরায় দেখুন"
                            : "Review Lesson"
                          : isBn
                            ? "পাঠ শুরু করুন"
                            : "Open Lesson & Practice"}
                      </span>
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                    <LessonOfflineButton
                      accessToken={accessToken}
                      slug={lesson.slug}
                      compact
                    />
                  </div>
                </article>
              </li>
            );
          })}
        </ol>
      ) : (
        <div className="grid gap-5 md:grid-cols-2">
          {lessons.map((lesson) => (
            <article
              key={lesson.lesson_id}
              className="tf-card-interactive flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-6 shadow-sm hover:border-indigo-300 dark:border-slate-800 dark:bg-slate-900"
            >
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                    Lesson {lesson.display_order}
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge
                      variant={
                        lesson.progress_status === "completed"
                          ? "emerald"
                          : lesson.progress_status === "in_progress"
                            ? "indigo"
                            : "neutral"
                      }
                    >
                      {lesson.progress_status === "completed" ? (
                        <CheckCircle2
                          className="h-3.5 w-3.5"
                          aria-hidden="true"
                        />
                      ) : null}
                      <span className="capitalize">
                        {lesson.progress_status.replaceAll("_", " ")}
                      </span>
                    </Badge>
                    <Badge variant="teal">{lesson.skill_slug}</Badge>
                  </div>
                </div>
                <h3 className="mt-3 text-lg font-bold text-slate-900 dark:text-white">
                  {isBn ? lesson.title_bn : lesson.title_en}
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                  {isBn ? lesson.summary_bn : lesson.summary_en}
                </p>
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-2 pt-2">
                <Link
                  href={`/student/lessons/${lesson.slug}`}
                  className="tf-btn-press inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#0b1221] px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  <span>
                    {lesson.progress_status === "completed"
                      ? isBn
                        ? "পুনরায় দেখুন"
                        : "Review Lesson"
                      : isBn
                        ? "পাঠ ও অনুশীলন খুলুন"
                        : "Open Lesson & Practice"}
                  </span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
                <LessonOfflineButton
                  accessToken={accessToken}
                  slug={lesson.slug}
                  compact
                />
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
