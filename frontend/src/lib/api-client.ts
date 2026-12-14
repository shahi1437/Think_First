import { z } from "zod";
import {
  clearRequestWaking,
  reportRequestWaking,
} from "@/lib/api/cold-start-store";
import { isSupabaseConfigured, publicEnv } from "@/lib/env";
import { clearSwrSnapshots } from "@/lib/swr-cache";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import {
  userMeResponseSchema,
  type OnboardingFormValues,
  type UserMeResponse,
} from "@/types/identity";
import {
  adminProblemArchiveResponseSchema,
  adminProblemDetailSchema,
  adminProblemVersionsResponseSchema,
  adminValidationReportSchema,
  executionAvailabilitySchema,
  languageItemSchema,
  paginatedAdminProblemsSchema,
  paginatedProblemsSchema,
  paginatedSubmissionsSchema,
  revisionResponseSchema,
  customRunResponseSchema,
  studentProblemDetailSchema,
  submissionResponseSchema,
  type AdminProblemArchiveResponse,
  type AdminProblemDetail,
  type AdminProblemListItem,
  type AdminProblemVersionsResponse,
  type AdminValidationReport,
  type CustomRunResponse,
  type Difficulty,
  type ExecutionAvailability,
  type ProblemCompletionStatus,
  type ProblemMode,
  type ProblemStatus,
  type RevisionResponse,
  type StudentProblemDetail,
  type StudentProblemListItem,
  type SubmissionResponse,
  type SubmissionSummaryItem,
} from "@/types/problems";
import {
  adminAuditLogItemSchema,
  adminCurriculumValidateResponseSchema,
  adminDashboardOverviewSchema,
  adminDiagnosticQuestionDetailSchema,
  adminLessonDetailViewSchema,
  adminOperationsHealthSchema,
  adminUserSummarySchema,
  knowledgeDocumentSchema,
  teacherInvitationInspectResponseSchema,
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
  type TeacherInvitationInspectResponse,
  type TeacherInvitationMutationResponse,
  type TeacherLookupResponse,
  type TeacherManagementOverview,
} from "@/types/admin";
import {
  learningEventViewSchema,
  mentorSessionDetailSchema,
  mlDiagnosisResponseSchema,
  transferChallengeSummarySchema,
  verificationAttemptViewSchema,
  type LearningEventView,
  type MentorSessionDetail,
  type MLDiagnosisResponse,
  type TransferChallengeSummary,
  type VerificationAttemptView,
} from "@/types/mentor";
import {
  diagnosticSessionViewSchema,
  languageProgressOverviewSchema,
  learningDashboardViewSchema,
  learningJourneyViewSchema,
  learningTrackViewSchema,
  lessonDetailViewSchema,
  lessonExerciseRunResponseSchema,
  lessonSummaryViewSchema,
  skillGraphViewSchema,
  studentTrackStatusSchema,
  type AssessmentMode,
  type DiagnosticSessionView,
  type LanguageProgressOverview,
  type LanguageSlug,
  type LearningDashboardView,
  type LearningJourneyView,
  type LearningTrackView,
  type LessonDetailView,
  type LessonExerciseRunResponse,
  type LessonSummaryView,
  type SkillGraphView,
  type StudentTrackStatus,
  type TrackSlug,
} from "@/types/learning";
import {
  dailyLearningPlanViewSchema,
  dailyPlanWorkspaceViewSchema,
  debuggingTimelineResponseViewSchema,
  learningDnaProfileViewSchema,
  learningHistoryResponseViewSchema,
  retentionAttemptViewSchema,
  retentionOverviewViewSchema,
  verifiedLearningProgressViewSchema,
  type DailyLearningPlanView,
  type DailyPlanWorkspaceView,
  type DailyTaskStatus,
  type DebuggingTimelineResponseView,
  type HistoryCategory,
  type LearningDnaProfileView,
  type LearningHistoryResponseView,
  type RetentionAttemptView,
  type RetentionOverviewView,
  type VerifiedLearningProgressView,
} from "@/types/growth";
import {
  markAllReadResponseSchema,
  notificationItemSchema,
  notificationListResponseSchema,
  teacherAnnouncementResponseSchema,
  type MarkAllReadResponse,
  type NotificationCategory,
  type NotificationItemView,
  type NotificationListResponse,
  type TeacherAnnouncementResponse,
} from "@/types/notifications";
import {
  assignmentSummaryViewSchema,
  classInvitationViewSchema,
  courseSummaryViewSchema,
  rosterMemberViewSchema,
  studentAssignmentAttemptResponseSchema,
  studentAssignmentDetailViewSchema,
  studentAssignmentListItemViewSchema,
  studentEnrolledCourseViewSchema,
  teacherAssignmentDetailViewSchema,
  teacherCourseDetailViewSchema,
  teacherDashboardViewSchema,
  teacherStudentPerformanceViewSchema,
  teacherSubmissionReviewItemSchema,
  type AssignmentSummaryView,
  type ClassInvitationView,
  type CourseSummaryView,
  type EnrollmentPolicy,
  type GradingPolicy,
  type RosterMemberView,
  type StudentAssignmentAttemptResponse,
  type StudentAssignmentDetailView,
  type StudentAssignmentFilter,
  type StudentAssignmentListItemView,
  type StudentEnrolledCourseView,
  type TeacherAssignmentDetailView,
  type TeacherCourseDetailView,
  type TeacherDashboardView,
  type TeacherStudentPerformanceView,
  type TeacherSubmissionReviewItem,
} from "@/types/classroom";

export const apiMetaSchema = z.object({
  service: z.string(),
  api_version: z.literal("v1"),
  app_version: z.string(),
  environment: z.string(),
  request_id: z.string(),
});

export const healthReadySchema = z.object({
  status: z.enum(["ok", "degraded"]),
  service: z.string(),
  version: z.string(),
  database: z.enum(["ok", "unavailable"]),
});

export type ApiMeta = z.infer<typeof apiMetaSchema>;
export type HealthReady = z.infer<typeof healthReadySchema>;

export interface BackendConnectivityStatus {
  meta: ApiMeta;
  readiness: HealthReady;
  readinessHttpStatus: number;
}

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, status: number, code = "API_ERROR") {
    super(message);
    this.name = "ApiClientError";
    this.status = status;
    this.code = code;
  }
}

export class BackendUnavailableError extends Error {
  readonly code = "BACKEND_UNAVAILABLE";

  constructor(
    message = "Unable to connect to the Think_First learning service right now. Please try again in a moment.",
  ) {
    super(message);
    this.name = "BackendUnavailableError";
  }
}

const DEFAULT_TIMEOUT_MS = 45_000;
const HEALTH_TIMEOUT_MS = 25_000;
const EXECUTION_TIMEOUT_MS = 60_000;
const COLD_START_RETRY_DELAY_MS = 2_000;
const SLOW_REQUEST_THRESHOLD_MS = 3_000;
const SAFE_GET_MAX_ATTEMPTS = 6;
const RETRYABLE_COLD_START_STATUSES = new Set([502, 503, 504]);

let requestSequence = 0;

function computeSafeGetBackoffMs(retryNumber: number): number {
  const baseSchedule = [1_200, 2_200, 4_000, 6_000, 8_000];
  const base =
    baseSchedule[Math.min(Math.max(retryNumber - 1, 0), baseSchedule.length - 1)] ??
    8_000;
  const jitterCap = retryNumber === 1 ? 300 : 600;
  const jitter = Math.floor(Math.random() * jitterCap);
  return base + jitter;
}

function isIdempotentMethod(method?: string): boolean {
  const normalized = (method || "GET").trim().toUpperCase();
  return normalized === "GET" || normalized === "HEAD";
}

