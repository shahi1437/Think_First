import type { ReactNode } from "react";
import { AppShell } from "@/components/app-shell";
import { ServiceUnavailableState } from "@/components/service-unavailable-state";
import { BackendUnavailableError } from "@/lib/api-client";
import { requireAuthenticatedUser } from "@/lib/auth/server-guard";
import { isFeatureEnabled } from "@/lib/feature-flags";

export const dynamic = "force-dynamic";

export default async function StudentLayout({
  children,
}: {
  children: ReactNode;
}) {
  let user;
  let accessToken;
  try {
    ({ user, accessToken } = await requireAuthenticatedUser({
      allowedRoles: ["student", "teacher", "admin"],
      currentPath: "/student",
    }));
  } catch (err) {
    if (err instanceof BackendUnavailableError) {
      return (
        <main className="min-h-screen bg-[#f7f8fa] text-slate-900 dark:bg-[#070d1a] dark:text-slate-100">
          <ServiceUnavailableState />
        </main>
      );
    }
    throw err;
  }

  return (
    <AppShell
      user={user}
      accessToken={accessToken}
      activeRole="student"
      navLinks={[
        { href: "/student", label: "Dashboard" },
        { href: "/student/classes", label: "My Classes" },
        { href: "/student/assignments", label: "Assignments" },
        { href: "/student/daily-plan", label: "Today’s Tasks" },
        { href: "/student/lessons", label: "Lessons" },
        { href: "/student/diagnostic", label: "Level Test" },
        { href: "/student/problems", label: "Practice" },
        { href: "/student/dna", label: "My Skills" },
        { href: "/student/retention", label: "Quick Review" },
        { href: "/student/history", label: "Past Work" },
        ...(isFeatureEnabled("FF_SOCIAL")
          ? [{ href: "/student/community", label: "Groups" }]
          : []),
        { href: "/student/settings", label: "Settings" },
      ]}
    >
      {children}
    </AppShell>
  );
}
