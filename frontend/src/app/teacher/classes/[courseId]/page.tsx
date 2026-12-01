import { notFound } from "next/navigation";
import { TeacherClassDetailClient } from "@/features/teacher/teacher-class-detail-client";
import { ApiClientError, fetchTeacherClassDetail } from "@/lib/api-client";
import { requireAuthenticatedUser } from "@/lib/auth/server-guard";

export const dynamic = "force-dynamic";

export default async function TeacherClassDetailPage({
  params,
}: {
  params: Promise<{ courseId: string }>;
}) {
  const { courseId } = await params;
  const { accessToken } = await requireAuthenticatedUser({
    allowedRoles: ["teacher", "admin"],
    currentPath: `/teacher/classes/${courseId}`,
  });

  let detail;
  try {
    detail = await fetchTeacherClassDetail(accessToken, courseId);
  } catch (err) {
    if (
      err instanceof ApiClientError &&
      (err.status === 404 || err.status === 403 || err.status === 422)
    ) {
      notFound();
    }
    throw err;
  }

  return (
    <TeacherClassDetailClient
      accessToken={accessToken}
      initialDetail={detail}
    />
  );
}
