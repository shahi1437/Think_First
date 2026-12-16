import { isSupabaseConfigured, publicEnv } from "@/lib/env";
import {
  authHeaders,
  BackendUnavailableError,
  DEFAULT_TIMEOUT_MS,
  extractJwtSub,
  getAuthGeneration,
  parseErrorResponse,
  refreshBrowserAccessToken,
  registerApiCacheResetHook,
  safeFetch,
} from "@/lib/api/core";
import {
  userMeResponseSchema,
  type OnboardingFormValues,
  type UserMeResponse,
} from "@/types/identity";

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

registerApiCacheResetHook(() => {
  privateProfileCacheVersion += 1;
  privateAvatarCacheVersion += 1;
  privateProfileCache.clear();
  privateAvatarCache.clear();
});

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
  const requestGen = getAuthGeneration();
  const requestProfileVersion = options.update
    ? ++privateProfileCacheVersion
    : privateProfileCacheVersion;

  if (isBrowser && !options.update && !options.forceRefresh && cacheKey) {
    const cached = privateProfileCache.get(cacheKey);
    if (cached && cached.generation === getAuthGeneration() && cached.expiresAt > Date.now()) {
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
  if (isBrowser && accountId && requestGen === getAuthGeneration()) {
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
          generation: getAuthGeneration(),
        });
      }
    } else if (cacheKey && requestProfileVersion === privateProfileCacheVersion) {
      privateProfileCache.set(cacheKey, {
        value: data,
        expiresAt: Date.now() + PRIVATE_PROFILE_CACHE_TTL_MS,
        generation: getAuthGeneration(),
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
  const requestGen = getAuthGeneration();
  const requestAvatarVersion = privateAvatarCacheVersion;

  if (isBrowser && !options.forceRefresh && accountId) {
    const cached = privateAvatarCache.get(accountId);
    if (cached && cached.generation === getAuthGeneration() && cached.expiresAt > Date.now()) {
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
    requestGen === getAuthGeneration() &&
    requestAvatarVersion === privateAvatarCacheVersion
  ) {
    privateAvatarCache.set(accountId, {
      value: data,
      expiresAt: Date.now() + PRIVATE_AVATAR_CACHE_TTL_MS,
      generation: getAuthGeneration(),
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
  const requestGeneration = getAuthGeneration();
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
    requestGeneration === getAuthGeneration()
  ) {
    const freshToken = await refreshBrowserAccessToken();
    if (
      freshToken && freshToken !== accessToken &&
      extractJwtSub(freshToken) === extractJwtSub(accessToken) &&
      extractJwtSub(accessToken) !== null &&
      requestGeneration === getAuthGeneration()
    ) {
      response = await send(freshToken);
    }
  }
  if (!response.ok) throw await parseErrorResponse(response);
  const uploaded = (await response.json()) as PrivateProfileAvatar;
  const uploadedAccount = extractJwtSub(accessToken);
  if (typeof window !== "undefined" && uploadedAccount && requestGeneration === getAuthGeneration()) {
    const noNewerAvatarMutation = mutationAvatarVersion === privateAvatarCacheVersion;
    privateAvatarCacheVersion += 1;
    privateProfileCacheVersion += 1;
    if (noNewerAvatarMutation) {
      privateAvatarCache.set(uploadedAccount, {
        value: uploaded,
        expiresAt: Date.now() + PRIVATE_AVATAR_CACHE_TTL_MS,
        generation: getAuthGeneration(),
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
  const requestGeneration = getAuthGeneration();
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
  if (typeof window !== "undefined" && removedAccount && requestGeneration === getAuthGeneration()) {
    const noNewerAvatarMutation = mutationAvatarVersion === privateAvatarCacheVersion;
    privateAvatarCacheVersion += 1;
    privateProfileCacheVersion += 1;
    if (noNewerAvatarMutation) {
      privateAvatarCache.set(removedAccount, {
        value: removed,
        expiresAt: Date.now() + PRIVATE_AVATAR_CACHE_TTL_MS,
        generation: getAuthGeneration(),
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

/** Returns the signed-in person's own data as a JSON file. */
export async function downloadMyData(
  accessToken: string,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<Blob> {
  const res = await safeFetch(`${baseUrl}/api/v1/users/me/export`, {
    headers: authHeaders(accessToken),
    cache: "no-store",
  });
  if (!res.ok) throw await parseErrorResponse(res);
  const text = JSON.stringify(await res.json(), null, 2);
  return new Blob([text], { type: "application/json" });
}

/** Permanently deletes the signed-in student's account. The server checks the password. */
export async function deleteMyAccount(
  accessToken: string,
  password: string,
  baseUrl: string = publicEnv.NEXT_PUBLIC_API_BASE_URL,
): Promise<void> {
  const res = await safeFetch(`${baseUrl}/api/v1/users/me/delete`, {
    method: "POST",
    headers: authHeaders(accessToken, true),
    body: JSON.stringify({ password }),
  });
  if (!res.ok) throw await parseErrorResponse(res);
}
