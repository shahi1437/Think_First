/**
 * Compatibility barrel re-exporting all domain API modules under `@/lib/api/*`.
 * Preserves every public export and test mock contract with zero behavior changes.
 */
export {
  ApiClientError,
  BackendUnavailableError,
  clearApiClientTokenCache,
  getAccessTokenSubject,
  resolveFreshBrowserAccessToken,
} from "@/lib/api/core";
export * from "@/lib/api/telemetry";
export * from "@/lib/api/auth";
export * from "@/lib/api/identity";
export * from "@/lib/api/problems";
export * from "@/lib/api/mentor";
export * from "@/lib/api/learning";
export * from "@/lib/api/growth";
export * from "@/lib/api/notifications";
export * from "@/lib/api/teacher";
export * from "@/lib/api/classroom";
export * from "@/lib/api/social";
export * from "@/lib/api/stage6";
export * from "@/lib/api/admin";
