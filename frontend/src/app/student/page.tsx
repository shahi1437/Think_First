import { redirect } from "next/navigation";
import { Suspense } from "react";
import { IdleRoutePrefetcher } from "@/components/idle-route-prefetcher";
import { DashboardOpening } from "@/features/dashboard/dashboard-opening";
import { ProfileCompletionCard } from "@/features/profile/profile-completion-card";
import { DashboardSectionState } from "@/features/dashboard/dashboard-section-state";
import { LearningDashboardClient } from "@/features/learning/learning-dashboard-client";
import {
  BackendUnavailableError,
  fetchDebuggingTimeline,
  fetchLearningDashboard,
  fetchStudentDashboardBundle,
  fetchVerifiedLearningProgress,
} from "@/lib/api-client";
import { requireAuthenticatedUser } from "@/lib/auth/server-guard";
import type { DebuggingTimelineResponseView, VerifiedLearningProgressView } from "@/types/growth";

export const dynamic = "force-dynamic";

const learningLinks = [
  { href: "/student/lessons", label: "Open lessons" },
  { href: "/student/problems", label: "Open Problem Bank" },
];

async function StudentProgress({
  accessToken,
  studentName,
  language,
  verifiedProgressRequest,
  debuggingTimelineRequest,
}: {
  accessToken: string;
  studentName: string;
  language: "en" | "bn";
  verifiedProgressRequest: Promise<VerifiedLearningProgressView | null>;
  debuggingTimelineRequest: Promise<DebuggingTimelineResponseView | null>;
}) {
  const bundle = await fetchStudentDashboardBundle(accessToken).catch((error: unknown) => {
    if (error instanceof BackendUnavailableError) return undefined;
    return null;
  });
  const dashboard = bundle
    ? bundle.dashboard
    : bundle === null
      ? await fetchLearningDashboard(accessToken).catch(() => null)
      : null;

  if (!dashboard) {
    return (
      <DashboardOpening
        title={language === "bn" ? `স্বাগতম, ${studentName}` : `Welcome back, ${studentName}`}
        label="learning dashboard"
        links={learningLinks}
        failed
      />
    );
  }

  const dna = bundle?.dna_profile;
  const plan = bundle?.daily_plan_workspace.active_plan;
  const retention = bundle?.retention_overview;

  return (
    <>
      <LearningDashboardClient
        key={dashboard.language_slug}
        accessToken={accessToken}
        studentName={studentName}
        initialDashboard={dashboard}
        languageOverview={bundle?.language_overview}
        initialLanguage={language}
        dnaSummary={dna ? {
          verifiedCount: dna.dimensions.filter((dimension) => dimension.evidence_band === "verified").length,
          totalDimensions: dna.dimensions.length,
          strengths: dna.strengths,
        } : undefined}
        dailyPlanSummary={plan ? {
          completedTasks: plan.completed_tasks,
          totalTasks: plan.total_tasks,
          availableMinutes: plan.available_minutes,
          versionNumber: plan.version_number,
        } : undefined}
        retentionSummary={retention ? {
          dueCount: retention.due_count,
          scheduledCount: retention.schedules.length,
          retainedSkillsCount: retention.retained_skills_count,
        } : undefined}
        verifiedProgressRequest={verifiedProgressRequest}
        debuggingTimelineRequest={debuggingTimelineRequest}
        classroomSummary={bundle ? {
          enrolledCount: bundle.enrolled_classes.filter((course) => course.membership_status === "active").length,
          pendingAssignmentsCount: bundle.student_assignments.filter(
            (assignment) => assignment.workflow_status !== "graded" && assignment.workflow_status !== "submitted",
          ).length,
          totalAssignmentsCount: bundle.student_assignments.length,
          recentClasses: bundle.enrolled_classes.slice(0, 3).map((course) => ({
            courseId: course.course_id,
            code: course.code,
            title: course.title,
            status: course.membership_status,
          })),
        } : undefined}
      />
      {!bundle && <DashboardSectionState label="dashboard summaries" failed />}
    </>
  );
}

export default async function StudentDashboardPage({
  searchParams,
}: {
  searchParams?: Promise<{ error?: string }>;
}) {
  const params = searchParams ? await searchParams : {};
  const { user, accessToken } = await requireAuthenticatedUser({
    allowedRoles: ["student", "teacher", "admin"],
    currentPath: "/student",
  });

  if (!user.onboarding_completed) {
    redirect("/student/onboarding");
  }

  const studentName = user.full_name || user.email;
  const language = user.preferences?.preferred_explanation_language ?? "en";
  const verifiedProgressRequest = fetchVerifiedLearningProgress(accessToken).catch(() => null);
  const debuggingTimelineRequest = fetchDebuggingTimeline(accessToken, { limit: 4 }).catch(() => null);

  return (
    <div className="space-y-4">
      <IdleRoutePrefetcher
        routes={["/student/lessons", "/student/problems", "/student/daily-plan"]}
      />
      <ProfileCompletionCard accessToken={accessToken} userId={user.id} portal="student" />
      {params.error === "forbidden" ? (
        <div
          role="alert"
          className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
        >
          Access denied for the requested Teacher/Admin portal: your current
          account only holds{" "}
          <span className="font-mono font-semibold">
            {user.roles.join(", ")}
          </span>{" "}
          permissions. An authorized Admin must grant Teacher or Admin access
          first.
        </div>
      ) : null}
      <Suspense fallback={<DashboardOpening
        title={language === "bn" ? `স্বাগতম, ${studentName}` : `Welcome back, ${studentName}`}
        label="learning dashboard"
        links={learningLinks}
      />}>
        <StudentProgress
          accessToken={accessToken}
          studentName={studentName}
          language={language}
          verifiedProgressRequest={verifiedProgressRequest}
          debuggingTimelineRequest={debuggingTimelineRequest}
        />
      </Suspense>
    </div>
  );
}
