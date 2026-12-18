import { BadgeShelfAndShareCard } from "@/features/profile/badge-shelf-and-share-card";
import { ProfileEditor } from "@/features/profile/profile-editor";
import { StudentCertificatesSection } from "@/features/profile/student-certificates-section";
import { requireAuthenticatedUser } from "@/lib/auth/server-guard";

export default async function ProfilePage({
  searchParams,
}: {
  searchParams?: Promise<{ edit?: string }>;
}) {
  const params = searchParams ? await searchParams : {};
  const { user, accessToken } = await requireAuthenticatedUser({
    allowedRoles: ["student"],
    currentPath: "/student/profile",
  });
  return (
    <div className="space-y-6">
      <ProfileEditor
        portal="student"
        accessToken={accessToken}
        initialEditing={params.edit === "1"}
      />
      <BadgeShelfAndShareCard
        accessToken={accessToken}
        displayName={user.full_name || user.email}
      />
      <StudentCertificatesSection accessToken={accessToken} />
    </div>
  );
}
