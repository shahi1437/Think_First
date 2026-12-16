import { z } from "zod";
import { publicEnv } from "@/lib/env";
import {
  authHeaders,
  EXECUTION_TIMEOUT_MS,
  parseErrorResponse,
  safeFetch,
} from "@/lib/api/core";
import {
  adminAuditLogItemSchema,
  adminCurriculumValidateResponseSchema,
  adminDashboardOverviewSchema,
  adminDiagnosticQuestionDetailSchema,
  adminLessonDetailViewSchema,
  adminOperationsHealthSchema,
  adminUserSummarySchema,
  knowledgeDocumentSchema,
  teacherInvitationMutationResponseSchema,
  teacherLookupResponseSchema,
  teacherManagementOverviewSchema,
  type AdminAuditLogItem,
  type AdminCurriculumValidateResponse,
  type AdminDashboardOverview,
  type AdminDiagnosticQuestionDetail,
  type AdminLessonDetailView,
  type AdminOperationsHealth,
  type AdminUserSummary,
  type KnowledgeDocumentItem,
  type TeacherInvitationMutationResponse,
  type TeacherLookupResponse,
  type TeacherManagementOverview,
} from "@/types/admin";
import {
  learningTrackViewSchema,
  lessonSummaryViewSchema,
  type LearningTrackView,
  type LessonSummaryView,
} from "@/types/learning";
import {
  adminProblemArchiveResponseSchema,
  adminProblemDetailSchema,
  adminProblemVersionsResponseSchema,
  adminValidationReportSchema,
  languageItemSchema,
  paginatedAdminProblemsSchema,
  type AdminProblemArchiveResponse,
  type AdminProblemDetail,
  type AdminProblemListItem,
  type AdminProblemVersionsResponse,
  type AdminValidationReport,
  type ProblemStatus,
} from "@/types/problems";

