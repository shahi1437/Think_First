import { BookOpen } from "lucide-react";
import { redirect } from "next/navigation";
import { LanguageSelector } from "@/components/language-selector";
import { PullToRefresh } from "@/components/pull-to-refresh";
import { Badge } from "@/components/ui/badge";
import { LessonMissionMap } from "@/features/learning/lesson-mission-map";
import { OfflineLessonsManagerBar } from "@/features/learning/offline-lesson-controls";
import {
  fetchLanguageProgressOverview,
  fetchLessons,
} from "@/lib/api-client";
import { requireAuthenticatedUser } from "@/lib/auth/server-guard";
import { getLanguageDisplayName } from "@/lib/languages";

export const dynamic = "force-dynamic";

export default async function StudentLessonsPage() {
  const { user, accessToken } = await requireAuthenticatedUser({
    allowedRoles: ["student", "teacher", "admin"],
    currentPath: "/student/lessons",
  });

  if (!user.onboarding_completed) {
    redirect("/student/onboarding");
  }

  const [languageOverview, lessons] = await Promise.all([
    fetchLanguageProgressOverview(accessToken),
    fetchLessons(accessToken),
  ]);
  const completedCount = lessons.filter(
    (lsn) => lsn.progress_status === "completed",
  ).length;
  const activeLanguageLabel = getLanguageDisplayName(
    languageOverview.active_language_slug,
  );
  const explanationLang =
    user.preferences?.preferred_explanation_language ?? "en";

  return (
    <PullToRefresh>
      <div className="space-y-6">
        <LanguageSelector
          key={languageOverview.active_language_slug}
          accessToken={accessToken}
          initialOverview={languageOverview}
          explanationLanguage={explanationLang}
          compact
        />

        <div className="tf-animate-enter rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-7">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-indigo-700">
                Guided {activeLanguageLabel} Curriculum
              </p>
              <h1 className="mt-1.5 text-3xl font-bold tracking-tight text-slate-900 sm:text-[34px]">
                {activeLanguageLabel} Guided Lessons
              </h1>
              <p className="mt-2 max-w-2xl text-base leading-relaxed text-slate-600">
                Learn {activeLanguageLabel} step-by-step in English or Bangla
                with interactive visuals, predict-the-output challenges, and
                practice exercises that really run your code.
              </p>
            </div>
            <Badge variant="indigo">
              <BookOpen className="h-4 w-4" aria-hidden="true" />
              <span className="text-sm">
                {completedCount} / {lessons.length} completed
              </span>
            </Badge>
          </div>
          {lessons.length > 0 ? (
            <div className="mt-4">
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                <div
                  className="tf-progress-fill h-full rounded-full bg-gradient-to-r from-indigo-500 to-teal-500"
                  style={{
                    width: `${Math.round((completedCount / lessons.length) * 100)}%`,
                  }}
                />
              </div>
            </div>
          ) : null}
        </div>

        <OfflineLessonsManagerBar accessToken={accessToken} />

        <LessonMissionMap
          lessons={lessons}
          accessToken={accessToken}
          activeLanguageLabel={activeLanguageLabel}
        />
      </div>
    </PullToRefresh>
  );
}
