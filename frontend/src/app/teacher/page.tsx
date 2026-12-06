import { TeacherDashboardClient } from "@/features/teacher/teacher-dashboard-client";
import { DashboardOpening } from "@/features/dashboard/dashboard-opening";
import { ProfileCompletionCard } from "@/features/profile/profile-completion-card";
import { fetchTeacherDashboard } from "@/lib/api-client";
import { requireAuthenticatedUser } from "@/lib/auth/server-guard";
import { Suspense } from "react";

export const dynamic = "force-dynamic";

export default async function TeacherDashboardPage({
  searchParams,
}: {
  searchParams?: Promise<{ error?: string }>;
}) {
  const params = searchParams ? await searchParams : {};
  const { user, accessToken } = await requireAuthenticatedUser({
    allowedRoles: ["teacher", "admin"],
    currentPath: "/teacher",
  });

  return (
    <div className="space-y-4">
      <ProfileCompletionCard accessToken={accessToken} userId={user.id} portal="teacher" />
      {params.error === "forbidden" ? (
        <div
          role="alert"
          className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
        >
          Access denied for the requested Admin-only route: your current account
          holds{" "}
          <span className="font-mono font-semibold">
            {user.roles.join(", ")}
          </span>{" "}
          permissions.
        </div>
      ) : null}
      <Suspense
        fallback={
          <DashboardOpening
            title={user.full_name || user.email}
            label="teacher dashboard"
            links={[
              { href: "/teacher/classes", label: "Open classes" },
              { href: "/teacher/assignments", label: "Open assignments" },
            ]}
          />
        }
      >
        <TeacherDashboardContent
          accessToken={accessToken}
          teacherName={user.full_name || user.email}
          language={user.preferences?.preferred_explanation_language ?? "en"}
        />
      </Suspense>
    </div>
  );
}

async function TeacherDashboardContent({
  accessToken,
  teacherName,
  language,
}: {
  accessToken: string;
  teacherName: string;
  language: "en" | "bn";
}) {
  const dashboard = await fetchTeacherDashboard(accessToken);
  return (
    <TeacherDashboardClient
      teacherName={teacherName}
      initialDashboard={dashboard}
      initialLanguage={language}
    />
  );
}
