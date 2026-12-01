import { notFound } from "next/navigation";
import { StudentAssignmentDetailClient } from "@/features/student-classroom/student-assignment-detail-client";
import {
  ApiClientError,
  fetchProblemDetail,
  fetchStudentAssignmentDetail,
} from "@/lib/api-client";
import { requireAuthenticatedUser } from "@/lib/auth/server-guard";
import type { StudentProblemDetail } from "@/types/problems";

export const dynamic = "force-dynamic";

export default async function StudentAssignmentDetailPage({
  params,
}: {
  params: Promise<{ assignmentId: string }>;
}) {
  const { assignmentId } = await params;
  const { accessToken } = await requireAuthenticatedUser({
    allowedRoles: ["student", "teacher", "admin"],
    currentPath: `/student/assignments/${assignmentId}`,
  });

  let detail;
  try {
    detail = await fetchStudentAssignmentDetail(accessToken, assignmentId);
  } catch (err) {
    if (
      err instanceof ApiClientError &&
      (err.status === 404 || err.status === 403 || err.status === 422)
    ) {
      notFound();
    }
    throw err;
  }
  const problemDetails = await Promise.all(
    detail.problems.map((p) => fetchProblemDetail(accessToken, p.problem_id)),
  );
  const problemsById: Record<string, StudentProblemDetail> = Object.fromEntries(
    problemDetails.map((pd) => [pd.problem_id, pd]),
  );

  return (
    <StudentAssignmentDetailClient
      accessToken={accessToken}
      initialDetail={detail}
      problemsById={problemsById}
    />
  );
}
