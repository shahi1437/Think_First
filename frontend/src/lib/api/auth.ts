import { z } from "zod";
import { publicEnv } from "@/lib/env";
import { authHeaders, parseErrorResponse, safeFetch } from "@/lib/api/core";
import {
  teacherInvitationInspectResponseSchema,
  type TeacherInvitationInspectResponse,
} from "@/types/admin";
import { userMeResponseSchema, type UserMeResponse } from "@/types/identity";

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
