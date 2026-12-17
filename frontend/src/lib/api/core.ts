import {
  parseLocale,
  TF_LANG_COOKIE,
  translateErrorCode,
  type Locale,
} from "@/i18n";
import {
  clearRequestWaking,
  reportRequestWaking,
} from "@/lib/api/cold-start-store";
import { isSupabaseConfigured } from "@/lib/env";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { clearSwrSnapshots } from "@/lib/swr-cache";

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

function getActiveBrowserLocale(): Locale {
  if (typeof document === "undefined") return "en";
  const match = document.cookie
    .split(";")
    .map((c) => c.trim())
    .find((c) => c.startsWith(`${TF_LANG_COOKIE}=`));
  if (!match) return "en";
  return parseLocale(decodeURIComponent(match.slice(TF_LANG_COOKIE.length + 1))) ?? "en";
}

export class BackendUnavailableError extends Error {
  readonly code = "BACKEND_UNAVAILABLE";

  constructor(message?: string) {
    const resolved =
      message ??
      (getActiveBrowserLocale() === "bn"
        ? translateErrorCode("bn", "BACKEND_UNAVAILABLE")
        : "Unable to connect to the Think_First learning service right now. Please try again in a moment.");
    super(resolved);
    this.name = "BackendUnavailableError";
  }
}

export const DEFAULT_TIMEOUT_MS = 45_000;
export const HEALTH_TIMEOUT_MS = 25_000;
export const EXECUTION_TIMEOUT_MS = 60_000;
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

const apiCacheResetHooks = new Set<() => void>();

export function registerApiCacheResetHook(hook: () => void): void {
  apiCacheResetHooks.add(hook);
}

export function getAuthGeneration(): number {
  return authGeneration;
}

export function clearApiClientTokenCache(): void {
  authGeneration += 1;
  inFlightBrowserRefresh = null;
  browserGetInFlight.clear();
  for (const hook of apiCacheResetHooks) {
    hook();
  }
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

export async function refreshBrowserAccessToken(): Promise<string | null> {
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

export function extractJwtSub(token: string | null | undefined): string | null {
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

export function safeFetch(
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

export async function parseErrorResponse(response: Response): Promise<ApiClientError> {
  const locale = getActiveBrowserLocale();
  try {
    const data = (await response.json()) as {
      code?: string;
      message?: string;
    };
    const code = data.code || `HTTP_${response.status}`;
    const rawMessage = data.message || `Request failed with HTTP ${response.status}`;
    const message =
      locale === "bn"
        ? translateErrorCode("bn", code, rawMessage, response.status)
        : rawMessage;
    return new ApiClientError(message, response.status, code);
  } catch {
    const code = `HTTP_${response.status}`;
    const rawMessage = `Request failed with HTTP ${response.status}`;
    const message =
      locale === "bn"
        ? translateErrorCode("bn", code, rawMessage, response.status)
        : rawMessage;
    return new ApiClientError(message, response.status, code);
  }
}

export function authHeaders(accessToken: string, json = false): HeadersInit {
  return {
    Accept: "application/json",
    Authorization: `Bearer ${accessToken}`,
    ...(json ? { "Content-Type": "application/json" } : {}),
  };
}