function isPortalVerificationRequest(input: string, method?: string): boolean {
  if ((method || "GET").trim().toUpperCase() !== "POST") return false;
  try {
    return new URL(input).pathname.replace(/\/+$/, "") ===
      "/api/v1/users/me/verify-portal";
  } catch {
    return false;
  }
}

function isProfileMutationRequest(input: string, method?: string): boolean {
  const normalizedMethod = (method || "GET").trim().toUpperCase();
  if (!["PATCH", "POST", "DELETE"].includes(normalizedMethod)) return false;
  try {
    return /^\/api\/v1\/users\/me\/profile\/(?:student|teacher|admin|avatar)$/.test(
      new URL(input).pathname.replace(/\/+$/, ""),
    );
  } catch {
    return false;
  }
}

function isMentorPostRequest(input: string, method?: string): boolean {
  if ((method || "GET").trim().toUpperCase() !== "POST") return false;
  try {
    const pathname = new URL(input).pathname.replace(/\/+$/, "");
    return (
      pathname === "/api/v1/mentor/sessions" ||
      /^\/api\/v1\/mentor\/sessions\/[^/]+\/turns$/.test(pathname) ||
      /^\/api\/v1\/mentor\/diagnose\/[^/]+$/.test(pathname)
    );
  } catch {
    return false;
  }
}

const ACCESS_TOKEN_EXPIRY_LEEWAY_SECONDS = 60;

async function sleepWithAbort(ms: number, signal?: AbortSignal | null): Promise<void> {
  if (signal?.aborted) {
    throw signal.reason ?? new DOMException("Aborted", "AbortError");
  }
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason ?? new DOMException("Aborted", "AbortError"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

let inFlightBrowserRefresh: Promise<string | null> | null = null;
let authGeneration = 0;

interface TimedCacheEntry<T> {
  value: T;
  expiresAt: number;
  generation: number;
}

const PRIVATE_PROFILE_CACHE_TTL_MS = 60_000;
const PRIVATE_AVATAR_CACHE_TTL_MS = 300_000;
const privateProfileCache = new Map<string, TimedCacheEntry<PrivateProfile>>();
const privateAvatarCache = new Map<string, TimedCacheEntry<PrivateProfileAvatar>>();
let privateProfileCacheVersion = 0;
let privateAvatarCacheVersion = 0;

export function clearApiClientTokenCache(): void {
  authGeneration += 1;
  privateProfileCacheVersion += 1;
  privateAvatarCacheVersion += 1;
  inFlightBrowserRefresh = null;
  browserGetInFlight.clear();
  privateProfileCache.clear();
  privateAvatarCache.clear();
  clearSwrSnapshots();
}

function extractBearerToken(headers?: HeadersInit): string | null {
  if (!headers) return null;
  let authValue: string | null = null;
  if (headers instanceof Headers) {
    authValue = headers.get("Authorization");
  } else if (Array.isArray(headers)) {
    const found = headers.find(([k]) => k.toLowerCase() === "authorization");
    authValue = found ? found[1] : null;
  } else {
    for (const [k, v] of Object.entries(headers)) {
      if (k.toLowerCase() === "authorization") {
        authValue = v;
        break;
      }
    }
  }
  if (!authValue || !authValue.startsWith("Bearer ")) return null;
  const token = authValue.slice("Bearer ".length).trim();
  return token || null;
}

function replaceBearerHeader(
  headers: HeadersInit | undefined,
  nextToken: string,
): Headers {
  const next = new Headers(headers);
  next.set("Authorization", `Bearer ${nextToken}`);
  return next;
}

async function refreshBrowserAccessToken(): Promise<string | null> {
  if (typeof window === "undefined" || !isSupabaseConfigured()) {
    return null;
  }
  if (inFlightBrowserRefresh) {
    return inFlightBrowserRefresh;
  }
  const startGeneration = authGeneration;
  const refresh = (async () => {
    try {
      const supabase = createSupabaseBrowserClient();
      const { data, error } = await supabase.auth.refreshSession();
      if (startGeneration !== authGeneration) {
        return null;
      }
      if (!error && data.session?.access_token) {
        return data.session.access_token;
      }
      return null;
    } catch {
      return null;
    }
  })();
  inFlightBrowserRefresh = refresh;
  void refresh.finally(() => {
    if (inFlightBrowserRefresh === refresh) inFlightBrowserRefresh = null;
  });
  return refresh;
}

function extractJwtPayload(
  token: string | null | undefined,
): { sub?: unknown; exp?: unknown } | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length < 2) return null;
  try {
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64.padEnd(
      base64.length + ((4 - (base64.length % 4)) % 4),
      "=",
    );
    const json = atob(padded);
    const payload = JSON.parse(json) as { sub?: unknown; exp?: unknown };
    return payload && typeof payload === "object" ? payload : null;
  } catch {
    return null;
  }
}

function extractJwtSub(token: string | null | undefined): string | null {
  const payload = extractJwtPayload(token);
  return payload && typeof payload.sub === "string" ? payload.sub : null;
}

function extractJwtExp(token: string | null | undefined): number | null {
  const payload = extractJwtPayload(token);
  return payload && typeof payload.exp === "number" && Number.isFinite(payload.exp)
    ? payload.exp
    : null;
}

function isJwtExpiredOrExpiringSoon(
  token: string | null | undefined,
  leewaySeconds: number = ACCESS_TOKEN_EXPIRY_LEEWAY_SECONDS,
): boolean {
  const exp = extractJwtExp(token);
  if (exp === null) return false;
  return exp * 1000 <= Date.now() + leewaySeconds * 1000;
}

export async function resolveFreshBrowserAccessToken(
  fallbackToken: string,
): Promise<string> {
  if (typeof window === "undefined" || !isSupabaseConfigured()) {
    return fallbackToken;
  }

  const requestGeneration = authGeneration;
  const expectedSub = extractJwtSub(fallbackToken);
  let candidateToken = fallbackToken;
  let candidateExp = extractJwtExp(fallbackToken);
  let sessionExpiresAt: number | null = null;

  try {
    const supabase = createSupabaseBrowserClient();
    if (typeof supabase.auth.getSession === "function") {
      const { data, error } = await supabase.auth.getSession();
      const sessionToken = !error ? data?.session?.access_token : undefined;
      if (sessionToken && requestGeneration === authGeneration) {
        const sessionSub = extractJwtSub(sessionToken);
        const sameUser = expectedSub !== null && sessionSub === expectedSub;
        if (sameUser) {
          const sessionJwtExp = extractJwtExp(sessionToken);
          const effectiveSessionExp =
            sessionJwtExp ??
            (typeof data?.session?.expires_at === "number" &&
            Number.isFinite(data.session.expires_at)
              ? data.session.expires_at
              : null);
          const sessionIsNewer =
            (candidateExp === null && !isJwtExpiredOrExpiringSoon(sessionToken, 0)) ||
            (effectiveSessionExp !== null &&
              candidateExp !== null &&
              effectiveSessionExp > candidateExp) ||
            (isJwtExpiredOrExpiringSoon(candidateToken) &&
              !isJwtExpiredOrExpiringSoon(sessionToken));
          if (sessionIsNewer) {
            candidateToken = sessionToken;
            candidateExp = effectiveSessionExp;
            sessionExpiresAt =
              typeof data?.session?.expires_at === "number" &&
              Number.isFinite(data.session.expires_at)
                ? data.session.expires_at
                : null;
          }
        }
      }
    }
  } catch {
    // Fall back to expiration check & refresh path below
  }

  const expiresSoonByJwt = isJwtExpiredOrExpiringSoon(
    candidateToken,
    ACCESS_TOKEN_EXPIRY_LEEWAY_SECONDS,
  );
  const expiresSoonBySession =
    sessionExpiresAt !== null &&
    sessionExpiresAt * 1000 <=
      Date.now() + ACCESS_TOKEN_EXPIRY_LEEWAY_SECONDS * 1000;

  if (expiresSoonByJwt || expiresSoonBySession) {
    const refreshedToken = await refreshBrowserAccessToken();
    const refreshedSub = extractJwtSub(refreshedToken);
    if (
      refreshedToken &&
      requestGeneration === authGeneration &&
      expectedSub !== null &&
      refreshedSub === expectedSub &&
      !isJwtExpiredOrExpiringSoon(refreshedToken, 0)
    ) {
      return refreshedToken;
    }

    const strictlyExpiredByJwt = isJwtExpiredOrExpiringSoon(candidateToken, 0);
    const strictlyExpiredBySession =
      sessionExpiresAt !== null && sessionExpiresAt * 1000 <= Date.now();
    if (strictlyExpiredByJwt || strictlyExpiredBySession) {
      throw new ApiClientError(
        "Your session has expired. Please sign in again.",
        401,
        "SESSION_EXPIRED",
      );
    }
  }

  return candidateToken;
}