export async function fetchAdminProblems(
  accessToken: string,
  params?: { status?: ProblemStatus | ""; search?: string; limit?: number },
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<{ items: AdminProblemListItem[]; total: number }> {
  const query = new URLSearchParams();
  if (params?.status) query.set("status", params.status);
  if (params?.search) query.set("search", params.search);
  if (params?.limit) query.set("limit", String(params.limit));
  const qs = query.toString();
  const response = await safeFetch(
    `${baseUrl}/api/v1/admin/problems${qs ? `?${qs}` : ""}`,
    {
      headers: authHeaders(accessToken),
      cache: "no-store",
    },
  );
  if (!response.ok) throw await parseErrorResponse(response);
  return paginatedAdminProblemsSchema.parse(await response.json());
}

export async function fetchAdminProblemDetail(
  accessToken: string,
  problemId: string,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<AdminProblemDetail> {
  const response = await safeFetch(`${baseUrl}/api/v1/admin/problems/${problemId}`, {
    headers: authHeaders(accessToken),
    cache: "no-store",
  });
  if (!response.ok) throw await parseErrorResponse(response);
  return adminProblemDetailSchema.parse(await response.json());
}

export async function createAdminProblem(
  accessToken: string,
  payload: Record<string, unknown>,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<AdminProblemDetail> {
  const response = await safeFetch(`${baseUrl}/api/v1/admin/problems`, {
    method: "POST",
    headers: authHeaders(accessToken, true),
    body: JSON.stringify(payload),
  });
  if (!response.ok) throw await parseErrorResponse(response);
  return adminProblemDetailSchema.parse(await response.json());
}

export async function updateAdminProblem(
  accessToken: string,
  problemId: string,
  payload: Record<string, unknown>,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<AdminProblemDetail> {
  const response = await safeFetch(`${baseUrl}/api/v1/admin/problems/${problemId}`, {
    method: "PATCH",
    headers: authHeaders(accessToken, true),
    body: JSON.stringify(payload),
  });
  if (!response.ok) throw await parseErrorResponse(response);
  return adminProblemDetailSchema.parse(await response.json());
}

export async function validateAdminProblem(
  accessToken: string,
  problemId: string,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<AdminValidationReport> {
  const response = await safeFetch(
    `${baseUrl}/api/v1/admin/problems/${problemId}/validate`,
    {
      method: "POST",
      headers: authHeaders(accessToken),
    },
    EXECUTION_TIMEOUT_MS,
  );
  if (!response.ok) throw await parseErrorResponse(response);
  return adminValidationReportSchema.parse(await response.json());
}

export async function approveAdminProblem(
  accessToken: string,
  problemId: string,
  notes: string,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<AdminProblemDetail> {
  const response = await safeFetch(
    `${baseUrl}/api/v1/admin/problems/${problemId}/approve`,
    {
      method: "POST",
      headers: authHeaders(accessToken, true),
      body: JSON.stringify({ notes }),
    },
  );
  if (!response.ok) throw await parseErrorResponse(response);
  return adminProblemDetailSchema.parse(await response.json());
}

export async function publishAdminProblem(
  accessToken: string,
  problemId: string,
  notes: string,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<AdminProblemDetail> {
  const response = await safeFetch(
    `${baseUrl}/api/v1/admin/problems/${problemId}/publish`,
    {
      method: "POST",
      headers: authHeaders(accessToken, true),
      body: JSON.stringify({ notes }),
    },
  );
  if (!response.ok) throw await parseErrorResponse(response);
  return adminProblemDetailSchema.parse(await response.json());
}

export async function syncAdminLanguages(
  accessToken: string,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<{ synced_count: number; languages: z.infer<typeof languageItemSchema>[] }> {
  const response = await safeFetch(`${baseUrl}/api/v1/admin/languages/sync`, {
    method: "POST",
    headers: authHeaders(accessToken),
  });
  if (!response.ok) throw await parseErrorResponse(response);
  return z
    .object({
      synced_count: z.number().int(),
      languages: z.array(languageItemSchema),
    })
    .parse(await response.json());
}

// --- Phase 4: AI Mentor, ML Diagnosis, RAG & Independent Transfer Verification ---

export async function fetchAdminOverview(
  accessToken: string,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<AdminDashboardOverview> {
  const response = await safeFetch(`${baseUrl}/api/v1/admin/overview`, {
    headers: authHeaders(accessToken),
    cache: "no-store",
  });
  if (!response.ok) throw await parseErrorResponse(response);
  return adminDashboardOverviewSchema.parse(await response.json());
}

export async function fetchAdminAuditLogs(
  accessToken: string,
  params?: {
    action_prefix?: string;
    target_type?: string;
    limit?: number;
    signal?: AbortSignal;
  },
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
  signal?: AbortSignal,
): Promise<{ items: AdminAuditLogItem[]; total: number }> {
  const sp = new URLSearchParams();
  if (params?.action_prefix) sp.set("action_prefix", params.action_prefix);
  if (params?.target_type) sp.set("target_type", params.target_type);
  if (params?.limit) sp.set("limit", String(params.limit));
  const qs = sp.toString();
  const response = await safeFetch(
    `${baseUrl}/api/v1/admin/audit-logs${qs ? `?${qs}` : ""}`,
    {
      headers: authHeaders(accessToken),
      cache: "no-store",
      signal: params?.signal ?? signal,
    },
  );
  if (!response.ok) throw await parseErrorResponse(response);
  return z
    .object({
      items: z.array(adminAuditLogItemSchema),
      total: z.number().int(),
    })
    .parse(await response.json());
}

export async function submitAdminProblemForReview(
  accessToken: string,
  problemId: string,
  notes: string,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<AdminProblemDetail> {
  const response = await safeFetch(
    `${baseUrl}/api/v1/admin/problems/${problemId}/submit-review`,
    {
      method: "POST",
      headers: authHeaders(accessToken, true),
      body: JSON.stringify({ notes }),
    },
  );
  if (!response.ok) throw await parseErrorResponse(response);
  return adminProblemDetailSchema.parse(await response.json());
}

export async function rejectAdminProblem(
  accessToken: string,
  problemId: string,
  notes: string,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<AdminProblemDetail> {
  const response = await safeFetch(
    `${baseUrl}/api/v1/admin/problems/${problemId}/reject`,
    {
      method: "POST",
      headers: authHeaders(accessToken, true),
      body: JSON.stringify({ notes }),
    },
  );
  if (!response.ok) throw await parseErrorResponse(response);
  return adminProblemDetailSchema.parse(await response.json());
}

export async function archiveAdminProblem(
  accessToken: string,
  problemId: string,
  notes: string,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<AdminProblemArchiveResponse> {
  const response = await safeFetch(
    `${baseUrl}/api/v1/admin/problems/${problemId}/archive`,
    {
      method: "POST",
      headers: authHeaders(accessToken, true),
      body: JSON.stringify({ notes }),
    },
  );
  if (!response.ok) throw await parseErrorResponse(response);
  return adminProblemArchiveResponseSchema.parse(await response.json());
}

export async function fetchAdminProblemVersions(
  accessToken: string,
  problemId: string,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<AdminProblemVersionsResponse> {
  const response = await safeFetch(
    `${baseUrl}/api/v1/admin/problems/${problemId}/versions`,
    {
      headers: authHeaders(accessToken),
      cache: "no-store",
    },
  );
  if (!response.ok) throw await parseErrorResponse(response);
  return adminProblemVersionsResponseSchema.parse(await response.json());
}

export async function fetchAdminTracks(
  accessToken: string,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<LearningTrackView[]> {
  const response = await safeFetch(`${baseUrl}/api/v1/admin/learning/tracks`, {
    headers: authHeaders(accessToken),
    cache: "no-store",
  });
  if (!response.ok) throw await parseErrorResponse(response);
  return z.array(learningTrackViewSchema).parse(await response.json());
}

export async function updateAdminTrack(
  accessToken: string,
  trackSlug: string,
  payload: {
    title_en: string;
    title_bn: string;
    summary_en: string;
    summary_bn: string;
    recommended_focus_skills: string[];
  },
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<LearningTrackView> {
  const response = await safeFetch(
    `${baseUrl}/api/v1/admin/learning/tracks/${trackSlug}`,
    {
      method: "PATCH",
      headers: authHeaders(accessToken, true),
      body: JSON.stringify(payload),
    },
  );
  if (!response.ok) throw await parseErrorResponse(response);
  return learningTrackViewSchema.parse(await response.json());
}

export async function fetchAdminLessons(
  accessToken: string,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<AdminLessonDetailView[]> {
  const response = await safeFetch(`${baseUrl}/api/v1/admin/learning/lessons`, {
    headers: authHeaders(accessToken),
    cache: "no-store",
  });
  if (!response.ok) throw await parseErrorResponse(response);
  return z.array(adminLessonDetailViewSchema).parse(await response.json());
}

export async function upsertAdminLesson(
  accessToken: string,
  payload: Record<string, unknown>,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<LessonSummaryView> {
  const response = await safeFetch(`${baseUrl}/api/v1/admin/learning/lessons`, {
    method: "POST",
    headers: authHeaders(accessToken, true),
    body: JSON.stringify(payload),
  });
  if (!response.ok) throw await parseErrorResponse(response);
  return lessonSummaryViewSchema.parse(await response.json());
}

export async function updateAdminLessonStatus(
  accessToken: string,
  lessonId: string,
  status: "draft" | "published" | "archived",
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<AdminLessonDetailView> {
  const response = await safeFetch(
    `${baseUrl}/api/v1/admin/learning/lessons/${lessonId}/status`,
    {
      method: "PATCH",
      headers: authHeaders(accessToken, true),
      body: JSON.stringify({ status }),
    },
  );
  if (!response.ok) throw await parseErrorResponse(response);
  return adminLessonDetailViewSchema.parse(await response.json());
}

export async function validateAdminLessonExercise(
  accessToken: string,
  lessonId: string,
  referenceSolution: string,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<AdminCurriculumValidateResponse> {
  const response = await safeFetch(
    `${baseUrl}/api/v1/admin/learning/lessons/${lessonId}/validate-exercise`,
    {
      method: "POST",
      headers: authHeaders(accessToken, true),
      body: JSON.stringify({ reference_solution: referenceSolution }),
    },
    EXECUTION_TIMEOUT_MS,
  );
  if (!response.ok) throw await parseErrorResponse(response);
  return adminCurriculumValidateResponseSchema.parse(await response.json());
}

export async function fetchAdminDiagnostics(
  accessToken: string,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<AdminDiagnosticQuestionDetail[]> {
  const response = await safeFetch(
    `${baseUrl}/api/v1/admin/learning/diagnostic-questions`,
    {
      headers: authHeaders(accessToken),
      cache: "no-store",
    },
  );
  if (!response.ok) throw await parseErrorResponse(response);
  return z
    .array(adminDiagnosticQuestionDetailSchema)
    .parse(await response.json());
}

export async function createAdminDiagnostic(
  accessToken: string,
  payload: Record<string, unknown>,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<unknown> {
  const response = await safeFetch(
    `${baseUrl}/api/v1/admin/learning/diagnostic-questions`,
    {
      method: "POST",
      headers: authHeaders(accessToken, true),
      body: JSON.stringify(payload),
    },
  );
  if (!response.ok) throw await parseErrorResponse(response);
  return response.json();
}

export async function validateAdminDiagnostic(
  accessToken: string,
  questionId: string,
  referenceSolution?: string,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<AdminCurriculumValidateResponse> {
  const response = await safeFetch(
    `${baseUrl}/api/v1/admin/learning/diagnostic-questions/${questionId}/validate`,
    {
      method: "POST",
      headers: authHeaders(accessToken, true),
      body: JSON.stringify({ reference_solution: referenceSolution ?? null }),
    },
    EXECUTION_TIMEOUT_MS,
  );
  if (!response.ok) throw await parseErrorResponse(response);
  return adminCurriculumValidateResponseSchema.parse(await response.json());
}

export async function updateAdminDiagnosticStatus(
  accessToken: string,
  questionId: string,
  status: "draft" | "approved" | "published" | "archived",
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<AdminDiagnosticQuestionDetail> {
  const response = await safeFetch(
    `${baseUrl}/api/v1/admin/learning/diagnostic-questions/${questionId}/status`,
    {
      method: "PATCH",
      headers: authHeaders(accessToken, true),
      body: JSON.stringify({ status }),
    },
  );
  if (!response.ok) throw await parseErrorResponse(response);
  return adminDiagnosticQuestionDetailSchema.parse(await response.json());
}

export async function fetchAdminKnowledgeDocs(
  accessToken: string,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<KnowledgeDocumentItem[]> {
  const response = await safeFetch(`${baseUrl}/api/v1/admin/knowledge`, {
    headers: authHeaders(accessToken),
    cache: "no-store",
  });
  if (!response.ok) throw await parseErrorResponse(response);
  return z.array(knowledgeDocumentSchema).parse(await response.json());
}

export async function upsertAdminKnowledgeDoc(
  accessToken: string,
  payload: Record<string, unknown>,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<KnowledgeDocumentItem> {
  const response = await safeFetch(`${baseUrl}/api/v1/admin/knowledge`, {
    method: "POST",
    headers: authHeaders(accessToken, true),
    body: JSON.stringify(payload),
  });
  if (!response.ok) throw await parseErrorResponse(response);
  return knowledgeDocumentSchema.parse(await response.json());
}

export async function updateAdminKnowledgeStatus(
  accessToken: string,
  docId: string,
  status: "draft" | "approved" | "archived",
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<KnowledgeDocumentItem> {
  const response = await safeFetch(
    `${baseUrl}/api/v1/admin/knowledge/${docId}/status`,
    {
      method: "PATCH",
      headers: authHeaders(accessToken, true),
      body: JSON.stringify({ status }),
    },
  );
  if (!response.ok) throw await parseErrorResponse(response);
  return knowledgeDocumentSchema.parse(await response.json());
}

export async function fetchAdminUsers(
  accessToken: string,
  limitOrOptions:
    | number
    | {
        limit?: number;
        offset?: number;
        role?: "student" | "teacher" | "admin";
        q?: string;
        signal?: AbortSignal;
      } = 50,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
  signal?: AbortSignal,
): Promise<{ items: AdminUserSummary[]; total: number }> {
  const opts =
    typeof limitOrOptions === "number"
      ? { limit: limitOrOptions }
      : limitOrOptions;
  const query = new URLSearchParams();
  query.set("limit", String(opts.limit ?? 50));
  if (opts.offset) query.set("offset", String(opts.offset));
  if (opts.role) query.set("role", opts.role);
  if (opts.q?.trim()) query.set("q", opts.q.trim());

  const response = await safeFetch(
    `${baseUrl}/api/v1/admin/users?${query.toString()}`,
    {
      headers: authHeaders(accessToken),
      cache: "no-store",
      signal: opts.signal ?? signal,
    },
  );
  if (!response.ok) throw await parseErrorResponse(response);
  return z
    .object({
      items: z.array(adminUserSummarySchema),
      total: z.number().int(),
    })
    .parse(await response.json());
}

export async function grantAdminUserRole(
  accessToken: string,
  userId: string,
  role: "student" | "teacher" | "admin",
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<unknown> {
  const response = await safeFetch(
    `${baseUrl}/api/v1/admin/users/${userId}/roles`,
    {
      method: "POST",
      headers: authHeaders(accessToken, true),
      body: JSON.stringify({ role }),
    },
  );
  if (!response.ok) throw await parseErrorResponse(response);
  return response.json();
}

export async function revokeAdminUserRole(
  accessToken: string,
  userId: string,
  role: "student" | "teacher" | "admin",
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<unknown> {
  const response = await safeFetch(
    `${baseUrl}/api/v1/admin/users/${userId}/roles/${role}`,
    {
      method: "DELETE",
      headers: authHeaders(accessToken),
    },
  );
  if (!response.ok) throw await parseErrorResponse(response);
  return response.json();
}

export async function fetchAdminOperationsHealth(
  accessToken: string,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<AdminOperationsHealth> {
  const response = await safeFetch(`${baseUrl}/api/v1/admin/operations/health`, {
    headers: authHeaders(accessToken),
    cache: "no-store",
  });
  if (!response.ok) throw await parseErrorResponse(response);
  return adminOperationsHealthSchema.parse(await response.json());
}

// --- Admin Teacher Management & Verified Teacher Invitations ---

export async function fetchAdminTeacherManagement(
  accessToken: string,
  params?: { q?: string; limit?: number },
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<TeacherManagementOverview> {
  const query = new URLSearchParams();
  if (params?.q?.trim()) query.set("q", params.q.trim());
  if (params?.limit) query.set("limit", String(params.limit));
  const qs = query.toString();
  const response = await safeFetch(
    `${baseUrl}/api/v1/admin/teachers${qs ? `?${qs}` : ""}`,
    {
      headers: authHeaders(accessToken),
      cache: "no-store",
    },
  );
  if (!response.ok) throw await parseErrorResponse(response);
  return teacherManagementOverviewSchema.parse(await response.json());
}

export async function lookupAdminTeacherByEmail(
  accessToken: string,
  email: string,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<TeacherLookupResponse> {
  const query = new URLSearchParams({ email: email.trim() });
  const response = await safeFetch(
    `${baseUrl}/api/v1/admin/teachers/lookup?${query.toString()}`,
    {
      headers: authHeaders(accessToken),
      cache: "no-store",
    },
  );
  if (!response.ok) throw await parseErrorResponse(response);
  return teacherLookupResponseSchema.parse(await response.json());
}

export async function createAdminTeacherInvitation(
  accessToken: string,
  payload: { email: string; full_name?: string; expires_in_days?: number },
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<TeacherInvitationMutationResponse> {
  const response = await safeFetch(
    `${baseUrl}/api/v1/admin/teachers/invitations`,
    {
      method: "POST",
      headers: authHeaders(accessToken, true),
      body: JSON.stringify({
        email: payload.email.trim(),
        full_name: payload.full_name?.trim() ?? "",
        expires_in_days: payload.expires_in_days ?? 7,
      }),
    },
  );
  if (!response.ok) throw await parseErrorResponse(response);
  return teacherInvitationMutationResponseSchema.parse(await response.json());
}

export async function resendAdminTeacherInvitation(
  accessToken: string,
  invitationId: string,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<TeacherInvitationMutationResponse> {
  const response = await safeFetch(
    `${baseUrl}/api/v1/admin/teachers/invitations/${invitationId}/resend`,
    {
      method: "POST",
      headers: authHeaders(accessToken),
    },
  );
  if (!response.ok) throw await parseErrorResponse(response);
  return teacherInvitationMutationResponseSchema.parse(await response.json());
}

export async function revokeAdminTeacherInvitation(
  accessToken: string,
  invitationId: string,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<TeacherInvitationMutationResponse> {
  const response = await safeFetch(
    `${baseUrl}/api/v1/admin/teachers/invitations/${invitationId}`,
    {
      method: "DELETE",
      headers: authHeaders(accessToken),
    },
  );
  if (!response.ok) throw await parseErrorResponse(response);
  return teacherInvitationMutationResponseSchema.parse(await response.json());
}
