import { ProfileEditor } from "@/features/profile/profile-editor";
import { requireAuthenticatedUser } from "@/lib/auth/server-guard";

export default async function ProfilePage({
  searchParams,
}: {
  searchParams?: Promise<{ edit?: string }>;
}) {
  const params = searchParams ? await searchParams : {};
  const { accessToken } = await requireAuthenticatedUser({
    allowedRoles: ["admin"],
    currentPath: "/admin/profile",
  });
  return <ProfileEditor portal="admin" accessToken={accessToken} initialEditing={params.edit === "1"} />;
}
