import { SystemOperations } from "@/features/admin/system-operations";
import { requireAuthenticatedUser } from "@/lib/auth/server-guard";

export const dynamic = "force-dynamic";

export default async function AdminOperationsPage() {
  await requireAuthenticatedUser({
    allowedRoles: ["admin"],
    currentPath: "/admin/operations",
  });

  return <SystemOperations />;
}
