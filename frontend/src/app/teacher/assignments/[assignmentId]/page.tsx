import { notFound } from "next/navigation";
import { TeacherAssignmentReviewClient } from "@/features/teacher/teacher-assignment-review-client";
import { ApiClientError, fetchTeacherAssignmentDetail } from "@/lib/api-client";
import { requireAuthenticatedUser } from "@/lib/auth/server-guard";

export const dynamic = "force-dynamic";

export default async function TeacherAssignmentDetailPage({
  params,
}: {
  params: Promise<{ assignmentId: string }>;
}) {
  const { assignmentId } = await params;
  const { accessToken } = await requireAuthenticatedUser({
    allowedRoles: ["teacher", "admin"],
    currentPath: `/teacher/assignments/${assignmentId}`,
  });

  let detail;
  try {
    detail = await fetchTeacherAssignmentDetail(accessToken, assignmentId);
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
    <TeacherAssignmentReviewClient
      accessToken={accessToken}
      initialDetail={detail}
    />
  );
}
