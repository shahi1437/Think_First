import { publicEnv } from "@/lib/env";
import { authHeaders, parseErrorResponse, safeFetch } from "@/lib/api/core";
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
