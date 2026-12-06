import { ProfileEditor } from "@/features/profile/profile-editor";
import { requireAuthenticatedUser } from "@/lib/auth/server-guard";

export default async function ProfilePage({
  searchParams,
}: {
  searchParams?: Promise<{ edit?: string }>;
}) {
  const params = searchParams ? await searchParams : {};
  const { accessToken } = await requireAuthenticatedUser({
    allowedRoles: ["student"],
    currentPath: "/student/profile",
  });
  return <ProfileEditor portal="student" accessToken={accessToken} initialEditing={params.edit === "1"} />;
}
