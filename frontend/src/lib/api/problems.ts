import { z } from "zod";
import { publicEnv } from "@/lib/env";
import {
  authHeaders,
  EXECUTION_TIMEOUT_MS,
  HEALTH_TIMEOUT_MS,
  parseErrorResponse,
  safeFetch,
} from "@/lib/api/core";
import {
  customRunResponseSchema,
  executionAvailabilitySchema,
  paginatedProblemsSchema,
  paginatedSubmissionsSchema,
  revisionResponseSchema,
  studentProblemDetailSchema,
  submissionResponseSchema,
  type CustomRunResponse,
  type Difficulty,
  type ExecutionAvailability,
  type ProblemCompletionStatus,
  type ProblemMode,
  type RevisionResponse,
  type StudentProblemDetail,
  type StudentProblemListItem,
  type SubmissionResponse,
  type SubmissionSummaryItem,
} from "@/types/problems";

export async function fetchProblems(
  accessToken: string,
  params?: {
    search?: string;
    difficulty?: Difficulty | "";
    mode?: ProblemMode | "";
    topic?: string;
    language?: string;
    completion_status?: ProblemCompletionStatus | "";
    recommended_only?: boolean;
    limit?: number;
    offset?: number;
    signal?: AbortSignal;
  },
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
  signal?: AbortSignal,
): Promise<{ items: StudentProblemListItem[]; total: number }> {
  const query = new URLSearchParams();
  if (params?.search) query.set("search", params.search);
  if (params?.difficulty) query.set("difficulty", params.difficulty);
  if (params?.mode) query.set("mode", params.mode);
  if (params?.topic) query.set("topic", params.topic);
  if (params?.language) query.set("language", params.language);
  if (params?.completion_status)
    query.set("completion_status", params.completion_status);
  if (params?.recommended_only) query.set("recommended_only", "true");
  if (params?.limit) query.set("limit", String(params.limit));
  if (params?.offset) query.set("offset", String(params.offset));
  const qs = query.toString();

  const response = await safeFetch(
    `${baseUrl}/api/v1/problems${qs ? `?${qs}` : ""}`,
    {
      headers: authHeaders(accessToken),
      cache: "no-store",
      signal: params?.signal ?? signal,
    },
  );
  if (!response.ok) throw await parseErrorResponse(response);
  return paginatedProblemsSchema.parse(await response.json());
}

export async function fetchProblemDetail(
  accessToken: string,
  problemId: string,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<StudentProblemDetail> {
  const response = await safeFetch(`${baseUrl}/api/v1/problems/${problemId}`, {
    headers: authHeaders(accessToken),
    cache: "no-store",
  });
  if (!response.ok) throw await parseErrorResponse(response);
  return studentProblemDetailSchema.parse(await response.json());
}

export async function createSubmission(
  accessToken: string,
  payload: {
    problem_id: string;
    language_slug: string;
    submission_kind: "run" | "submit";
    source_code: string;
    prediction_text?: string;
    explanation_text?: string;
  },
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<SubmissionResponse> {
  const response = await safeFetch(
    `${baseUrl}/api/v1/submissions`,
    {
      method: "POST",
      headers: authHeaders(accessToken, true),
      body: JSON.stringify(payload),
    },
    EXECUTION_TIMEOUT_MS,
  );
  if (!response.ok) throw await parseErrorResponse(response);
  return submissionResponseSchema.parse(await response.json());
}

export async function runCustomInput(
  accessToken: string,
  payload: {
    problem_id: string;
    language_slug: string;
    source_code: string;
    custom_input: string;
    expected_output?: string;
  },
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<CustomRunResponse> {
  const response = await safeFetch(`${baseUrl}/api/v1/submissions/custom-run`, {
    method: "POST",
    headers: authHeaders(accessToken, true),
    body: JSON.stringify(payload),
  });
  if (!response.ok) throw await parseErrorResponse(response);
  return customRunResponseSchema.parse(await response.json());
}

export async function fetchMySubmissions(
  accessToken: string,
  problemId?: string,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<{ items: SubmissionSummaryItem[]; total: number }> {
  const qs = problemId ? `?problem_id=${encodeURIComponent(problemId)}` : "";
  const response = await safeFetch(`${baseUrl}/api/v1/submissions${qs}`, {
    headers: authHeaders(accessToken),
    cache: "no-store",
  });
  if (!response.ok) throw await parseErrorResponse(response);
  return paginatedSubmissionsSchema.parse(await response.json());
}

export async function fetchSubmissionDetail(
  accessToken: string,
  submissionId: string,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<SubmissionResponse> {
  const response = await safeFetch(
    `${baseUrl}/api/v1/submissions/${submissionId}`,
    {
      headers: authHeaders(accessToken),
      cache: "no-store",
    },
  );
  if (!response.ok) throw await parseErrorResponse(response);
  return submissionResponseSchema.parse(await response.json());
}

export async function cancelSubmission(
  accessToken: string,
  submissionId: string,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<SubmissionResponse> {
  const response = await safeFetch(
    `${baseUrl}/api/v1/submissions/${submissionId}/cancel`,
    {
      method: "POST",
      headers: authHeaders(accessToken),
      cache: "no-store",
    },
  );
  if (!response.ok) throw await parseErrorResponse(response);
  return submissionResponseSchema.parse(await response.json());
}

export async function fetchExecutionStatus(
  accessToken: string,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<ExecutionAvailability> {
  const response = await safeFetch(
    `${baseUrl}/api/v1/execution/status`,
    {
      headers: authHeaders(accessToken),
      cache: "no-store",
    },
    HEALTH_TIMEOUT_MS,
  );
  if (!response.ok) throw await parseErrorResponse(response);
  return executionAvailabilitySchema.parse(await response.json());
}

export async function saveWorkspaceRevision(
  accessToken: string,
  payload: {
    problem_version_id: string;
    language_slug: string;
    source_code: string;
    prediction_text?: string;
    explanation_text?: string;
    revision_type: "autosave" | "manual";
  },
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<RevisionResponse> {
  const response = await safeFetch(`${baseUrl}/api/v1/workspace/revisions`, {
    method: "PUT",
    headers: authHeaders(accessToken, true),
    body: JSON.stringify(payload),
  });
  if (!response.ok) throw await parseErrorResponse(response);
  return revisionResponseSchema.parse(await response.json());
}

export async function fetchWorkspaceRevisions(
  accessToken: string,
  problemVersionId: string,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<RevisionResponse[]> {
  const response = await safeFetch(
    `${baseUrl}/api/v1/workspace/revisions?problem_version_id=${encodeURIComponent(problemVersionId)}`,
    {
      headers: authHeaders(accessToken),
      cache: "no-store",
    },
  );
  if (!response.ok) throw await parseErrorResponse(response);
  return z.array(revisionResponseSchema).parse(await response.json());
}

// --- Phase 3: Admin Problem Studio ---
