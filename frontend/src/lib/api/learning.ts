import { z } from "zod";
import { publicEnv } from "@/lib/env";
import {
  authHeaders,
  EXECUTION_TIMEOUT_MS,
  parseErrorResponse,
  safeFetch,
} from "@/lib/api/core";
import {
  studentAssignmentListItemViewSchema,
  studentEnrolledCourseViewSchema,
  type StudentAssignmentListItemView,
  type StudentEnrolledCourseView,
} from "@/types/classroom";
import {
  dailyPlanWorkspaceViewSchema,
  learningDnaProfileViewSchema,
  retentionOverviewViewSchema,
  type DailyPlanWorkspaceView,
  type LearningDnaProfileView,
  type RetentionOverviewView,
} from "@/types/growth";
import {
  diagnosticSessionViewSchema,
  languageProgressOverviewSchema,
  learningDashboardViewSchema,
  learningJourneyViewSchema,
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
  type LessonDetailView,
  type LessonExerciseRunResponse,
  type LessonSummaryView,
  type SkillGraphView,
  type StudentTrackStatus,
  type TrackSlug,
} from "@/types/learning";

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
