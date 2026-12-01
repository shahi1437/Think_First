import { AdminProblemStudio } from "@/features/admin/problem-studio";
import { fetchAdminProblems } from "@/lib/api-client";
import { requireAuthenticatedUser } from "@/lib/auth/server-guard";

interface AdminProblemsPageProps {
  searchParams?: Promise<{ problem?: string | string[] }>;
}

export default async function AdminProblemsPage({
  searchParams,
}: AdminProblemsPageProps) {
  const { accessToken } = await requireAuthenticatedUser({
    allowedRoles: ["admin"],
    currentPath: "/admin/problems",
  });

  const resolvedParams = searchParams ? await searchParams : undefined;
  const rawProblemParam = resolvedParams?.problem;
  const initialSelectedProblemId =
    typeof rawProblemParam === "string" && rawProblemParam.trim().length > 0
      ? rawProblemParam.trim()
      : undefined;

  const initial = await fetchAdminProblems(accessToken, { limit: 100 });

  return (
    <AdminProblemStudio
      accessToken={accessToken}
      initialProblems={initial.items}
      initialSelectedProblemId={initialSelectedProblemId}
    />
  );
}
