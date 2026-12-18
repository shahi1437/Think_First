import { publicEnv } from "@/lib/env";
import { authHeaders, parseErrorResponse, safeFetch } from "@/lib/api/core";
import {
  socialReportViewSchema,
  studyGroupViewSchema,
  weeklyLeaderboardViewSchema,
  type SocialReportView,
  type StudyGroupView,
  type WeeklyLeaderboardView,
} from "@/types/social";
import { z } from "zod";

export async function fetchWeeklyLeaderboard(
  accessToken: string,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<WeeklyLeaderboardView> {
  const res = await safeFetch(`${baseUrl}/api/v1/social/leaderboard`, {
    headers: authHeaders(accessToken),
    cache: "no-store",
  });
  if (!res.ok) throw await parseErrorResponse(res);
  return weeklyLeaderboardViewSchema.parse(await res.json());
}

export async function updateLeaderboardOptIn(
  accessToken: string,
  showOnLeaderboard: boolean,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<WeeklyLeaderboardView> {
  const res = await safeFetch(`${baseUrl}/api/v1/social/privacy`, {
    method: "PUT",
    headers: authHeaders(accessToken, true),
    body: JSON.stringify({ show_on_leaderboard: showOnLeaderboard }),
  });
  if (!res.ok) throw await parseErrorResponse(res);
  return weeklyLeaderboardViewSchema.parse(await res.json());
}

export async function fetchMyStudyGroups(
  accessToken: string,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<StudyGroupView[]> {
  const res = await safeFetch(`${baseUrl}/api/v1/social/study-groups`, {
    headers: authHeaders(accessToken),
    cache: "no-store",
  });
  if (!res.ok) throw await parseErrorResponse(res);
  return z.array(studyGroupViewSchema).parse(await res.json());
}

export async function createStudyGroup(
  accessToken: string,
  payload: { name: string; description?: string; max_members?: number },
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<StudyGroupView> {
  const res = await safeFetch(`${baseUrl}/api/v1/social/study-groups`, {
    method: "POST",
    headers: authHeaders(accessToken, true),
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw await parseErrorResponse(res);
  return studyGroupViewSchema.parse(await res.json());
}

export async function joinStudyGroupByCode(
  accessToken: string,
  inviteCode: string,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<StudyGroupView> {
  const res = await safeFetch(`${baseUrl}/api/v1/social/study-groups/join`, {
    method: "POST",
    headers: authHeaders(accessToken, true),
    body: JSON.stringify({ invite_code: inviteCode }),
  });
  if (!res.ok) throw await parseErrorResponse(res);
  return studyGroupViewSchema.parse(await res.json());
}

export async function leaveStudyGroup(
  accessToken: string,
  groupId: string,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<void> {
  const res = await safeFetch(
    `${baseUrl}/api/v1/social/study-groups/${groupId}/leave`,
    {
      method: "POST",
      headers: authHeaders(accessToken, true),
      body: JSON.stringify({}),
    },
  );
  if (!res.ok) throw await parseErrorResponse(res);
}

export async function blockSocialUser(
  accessToken: string,
  targetUserId: string,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<void> {
  const res = await safeFetch(`${baseUrl}/api/v1/social/blocks`, {
    method: "POST",
    headers: authHeaders(accessToken, true),
    body: JSON.stringify({ target_user_id: targetUserId }),
  });
  if (!res.ok) throw await parseErrorResponse(res);
}

export async function reportSocialContent(
  accessToken: string,
  payload: { target_user_id?: string; group_id?: string; reason: string },
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<void> {
  const res = await safeFetch(`${baseUrl}/api/v1/social/reports`, {
    method: "POST",
    headers: authHeaders(accessToken, true),
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw await parseErrorResponse(res);
}

export async function fetchSocialReports(
  accessToken: string,
  status: SocialReportView["status"],
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<SocialReportView[]> {
  const res = await safeFetch(
    `${baseUrl}/api/v1/social/reports?status=${status}`,
    { headers: authHeaders(accessToken), cache: "no-store" },
  );
  if (!res.ok) throw await parseErrorResponse(res);
  return z.array(socialReportViewSchema).parse(await res.json());
}

export async function resolveSocialReport(
  accessToken: string,
  reportId: string,
  status: "reviewed" | "dismissed",
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<void> {
  const res = await safeFetch(`${baseUrl}/api/v1/social/reports/${reportId}/resolve`, {
    method: "POST",
    headers: authHeaders(accessToken, true),
    body: JSON.stringify({ status }),
  });
  if (!res.ok) throw await parseErrorResponse(res);
}

export async function closeStudyGroup(
  accessToken: string,
  groupId: string,
  reason: string,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<void> {
  const res = await safeFetch(`${baseUrl}/api/v1/social/study-groups/${groupId}/moderate`, {
    method: "POST",
    headers: authHeaders(accessToken, true),
    body: JSON.stringify({ action: "archive_group", reason }),
  });
  if (!res.ok) throw await parseErrorResponse(res);
}