async function isPreHandlerUnauthorizedResponse(
  response: Response,
): Promise<boolean> {
  if (response.status !== 401) return false;
  try {
    const data = (await response.clone().json()) as { code?: unknown };
    return data?.code === "UNAUTHORIZED";
  } catch {
    return false;
  }
}

async function safeFetchOnce(
  input: string,
  init?: RequestInit,
  timeoutMs: number = DEFAULT_TIMEOUT_MS,
): Promise<Response> {
  const controller = new AbortController();
  let timedOut = false;

  const externalSignal = init?.signal;
  const onExternalAbort = () => controller.abort(externalSignal?.reason);
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort(externalSignal.reason);
    } else {
      externalSignal.addEventListener("abort", onExternalAbort, { once: true });
    }
  }

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } catch (err) {
    if (timedOut) {
      throw new BackendUnavailableError(
        "The Think_First learning server took too long to respond. Please try again in a moment.",
      );
    }
    if (externalSignal?.aborted) {
      throw err;
    }
    throw new BackendUnavailableError();
  } finally {
    clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener("abort", onExternalAbort);
    }
  }
}

export function getAccessTokenSubject(token: string): string | null {
  return extractJwtSub(token);
}

async function safeFetchInternal(
  input: string,
  init?: RequestInit,
  timeoutMs: number = DEFAULT_TIMEOUT_MS,
  onAuthTokenUsed?: (accessToken: string) => void,
): Promise<Response> {
  const providedToken = extractBearerToken(init?.headers);
  const requestGeneration = authGeneration;
  let effectiveToken = providedToken;
  let effectiveInit = init;

  if (
    providedToken &&
    typeof window !== "undefined" &&
    isSupabaseConfigured() &&
    !init?.signal?.aborted
  ) {
    const freshBeforeSend = await resolveFreshBrowserAccessToken(providedToken);
    if (freshBeforeSend !== providedToken) {
      effectiveToken = freshBeforeSend;
      effectiveInit = {
        ...init,
        headers: replaceBearerHeader(init?.headers, freshBeforeSend),
      };
    }
  }

  if (effectiveToken) onAuthTokenUsed?.(effectiveToken);
  const canRetry = isIdempotentMethod(effectiveInit?.method);
  const canRetryPortalVerification = isPortalVerificationRequest(
    input,
    effectiveInit?.method,
  );
  const canRetryProfileMutation = isProfileMutationRequest(
    input,
    effectiveInit?.method,
  );
  const isMentorPost = isMentorPostRequest(input, effectiveInit?.method);
  const maxColdStartAttempts = canRetry
    ? SAFE_GET_MAX_ATTEMPTS
    : canRetryPortalVerification
      ? 2
      : 1;
  const isBrowser = typeof window !== "undefined";
  const wakingReqId = isBrowser ? `req-${++requestSequence}` : "";
  let slowTimer: ReturnType<typeof setTimeout> | null = null;
  if (isBrowser) {
    slowTimer = setTimeout(() => {
      reportRequestWaking(wakingReqId, 1, maxColdStartAttempts);
    }, SLOW_REQUEST_THRESHOLD_MS);
  }

  let response: Response | null = null;
  try {
    for (let attempt = 1; attempt <= maxColdStartAttempts; attempt += 1) {
      let attemptError: unknown = null;
      response = await safeFetchOnce(input, effectiveInit, timeoutMs).catch(
        (err: unknown) => {
          attemptError = err;
          if (
            err instanceof BackendUnavailableError &&
            attempt < maxColdStartAttempts &&
            !effectiveInit?.signal?.aborted
          ) {
            return null;
          }
          throw err;
        },
      );

      const isRetryableResponse =
        !response || RETRYABLE_COLD_START_STATUSES.has(response.status);
      if (
        !isRetryableResponse ||
        attempt >= maxColdStartAttempts ||
        effectiveInit?.signal?.aborted
      ) {
        if (!response && attemptError) {
          throw attemptError;
        }
        break;
      }

      const nextAttempt = attempt + 1;
      if (isBrowser) {
        reportRequestWaking(wakingReqId, nextAttempt, maxColdStartAttempts);
      }
      const delayMs = canRetry
        ? computeSafeGetBackoffMs(attempt)
        : COLD_START_RETRY_DELAY_MS;
      await sleepWithAbort(delayMs, effectiveInit?.signal);
    }
  } finally {
    if (slowTimer !== null) {
      clearTimeout(slowTimer);
    }
    if (isBrowser) {
      clearRequestWaking(wakingReqId);
    }
  }
  if (!response) throw new BackendUnavailableError();

  const canRetryUnauthorized =
    canRetry ||
    canRetryPortalVerification ||
    canRetryProfileMutation ||
    (isMentorPost && (await isPreHandlerUnauthorizedResponse(response)));

  if (
    response.status === 401 &&
    canRetryUnauthorized &&
    !effectiveInit?.signal?.aborted &&
    effectiveToken &&
    typeof window !== "undefined" &&
    isSupabaseConfigured()
  ) {
    const freshToken = await refreshBrowserAccessToken();
    const sentSub = extractJwtSub(effectiveToken);
    const freshSub = extractJwtSub(freshToken);
    if (
      freshToken &&
      freshToken !== effectiveToken &&
      sentSub &&
      sentSub === freshSub &&
      !isJwtExpiredOrExpiringSoon(freshToken, 0) &&
      requestGeneration === authGeneration &&
      !effectiveInit?.signal?.aborted
    ) {
      onAuthTokenUsed?.(freshToken);
      return safeFetchOnce(
        input,
        {
          ...effectiveInit,
          headers: replaceBearerHeader(effectiveInit?.headers, freshToken),
        },
        timeoutMs,
      );
    }
  }
  return response;
}

const browserGetInFlight = new Map<string, Promise<Response>>();

function attachAbortRace(
  promise: Promise<Response>,
  signal: AbortSignal,
): Promise<Response> {
  if (signal.aborted) {
    return Promise.reject(
      signal.reason ?? new DOMException("The operation was aborted.", "AbortError"),
    );
  }
  return new Promise<Response>((resolve, reject) => {
    const onAbort = () => {
      reject(
        signal.reason ??
          new DOMException("The operation was aborted.", "AbortError"),
      );
    };
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (res) => {
        signal.removeEventListener("abort", onAbort);
        resolve(res);
      },
      (err) => {
        signal.removeEventListener("abort", onAbort);
        reject(err);
      },
    );
  });
}

