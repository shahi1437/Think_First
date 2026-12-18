import { publicEnv } from "@/lib/env";
import {
  authHeaders,
  EXECUTION_TIMEOUT_MS,
  parseErrorResponse,
  safeFetch,
} from "@/lib/api/core";
import {
  bugOfTheDayViewSchema,
  dailyLearningPlanViewSchema,
  dailyPlanWorkspaceViewSchema,
  debuggingTimelineResponseViewSchema,
  engagementOverviewViewSchema,
  learningDnaProfileViewSchema,
  learningHistoryResponseViewSchema,
  retentionAttemptViewSchema,
  retentionOverviewViewSchema,
  verifiedLearningProgressViewSchema,
  type BugOfTheDayView,
  type DailyLearningPlanView,
  type DailyPlanWorkspaceView,
  type DailyTaskStatus,
  type DebuggingTimelineResponseView,
  type EngagementOverviewView,
  type HistoryCategory,
  type LearningDnaProfileView,
  type LearningHistoryResponseView,
  type RetentionAttemptView,
  type RetentionOverviewView,
  type VerifiedLearningProgressView,
} from "@/types/growth";

export async function fetchLearningDnaProfile(
  accessToken: string,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<LearningDnaProfileView> {
  const response = await safeFetch(`${baseUrl}/api/v1/growth/learning-dna`, {
    headers: authHeaders(accessToken),
    cache: "no-store",
  });
  if (!response.ok) throw await parseErrorResponse(response);
  return learningDnaProfileViewSchema.parse(await response.json());
}

export async function fetchDailyPlanWorkspace(
  accessToken: string,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<DailyPlanWorkspaceView> {
  const response = await safeFetch(`${baseUrl}/api/v1/growth/daily-plan`, {
    headers: authHeaders(accessToken),
    cache: "no-store",
  });
  if (!response.ok) throw await parseErrorResponse(response);
  return dailyPlanWorkspaceViewSchema.parse(await response.json());
}

export async function regenerateDailyPlan(
  accessToken: string,
  availableMinutes?: number,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<DailyPlanWorkspaceView> {
  const response = await safeFetch(
    `${baseUrl}/api/v1/growth/daily-plan/regenerate`,
    {
      method: "POST",
      headers: authHeaders(accessToken, true),
      body: JSON.stringify(
        availableMinutes ? { available_minutes: availableMinutes } : {},
      ),
    },
  );
  if (!response.ok) throw await parseErrorResponse(response);
  return dailyPlanWorkspaceViewSchema.parse(await response.json());
}

export async function updateDailyPlanTaskStatus(
  accessToken: string,
  taskId: string,
  status: DailyTaskStatus,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<DailyLearningPlanView> {
  const response = await safeFetch(
    `${baseUrl}/api/v1/growth/daily-plan/tasks/${taskId}`,
    {
      method: "PATCH",
      headers: authHeaders(accessToken, true),
      body: JSON.stringify({ status }),
    },
  );
  if (!response.ok) throw await parseErrorResponse(response);
  return dailyLearningPlanViewSchema.parse(await response.json());
}

export async function fetchLearningHistory(
  accessToken: string,
  params: {
    q?: string;
    category?: HistoryCategory | "";
    language?: string;
    status_filter?: "accepted" | "failed" | "completed" | "in_progress" | "";
    date_from?: string;
    date_to?: string;
    problem_q?: string;
    limit?: number;
    offset?: number;
    signal?: AbortSignal;
  } = {},
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
  signal?: AbortSignal,
): Promise<LearningHistoryResponseView> {
  const sp = new URLSearchParams();
  if (params.q?.trim()) sp.set("q", params.q.trim());
  if (params.category) sp.set("category", params.category);
  if (params.language) sp.set("language", params.language);
  if (params.status_filter) sp.set("status_filter", params.status_filter);
  if (params.date_from) sp.set("date_from", params.date_from);
  if (params.date_to) sp.set("date_to", params.date_to);
  if (params.problem_q?.trim()) sp.set("problem_q", params.problem_q.trim());
  if (params.limit) sp.set("limit", String(params.limit));
  if (params.offset !== undefined && params.offset > 0)
    sp.set("offset", String(params.offset));
  const qs = sp.toString();
  const response = await safeFetch(
    `${baseUrl}/api/v1/growth/history${qs ? `?${qs}` : ""}`,
    {
      headers: authHeaders(accessToken),
      cache: "no-store",
      signal: params.signal ?? signal,
    },
  );
  if (!response.ok) throw await parseErrorResponse(response);
  return learningHistoryResponseViewSchema.parse(await response.json());
}

export async function fetchRetentionOverview(
  accessToken: string,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<RetentionOverviewView> {
  const response = await safeFetch(`${baseUrl}/api/v1/growth/retention`, {
    headers: authHeaders(accessToken),
    cache: "no-store",
  });
  if (!response.ok) throw await parseErrorResponse(response);
  return retentionOverviewViewSchema.parse(await response.json());
}

export async function submitRetentionAttempt(
  accessToken: string,
  scheduleId: string,
  payload: {
    language_slug?: string;
    source_code: string;
    student_explanation: string;
  },
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<RetentionAttemptView> {
  const response = await safeFetch(
    `${baseUrl}/api/v1/growth/retention/${scheduleId}/attempts`,
    {
      method: "POST",
      headers: authHeaders(accessToken, true),
      body: JSON.stringify({
        language_slug: payload.language_slug ?? "python",
        source_code: payload.source_code,
        student_explanation: payload.student_explanation,
      }),
    },
    EXECUTION_TIMEOUT_MS,
  );
  if (!response.ok) throw await parseErrorResponse(response);
  return retentionAttemptViewSchema.parse(await response.json());
}

// =============================================================================
// Phase 11: AI Debugging Timeline, Verified Learning Progress & Notifications
// =============================================================================

export async function fetchDebuggingTimeline(
  accessToken: string,
  params: {
    language_slug?: string;
    limit?: number;
  } = {},
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<DebuggingTimelineResponseView> {
  const sp = new URLSearchParams();
  if (params.language_slug) sp.set("language_slug", params.language_slug);
  if (params.limit) sp.set("limit", String(params.limit));
  const qs = sp.toString();
  const response = await safeFetch(
    `${baseUrl}/api/v1/growth/debugging-timeline${qs ? `?${qs}` : ""}`,
    {
      headers: authHeaders(accessToken),
      cache: "no-store",
    },
  );
  if (!response.ok) throw await parseErrorResponse(response);
  return debuggingTimelineResponseViewSchema.parse(await response.json());
}

export async function fetchVerifiedLearningProgress(
  accessToken: string,
  params: {
    language_slug?: string;
  } = {},
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<VerifiedLearningProgressView> {
  const sp = new URLSearchParams();
  if (params.language_slug) sp.set("language_slug", params.language_slug);
  const qs = sp.toString();
  const response = await safeFetch(
    `${baseUrl}/api/v1/growth/verified-progress${qs ? `?${qs}` : ""}`,
    {
      headers: authHeaders(accessToken),
      cache: "no-store",
    },
  );
  if (!response.ok) throw await parseErrorResponse(response);
  return verifiedLearningProgressViewSchema.parse(await response.json());
}

export async function fetchEngagementOverview(
  accessToken: string,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<EngagementOverviewView> {
  const response = await safeFetch(`${baseUrl}/api/v1/growth/engagement`, {
    headers: authHeaders(accessToken),
    cache: "no-store",
  });
  if (!response.ok) throw await parseErrorResponse(response);
  return engagementOverviewViewSchema.parse(await response.json());
}

export async function updateDailyGoalSetting(
  accessToken: string,
  payload: { daily_xp_target: number; timezone?: string },
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<EngagementOverviewView> {
  const response = await safeFetch(`${baseUrl}/api/v1/growth/daily-goal`, {
    method: "PUT",
    headers: authHeaders(accessToken, true),
    body: JSON.stringify(payload),
  });
  if (!response.ok) throw await parseErrorResponse(response);
  return engagementOverviewViewSchema.parse(await response.json());
}

export async function fetchBugOfTheDay(
  accessToken: string,
  language?: string,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<BugOfTheDayView> {
  const qs = language ? `?language=${encodeURIComponent(language)}` : "";
  const response = await safeFetch(
    `${baseUrl}/api/v1/growth/bug-of-the-day${qs}`,
    {
      headers: authHeaders(accessToken),
      cache: "no-store",
    },
  );
  if (!response.ok) throw await parseErrorResponse(response);
  return bugOfTheDayViewSchema.parse(await response.json());
}
