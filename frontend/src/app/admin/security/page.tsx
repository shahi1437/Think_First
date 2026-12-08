import { SecurityConsole } from "@/features/admin/security-console";
import type { AdminFeed } from "@/features/admin/admin-console";
import type { PortalDenial } from "@/features/admin/security-contract";
import { fetchAdminAuditLogs } from "@/lib/api-client";
import { requireAuthenticatedUser } from "@/lib/auth/server-guard";

export const dynamic = "force-dynamic";

export default async function AdminSecurityPage() {
  const { accessToken } = await requireAuthenticatedUser({
    allowedRoles: ["admin"],
    currentPath: "/admin/security",
  });

  let portalDenials: AdminFeed<readonly PortalDenial[]>;
  try {
    const { items } = await fetchAdminAuditLogs(accessToken, {
      action_prefix: "auth.portal_denied",
      limit: 50,
    });
    portalDenials = {
      status: "ready",
      data: items
        .filter((event) => event.action === "auth.portal_denied" && event.target_type === "portal")
        .map(({ id, created_at, actor_email, target_id }) => ({
          id,
          occurredAt: created_at,
          accountEmail: actor_email ?? null,
          portal:
            target_id === "student" || target_id === "teacher" || target_id === "admin"
              ? target_id
              : null,
        })),
    };
  } catch {
    portalDenials = { status: "error" };
  }

  return <SecurityConsole accessToken={accessToken} portalDenials={portalDenials} />;
}