function safeFetch(
  input: string,
  init?: RequestInit,
  timeoutMs: number = DEFAULT_TIMEOUT_MS,
  onAuthTokenUsed?: (accessToken: string) => void,
): Promise<Response> {
  if (
    typeof window === "undefined" ||
    (init?.method || "GET").trim().toUpperCase() !== "GET"
  ) {
    return safeFetchInternal(input, init, timeoutMs, onAuthTokenUsed);
  }

  const authorization = extractBearerToken(init?.headers);
  const key = authorization ? `${input}|${authorization}` : input;
  const existing = browserGetInFlight.get(key);
  if (existing) {
    const cloned = existing.then((response) => response.clone());
    return init?.signal ? attachAbortRace(cloned, init.signal) : cloned;
  }

  if (init?.signal) {
    return safeFetchInternal(input, init, timeoutMs, onAuthTokenUsed);
  }

  const request = safeFetchInternal(
    input,
    init,
    timeoutMs,
    onAuthTokenUsed,
  ).finally(() => {
    if (browserGetInFlight.get(key) === request) {
      browserGetInFlight.delete(key);
    }
  });
  browserGetInFlight.set(key, request);
  return request.then((response) => response.clone());
}

async function parseErrorResponse(response: Response): Promise<ApiClientError> {
  try {
    const data = (await response.json()) as {
      code?: string;
      message?: string;
    };
    return new ApiClientError(
      data.message || `Request failed with HTTP ${response.status}`,
      response.status,
      data.code || `HTTP_${response.status}`,
    );
  } catch {
    return new ApiClientError(
      `Request failed with HTTP ${response.status}`,
      response.status,
      `HTTP_${response.status}`,
    );
  }
}

function authHeaders(accessToken: string, json = false): HeadersInit {
  return {
    Accept: "application/json",
    Authorization: `Bearer ${accessToken}`,
    ...(json ? { "Content-Type": "application/json" } : {}),
  };
}

