import { SafetyReports } from "@/features/admin/safety-reports";
import { requireAuthenticatedUser } from "@/lib/auth/server-guard";

export const dynamic = "force-dynamic";

export default async function AdminReportsPage() {
  const { accessToken } = await requireAuthenticatedUser({
    allowedRoles: ["admin"],
    currentPath: "/admin/reports",
  });

  return <SafetyReports accessToken={accessToken} />;
}
