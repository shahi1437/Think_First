import { SystemStatusCard } from "@/components/system-status-card";
import {
  fetchAdminOperationsHealth,
  fetchAdminOverview,
  fetchAdminTeacherManagement,
} from "@/lib/api-client";
import { requireAuthenticatedUser } from "@/lib/auth/server-guard";
import { AdminDashboardClient } from "@/features/admin/admin-dashboard-client";
import { Suspense } from "react";
import { DashboardOpening } from "@/features/dashboard/dashboard-opening";
import { ProfileCompletionCard } from "@/features/profile/profile-completion-card";

export const dynamic = "force-dynamic";

export default async function AdminDashboardPage() {
  const { user, accessToken } = await requireAuthenticatedUser({
    allowedRoles: ["admin"],
    currentPath: "/admin",
  });

  return (
    <div className="space-y-6">
      <ProfileCompletionCard accessToken={accessToken} userId={user.id} portal="admin" />
      <Suspense
        fallback={
          <DashboardOpening
            title={user.full_name || user.email}
            label="admin overview"
            links={[
              { href: "/admin/problems", label: "Create Problems" },
              { href: "/admin/audit", label: "Users & Activity Log" },
            ]}
          />
        }
      >
        <AdminDashboardContent
          accessToken={accessToken}
          adminName={user.full_name || user.email}
        />
      </Suspense>
      <SystemStatusCard />
    </div>
  );
}

async function AdminDashboardContent({
  accessToken,
  adminName,
}: {
  accessToken: string;
  adminName: string;
}) {
  const [overview, operationsHealth, teacherMgmt] = await Promise.all([
    fetchAdminOverview(accessToken),
    fetchAdminOperationsHealth(accessToken).catch(() => null),
    fetchAdminTeacherManagement(accessToken).catch(() => null),
  ]);

  return (
    <AdminDashboardClient
      adminName={adminName}
      overview={overview}
      operationsHealth={operationsHealth}
      accessToken={accessToken}
      initialActiveTeachers={teacherMgmt?.active_teachers ?? []}
      initialTeacherInvitations={teacherMgmt?.invitations ?? []}
    />
  );
}