export async function fetchBackendConnectivity(
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<BackendConnectivityStatus> {
  const [metaResponse, readyResponse] = await Promise.all([
    safeFetch(
      `${baseUrl}/api/v1/meta`,
      {
        headers: { Accept: "application/json" },
        cache: "no-store",
      },
      HEALTH_TIMEOUT_MS,
    ),
    safeFetch(
      `${baseUrl}/health/ready`,
      {
        headers: { Accept: "application/json" },
        cache: "no-store",
      },
      HEALTH_TIMEOUT_MS,
    ),
  ]);

  if (!metaResponse.ok) {
    throw new ApiClientError(
      `API metadata check failed with HTTP ${metaResponse.status}`,
      metaResponse.status,
      "META_CHECK_FAILED",
    );
  }

  const metaJson: unknown = await metaResponse.json();
  const readyJson: unknown = await readyResponse.json();

  return {
    meta: apiMetaSchema.parse(metaJson),
    readiness: healthReadySchema.parse(readyJson),
    readinessHttpStatus: readyResponse.status,
  };
}

export interface PrivateProfile {
  full_name: string | null;
  email: string;
  portal: "student" | "teacher" | "admin";
  authorized_instructor: boolean;
  account_created_at: string;
  completion_percent: number;
  learning_preferences: Record<string, string | number> | null;
  common: Record<string, string | null>;
  student: Record<string, string | null> | null;
  teacher: Record<string, string | number | null> | null;
}

export interface PrivateProfileSummary {
  portal: "student" | "teacher" | "admin";
  completion_percent: number;
  student?: {
    distinct_problems_solved: number;
    accepted_submissions: number;
    submission_success_rate: number | null;
    completed_lessons: number;
    learning_streak_days: number;
    recent_activity_days: string[];
    joined_classrooms: number;
  } | null;
  teacher?: {
    active_classrooms: number;
    distinct_enrolled_students: number;
    published_assignments: number;
    reviewed_submissions: number;
    pending_reviews: number;
  } | null;
}

export interface PrivateProfileAvatar {
  avatar_path: string | null;
  signed_url: string | null;
  cleanup_pending?: boolean;
}

export async function requestPrivateProfile(
  accessToken: string,
  portal: "student" | "teacher" | "admin",
  options: { signal?: AbortSignal; update?: object; forceRefresh?: boolean } = {},
): Promise<PrivateProfile> {
  const isBrowser = typeof window !== "undefined";
  const accountId = extractJwtSub(accessToken);
  const cacheKey = accountId ? `${accountId}:${portal}` : null;
  const requestGen = authGeneration;
  const requestProfileVersion = options.update
    ? ++privateProfileCacheVersion
    : privateProfileCacheVersion;

  if (isBrowser && !options.update && !options.forceRefresh && cacheKey) {
    const cached = privateProfileCache.get(cacheKey);
    if (cached && cached.generation === authGeneration && cached.expiresAt > Date.now()) {
      return cached.value;
    }
  }

  const response = await safeFetch(
    `${publicEnv.NEXT_PUBLIC_API_BASE_URL}/api/v1/users/me/profile/${portal}`,
    {
      method: options.update ? "PATCH" : "GET",
      headers: authHeaders(accessToken, Boolean(options.update)),
      body: options.update ? JSON.stringify(options.update) : undefined,
      signal: options.signal,
      cache: "no-store",
    },
  );
  if (!response.ok) throw await parseErrorResponse(response);
  const data = (await response.json()) as PrivateProfile;
  if (isBrowser && accountId && requestGen === authGeneration) {
    if (options.update) {
      const noNewerMutation = requestProfileVersion === privateProfileCacheVersion;
      privateProfileCacheVersion += 1;
      // Common profile edits (full_name/institution/bio) affect all portals for this account.
      for (const key of Array.from(privateProfileCache.keys())) {
        if (key.startsWith(`${accountId}:`)) privateProfileCache.delete(key);
      }
      if (cacheKey && noNewerMutation) {
        privateProfileCache.set(cacheKey, {
          value: data,
          expiresAt: Date.now() + PRIVATE_PROFILE_CACHE_TTL_MS,
          generation: authGeneration,
        });
      }
    } else if (cacheKey && requestProfileVersion === privateProfileCacheVersion) {
      privateProfileCache.set(cacheKey, {
        value: data,
        expiresAt: Date.now() + PRIVATE_PROFILE_CACHE_TTL_MS,
        generation: authGeneration,
      });
    }
  }
  return data;
}

export async function requestPrivateProfileSummary(
  accessToken: string,
  portal: "student" | "teacher" | "admin",
  options: { signal?: AbortSignal } = {},
): Promise<PrivateProfileSummary> {
  const response = await safeFetch(
    `${publicEnv.NEXT_PUBLIC_API_BASE_URL}/api/v1/users/me/profile/${portal}/summary`,
    {
      headers: authHeaders(accessToken),
      signal: options.signal,
      cache: "no-store",
    },
  );
  if (!response.ok) throw await parseErrorResponse(response);
  return response.json() as Promise<PrivateProfileSummary>;
}

export async function requestPrivateProfileAvatar(
  accessToken: string,
  options: { signal?: AbortSignal; forceRefresh?: boolean } = {},
): Promise<PrivateProfileAvatar> {
  const isBrowser = typeof window !== "undefined";
  const accountId = extractJwtSub(accessToken);
  const requestGen = authGeneration;
  const requestAvatarVersion = privateAvatarCacheVersion;

  if (isBrowser && !options.forceRefresh && accountId) {
    const cached = privateAvatarCache.get(accountId);
    if (cached && cached.generation === authGeneration && cached.expiresAt > Date.now()) {
      return cached.value;
    }
  }

  const response = await safeFetch(
    `${publicEnv.NEXT_PUBLIC_API_BASE_URL}/api/v1/users/me/profile/avatar`,
    {
      headers: authHeaders(accessToken),
      signal: options.signal,
      cache: "no-store",
    },
  );
  if (!response.ok) throw await parseErrorResponse(response);
  const data = (await response.json()) as PrivateProfileAvatar;
  if (
    isBrowser &&
    accountId &&
    requestGen === authGeneration &&
    requestAvatarVersion === privateAvatarCacheVersion
  ) {
    privateAvatarCache.set(accountId, {
      value: data,
      expiresAt: Date.now() + PRIVATE_AVATAR_CACHE_TTL_MS,
      generation: authGeneration,
    });
  }
  return data;
}

export async function uploadPrivateProfileAvatar(
  accessToken: string,
  file: File,
  onProgress?: (percent: number) => void,
): Promise<PrivateProfileAvatar> {
  const url = `${publicEnv.NEXT_PUBLIC_API_BASE_URL}/api/v1/users/me/profile/avatar`;
  const requestGeneration = authGeneration;
  const mutationAvatarVersion = ++privateAvatarCacheVersion;
  const send = (token: string) => new Promise<Response>((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("POST", url);
    request.timeout = DEFAULT_TIMEOUT_MS;
    request.setRequestHeader("Accept", "application/json");
    request.setRequestHeader("Authorization", `Bearer ${token}`);
    request.setRequestHeader("Content-Type", file.type);
    request.upload.addEventListener("progress", (event) => {
      if (event.lengthComputable && event.total > 0) {
        onProgress?.(Math.round((event.loaded / event.total) * 100));
      }
    });
    request.addEventListener("load", () => {
      if (request.status === 0) {
        reject(new BackendUnavailableError());
        return;
      }
      resolve(new Response(request.responseText, {
        status: request.status,
        statusText: request.statusText,
      }));
    });
    request.addEventListener("error", () => reject(new BackendUnavailableError()));
    request.addEventListener("timeout", () => reject(new BackendUnavailableError(
      "The Think_First learning server took too long to save your photo. Please try again.",
    )));
    request.addEventListener("abort", () => reject(new BackendUnavailableError(
      "The profile photo upload was interrupted. Please try again.",
    )));
    request.send(file);
  });
  let response = await send(accessToken);
  if (
    response.status === 401 &&
    typeof window !== "undefined" &&
    isSupabaseConfigured() &&
    requestGeneration === authGeneration
  ) {
    const freshToken = await refreshBrowserAccessToken();
    if (
      freshToken && freshToken !== accessToken &&
      extractJwtSub(freshToken) === extractJwtSub(accessToken) &&
      extractJwtSub(accessToken) !== null &&
      requestGeneration === authGeneration
    ) {
      response = await send(freshToken);
    }
  }
  if (!response.ok) throw await parseErrorResponse(response);
  const uploaded = (await response.json()) as PrivateProfileAvatar;
  const uploadedAccount = extractJwtSub(accessToken);
  if (typeof window !== "undefined" && uploadedAccount && requestGeneration === authGeneration) {
    const noNewerAvatarMutation = mutationAvatarVersion === privateAvatarCacheVersion;
    privateAvatarCacheVersion += 1;
    privateProfileCacheVersion += 1;
    if (noNewerAvatarMutation) {
      privateAvatarCache.set(uploadedAccount, {
        value: uploaded,
        expiresAt: Date.now() + PRIVATE_AVATAR_CACHE_TTL_MS,
        generation: authGeneration,
      });
    } else {
      privateAvatarCache.delete(uploadedAccount);
    }
    for (const key of Array.from(privateProfileCache.keys())) {
      if (key.startsWith(`${uploadedAccount}:`)) privateProfileCache.delete(key);
    }
  }
  return uploaded;
}

export async function removePrivateProfileAvatar(
  accessToken: string,
): Promise<PrivateProfileAvatar> {
  const requestGeneration = authGeneration;
  const mutationAvatarVersion = ++privateAvatarCacheVersion;
  const response = await safeFetch(
    `${publicEnv.NEXT_PUBLIC_API_BASE_URL}/api/v1/users/me/profile/avatar`,
    {
      method: "DELETE",
      headers: authHeaders(accessToken),
    },
  );
  if (!response.ok) throw await parseErrorResponse(response);
  const removed = (await response.json()) as PrivateProfileAvatar;
  const removedAccount = extractJwtSub(accessToken);
  if (typeof window !== "undefined" && removedAccount && requestGeneration === authGeneration) {
    const noNewerAvatarMutation = mutationAvatarVersion === privateAvatarCacheVersion;
    privateAvatarCacheVersion += 1;
    privateProfileCacheVersion += 1;
    if (noNewerAvatarMutation) {
      privateAvatarCache.set(removedAccount, {
        value: removed,
        expiresAt: Date.now() + PRIVATE_AVATAR_CACHE_TTL_MS,
        generation: authGeneration,
      });
    } else {
      privateAvatarCache.delete(removedAccount);
    }
    for (const key of Array.from(privateProfileCache.keys())) {
      if (key.startsWith(`${removedAccount}:`)) privateProfileCache.delete(key);
    }
  }
  return removed;
}

export async function fetchCurrentUser(
  accessToken: string,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<UserMeResponse> {
  const response = await safeFetch(`${baseUrl}/api/v1/users/me`, {
    headers: authHeaders(accessToken),
    cache: "no-store",
  });
  if (!response.ok) throw await parseErrorResponse(response);
  return userMeResponseSchema.parse(await response.json());
}

export async function verifyLoginPortal(
  accessToken: string,
  portal: "student" | "teacher" | "admin",
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
  onAuthTokenUsed?: (accessToken: string) => void,
): Promise<UserMeResponse> {
  const response = await safeFetch(`${baseUrl}/api/v1/users/me/verify-portal`, {
    method: "POST",
    headers: authHeaders(accessToken, true),
    body: JSON.stringify({ portal }),
    cache: "no-store",
  }, undefined, onAuthTokenUsed);
  if (!response.ok) throw await parseErrorResponse(response);
  return userMeResponseSchema.parse(await response.json());
}

export async function submitOnboarding(
  accessToken: string,
  values: OnboardingFormValues,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<UserMeResponse> {
  const response = await safeFetch(`${baseUrl}/api/v1/users/me/onboarding`, {
    method: "POST",
    headers: authHeaders(accessToken, true),
    body: JSON.stringify(values),
  });
  if (!response.ok) throw await parseErrorResponse(response);
  return userMeResponseSchema.parse(await response.json());
}

export async function updateUserPreferences(
  accessToken: string,
  values: Partial<Omit<OnboardingFormValues, "full_name">>,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<UserMeResponse> {
  const response = await safeFetch(`${baseUrl}/api/v1/users/me/preferences`, {
    method: "PATCH",
    headers: authHeaders(accessToken, true),
    body: JSON.stringify(values),
  });
  if (!response.ok) throw await parseErrorResponse(response);
  return userMeResponseSchema.parse(await response.json());
}

// --- Phase 3: Problem Bank, Execution & Revisions ---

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

export async function startOrResumeMentorSession(
  accessToken: string,
  payload: {
    problem_id: string;
    submission_id?: string | null;
    explanation_language?: "en" | "bn";
  },
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<MentorSessionDetail> {
  const response = await safeFetch(
    `${baseUrl}/api/v1/mentor/sessions`,
    {
      method: "POST",
      headers: authHeaders(accessToken, true),
      body: JSON.stringify(payload),
    },
    EXECUTION_TIMEOUT_MS,
  );
  if (!response.ok) throw await parseErrorResponse(response);
  return mentorSessionDetailSchema.parse(await response.json());
}

export async function sendMentorTurn(
  accessToken: string,
  sessionId: string,
  payload: {
    action: "diagnose" | "respond" | "request_hint";
    submission_id?: string | null;
    student_message?: string;
    requested_hint_level?: 1 | 2 | 3;
    explanation_language?: "en" | "bn";
  },
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<MentorSessionDetail> {
  const response = await safeFetch(
    `${baseUrl}/api/v1/mentor/sessions/${sessionId}/turns`,
    {
      method: "POST",
      headers: authHeaders(accessToken, true),
      body: JSON.stringify(payload),
    },
    EXECUTION_TIMEOUT_MS,
  );
  if (!response.ok) throw await parseErrorResponse(response);
  return mentorSessionDetailSchema.parse(await response.json());
}

export async function diagnoseSubmission(
  accessToken: string,
  submissionId: string,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<MLDiagnosisResponse> {
  const response = await safeFetch(
    `${baseUrl}/api/v1/mentor/diagnose/${submissionId}`,
    {
      method: "POST",
      headers: authHeaders(accessToken),
    },
  );
  if (!response.ok) throw await parseErrorResponse(response);
  return mlDiagnosisResponseSchema.parse(await response.json());
}

export async function fetchTransferChallenge(
  accessToken: string,
  sourceProblemId: string,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<TransferChallengeSummary | null> {
  const response = await safeFetch(
    `${baseUrl}/api/v1/verifications/problem/${sourceProblemId}`,
    {
      headers: authHeaders(accessToken),
      cache: "no-store",
    },
  );
  if (!response.ok) throw await parseErrorResponse(response);
  const raw: unknown = await response.json();
  if (raw === null) return null;
  return transferChallengeSummarySchema.parse(raw);
}

export async function submitTransferVerificationAttempt(
  accessToken: string,
  verificationLinkId: string,
  payload: {
    source_submission_id?: string | null;
    language_slug: string;
    source_code: string;
    student_explanation: string;
  },
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<VerificationAttemptView> {
  const response = await safeFetch(
    `${baseUrl}/api/v1/verifications/${verificationLinkId}/attempts`,
    {
      method: "POST",
      headers: authHeaders(accessToken, true),
      body: JSON.stringify(payload),
    },
    EXECUTION_TIMEOUT_MS,
  );
  if (!response.ok) throw await parseErrorResponse(response);
  return verificationAttemptViewSchema.parse(await response.json());
}

export async function fetchMyLearningEvents(
  accessToken: string,
  limit = 20,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<LearningEventView[]> {
  const response = await safeFetch(
    `${baseUrl}/api/v1/learning/events?limit=${limit}`,
    {
      headers: authHeaders(accessToken),
      cache: "no-store",
    },
  );
  if (!response.ok) throw await parseErrorResponse(response);
  return z.array(learningEventViewSchema).parse(await response.json());
}

// --- Phase 5 + Multi-Language: Languages, Tracks, Bilingual Lessons, Diagnostics & Skill Graph ---

export async function fetchLanguageProgressOverview(
  accessToken: string,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<LanguageProgressOverview> {
  const response = await safeFetch(`${baseUrl}/api/v1/learning/languages`, {
    headers: authHeaders(accessToken),
    cache: "no-store",
  });
  if (!response.ok) throw await parseErrorResponse(response);
  return languageProgressOverviewSchema.parse(await response.json());
}

export async function selectActiveLanguage(
  accessToken: string,
  languageSlug: LanguageSlug,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<LanguageProgressOverview> {
  const response = await safeFetch(
    `${baseUrl}/api/v1/learning/languages/select`,
    {
      method: "POST",
      headers: authHeaders(accessToken, true),
      body: JSON.stringify({ language_slug: languageSlug }),
    },
  );
  if (!response.ok) throw await parseErrorResponse(response);
  return languageProgressOverviewSchema.parse(await response.json());
}

export async function fetchLearningDashboard(
  accessToken: string,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<LearningDashboardView> {
  const response = await safeFetch(`${baseUrl}/api/v1/learning/dashboard`, {
    headers: authHeaders(accessToken),
    cache: "no-store",
  });
  if (!response.ok) throw await parseErrorResponse(response);
  return learningDashboardViewSchema.parse(await response.json());
}

export async function selectLearningTrack(
  accessToken: string,
  trackSlug: TrackSlug,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<StudentTrackStatus> {
  const response = await safeFetch(`${baseUrl}/api/v1/learning/tracks/select`, {
    method: "POST",
    headers: authHeaders(accessToken, true),
    body: JSON.stringify({ track_slug: trackSlug }),
  });
  if (!response.ok) throw await parseErrorResponse(response);
  return studentTrackStatusSchema.parse(await response.json());
}

export async function fetchLessons(
  accessToken: string,
  trackSlug?: string,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<LessonSummaryView[]> {
  const qs = trackSlug ? `?track=${encodeURIComponent(trackSlug)}` : "";
  const response = await safeFetch(`${baseUrl}/api/v1/learning/lessons${qs}`, {
    headers: authHeaders(accessToken),
    cache: "no-store",
  });
  if (!response.ok) throw await parseErrorResponse(response);
  return z.array(lessonSummaryViewSchema).parse(await response.json());
}

export async function fetchLessonDetail(
  accessToken: string,
  slug: string,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<LessonDetailView> {
  const response = await safeFetch(
    `${baseUrl}/api/v1/learning/lessons/${encodeURIComponent(slug)}`,
    {
      headers: authHeaders(accessToken),
      cache: "no-store",
    },
  );
  if (!response.ok) throw await parseErrorResponse(response);
  return lessonDetailViewSchema.parse(await response.json());
}

export async function markLessonReadingComplete(
  accessToken: string,
  lessonId: string,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
  clientEventId?: string,
): Promise<LessonDetailView> {
  const payload = clientEventId
    ? { reading_completed: true, client_event_id: clientEventId }
    : { reading_completed: true };
  const response = await safeFetch(
    `${baseUrl}/api/v1/learning/lessons/${lessonId}/reading`,
    {
      method: "POST",
      headers: authHeaders(accessToken, true),
      body: JSON.stringify(payload),
    },
  );
  if (!response.ok) throw await parseErrorResponse(response);
  return lessonDetailViewSchema.parse(await response.json());
}

export async function runLessonGuidedExercise(
  accessToken: string,
  lessonId: string,
  sourceCode: string,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<LessonExerciseRunResponse> {
  const response = await safeFetch(
    `${baseUrl}/api/v1/learning/lessons/${lessonId}/exercise/run`,
    {
      method: "POST",
      headers: authHeaders(accessToken, true),
      body: JSON.stringify({ source_code: sourceCode }),
    },
    EXECUTION_TIMEOUT_MS,
  );
  if (!response.ok) throw await parseErrorResponse(response);
  return lessonExerciseRunResponseSchema.parse(await response.json());
}

export async function fetchLearningJourney(
  accessToken: string,
  language?: LanguageSlug,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<LearningJourneyView> {
  const qs = language ? `?language=${encodeURIComponent(language)}` : "";
  const response = await safeFetch(`${baseUrl}/api/v1/learning/journey${qs}`, {
    headers: authHeaders(accessToken),
    cache: "no-store",
  });
  if (!response.ok) throw await parseErrorResponse(response);
  return learningJourneyViewSchema.parse(await response.json());
}

export async function startOrResumeDiagnosticSession(
  accessToken: string,
  explanationLanguage: "en" | "bn" = "en",
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
  assessmentMode: AssessmentMode = "full",
): Promise<DiagnosticSessionView> {
  const response = await safeFetch(
    `${baseUrl}/api/v1/learning/diagnostics/sessions`,
    {
      method: "POST",
      headers: authHeaders(accessToken, true),
      body: JSON.stringify({
        explanation_language: explanationLanguage,
        assessment_mode: assessmentMode,
      }),
    },
  );
  if (!response.ok) throw await parseErrorResponse(response);
  return diagnosticSessionViewSchema.parse(await response.json());
}

export async function fetchMyDiagnosticSessions(
  accessToken: string,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<DiagnosticSessionView[]> {
  const response = await safeFetch(
    `${baseUrl}/api/v1/learning/diagnostics/sessions`,
    {
      headers: authHeaders(accessToken),
      cache: "no-store",
    },
  );
  if (!response.ok) throw await parseErrorResponse(response);
  return z.array(diagnosticSessionViewSchema).parse(await response.json());
}

export async function submitDiagnosticAnswer(
  accessToken: string,
  sessionId: string,
  payload: {
    question_id: string;
    selected_option_id?: string;
    source_code?: string;
    response_time_ms?: number;
  },
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<DiagnosticSessionView> {
  const response = await safeFetch(
    `${baseUrl}/api/v1/learning/diagnostics/sessions/${sessionId}/answers`,
    {
      method: "POST",
      headers: authHeaders(accessToken, true),
      body: JSON.stringify(payload),
    },
    EXECUTION_TIMEOUT_MS,
  );
  if (!response.ok) throw await parseErrorResponse(response);
  return diagnosticSessionViewSchema.parse(await response.json());
}

export async function fetchStudentSkillGraph(
  accessToken: string,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<SkillGraphView> {
  const response = await safeFetch(`${baseUrl}/api/v1/learning/skill-graph`, {
    headers: authHeaders(accessToken),
    cache: "no-store",
  });
  if (!response.ok) throw await parseErrorResponse(response);
  return skillGraphViewSchema.parse(await response.json());
}

// =============================================================================
// Phase 6: Learning DNA, Adaptive Daily Plan, Persistent History & Retention
// =============================================================================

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

export async function fetchNotifications(
  accessToken: string,
  params: {
    role?: "student" | "teacher" | "admin";
    category?: NotificationCategory | "";
    unread_only?: boolean;
    limit?: number;
    offset?: number;
  } = {},
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<NotificationListResponse> {
  const sp = new URLSearchParams();
  if (params.role) sp.set("role", params.role);
  if (params.category) sp.set("category", params.category);
  if (params.unread_only) sp.set("unread_only", "true");
  if (params.limit) sp.set("limit", String(params.limit));
  if (params.offset) sp.set("offset", String(params.offset));
  const qs = sp.toString();
  const response = await safeFetch(
    `${baseUrl}/api/v1/notifications${qs ? `?${qs}` : ""}`,
    {
      headers: authHeaders(accessToken),
      cache: "no-store",
    },
  );
  if (!response.ok) throw await parseErrorResponse(response);
  return notificationListResponseSchema.parse(await response.json());
}

export async function markNotificationRead(
  accessToken: string,
  notificationId: string,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<NotificationItemView> {
  const response = await safeFetch(
    `${baseUrl}/api/v1/notifications/${notificationId}/read`,
    {
      method: "PATCH",
      headers: authHeaders(accessToken),
    },
  );
  if (!response.ok) throw await parseErrorResponse(response);
  return notificationItemSchema.parse(await response.json());
}

export async function markAllNotificationsRead(
  accessToken: string,
  role?: "student" | "teacher" | "admin",
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<MarkAllReadResponse> {
  const response = await safeFetch(`${baseUrl}/api/v1/notifications/read-all`, {
    method: "POST",
    headers: authHeaders(accessToken, true),
    body: JSON.stringify({ role: role ?? null }),
  });
  if (!response.ok) throw await parseErrorResponse(response);
  return markAllReadResponseSchema.parse(await response.json());
}

export async function postTeacherClassAnnouncement(
  accessToken: string,
  courseId: string,
  payload: { title: string; body: string },
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<TeacherAnnouncementResponse> {
  const response = await safeFetch(
    `${baseUrl}/api/v1/teacher/classes/${courseId}/announcements`,
    {
      method: "POST",
      headers: authHeaders(accessToken, true),
      body: JSON.stringify(payload),
    },
  );
  if (!response.ok) throw await parseErrorResponse(response);
  return teacherAnnouncementResponseSchema.parse(await response.json());
}

// =============================================================================
// Phase 7: Teacher Dashboard, Classrooms, Assignments, Grading & Student Portal
// =============================================================================

export async function fetchTeacherDashboard(
  accessToken: string,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<TeacherDashboardView> {
  const response = await safeFetch(`${baseUrl}/api/v1/teacher/dashboard`, {
    headers: authHeaders(accessToken),
    cache: "no-store",
  });
  if (!response.ok) throw await parseErrorResponse(response);
  return teacherDashboardViewSchema.parse(await response.json());
}

export async function fetchTeacherClasses(
  accessToken: string,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<CourseSummaryView[]> {
  const response = await safeFetch(`${baseUrl}/api/v1/teacher/classes`, {
    headers: authHeaders(accessToken),
    cache: "no-store",
  });
  if (!response.ok) throw await parseErrorResponse(response);
  return z.array(courseSummaryViewSchema).parse(await response.json());
}

export async function createTeacherClass(
  accessToken: string,
  payload: {
    code: string;
    title: string;
    description?: string;
    term?: string;
    enrollment_policy?: EnrollmentPolicy;
    allow_student_leave?: boolean;
  },
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<CourseSummaryView> {
  const response = await safeFetch(`${baseUrl}/api/v1/teacher/classes`, {
    method: "POST",
    headers: authHeaders(accessToken, true),
    body: JSON.stringify(payload),
  });
  if (!response.ok) throw await parseErrorResponse(response);
  return courseSummaryViewSchema.parse(await response.json());
}

export async function fetchTeacherClassDetail(
  accessToken: string,
  courseId: string,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<TeacherCourseDetailView> {
  const response = await safeFetch(
    `${baseUrl}/api/v1/teacher/classes/${courseId}`,
    {
      headers: authHeaders(accessToken),
      cache: "no-store",
    },
  );
  if (!response.ok) throw await parseErrorResponse(response);
  return teacherCourseDetailViewSchema.parse(await response.json());
}

export async function fetchTeacherStudentPerformance(
  accessToken: string,
  courseId: string,
  studentId: string,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<TeacherStudentPerformanceView> {
  const response = await safeFetch(
    `${baseUrl}/api/v1/teacher/classes/${courseId}/students/${studentId}/performance`,
    {
      headers: authHeaders(accessToken),
      cache: "no-store",
    },
  );
  if (!response.ok) throw await parseErrorResponse(response);
  return teacherStudentPerformanceViewSchema.parse(await response.json());
}

export async function updateTeacherClass(
  accessToken: string,
  courseId: string,
  payload: {
    code?: string;
    title?: string;
    description?: string;
    term?: string;
    enrollment_policy?: EnrollmentPolicy;
    allow_student_leave?: boolean;
  },
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<CourseSummaryView> {
  const response = await safeFetch(
    `${baseUrl}/api/v1/teacher/classes/${courseId}`,
    {
      method: "PATCH",
      headers: authHeaders(accessToken, true),
      body: JSON.stringify(payload),
    },
  );
  if (!response.ok) throw await parseErrorResponse(response);
  return courseSummaryViewSchema.parse(await response.json());
}

export async function archiveTeacherClass(
  accessToken: string,
  courseId: string,
  archive = true,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<CourseSummaryView> {
  const response = await safeFetch(
    `${baseUrl}/api/v1/teacher/classes/${courseId}/archive?archive=${archive}`,
    {
      method: "POST",
      headers: authHeaders(accessToken),
    },
  );
  if (!response.ok) throw await parseErrorResponse(response);
  return courseSummaryViewSchema.parse(await response.json());
}

export async function createClassInvitation(
  accessToken: string,
  courseId: string,
  payload: { max_uses?: number | null; expires_in_hours?: number | null } = {},
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<ClassInvitationView> {
  const response = await safeFetch(
    `${baseUrl}/api/v1/teacher/classes/${courseId}/invitations`,
    {
      method: "POST",
      headers: authHeaders(accessToken, true),
      body: JSON.stringify(payload),
    },
  );
  if (!response.ok) throw await parseErrorResponse(response);
  return classInvitationViewSchema.parse(await response.json());
}

export async function revokeClassInvitation(
  accessToken: string,
  courseId: string,
  invitationId: string,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<ClassInvitationView> {
  const response = await safeFetch(
    `${baseUrl}/api/v1/teacher/classes/${courseId}/invitations/${invitationId}/revoke`,
    {
      method: "POST",
      headers: authHeaders(accessToken),
    },
  );
  if (!response.ok) throw await parseErrorResponse(response);
  return classInvitationViewSchema.parse(await response.json());
}

export async function manageClassMembership(
  accessToken: string,
  courseId: string,
  membershipId: string,
  action: "approve" | "remove",
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<RosterMemberView> {
  const response = await safeFetch(
    `${baseUrl}/api/v1/teacher/classes/${courseId}/memberships/${membershipId}`,
    {
      method: "PATCH",
      headers: authHeaders(accessToken, true),
      body: JSON.stringify({ action }),
    },
  );
  if (!response.ok) throw await parseErrorResponse(response);
  return rosterMemberViewSchema.parse(await response.json());
}

export async function fetchTeacherAssignments(
  accessToken: string,
  courseId?: string,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<AssignmentSummaryView[]> {
  const qs = courseId ? `?course_id=${encodeURIComponent(courseId)}` : "";
  const response = await safeFetch(`${baseUrl}/api/v1/teacher/assignments${qs}`, {
    headers: authHeaders(accessToken),
    cache: "no-store",
  });
  if (!response.ok) throw await parseErrorResponse(response);
  return z.array(assignmentSummaryViewSchema).parse(await response.json());
}

export async function createTeacherAssignment(
  accessToken: string,
  payload: {
    course_id: string;
    title: string;
    instructions_md?: string;
    opens_at?: string | null;
    due_at?: string | null;
    max_marks?: number;
    grading_policy?: GradingPolicy;
    max_attempts?: number;
    allow_ai_hints?: boolean;
    hint_limit?: number;
    allow_late_submissions?: boolean;
    allow_resubmission_on_revision?: boolean;
    publish_now?: boolean;
    problems: Array<{ problem_id: string; points: number }>;
  },
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<AssignmentSummaryView> {
  const response = await safeFetch(`${baseUrl}/api/v1/teacher/assignments`, {
    method: "POST",
    headers: authHeaders(accessToken, true),
    body: JSON.stringify(payload),
  });
  if (!response.ok) throw await parseErrorResponse(response);
  return assignmentSummaryViewSchema.parse(await response.json());
}

export async function fetchTeacherAssignmentDetail(
  accessToken: string,
  assignmentId: string,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<TeacherAssignmentDetailView> {
  const response = await safeFetch(
    `${baseUrl}/api/v1/teacher/assignments/${assignmentId}`,
    {
      headers: authHeaders(accessToken),
      cache: "no-store",
    },
  );
  if (!response.ok) throw await parseErrorResponse(response);
  return teacherAssignmentDetailViewSchema.parse(await response.json());
}

export async function publishTeacherAssignment(
  accessToken: string,
  assignmentId: string,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<AssignmentSummaryView> {
  const response = await safeFetch(
    `${baseUrl}/api/v1/teacher/assignments/${assignmentId}/publish`,
    {
      method: "POST",
      headers: authHeaders(accessToken),
    },
  );
  if (!response.ok) throw await parseErrorResponse(response);
  return assignmentSummaryViewSchema.parse(await response.json());
}

export async function archiveTeacherAssignment(
  accessToken: string,
  assignmentId: string,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<AssignmentSummaryView> {
  const response = await safeFetch(
    `${baseUrl}/api/v1/teacher/assignments/${assignmentId}/archive`,
    {
      method: "POST",
      headers: authHeaders(accessToken),
    },
  );
  if (!response.ok) throw await parseErrorResponse(response);
  return assignmentSummaryViewSchema.parse(await response.json());
}

export async function gradeStudentSubmission(
  accessToken: string,
  submissionId: string,
  payload: {
    marks_awarded: number;
    action: "save_draft" | "publish" | "request_revision";
    feedback_md: string;
  },
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<TeacherSubmissionReviewItem> {
  const response = await safeFetch(
    `${baseUrl}/api/v1/teacher/submissions/${submissionId}/grade`,
    {
      method: "POST",
      headers: authHeaders(accessToken, true),
      body: JSON.stringify(payload),
    },
  );
  if (!response.ok) throw await parseErrorResponse(response);
  return teacherSubmissionReviewItemSchema.parse(await response.json());
}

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

export async function inspectTeacherInvitation(
  token: string,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<TeacherInvitationInspectResponse> {
  const query = new URLSearchParams({ token: token.trim() });
  const response = await safeFetch(
    `${baseUrl}/api/v1/users/teacher-invitations/inspect?${query.toString()}`,
    {
      headers: { Accept: "application/json" },
      cache: "no-store",
    },
  );
  if (!response.ok) throw await parseErrorResponse(response);
  return teacherInvitationInspectResponseSchema.parse(await response.json());
}

export async function acceptTeacherInvitation(
  accessToken: string,
  token: string,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<{ invitation_id: string; user: UserMeResponse; action: string }> {
  const response = await safeFetch(
    `${baseUrl}/api/v1/users/me/accept-teacher-invitation`,
    {
      method: "POST",
      headers: authHeaders(accessToken, true),
      body: JSON.stringify({ token: token.trim() }),
    },
  );
  if (!response.ok) throw await parseErrorResponse(response);
  return z
    .object({
      invitation_id: z.string(),
      user: userMeResponseSchema,
      action: z.string(),
    })
    .parse(await response.json());
}

export interface StudentDashboardBundle {
  language_overview: LanguageProgressOverview;
  dashboard: LearningDashboardView;
  dna_profile: LearningDnaProfileView;
  daily_plan_workspace: DailyPlanWorkspaceView;
  retention_overview: RetentionOverviewView;
  enrolled_classes: StudentEnrolledCourseView[];
  student_assignments: StudentAssignmentListItemView[];
}

const studentDashboardBundleSchema = z.object({
  language_overview: languageProgressOverviewSchema,
  dashboard: learningDashboardViewSchema,
  dna_profile: learningDnaProfileViewSchema,
  daily_plan_workspace: dailyPlanWorkspaceViewSchema,
  retention_overview: retentionOverviewViewSchema,
  enrolled_classes: z.array(studentEnrolledCourseViewSchema),
  student_assignments: z.array(studentAssignmentListItemViewSchema),
});

export async function fetchStudentDashboardBundle(
  accessToken: string,
  language?: LanguageSlug,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<StudentDashboardBundle> {
  const qs = language ? `?language=${encodeURIComponent(language)}` : "";
  const response = await safeFetch(
    `${baseUrl}/api/v1/learning/dashboard-bundle${qs}`,
    {
      headers: authHeaders(accessToken),
      cache: "no-store",
    },
  );
  if (!response.ok) throw await parseErrorResponse(response);
  return studentDashboardBundleSchema.parse(await response.json());
}
