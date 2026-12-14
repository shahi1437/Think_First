import { CommunityHubClient } from "@/features/social/community-hub-client";
import { requireAuthenticatedUser } from "@/lib/auth/server-guard";

export const dynamic = "force-dynamic";

export default async function StudentCommunityPage() {
  const { accessToken } = await requireAuthenticatedUser({
    allowedRoles: ["student", "teacher", "admin"],
    currentPath: "/student/community",
  });

  return <CommunityHubClient accessToken={accessToken} />;
}
