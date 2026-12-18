import { z } from "zod";
import { publicEnv } from "@/lib/env";
import {
  authHeaders,
  EXECUTION_TIMEOUT_MS,
  parseErrorResponse,
  safeFetch,
} from "@/lib/api/core";
import {
  studentAssignmentAttemptResponseSchema,
  studentAssignmentDetailViewSchema,
  studentAssignmentListItemViewSchema,
  studentEnrolledCourseViewSchema,
  type StudentAssignmentAttemptResponse,
  type StudentAssignmentDetailView,
  type StudentAssignmentFilter,
  type StudentAssignmentListItemView,
  type StudentEnrolledCourseView,
} from "@/types/classroom";

export async function fetchStudentClasses(
  accessToken: string,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<StudentEnrolledCourseView[]> {
  const response = await safeFetch(`${baseUrl}/api/v1/student/classes`, {
    headers: authHeaders(accessToken),
    cache: "no-store",
  });
  if (!response.ok) throw await parseErrorResponse(response);
  return z.array(studentEnrolledCourseViewSchema).parse(await response.json());
}

export async function joinStudentClass(
  accessToken: string,
  inviteCode: string,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<StudentEnrolledCourseView> {
  const response = await safeFetch(`${baseUrl}/api/v1/student/classes/join`, {
    method: "POST",
    headers: authHeaders(accessToken, true),
    body: JSON.stringify({ invite_code: inviteCode }),
  });
  if (!response.ok) throw await parseErrorResponse(response);
  return studentEnrolledCourseViewSchema.parse(await response.json());
}

export async function leaveStudentClass(
  accessToken: string,
  courseId: string,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<void> {
  const response = await safeFetch(
    `${baseUrl}/api/v1/student/classes/${courseId}/leave`,
    {
      method: "POST",
      headers: authHeaders(accessToken),
    },
  );
  if (!response.ok) throw await parseErrorResponse(response);
}

export async function fetchStudentAssignments(
  accessToken: string,
  statusFilter: StudentAssignmentFilter = "all",
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<StudentAssignmentListItemView[]> {
  const response = await safeFetch(
    `${baseUrl}/api/v1/student/assignments?status=${encodeURIComponent(statusFilter)}`,
    {
      headers: authHeaders(accessToken),
      cache: "no-store",
    },
  );
  if (!response.ok) throw await parseErrorResponse(response);
  return z
    .array(studentAssignmentListItemViewSchema)
    .parse(await response.json());
}

export async function fetchStudentAssignmentDetail(
  accessToken: string,
  assignmentId: string,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<StudentAssignmentDetailView> {
  const response = await safeFetch(
    `${baseUrl}/api/v1/student/assignments/${assignmentId}`,
    {
      headers: authHeaders(accessToken),
      cache: "no-store",
    },
  );
  if (!response.ok) throw await parseErrorResponse(response);
  return studentAssignmentDetailViewSchema.parse(await response.json());
}

export async function submitStudentAssignment(
  accessToken: string,
  assignmentId: string,
  payload: {
    problem_id: string;
    language_slug?: string;
    source_code: string;
    student_notes?: string;
    hints_used?: number;
  },
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<StudentAssignmentAttemptResponse> {
  const response = await safeFetch(
    `${baseUrl}/api/v1/student/assignments/${assignmentId}/submit`,
    {
      method: "POST",
      headers: authHeaders(accessToken, true),
      body: JSON.stringify({
        problem_id: payload.problem_id,
        language_slug: payload.language_slug ?? "python",
        source_code: payload.source_code,
        student_notes: payload.student_notes ?? "",
        hints_used: payload.hints_used ?? 0,
      }),
    },
    EXECUTION_TIMEOUT_MS,
  );
  if (!response.ok) throw await parseErrorResponse(response);
  return studentAssignmentAttemptResponseSchema.parse(await response.json());
}

// =============================================================================
// Phase 8: Advanced Admin Studio, Curriculum Governance, Diagnostics & Audit
// =============================================================================
